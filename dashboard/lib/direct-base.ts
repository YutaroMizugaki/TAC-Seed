import "server-only";

import type { BaseBalanceStatus, BasePortfolioStatus, DefiOpportunities, Transaction } from "./api";
import { configuredWalletAddress } from "./wallet";

const BASE_RPC_URL = process.env.TAC_BASE_RPC_URL ?? "https://mainnet.base.org";
const WALLET = configuredWalletAddress();
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const WEI = 10n ** 18n;
const USDC_SCALE = 10n ** 6n;
const PRICE_SCALE = 1_000_000n;

type SystemStatus = {
  mode: string; phase: string; chain: string; chainId: number; wallet: string;
  signerPresent: boolean; autoExecutionEnabled: boolean;
  assets: { usdc: string; eth: string };
  targets: { usdcBps: string; ethBps: string; toleranceBps: string };
  defi: { enabled: boolean; activationThresholdJpy: number };
  btc: { enabled: boolean; activationThresholdJpy: number };
};

function decimal(value: bigint, scale: bigint, digits = 6): string {
  const whole = value / scale;
  const fraction = value % scale;
  return `${whole}.${fraction.toString().padStart(digits, "0")}`;
}

function parsePrice(value: string): bigint {
  if (!/^\d+(\.\d+)?$/.test(value)) throw new Error("Invalid price response");
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * PRICE_SCALE + BigInt(fraction.slice(0, 6).padEnd(6, "0"));
}

function ratioBps(value: bigint, total: bigint): bigint {
  return total === 0n ? 0n : value * 10_000n / total;
}

async function rpc(method: string, params: unknown[]): Promise<string> {
  const response = await fetch(BASE_RPC_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`Base RPC returned ${response.status}`);
  const body = await response.json() as { result?: string; error?: unknown };
  if (!body.result || body.error) throw new Error("Base RPC omitted a result");
  return body.result;
}

async function coinbasePrice(asset: "ETH" | "USDC"): Promise<bigint> {
  const response = await fetch(`https://api.coinbase.com/v2/exchange-rates?currency=${asset}`, {
    headers: { accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`Coinbase returned ${response.status}`);
  const body = await response.json() as { data?: { rates?: { JPY?: string } } };
  const rate = body.data?.rates?.JPY;
  if (!rate) throw new Error("Coinbase omitted a JPY price");
  return parsePrice(rate);
}

async function balances(): Promise<BaseBalanceStatus> {
  const walletArg = WALLET.toLowerCase().replace(/^0x/, "").padStart(64, "0");
  const [blockHex, ethHex, usdcHex] = await Promise.all([
    rpc("eth_blockNumber", []),
    rpc("eth_getBalance", [WALLET, "latest"]),
    rpc("eth_call", [{ to: USDC, data: `0x70a08231${walletArg}` }, "latest"]),
  ]);
  return {
    chain: "Base",
    chainId: 8453,
    timestamp: new Date().toISOString(),
    blockNumber: Number(BigInt(blockHex)),
    wallet: WALLET,
    assets: {
      usdc: { address: USDC, balance: decimal(BigInt(usdcHex), USDC_SCALE) },
      eth: { balance: decimal(BigInt(ethHex), WEI, 18) },
    },
  };
}

async function portfolio(): Promise<BasePortfolioStatus> {
  const walletArg = WALLET.toLowerCase().replace(/^0x/, "").padStart(64, "0");
  const [blockHex, ethHex, usdcHex, ethJpy, usdcJpy] = await Promise.all([
    rpc("eth_blockNumber", []),
    rpc("eth_getBalance", [WALLET, "latest"]),
    rpc("eth_call", [{ to: USDC, data: `0x70a08231${walletArg}` }, "latest"]),
    coinbasePrice("ETH"),
    coinbasePrice("USDC"),
  ]);
  const ethWei = BigInt(ethHex);
  const usdcUnits = BigInt(usdcHex);
  const ethValue = ethWei * ethJpy / WEI;
  const usdcValue = usdcUnits * usdcJpy / USDC_SCALE;
  const total = ethValue + usdcValue;
  const ethBps = ratioBps(ethValue, total);
  const usdcBps = ratioBps(usdcValue, total);
  const deviation = usdcBps > 7000n ? usdcBps - 7000n : 7000n - usdcBps;
  const allocationStatus = total === 0n ? "EMPTY" : deviation <= 500n ? "IN_BAND" : "OUT_OF_BAND";
  const risk = ethWei < 50_000_000_000_000n ? "LOW_GAS" : allocationStatus === "OUT_OF_BAND" ? "ALLOCATION_OUT_OF_BAND" : allocationStatus;

  return {
    phase: "Phase 0", chain: "Base", chainId: 8453, timestamp: new Date().toISOString(),
    blockNumber: Number(BigInt(blockHex)), wallet: WALLET, readOnly: true,
    totalValueJpy: decimal(total, PRICE_SCALE),
    assets: {
      usdc: { address: USDC, balance: decimal(usdcUnits, USDC_SCALE), valueJpy: decimal(usdcValue, PRICE_SCALE), allocationBps: usdcBps.toString(), targetBps: "7000" },
      eth: { balance: decimal(ethWei, WEI, 18), valueJpy: decimal(ethValue, PRICE_SCALE), allocationBps: ethBps.toString(), targetBps: "3000", gasReserve: true },
    },
    costs: { recordedTransactions: 0, totalGasEth: "0.0", totalGasJpy: "0.000000", averageGasJpy: "0.000000", costRatioBps: "0" },
    pricing: { source: "Coinbase exchange rates · direct Base fallback", timestamp: new Date().toISOString(), ethJpy: decimal(ethJpy, PRICE_SCALE), usdcJpy: decimal(usdcJpy, PRICE_SCALE) },
    allocationStatus, risk,
    defi: { enabled: false, activationThresholdJpy: "100000", candidates: ["Aave", "Morpho"] },
    btc: { enabled: false, activationThresholdJpy: "100000" },
  };
}

const system: SystemStatus = {
  mode: "read-only", phase: "Phase 0", chain: "Base", chainId: 8453, wallet: WALLET,
  signerPresent: false, autoExecutionEnabled: false,
  assets: { usdc: USDC, eth: "native gas asset" },
  targets: { usdcBps: "7000", ethBps: "3000", toleranceBps: "500" },
  defi: { enabled: false, activationThresholdJpy: 100_000 },
  btc: { enabled: false, activationThresholdJpy: 100_000 },
};

const opportunities: DefiOpportunities = {
  enabled: false, activationThresholdJpy: 100_000,
  opportunities: ["Aave", "Morpho"].map((protocol) => ({
    protocol, chain: "Base", asset: "USDC", address: USDC, apyPercent: null,
    apySource: "unavailable in fallback mode", riskScore: 0, riskLabel: "NOT ASSESSED",
    riskMethod: "disabled below phase threshold", available: false,
    note: "読み取りAPI復旧まで参考表示のみ",
  })),
};

export async function directBaseFallback<T>(path: string): Promise<T> {
  if (path.startsWith("/api/v1/balances")) return await balances() as T;
  if (path.startsWith("/api/v1/portfolio")) return await portfolio() as T;
  if (path.startsWith("/api/v1/transactions")) return { transactions: [] as Transaction[] } as T;
  if (path.startsWith("/api/v1/system")) return system as T;
  if (path.startsWith("/api/v1/opportunities")) return opportunities as T;
  throw new Error(`No direct fallback for ${path}`);
}
