import { Contract, type Provider } from "ethers";
import { ERC20_ABI, VAULT_ABI } from "./contracts.js";
import { JPYC_ADDRESS, VAULT_ADDRESS } from "./constants.js";
import { ratioBps } from "./amounts.js";

export type Portfolio = {
  blockNumber: number;
  wallet: string;
  liquidJpyc: bigint;
  vaultShares: bigint;
  vaultAssets: bigint;
  maxWithdraw: bigint;
  accountingNav: bigint;
  withdrawableNav: bigint;
  liquidNav: bigint;
  vaultRatioBps: bigint;
  gasWei: bigint;
};

export class PortfolioProvider {
  constructor(private readonly provider: Provider) {}

  async read(wallet: string): Promise<Portfolio> {
    const blockNumber = await this.provider.getBlockNumber();
    const opts = { blockTag: blockNumber };
    const jpyc = new Contract(JPYC_ADDRESS, ERC20_ABI, this.provider);
    const vault = new Contract(VAULT_ADDRESS, VAULT_ABI, this.provider);
    const [liquidJpyc, vaultShares, maxWithdraw, gasWei] = await Promise.all([
      jpyc.balanceOf(wallet, opts) as Promise<bigint>,
      vault.balanceOf(wallet, opts) as Promise<bigint>,
      vault.maxWithdraw(wallet, opts) as Promise<bigint>,
      this.provider.getBalance(wallet, blockNumber),
    ]);
    const vaultAssets = await vault.convertToAssets(vaultShares, opts) as bigint;
    const accountingNav = liquidJpyc + vaultAssets;
    return {
      blockNumber, wallet, liquidJpyc, vaultShares, vaultAssets, maxWithdraw,
      accountingNav,
      withdrawableNav: liquidJpyc + maxWithdraw,
      liquidNav: liquidJpyc,
      vaultRatioBps: ratioBps(vaultAssets, accountingNav),
      gasWei,
    };
  }
}
