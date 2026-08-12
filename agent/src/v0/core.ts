import { JsonRpcProvider, type Signer } from "ethers";
import type { TacConfig } from "./config.js";
import type { LedgerStore } from "./ledger.js";
import type { PauseStore } from "./pause-store.js";
import { PolicyEngine } from "./policy-engine.js";
import { PortfolioProvider } from "./portfolio-provider.js";
import { checkDepositRisk, checkWithdrawRisk } from "./risk-checks.js";
import { SecuredFinanceYieldAdapter } from "./yield-adapter.js";
import { TAC_CHAIN_ID } from "./constants.js";
import { verifyVault } from "./verification.js";
import { createStores, type Stores } from "./store-factory.js";
import type { TransactionSigner } from "../signers/transaction-signer.js";
import { FileExecutionAuditStore, FirestoreExecutionAuditStore, type ExecutionAuditStore } from "../execution/audit-store.js";
import { SecureTransactionExecutor } from "../execution/execution-engine.js";
import { ExecutionSecurityPolicy } from "../execution/security-policy.js";
import { createFirestore } from "./firestore-stores.js";
import { GoogleKmsSigner } from "../signers/google-kms-signer.js";

export class TacSeedCore {
  readonly provider: JsonRpcProvider;
  readonly portfolioProvider: PortfolioProvider;
  readonly policy = new PolicyEngine();
  readonly pauseStore: PauseStore;
  readonly ledger: LedgerStore;
  readonly stores: Stores;
  readonly executionAudit: ExecutionAuditStore;

  constructor(readonly config: TacConfig, stores = createStores(config)) {
    this.provider = new JsonRpcProvider(config.rpcUrl, Number(config.chainId), { staticNetwork: true });
    this.portfolioProvider = new PortfolioProvider(this.provider);
    this.stores = stores;
    this.pauseStore = stores.pause;
    this.ledger = stores.ledger;
    this.executionAudit = config.storeMode === "firestore"
      ? new FirestoreExecutionAuditStore(createFirestore(config.gcpProjectId), config.firestoreAuditCollection)
      : new FileExecutionAuditStore(config.executionAuditPath);
  }

  createSecureExecutor(signer: TransactionSigner): SecureTransactionExecutor {
    const policy = new ExecutionSecurityPolicy(this.pauseStore, this.executionAudit, {
      maxTransaction: this.config.maxTransaction,
      maxDailyDeposit: this.config.maxDailyDeposit,
      maxDailyWithdraw: this.config.maxDailyWithdraw,
    });
    return new SecureTransactionExecutor(this.provider, signer, policy, this.executionAudit, this.portfolioProvider,
      this.config.executionMode, { maxGasLimit: this.config.maxGasLimit, maxGasPriceWei: this.config.maxGasPriceWei, minGasWei: this.config.minGasWei },
      this.config.walletAddress);
  }

  createGoogleKmsExecutor(): SecureTransactionExecutor {
    if (this.config.signerBackend !== "google-kms" || !this.config.kmsKeyVersion) throw new Error("Google KMS signer is not configured");
    return this.createSecureExecutor(new GoogleKmsSigner(this.config.kmsKeyVersion));
  }

  async assertChain(): Promise<void> {
    const actual = BigInt(await this.provider.send("eth_chainId", []));
    if (actual !== TAC_CHAIN_ID) throw new Error(`Wrong chain: expected 1, received ${actual}`);
  }

  async deposit(signer: Signer, amount: bigint) {
    if (this.config.signerBackend === "google-kms") throw new Error("Direct signer path is prohibited for Google KMS; use createSecureExecutor");
    await this.assertChain();
    await verifyVault(this.provider);
    const wallet = await signer.getAddress();
    const [portfolio, state] = await Promise.all([this.portfolioProvider.read(wallet), this.pauseStore.read()]);
    checkDepositRisk(this.config, portfolio, amount, state.paused);
    return new SecuredFinanceYieldAdapter(signer.connect(this.provider), this.provider, this.ledger).deposit(amount);
  }

  async withdraw(signer: Signer, amount: bigint) {
    if (this.config.signerBackend === "google-kms") throw new Error("Direct signer path is prohibited for Google KMS; use createSecureExecutor");
    await this.assertChain();
    const wallet = await signer.getAddress();
    const portfolio = await this.portfolioProvider.read(wallet);
    checkWithdrawRisk(this.config, portfolio, amount);
    return new SecuredFinanceYieldAdapter(signer.connect(this.provider), this.provider, this.ledger).withdraw(amount);
  }

  async redeem(signer: Signer, shares: bigint) {
    if (this.config.signerBackend === "google-kms") throw new Error("Direct signer path is prohibited for Google KMS; use createSecureExecutor");
    await this.assertChain();
    const wallet = await signer.getAddress();
    const portfolio = await this.portfolioProvider.read(wallet);
    const adapter = new SecuredFinanceYieldAdapter(signer.connect(this.provider), this.provider, this.ledger);
    const assets = await adapter.previewRedeem(shares);
    checkWithdrawRisk(this.config, portfolio, assets);
    return adapter.redeem(shares);
  }
}
