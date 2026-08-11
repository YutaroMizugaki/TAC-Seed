import { Contract, formatEther, type Provider, type Signer, ZeroAddress } from "ethers";
import { ERC20_ABI, VAULT_ABI } from "./contracts.js";
import { JPYC_ADDRESS, VAULT_ADDRESS } from "./constants.js";
import type { LedgerStore } from "./ledger.js";

export interface YieldAdapter {
  previewDeposit(assets: bigint): Promise<bigint>;
  previewRedeem(shares: bigint): Promise<bigint>;
  deposit(assets: bigint): Promise<{ txHash: string; shares: bigint }>;
  withdraw(assets: bigint): Promise<{ txHash: string; sharesBurned: bigint }>;
  redeem(shares: bigint): Promise<{ txHash: string; assets: bigint }>;
}

export class SecuredFinanceYieldAdapter implements YieldAdapter {
  private readonly jpyc: Contract;
  private readonly vault: Contract;

  constructor(
    private readonly signer: Signer,
    private readonly provider: Provider,
    private readonly ledger: LedgerStore,
  ) {
    this.jpyc = new Contract(JPYC_ADDRESS, ERC20_ABI, signer);
    this.vault = new Contract(VAULT_ADDRESS, VAULT_ABI, signer);
  }

  async previewDeposit(assets: bigint): Promise<bigint> {
    return this.vault.previewDeposit(assets) as Promise<bigint>;
  }

  async previewRedeem(shares: bigint): Promise<bigint> {
    return this.vault.previewRedeem(shares) as Promise<bigint>;
  }

  private async setExactAllowance(owner: string, amount: bigint): Promise<void> {
    const current = await this.jpyc.allowance(owner, VAULT_ADDRESS) as bigint;
    if (current !== 0n) {
      const reset = await this.jpyc.approve(VAULT_ADDRESS, 0n);
      await reset.wait();
    }
    const approval = await this.jpyc.approve(VAULT_ADDRESS, amount);
    await approval.wait();
  }

  private async clearAllowance(owner: string): Promise<void> {
    const remaining = await this.jpyc.allowance(owner, VAULT_ADDRESS) as bigint;
    if (remaining !== 0n) {
      const reset = await this.jpyc.approve(VAULT_ADDRESS, 0n);
      await reset.wait();
    }
  }

  private async recordGas(receipt: { fee: bigint; blockNumber: number }, txHash: string): Promise<void> {
    await this.ledger.append({ type: "GAS", amountEth: formatEther(receipt.fee), txHash, blockNumber: receipt.blockNumber });
  }

  async deposit(assets: bigint): Promise<{ txHash: string; shares: bigint }> {
    const owner = await this.signer.getAddress();
    if (owner === ZeroAddress) throw new Error("Invalid wallet address");
    const before = await this.vault.balanceOf(owner) as bigint;
    const preview = await this.vault.previewDeposit(assets) as bigint;
    await this.setExactAllowance(owner, assets);
    try {
      await this.vault.deposit.staticCall(assets, owner);
      await this.vault.deposit.estimateGas(assets, owner);
      const tx = await this.vault.deposit(assets, owner);
      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) throw new Error("Vault deposit transaction failed");
      const shares = (await this.vault.balanceOf(owner) as bigint) - before;
      if (shares <= 0n || shares < preview * 99n / 100n) throw new Error("Received Vault shares differ materially from preview");
      await this.ledger.append({ type: "VAULT_DEPOSIT", amountJpyc: assets.toString(), txHash: tx.hash, blockNumber: receipt.blockNumber });
      await this.recordGas(receipt, tx.hash);
      return { txHash: tx.hash, shares };
    } finally {
      await this.clearAllowance(owner);
    }
  }

  async withdraw(assets: bigint): Promise<{ txHash: string; sharesBurned: bigint }> {
    const owner = await this.signer.getAddress();
    const before = await this.jpyc.balanceOf(owner) as bigint;
    const max = await this.vault.maxWithdraw(owner) as bigint;
    if (assets > max) throw new Error("Withdrawal exceeds maxWithdraw");
    const expected = await this.vault.previewWithdraw(assets) as bigint;
    await this.vault.withdraw.staticCall(assets, owner, owner);
    await this.vault.withdraw.estimateGas(assets, owner, owner);
    const tx = await this.vault.withdraw(assets, owner, owner);
    const receipt = await tx.wait();
    if (!receipt || receipt.status !== 1) throw new Error("Vault withdrawal transaction failed");
    const received = (await this.jpyc.balanceOf(owner) as bigint) - before;
    if (received < assets) throw new Error("JPYC received is lower than the requested withdrawal");
    await this.ledger.append({ type: "VAULT_WITHDRAW", amountJpyc: assets.toString(), txHash: tx.hash, blockNumber: receipt.blockNumber });
    await this.recordGas(receipt, tx.hash);
    return { txHash: tx.hash, sharesBurned: expected };
  }

  async redeem(shares: bigint): Promise<{ txHash: string; assets: bigint }> {
    const owner = await this.signer.getAddress();
    const before = await this.jpyc.balanceOf(owner) as bigint;
    const max = await this.vault.maxRedeem(owner) as bigint;
    if (shares <= 0n || shares > max) throw new Error("Redemption exceeds maxRedeem");
    const expected = await this.vault.previewRedeem(shares) as bigint;
    await this.vault.redeem.staticCall(shares, owner, owner);
    await this.vault.redeem.estimateGas(shares, owner, owner);
    const tx = await this.vault.redeem(shares, owner, owner);
    const receipt = await tx.wait();
    if (!receipt || receipt.status !== 1) throw new Error("Vault redemption transaction failed");
    const assets = (await this.jpyc.balanceOf(owner) as bigint) - before;
    if (assets <= 0n) throw new Error("No JPYC was received from redemption");
    await this.ledger.append({ type: "VAULT_WITHDRAW", amountJpyc: assets.toString(), txHash: tx.hash, blockNumber: receipt.blockNumber });
    await this.recordGas(receipt, tx.hash);
    return { txHash: tx.hash, assets };
  }
}
