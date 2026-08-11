import { JsonRpcProvider, type Signer } from "ethers";
import type { TacConfig } from "./config.js";
import { Ledger } from "./ledger.js";
import { PauseStore } from "./pause-store.js";
import { PolicyEngine } from "./policy-engine.js";
import { PortfolioProvider } from "./portfolio-provider.js";
import { checkDepositRisk, checkWithdrawRisk } from "./risk-checks.js";
import { SecuredFinanceYieldAdapter } from "./yield-adapter.js";
import { TAC_CHAIN_ID } from "./constants.js";
import { verifyVault } from "./verification.js";

export class TacSeedCore {
  readonly provider: JsonRpcProvider;
  readonly portfolioProvider: PortfolioProvider;
  readonly policy = new PolicyEngine();
  readonly pauseStore: PauseStore;
  readonly ledger: Ledger;

  constructor(readonly config: TacConfig) {
    this.provider = new JsonRpcProvider(config.rpcUrl, Number(config.chainId), { staticNetwork: true });
    this.portfolioProvider = new PortfolioProvider(this.provider);
    this.pauseStore = new PauseStore(config.statePath);
    this.ledger = new Ledger(config.ledgerPath);
  }

  async assertChain(): Promise<void> {
    const actual = BigInt(await this.provider.send("eth_chainId", []));
    if (actual !== TAC_CHAIN_ID) throw new Error(`Wrong chain: expected 1, received ${actual}`);
  }

  async deposit(signer: Signer, amount: bigint) {
    await this.assertChain();
    await verifyVault(this.provider);
    const wallet = await signer.getAddress();
    const [portfolio, state] = await Promise.all([this.portfolioProvider.read(wallet), this.pauseStore.read()]);
    checkDepositRisk(this.config, portfolio, amount, state.paused);
    return new SecuredFinanceYieldAdapter(signer.connect(this.provider), this.provider, this.ledger).deposit(amount);
  }

  async withdraw(signer: Signer, amount: bigint) {
    await this.assertChain();
    const wallet = await signer.getAddress();
    const portfolio = await this.portfolioProvider.read(wallet);
    checkWithdrawRisk(this.config, portfolio, amount);
    return new SecuredFinanceYieldAdapter(signer.connect(this.provider), this.provider, this.ledger).withdraw(amount);
  }

  async redeem(signer: Signer, shares: bigint) {
    await this.assertChain();
    const wallet = await signer.getAddress();
    const portfolio = await this.portfolioProvider.read(wallet);
    const adapter = new SecuredFinanceYieldAdapter(signer.connect(this.provider), this.provider, this.ledger);
    const assets = await adapter.previewRedeem(shares);
    checkWithdrawRisk(this.config, portfolio, assets);
    return adapter.redeem(shares);
  }
}
