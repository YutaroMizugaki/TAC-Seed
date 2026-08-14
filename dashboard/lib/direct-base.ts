import "server-only";

import { createHash } from "node:crypto";
import type { BaseBalanceStatus, BasePortfolioStatus } from "./api";
import { configuredWalletAddress } from "./wallet";

function rpcUrls(): string[] {
  const configured = process.env.TAC_BASE_RPC_URLS;
  const values = configured == null
    ? [process.env.TAC_BASE_RPC_URL ?? "https://mainnet.base.org"]
    : configured.split(",").map((value) => value.trim());
  if (values.length === 0 || values.some((value) => !value)) throw new Error("TAC_BASE_RPC_URLS contains an empty entry");
  for (const value of values) {
    const protocol = new URL(value).protocol;
    if (protocol !== "http:" && protocol !== "https:") throw new Error("Base RPC URLs must use HTTP(S)");
  }
  if (new Set(values).size !== values.length) throw new Error("TAC_BASE_RPC_URLS contains duplicates");
  return values;
}

const BASE_RPC_URLS = rpcUrls();
const WALLET = configuredWalletAddress();
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const WEI = 10n ** 18n;
const USDC_SCALE = 10n ** 6n;
const circuitOpenUntil = new Map<string, number>();

function providerId(url: string): string {
  return `rpc-${createHash("sha256").update(url).digest("hex").slice(0, 12)}`;
}

function decimal(value: bigint, scale: bigint, digits = 6): string {
  const whole = value / scale;
  const fraction = value % scale;
  return `${whole}.${fraction.toString().padStart(digits, "0")}`;
}

async function rpc<T>(url: string, method: string, params: unknown[]): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`Base RPC returned ${response.status}`);
  const body = await response.json() as { result?: T; error?: unknown };
  if (body.result == null || body.error) throw new Error("Base RPC omitted a result");
  return body.result;
}

function decodeAbiString(value: string): string {
  const data = value.replace(/^0x/, "");
  if (data.length < 128) throw new Error("USDC symbol response is invalid");
  const offset = Number(BigInt(`0x${data.slice(0, 64)}`));
  const lengthStart = offset * 2;
  const length = Number(BigInt(`0x${data.slice(lengthStart, lengthStart + 64)}`));
  const encoded = data.slice(lengthStart + 64, lengthStart + 64 + length * 2);
  return Buffer.from(encoded, "hex").toString("utf8");
}

async function balancesFrom(url: string): Promise<BaseBalanceStatus> {
  const chainId = BigInt(await rpc<string>(url, "eth_chainId", []));
  if (chainId !== 8453n) throw new Error("Direct fallback rejected a non-Base provider");
  const blockHex = await rpc<string>(url, "eth_blockNumber", []);
  const block = await rpc<{ hash?: string }>(url, "eth_getBlockByNumber", [blockHex, false]);
  if (!block.hash) throw new Error("Direct fallback block hash is unavailable");
  const walletArg = WALLET.toLowerCase().replace(/^0x/, "").padStart(64, "0");
  const [code, decimalsHex, symbolHex, ethHex, usdcHex] = await Promise.all([
    rpc<string>(url, "eth_getCode", [USDC, blockHex]),
    rpc<string>(url, "eth_call", [{ to: USDC, data: "0x313ce567" }, blockHex]),
    rpc<string>(url, "eth_call", [{ to: USDC, data: "0x95d89b41" }, blockHex]),
    rpc<string>(url, "eth_getBalance", [WALLET, blockHex]),
    rpc<string>(url, "eth_call", [{ to: USDC, data: `0x70a08231${walletArg}` }, blockHex]),
  ]);
  if (code === "0x" || BigInt(decimalsHex) !== 6n || decodeAbiString(symbolHex) !== "USDC") {
    throw new Error("Direct fallback canonical USDC verification failed");
  }
  const generatedAt = new Date().toISOString();
  const blockNumber = Number(BigInt(blockHex));
  return {
    schemaVersion: 1,
    generatedAt,
    degraded: true,
    chain: "Base",
    chainId: 8453,
    timestamp: generatedAt,
    blockNumber,
    wallet: WALLET,
    assets: {
      usdc: { address: USDC, balance: decimal(BigInt(usdcHex), USDC_SCALE) },
      eth: { balance: decimal(BigInt(ethHex), WEI, 18) },
    },
    provenance: { chainId: 8453, blockNumber, blockHash: block.hash, rpcProvider: providerId(url), cached: false },
  };
}

async function balances(): Promise<BaseBalanceStatus> {
  for (const url of BASE_RPC_URLS) {
    const id = providerId(url);
    if ((circuitOpenUntil.get(id) ?? 0) > Date.now()) continue;
    try {
      const result = await balancesFrom(url);
      circuitOpenUntil.delete(id);
      return result;
    } catch {
      circuitOpenUntil.set(id, Date.now() + 30_000);
    }
  }
  throw new Error("All verified Base RPC providers are unavailable");
}

async function portfolio(): Promise<BasePortfolioStatus> {
  const live = await balances();
  return {
    ...live,
    phase: "Phase 0",
    readOnly: true,
    totalValueJpy: null,
    assets: {
      usdc: { ...live.assets.usdc, valueJpy: null, allocationBps: null, targetBps: "7000" },
      eth: { ...live.assets.eth, valueJpy: null, allocationBps: null, targetBps: "3000", gasReserve: true },
    },
    costs: null,
    pricing: null,
    allocationStatus: "UNKNOWN",
    risk: "BACKEND_UNAVAILABLE",
    defi: null,
    btc: null,
  };
}

export async function directBaseFallback<T>(path: string): Promise<T> {
  if (path.startsWith("/api/v1/balances")) return await balances() as T;
  if (path.startsWith("/api/v1/portfolio")) return await portfolio() as T;
  throw new Error(`No safe direct fallback for ${path}`);
}
