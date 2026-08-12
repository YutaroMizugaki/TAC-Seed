import { Contract, JsonRpcProvider, formatEther, formatUnits, parseEther } from "ethers";
import type { LedgerEntry, LedgerStore } from "../v0/ledger.js";
import { BASE_CHAIN_ID, BASE_USDC_DECIMALS, type BaseTreasuryConfig } from "./config.js";
import { formatJpyMicros, parseJpyMicros, type JpyPriceProvider, type JpyPrices } from "./price-provider.js";

const ERC20_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
] as const;
const WEI = 10n ** 18n;
const USDC_SCALE = 10n ** BigInt(BASE_USDC_DECIMALS);

export type OnchainBalances = {
  blockNumber: number;
  wallet: string;
  usdcUnits: bigint;
  ethWei: bigint;
};

export type BaseBalanceStatus = {
  chain: "Base";
  chainId: number;
  timestamp: string;
  blockNumber: number;
  wallet: string;
  assets: {
    usdc: { address: string; balance: string };
    eth: { balance: string };
  };
};

export type BaseTreasurySnapshot = {
  phase: string;
  chain: string;
  chainId: number;
  timestamp: string;
  blockNumber: number;
  wallet: string;
  readOnly: true;
  totalValueJpy: string;
  assets: {
    usdc: { address: string; balance: string; valueJpy: string; allocationBps: string; targetBps: string };
    eth: { balance: string; valueJpy: string; allocationBps: string; targetBps: string; gasReserve: true };
  };
  costs: { recordedTransactions: number; totalGasEth: string; totalGasJpy: string; averageGasJpy: string; costRatioBps: string };
  pricing: { source: string; timestamp: string; ethJpy: string; usdcJpy: string };
  allocationStatus: string;
  risk: string;
  defi: { enabled: false; activationThresholdJpy: "100000"; candidates: ["Aave", "Morpho"] };
  btc: { enabled: false; activationThresholdJpy: "100000" };
};

function ratioBps(value: bigint, total: bigint): bigint {
  return total === 0n ? 0n : value * 10_000n / total;
}

export function buildBaseBalanceStatus(config: BaseTreasuryConfig, onchain: OnchainBalances): BaseBalanceStatus {
  return {
    chain: "Base",
    chainId: Number(BASE_CHAIN_ID),
    timestamp: new Date().toISOString(),
    blockNumber: onchain.blockNumber,
    wallet: config.walletAddress,
    assets: {
      usdc: { address: config.usdcAddress, balance: formatUnits(onchain.usdcUnits, BASE_USDC_DECIMALS) },
      eth: { balance: formatEther(onchain.ethWei) },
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
    totalGasJpy: formatJpyMicros(totalGasJpyMicros),
    averageGasJpy: formatJpyMicros(averageGasJpyMicros),
    costRatioBps: (totalValueJpyMicros === 0n ? 0n : totalGasJpyMicros * 10_000n / totalValueJpyMicros).toString(),
  };
  const costs = costsOverlay
    ? {
      ...costsOverlay,
      costRatioBps: (totalValueJpyMicros === 0n ? 0n : parseJpyMicros(costsOverlay.totalGasJpy) * 10_000n / totalValueJpyMicros).toString(),
    }
    : computedCosts;
  const marketAvailable = prices.source !== "unavailable";
  const deviation = usdcBps > config.targetUsdcBps ? usdcBps - config.targetUsdcBps : config.targetUsdcBps - usdcBps;
  const allocationStatus = !marketAvailable
    ? "UNKNOWN"
    : totalValueJpyMicros === 0n ? "EMPTY" : deviation <= config.allocationToleranceBps ? "IN_BAND" : "OUT_OF_BAND";
  const risk = onchain.ethWei < config.minGasWei
    ? "LOW_GAS"
    : !marketAvailable
      ? "PRICING_UNAVAILABLE"
      : allocationStatus === "OUT_OF_BAND" ? "ALLOCATION_OUT_OF_BAND" : allocationStatus;

  return {
    phase: "Phase 0",
    chain: "Base",
    chainId: Number(BASE_CHAIN_ID),
    timestamp: new Date().toISOString(),
    blockNumber: onchain.blockNumber,
    wallet: config.walletAddress,
    readOnly: true,
    totalValueJpy: formatJpyMicros(totalValueJpyMicros),
    assets: {
      usdc: { address: config.usdcAddress, balance: formatUnits(onchain.usdcUnits, BASE_USDC_DECIMALS), valueJpy: formatJpyMicros(usdcValueJpyMicros), allocationBps: usdcBps.toString(), targetBps: config.targetUsdcBps.toString() },
      eth: { balance: formatEther(onchain.ethWei), valueJpy: formatJpyMicros(ethValueJpyMicros), allocationBps: ethBps.toString(), targetBps: config.targetEthBps.toString(), gasReserve: true },
    },
    costs,
    pricing: { source: prices.source, timestamp: prices.timestamp, ethJpy: formatJpyMicros(prices.ethJpyMicros), usdcJpy: formatJpyMicros(prices.usdcJpyMicros) },
    allocationStatus,
    risk,
    defi: { enabled: false, activationThresholdJpy: "100000", candidates: ["Aave", "Morpho"] },
    btc: { enabled: false, activationThresholdJpy: "100000" },
  };
}

export function snapshotWithoutMarket(config: BaseTreasuryConfig, onchain: OnchainBalances): BaseTreasurySnapshot {
  return buildBaseTreasurySnapshot(config, onchain, {
    ethJpyMicros: 0n,
    usdcJpyMicros: 0n,
    source: "unavailable",
    timestamp: new Date().toISOString(),
  }, []);
}

export function mergeLiveBalancesWithCachedMarket(
  config: BaseTreasuryConfig,
  onchain: OnchainBalances,
  cached: BaseTreasurySnapshot,
): BaseTreasurySnapshot {
  return buildBaseTreasurySnapshot(
    config,
    onchain,
    {
      ethJpyMicros: parseJpyMicros(cached.pricing.ethJpy),
      usdcJpyMicros: parseJpyMicros(cached.pricing.usdcJpy),
      source: `${cached.pricing.source} · cached rates with live balances`,
      timestamp: cached.pricing.timestamp,
    },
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
    return { blockNumber, wallet: this.config.walletAddress, usdcUnits, ethWei };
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
