import { Contract, JsonRpcProvider, formatEther, formatUnits, parseEther } from "ethers";
import type { LedgerStore } from "../v0/ledger.js";
import { BASE_CHAIN_ID, BASE_USDC_DECIMALS, type BaseTreasuryConfig } from "./config.js";
import { formatJpyMicros, type JpyPriceProvider } from "./price-provider.js";

const ERC20_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
] as const;
const WEI = 10n ** 18n;
const USDC_SCALE = 10n ** BigInt(BASE_USDC_DECIMALS);

export type BaseTreasurySnapshot = Awaited<ReturnType<BaseTreasuryService["read"]>>;

function ratioBps(value: bigint, total: bigint): bigint {
  return total === 0n ? 0n : value * 10_000n / total;
}

export class BaseTreasuryService {
  constructor(
    readonly config: BaseTreasuryConfig,
    readonly provider: JsonRpcProvider,
    private readonly prices: JpyPriceProvider,
    private readonly ledger: LedgerStore,
  ) {}

  async assertChainAndAsset(): Promise<void> {
    const chainId = BigInt(await this.provider.send("eth_chainId", []));
    if (chainId !== BASE_CHAIN_ID) throw new Error(`Wrong chain: expected Base 8453, received ${chainId}`);
    const usdc = new Contract(this.config.usdcAddress, ERC20_ABI, this.provider);
    const [code, decimals, symbol] = await Promise.all([
      this.provider.getCode(this.config.usdcAddress), usdc.decimals(), usdc.symbol(),
    ]);
    if (code === "0x" || Number(decimals) !== BASE_USDC_DECIMALS || symbol !== "USDC") {
      throw new Error("Base canonical USDC verification failed");
    }
  }

  async read() {
    await this.assertChainAndAsset();
    const usdc = new Contract(this.config.usdcAddress, ERC20_ABI, this.provider);
    const [blockNumber, usdcUnits, ethWei, prices, ledger] = await Promise.all([
      this.provider.getBlockNumber(),
      usdc.balanceOf(this.config.walletAddress) as Promise<bigint>,
      this.provider.getBalance(this.config.walletAddress),
      this.prices.read(),
      this.ledger.read(500),
    ]);
    const usdcValueJpyMicros = usdcUnits * prices.usdcJpyMicros / USDC_SCALE;
    const ethValueJpyMicros = ethWei * prices.ethJpyMicros / WEI;
    const totalValueJpyMicros = usdcValueJpyMicros + ethValueJpyMicros;
    const usdcBps = ratioBps(usdcValueJpyMicros, totalValueJpyMicros);
    const ethBps = ratioBps(ethValueJpyMicros, totalValueJpyMicros);
    const gasEntries = ledger.filter((entry) => entry.type === "GAS" && entry.amountEth);
    const totalGasWei = gasEntries.reduce((sum, entry) => sum + parseEther(entry.amountEth ?? "0"), 0n);
    const totalGasJpyMicros = totalGasWei * prices.ethJpyMicros / WEI;
    const averageGasJpyMicros = gasEntries.length === 0 ? 0n : totalGasJpyMicros / BigInt(gasEntries.length);
    const costRatioBps = totalValueJpyMicros === 0n ? 0n : totalGasJpyMicros * 10_000n / totalValueJpyMicros;
    const deviation = usdcBps > this.config.targetUsdcBps
      ? usdcBps - this.config.targetUsdcBps
      : this.config.targetUsdcBps - usdcBps;
    const allocationStatus = totalValueJpyMicros === 0n ? "EMPTY" : deviation <= this.config.allocationToleranceBps ? "IN_BAND" : "OUT_OF_BAND";
    const risk = ethWei < this.config.minGasWei ? "LOW_GAS" : allocationStatus === "OUT_OF_BAND" ? "ALLOCATION_OUT_OF_BAND" : allocationStatus;

    return {
      phase: "Phase 0",
      chain: "Base",
      chainId: Number(BASE_CHAIN_ID),
      timestamp: new Date().toISOString(),
      blockNumber,
      wallet: this.config.walletAddress,
      readOnly: true,
      totalValueJpy: formatJpyMicros(totalValueJpyMicros),
      assets: {
        usdc: { address: this.config.usdcAddress, balance: formatUnits(usdcUnits, BASE_USDC_DECIMALS), valueJpy: formatJpyMicros(usdcValueJpyMicros), allocationBps: usdcBps.toString(), targetBps: this.config.targetUsdcBps.toString() },
        eth: { balance: formatEther(ethWei), valueJpy: formatJpyMicros(ethValueJpyMicros), allocationBps: ethBps.toString(), targetBps: this.config.targetEthBps.toString(), gasReserve: true },
      },
      costs: {
        recordedTransactions: gasEntries.length,
        totalGasEth: formatEther(totalGasWei),
        totalGasJpy: formatJpyMicros(totalGasJpyMicros),
        averageGasJpy: formatJpyMicros(averageGasJpyMicros),
        costRatioBps: costRatioBps.toString(),
      },
      pricing: { source: prices.source, timestamp: prices.timestamp, ethJpy: formatJpyMicros(prices.ethJpyMicros), usdcJpy: formatJpyMicros(prices.usdcJpyMicros) },
      allocationStatus,
      risk,
      defi: { enabled: false, activationThresholdJpy: "100000", candidates: ["Aave", "Morpho"] },
      btc: { enabled: false, activationThresholdJpy: "100000" },
    };
  }
}
