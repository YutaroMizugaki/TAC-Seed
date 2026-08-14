import { Contract, JsonRpcProvider, formatEther, formatUnits, parseEther } from "ethers";
import type { LedgerEntry, LedgerStore } from "../v0/ledger.js";
import { BASE_CHAIN_ID, BASE_USDC_DECIMALS, type BaseTreasuryConfig } from "./config.js";
import { createPriceObservation, formatJpyMicros, parseJpyMicros, type JpyPriceProvider, type JpyPrices } from "./price-provider.js";

const ERC20_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
] as const;
const WEI = 10n ** 18n;
const USDC_SCALE = 10n ** BigInt(BASE_USDC_DECIMALS);
export const BASE_SNAPSHOT_SCHEMA_VERSION = 1 as const;

export type SnapshotProvenance = {
  chainId: 8453;
  blockNumber: number;
  blockHash?: string;
  rpcProvider: string;
  priceSource?: string;
  cached: boolean;
};

export type OnchainBalances = {
  blockNumber: number;
  blockHash?: string;
  rpcProvider?: string;
  wallet: string;
  usdcUnits: bigint;
  ethWei: bigint;
};

export type BaseBalanceStatus = {
  schemaVersion: 1;
  generatedAt: string;
  degraded: boolean;
  chain: "Base";
  chainId: number;
  timestamp: string;
  blockNumber: number;
  wallet: string;
  assets: {
    usdc: { address: string; balance: string };
    eth: { balance: string };
  };
  provenance: SnapshotProvenance;
};

export type BaseTreasurySnapshot = {
  schemaVersion: 1;
  generatedAt: string;
  degraded: boolean;
  phase: string;
  chain: string;
  chainId: number;
  timestamp: string;
  blockNumber: number;
  wallet: string;
  readOnly: true;
  totalValueJpy: string | null;
  assets: {
    usdc: { address: string; balance: string; valueJpy: string | null; allocationBps: string | null; targetBps: string };
    eth: { balance: string; valueJpy: string | null; allocationBps: string | null; targetBps: string; gasReserve: true };
  };
  costs: { recordedTransactions: number; totalGasEth: string; totalGasJpy: string | null; averageGasJpy: string | null; costRatioBps: string | null };
  pricing: { source: string; observedAt: string; fetchedAt: string; ageSeconds: number; stale: boolean; ethJpy: string; usdcJpy: string } | null;
  allocationStatus: string;
  risk: string;
  defi: { enabled: false; activationThresholdJpy: "100000"; candidates: ["Aave", "Morpho"] };
  btc: { enabled: false; activationThresholdJpy: "100000" };
  provenance: SnapshotProvenance;
};

function ratioBps(value: bigint, total: bigint): bigint {
  return total === 0n ? 0n : value * 10_000n / total;
}

export function buildBaseBalanceStatus(config: BaseTreasuryConfig, onchain: OnchainBalances): BaseBalanceStatus {
  const generatedAt = new Date().toISOString();
  return {
    schemaVersion: BASE_SNAPSHOT_SCHEMA_VERSION,
    generatedAt,
    degraded: false,
    chain: "Base",
    chainId: Number(BASE_CHAIN_ID),
    timestamp: generatedAt,
    blockNumber: onchain.blockNumber,
    wallet: config.walletAddress,
    assets: {
      usdc: { address: config.usdcAddress, balance: formatUnits(onchain.usdcUnits, BASE_USDC_DECIMALS) },
      eth: { balance: formatEther(onchain.ethWei) },
    },
    provenance: {
      chainId: 8453,
      blockNumber: onchain.blockNumber,
      ...(onchain.blockHash && { blockHash: onchain.blockHash }),
      rpcProvider: onchain.rpcProvider ?? "configured-primary",
      cached: false,
    },
  };
}

