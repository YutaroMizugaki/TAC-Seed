import path from "node:path";
import { getAddress, parseEther } from "ethers";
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
};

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
  return {
    rpcUrl: env.TAC_RPC_URL ?? "https://ethereum-rpc.publicnode.com",
    chainId,
    autoDepositEnabled: env.TAC_AUTO_DEPOSIT_ENABLED === "true",
    maxPosition: parseJpyc(env.TAC_MAX_POSITION_JPYC ?? "30000"),
    maxTransaction: parseJpyc(env.TAC_MAX_TRANSACTION_JPYC ?? "10000"),
    minGasWei: parseEther(env.TAC_MIN_GAS_ETH ?? "0.002"),
    keystorePath: path.resolve(cwd, env.TAC_KEYSTORE_PATH ?? "./secrets/tac-seed-wallet.json"),
    ledgerPath: path.resolve(cwd, env.TAC_LEDGER_PATH ?? "./data/tac-seed-ledger.jsonl"),
    statePath: path.resolve(cwd, env.TAC_STATE_PATH ?? "./state/tac-seed-state.json"),
    storeMode,
    gcpProjectId: env.GOOGLE_CLOUD_PROJECT,
    firestoreLedgerCollection: env.TAC_FIRESTORE_LEDGER_COLLECTION ?? "tac_seed_ledger",
    firestorePauseDocument: env.TAC_FIRESTORE_PAUSE_DOCUMENT ?? "tac_seed_state/pause",
    walletAddress: env.TAC_WALLET_ADDRESS ? getAddress(env.TAC_WALLET_ADDRESS) : undefined,
  };
}
