import { getAddress } from "ethers";

export const BASE_CHAIN_ID = 8453n;
export const BASE_USDC_ADDRESS = getAddress("0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913");
export const BASE_USDC_DECIMALS = 6;

export type BaseTreasuryConfig = {
  rpcUrl: string;
  rpcUrls: string[];
  walletAddress: string;
  usdcAddress: string;
  targetUsdcBps: bigint;
  targetEthBps: bigint;
  allocationToleranceBps: bigint;
  minGasWei: bigint;
  priceMaxAgeSeconds: number;
  ethJpyPrice?: string;
  usdcJpyPrice?: string;
};

export function parseBaseRpcUrls(env: NodeJS.ProcessEnv): string[] {
  const configured = env.TAC_BASE_RPC_URLS;
  const values = configured == null
    ? [env.TAC_BASE_RPC_URL ?? "https://mainnet.base.org"]
    : configured.split(",").map((value) => value.trim());
  if (values.length === 0 || values.some((value) => value.length === 0)) {
    throw new Error("TAC_BASE_RPC_URLS must not contain empty entries");
  }
  for (const value of values) {
    const protocol = new URL(value).protocol;
    if (protocol !== "http:" && protocol !== "https:") throw new Error("Base RPC URLs must use HTTP(S)");
  }
  if (new Set(values).size !== values.length) throw new Error("TAC_BASE_RPC_URLS must not contain duplicates");
  return values;
}

function positiveInteger(value: string | undefined, fallback: string, name: string): number {
  const parsed = Number(value ?? fallback);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new Error(`${name} must be a positive integer`);
  return parsed;
}

function bps(value: string | undefined, fallback: string, name: string): bigint {
  const parsed = BigInt(value ?? fallback);
  if (parsed < 0n || parsed > 10_000n) throw new Error(`${name} must be between 0 and 10000`);
  return parsed;
}

export function loadBaseTreasuryConfig(env: NodeJS.ProcessEnv = process.env): BaseTreasuryConfig {
  const wallet = env.TAC_BASE_WALLET_ADDRESS ?? env.TAC_WALLET_ADDRESS;
  if (!wallet) throw new Error("TAC_BASE_WALLET_ADDRESS is required");
  const targetUsdcBps = bps(env.TAC_BASE_TARGET_USDC_BPS, "7000", "TAC_BASE_TARGET_USDC_BPS");
  const targetEthBps = bps(env.TAC_BASE_TARGET_ETH_BPS, "3000", "TAC_BASE_TARGET_ETH_BPS");
  if (targetUsdcBps + targetEthBps !== 10_000n) throw new Error("Base allocation targets must total 10000 bps");
  const configuredUsdc = getAddress(env.TAC_BASE_USDC_ADDRESS ?? BASE_USDC_ADDRESS);
  if (configuredUsdc !== BASE_USDC_ADDRESS) throw new Error(`TAC_BASE_USDC_ADDRESS must remain fixed at ${BASE_USDC_ADDRESS}`);
  const rpcUrls = parseBaseRpcUrls(env);
  return {
    rpcUrl: rpcUrls[0]!,
    rpcUrls,
    walletAddress: getAddress(wallet),
    usdcAddress: configuredUsdc,
    targetUsdcBps,
    targetEthBps,
    allocationToleranceBps: bps(env.TAC_BASE_ALLOCATION_TOLERANCE_BPS, "500", "TAC_BASE_ALLOCATION_TOLERANCE_BPS"),
    minGasWei: BigInt(env.TAC_BASE_MIN_GAS_WEI ?? "50000000000000"),
    priceMaxAgeSeconds: positiveInteger(env.TAC_PRICE_MAX_AGE_SECONDS, "900", "TAC_PRICE_MAX_AGE_SECONDS"),
    ethJpyPrice: env.TAC_ETH_JPY_PRICE,
    usdcJpyPrice: env.TAC_USDC_JPY_PRICE,
  };
}
