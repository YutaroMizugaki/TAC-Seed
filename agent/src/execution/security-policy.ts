import { getAddress, Interface, MaxUint256, type TransactionRequest } from "ethers";
import { ERC20_ABI, VAULT_ABI } from "../v0/contracts.js";
import { JPYC_ADDRESS, TAC_CHAIN_ID, VAULT_ADDRESS } from "../v0/constants.js";
import type { PauseStore } from "../v0/pause-store.js";
import type { ExecutionAuditStore, AuditOperation } from "./audit-store.js";

const jpycInterface = new Interface(ERC20_ABI);
const vaultInterface = new Interface(VAULT_ABI);

export type TransactionProposal = {
  operation: AuditOperation;
  amountJpyc: bigint;
  transaction: TransactionRequest;
};

export type PolicyLimits = { maxTransaction: bigint; maxDailyDeposit: bigint; maxDailyWithdraw: bigint };

export class ExecutionSecurityPolicy {
  constructor(private readonly pause: PauseStore, private readonly audit: ExecutionAuditStore, private readonly limits: PolicyLimits) {}

  async validate(proposal: TransactionProposal, signerAddress: string): Promise<void> {
    const state = await this.pause.read();
    if (state.paused) throw new Error("Execution paused by emergency state");
    const tx = proposal.transaction;
    if (BigInt(tx.chainId ?? 0) !== TAC_CHAIN_ID) throw new Error("Only Ethereum Mainnet is allowed");
    if (BigInt(tx.value ?? 0) !== 0n) throw new Error("ETH transfer is prohibited");
    if (!tx.to || !tx.data) throw new Error("Contract creation or empty calldata is prohibited");
    if (proposal.amountJpyc <= 0n || proposal.amountJpyc > this.limits.maxTransaction) throw new Error("Transaction exceeds the 1,000 JPYC limit");
    const target = getAddress(String(tx.to));
    const data = String(tx.data);
    const wallet = getAddress(signerAddress);

    if (proposal.operation === "approve") {
      if (target !== JPYC_ADDRESS) throw new Error("Unknown token target");
      const decoded = jpycInterface.decodeFunctionData("approve", data);
      if (getAddress(decoded[0]) !== VAULT_ADDRESS) throw new Error("Unknown approve spender");
      const allowance = BigInt(decoded[1]);
      if (allowance === MaxUint256 || allowance > proposal.amountJpyc) throw new Error("Unlimited or excessive approve is prohibited");
      return;
    }
    if (target !== VAULT_ADDRESS) throw new Error("Unknown Vault target");
    if (proposal.operation === "deposit") {
      const decoded = vaultInterface.decodeFunctionData("deposit", data);
      if (BigInt(decoded[0]) !== proposal.amountJpyc || getAddress(decoded[1]) !== wallet) throw new Error("Invalid deposit calldata");
      await this.validateDaily("deposit", proposal.amountJpyc, this.limits.maxDailyDeposit);
      return;
    }
    if (proposal.operation === "withdraw") {
      const decoded = vaultInterface.decodeFunctionData("withdraw", data);
      if (BigInt(decoded[0]) !== proposal.amountJpyc || getAddress(decoded[1]) !== wallet || getAddress(decoded[2]) !== wallet) throw new Error("Withdraw recipient and owner must equal signer");
      await this.validateDaily("withdraw", proposal.amountJpyc, this.limits.maxDailyWithdraw);
      return;
    }
    if (proposal.operation === "redeem") {
      const decoded = vaultInterface.decodeFunctionData("redeem", data);
      if (getAddress(decoded[1]) !== wallet || getAddress(decoded[2]) !== wallet) throw new Error("Redeem recipient and owner must equal signer");
      await this.validateDaily("withdraw", proposal.amountJpyc, this.limits.maxDailyWithdraw);
      return;
    }
    throw new Error("Unknown function selector");
  }

  private async validateDaily(operation: "deposit" | "withdraw", amount: bigint, limit: bigint): Promise<void> {
    const start = new Date(); start.setUTCHours(0, 0, 0, 0);
    if (await this.audit.sumSince(operation, start) + amount > limit) throw new Error(`Daily ${operation} limit exceeded`);
  }
}