export function buildBaseTreasurySnapshot(
  config: BaseTreasuryConfig,
  onchain: OnchainBalances,
  prices: JpyPrices,
  ledger: LedgerEntry[],
  costsOverlay?: BaseTreasurySnapshot["costs"],
): BaseTreasurySnapshot {
  const generatedAt = new Date().toISOString();
  const marketAvailable = prices.source !== "unavailable" && !prices.stale;
  const usdcValueJpyMicros = onchain.usdcUnits * prices.usdcJpyMicros / USDC_SCALE;
  const ethValueJpyMicros = onchain.ethWei * prices.ethJpyMicros / WEI;
  const totalValueJpyMicros = usdcValueJpyMicros + ethValueJpyMicros;
  const usdcBps = ratioBps(usdcValueJpyMicros, totalValueJpyMicros);
  const ethBps = ratioBps(ethValueJpyMicros, totalValueJpyMicros);
  const gasEntries = ledger.filter((entry) => entry.type === "GAS" && entry.amountEth);
  const totalGasWei = gasEntries.reduce((sum, entry) => sum + parseEther(entry.amountEth ?? "0"), 0n);
  const totalGasJpyMicros = totalGasWei * prices.ethJpyMicros / WEI;
  const averageGasJpyMicros = gasEntries.length === 0 ? 0n : totalGasJpyMicros / BigInt(gasEntries.length);
  const computedCosts = {
    recordedTransactions: gasEntries.length,
    totalGasEth: formatEther(totalGasWei),
    totalGasJpy: marketAvailable ? formatJpyMicros(totalGasJpyMicros) : null,
    averageGasJpy: marketAvailable ? formatJpyMicros(averageGasJpyMicros) : null,
    costRatioBps: marketAvailable
      ? (totalValueJpyMicros === 0n ? 0n : totalGasJpyMicros * 10_000n / totalValueJpyMicros).toString()
      : null,
  };
  const costs = costsOverlay
    ? {
      ...costsOverlay,
      totalGasJpy: marketAvailable ? costsOverlay.totalGasJpy : null,
      averageGasJpy: marketAvailable ? costsOverlay.averageGasJpy : null,
      costRatioBps: marketAvailable && costsOverlay.totalGasJpy != null
        ? (totalValueJpyMicros === 0n ? 0n : parseJpyMicros(costsOverlay.totalGasJpy) * 10_000n / totalValueJpyMicros).toString()
        : null,
    }
    : computedCosts;
  const deviation = usdcBps > config.targetUsdcBps ? usdcBps - config.targetUsdcBps : config.targetUsdcBps - usdcBps;
  const allocationStatus = !marketAvailable
    ? "UNKNOWN"
    : totalValueJpyMicros === 0n ? "EMPTY" : deviation <= config.allocationToleranceBps ? "IN_BAND" : "OUT_OF_BAND";
  const risk = !marketAvailable
    ? prices.source === "unavailable" ? "PRICING_UNAVAILABLE" : "PRICING_STALE"
    : onchain.ethWei < config.minGasWei
      ? "LOW_GAS"
      : allocationStatus === "OUT_OF_BAND" ? "ALLOCATION_OUT_OF_BAND" : allocationStatus;

  return {
    schemaVersion: BASE_SNAPSHOT_SCHEMA_VERSION,
    generatedAt,
    degraded: !marketAvailable,
    phase: "Phase 0",
    chain: "Base",
    chainId: Number(BASE_CHAIN_ID),
    timestamp: generatedAt,
    blockNumber: onchain.blockNumber,
    wallet: config.walletAddress,
    readOnly: true,
    totalValueJpy: marketAvailable ? formatJpyMicros(totalValueJpyMicros) : null,
    assets: {
      usdc: { address: config.usdcAddress, balance: formatUnits(onchain.usdcUnits, BASE_USDC_DECIMALS), valueJpy: marketAvailable ? formatJpyMicros(usdcValueJpyMicros) : null, allocationBps: marketAvailable ? usdcBps.toString() : null, targetBps: config.targetUsdcBps.toString() },
      eth: { balance: formatEther(onchain.ethWei), valueJpy: marketAvailable ? formatJpyMicros(ethValueJpyMicros) : null, allocationBps: marketAvailable ? ethBps.toString() : null, targetBps: config.targetEthBps.toString(), gasReserve: true },
    },
    costs,
    pricing: prices.source === "unavailable" ? null : {
      source: prices.source,
      observedAt: prices.observedAt,
      fetchedAt: prices.fetchedAt,
      ageSeconds: prices.ageSeconds,
      stale: prices.stale,
      ethJpy: formatJpyMicros(prices.ethJpyMicros),
      usdcJpy: formatJpyMicros(prices.usdcJpyMicros),
    },
    allocationStatus,
    risk,
    defi: { enabled: false, activationThresholdJpy: "100000", candidates: ["Aave", "Morpho"] },
    btc: { enabled: false, activationThresholdJpy: "100000" },
    provenance: {
      chainId: 8453,
      blockNumber: onchain.blockNumber,
      ...(onchain.blockHash && { blockHash: onchain.blockHash }),
      rpcProvider: onchain.rpcProvider ?? "configured-primary",
      ...(prices.source !== "unavailable" && { priceSource: prices.source }),
      cached: Boolean(costsOverlay) || prices.source.includes("cached"),
    },
  };
}

