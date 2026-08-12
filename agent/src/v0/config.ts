import path from "node:path";
import { getAddress, parseEther, parseUnits } from "ethers";
import { JPYC_ADDRESS, VAULT_ADDRESS, STRATEGY_ADDRESS, TAC_CHAIN_ID } from "./constants.js";
import { parseJpyc } from "./amounts.js";

export type TacConfig = {
  rpcUrl: string;
  chainId: bigint;
  autoDepositEnabled: boolean;
  maxPosition: bigint;
  maxTransaction: bigint;
  minGasWei: bigint;
  keystorePath: string;
  ledgerPath: string;
  statePath: string;
  storeMode: "file" | "firestore";
  gcpProjectId?: string;
  firestoreLedgerCollection: string;
  firestorePauseDocument: string;
  walletAddress?: string;
  monitoredWallets: MonitoredWallet[];
  executionMode: "disabled" | "dry-run" | "execute";
  signerBackend: "local" | "google-kms";
  kmsKeyVersion?: string;
  maxDailyDeposit: bigint;
  maxDailyWithdraw: bigint;
  maxGasLimit: bigint;
  maxGasPriceWei: bigint;
  firestoreAuditCollection: string;
  executionAuditPath: string;
};

export type MonitoredWalletRole = "operational" | "legacy" | "treasury";
export type MonitoredWallet = { role: MonitoredWalletRole; address: string };

function parseMonitoredWallets(value: string | undefined, fallback?: string): MonitoredWallet[] {
  const entries = value?.split(",").map((item) => item.trim()).filter(Boolean) ?? [];
  const wallets = entries.map((entry) => {
    const [role, address, extra] = entry.split("=");
    if (extra || !role || !address || !["operational", "legacy", "treasury"].includes(role)) {
      throw new Error("TAC_MONITORED_WALLETS must use role=0xAddress entries");
    }
    return { role: role as MonitoredWalletRole, address: getAddress(address) };
  });
  if (wallets.length === 0 && fallback) wallets.push({ role: "operational", address: getAddress(fallback) });
  if (new Set(wallets.map((wallet) => wallet.address)).size !== wallets.length) throw new Error("Monitored wallet addresses must be unique");
  if (wallets.filter((wallet) => wallet.role === "operational").length > 1) throw new Error("Only one operational wallet is allowed");
  return wallets;
}

function assertFixedAddress(env: NodeJS.ProcessEnv, name: string, expected: string): void {
  const value = env[name];
  if (value && getAddress(value) !== expected) throw new Error(`${name} must remain fixed at ${expected}`);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): TacConfig {
  if (env.PRIVATE_KEY) throw new Error("PRIVATE_KEY is unsupported; use the encrypted keystore");
  const chainId = BigInt(env.TAC_CHAIN_ID ?? "1");
  if (chainId !== TAC_CHAIN_ID) throw new Error("TAC Seed V0 is fixed to Ethereum Mainnet (chain ID 1)");
  assertFixedAddress(env, "TAC_JPYC_ADDRESS", JPYC_ADDRESS);
  assertFixedAddress(env, "TAC_VAULT_ADDRESS", VAULT_ADDRESS);
  assertFixedAddress(env, "TAC_STRATEGY_ADDRESS", STRATEGY_ADDRESS);
  const storeMode = env.TAC_STORE_MODE ?? "file";
  if (storeMode !== "file" && storeMode !== "firestore") throw new Error("TAC_STORE_MODE must be file or firestore");
  const executionMode = env.EXECUTION_MODE ?? "disabled";
  if (executionMode !== "disabled" && executionMode !== "dry-run" && executionMode !== "execute") throw new Error("EXECUTION_MODE must be disabled, dry-run, or execute");
  const signerBackend = env.TAC_SIGNER_BACKEND ?? "local";
  if (signerBackend !== "local" && signerBackend !== "google-kms") throw new Error("TAC_SIGNER_BACKEND must be local or google-kms");
  if (signerBackend === "google-kms" && !/\/cryptoKeyVersions\/\d+$/.test(env.TAC_KMS_KEY_VERSION ?? "")) throw new Error("TAC_KMS_KEY_VERSION must pin a numeric key version");
  const maxTransaction = parseJpyc(env.TAC_MAX_TRANSACTION_JPYC ?? "1000");
  const fixedExecutionLimit = parseJpyc("1000");
  if (maxTransaction > fixedExecutionLimit) throw new Error("TAC_MAX_TRANSACTION_JPYC cannot exceed the V0 fixed limit of 1000");
  const maxDailyDeposit = parseJpyc(env.TAC_MAX_DAILY_DEPOSIT_JPYC ?? "1000");
  const maxDailyWithdraw = parseJpyc(env.TAC_MAX_DAILY_WITHDRAW_JPYC ?? "1000");
  if (maxDailyDeposit > fixedExecutionLimit || maxDailyWithdraw > fixedExecutionLimit) throw new Error("Daily JPYC limits cannot exceed the V0 fixed limit of 1000");
  const explicitWallet = env.TAC_WALLET_ADDRESS ? getAddress(env.TAC_WALLET_ADDRESS) : undefined;
  const monitoredWallets = parseMonitoredWallets(env.TAC_MONITORED_WALLETS, explicitWallet);
  const operationalWallet = monitoredWallets.find((wallet) => wallet.role === "operational")?.address;
  if (explicitWallet && operationalWallet && explicitWallet !== operationalWallet) {
    throw new Error("TAC_WALLET_ADDRESS must equal the operational monitored wallet");
  }
  return {
    rpcUrl: env.TAC_RPC_URL ?? "https://ethereum-rpc.publicnode.com",
    chainId,
    autoDepositEnabled: env.TAC_AUTO_DEPOSIT_ENABLED === "true",
    maxPosition: parseJpyc(env.TAC_MAX_POSITION_JPYC ?? "30000"),
    maxTransaction,
    minGasWei: parseEther(env.TAC_MIN_GAS_ETH ?? "0.002"),
    keystorePath: path.resolve(cwd, env.TAC_KEYSTORE_PATH ?? "./secrets/tac-seed-wallet.json"),
    ledgerPath: path.resolve(cwd, env.TAC_LEDGER_PATH ?? "./data/tac-seed-ledger.jsonl"),
    statePath: path.resolve(cwd, env.TAC_STATE_PATH ?? "./state/tac-seed-state.json"),
    storeMode,
    gcpProjectId: env.GOOGLE_CLOUD_PROJECT,
    firestoreLedgerCollection: env.TAC_FIRESTORE_LEDGER_COLLECTION ?? "tac_seed_ledger",
    firestorePauseDocument: env.TAC_FIRESTORE_PAUSE_DOCUMENT ?? "tac_seed_state/pause",
    walletAddress: explicitWallet ?? operationalWallet,
    monitoredWallets,
    executionMode,
    signerBackend,
    kmsKeyVersion: env.TAC_KMS_KEY_VERSION,
    maxDailyDeposit,
    maxDailyWithdraw,
    maxGasLimit: BigInt(env.TAC_MAX_GAS_LIMIT ?? "500000"),
    maxGasPriceWei: parseUnits(env.TAC_MAX_GAS_PRICE_GWEI ?? "100", "gwei"),
    firestoreAuditCollection: env.TAC_FIRESTORE_AUDIT_COLLECTION ?? "tac_seed_execution_audit",
    executionAuditPath: path.resolve(cwd, env.TAC_EXECUTION_AUDIT_PATH ?? "./data/tac-seed-execution-audit.jsonl"),
  };
}