export function snapshotWithoutMarket(config: BaseTreasuryConfig, onchain: OnchainBalances): BaseTreasurySnapshot {
  const now = new Date().toISOString();
  return buildBaseTreasurySnapshot(config, onchain, {
    ethJpyMicros: 0n,
    usdcJpyMicros: 0n,
    source: "unavailable",
    observedAt: now,
    fetchedAt: now,
    ageSeconds: 0,
    stale: true,
  }, []);
}

export function mergeLiveBalancesWithCachedMarket(
  config: BaseTreasuryConfig,
  onchain: OnchainBalances,
  cached: BaseTreasurySnapshot,
): BaseTreasurySnapshot {
  if (!cached.pricing) return snapshotWithoutMarket(config, onchain);
  const now = new Date();
  const cachedPrices = createPriceObservation({
    ethJpyMicros: parseJpyMicros(cached.pricing.ethJpy),
    usdcJpyMicros: parseJpyMicros(cached.pricing.usdcJpy),
    source: `${cached.pricing.source} · cached rates with live balances`,
    observedAt: cached.pricing.observedAt,
    fetchedAt: cached.pricing.fetchedAt,
  }, config.priceMaxAgeSeconds, now);
  return buildBaseTreasurySnapshot(
    config,
    onchain,
    cachedPrices,
    [],
    cached.costs,
  );
}

export class BaseTreasuryService {
  constructor(
    readonly config: BaseTreasuryConfig,
    readonly provider: JsonRpcProvider,
    private readonly prices: JpyPriceProvider,
    private readonly ledger: LedgerStore,
  ) {}

  async assertChain(): Promise<void> {
    const chainId = BigInt(await this.provider.send("eth_chainId", []));
    if (chainId !== BASE_CHAIN_ID) throw new Error(`Wrong chain: expected Base 8453, received ${chainId}`);
  }

  async assertChainAndAsset(): Promise<void> {
    await this.assertChain();
    const usdc = new Contract(this.config.usdcAddress, ERC20_ABI, this.provider);
    const [code, decimals, symbol] = await Promise.all([
      this.provider.getCode(this.config.usdcAddress), usdc.decimals(), usdc.symbol(),
    ]);
    if (code === "0x" || Number(decimals) !== BASE_USDC_DECIMALS || symbol !== "USDC") {
      throw new Error("Base canonical USDC verification failed");
    }
  }

  async readOnchain(): Promise<OnchainBalances> {
    await this.assertChain();
    const usdc = new Contract(this.config.usdcAddress, ERC20_ABI, this.provider);
    const [blockNumber, usdcUnits, ethWei] = await Promise.all([
      this.provider.getBlockNumber(),
      usdc.balanceOf(this.config.walletAddress) as Promise<bigint>,
      this.provider.getBalance(this.config.walletAddress),
    ]);
    const block = await this.provider.getBlock(blockNumber);
    return {
      blockNumber,
      ...(block?.hash && { blockHash: block.hash }),
      rpcProvider: "configured-primary",
      wallet: this.config.walletAddress,
      usdcUnits,
      ethWei,
    };
  }

  async readWithMarket(onchain: OnchainBalances): Promise<BaseTreasurySnapshot> {
    const [prices, ledger] = await Promise.all([
      this.prices.read(),
      this.ledger.read(500),
    ]);
    return buildBaseTreasurySnapshot(this.config, onchain, prices, ledger);
  }

  async readBalances(): Promise<BaseBalanceStatus> {
    return buildBaseBalanceStatus(this.config, await this.readOnchain());
  }

  async read(): Promise<BaseTreasurySnapshot> {
    await this.assertChainAndAsset();
    return this.readWithMarket(await this.readOnchain());
  }
}
