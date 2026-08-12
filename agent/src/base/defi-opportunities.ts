import { Contract, type JsonRpcProvider } from "ethers";
import { BASE_USDC_ADDRESS } from "./config.js";

export const AAVE_BASE_DATA_PROVIDER = "0x0F43731EB8d45A581f4a36DD74F5f358bc90C73A";
export const MORPHO_STEAKHOUSE_PRIME_USDC = "0xBEEFE94c8aD530842bfE7d8B397938fFc1cb83b2";
const RAY = 1e27;
const SECONDS_PER_YEAR = 31_536_000;
const AAVE_ABI = [
  "function getReserveData(address asset) view returns (uint256 unbacked,uint256 accruedToTreasuryScaled,uint256 totalAToken,uint256 totalStableDebt,uint256 totalVariableDebt,uint256 liquidityRate,uint256 variableBorrowRate,uint256 stableBorrowRate,uint256 averageStableBorrowRate,uint256 liquidityIndex,uint256 variableBorrowIndex,uint40 lastUpdateTimestamp)",
] as const;

function rayAprToApy(rate: bigint): number {
  const apr = Number(rate) / RAY;
  return (Math.pow(1 + apr / SECONDS_PER_YEAR, SECONDS_PER_YEAR) - 1) * 100;
}

export type DefiOpportunity = {
  protocol: "Aave V3" | "Morpho";
  chain: "Base";
  asset: "USDC";
  address: string;
  apyPercent: number | null;
  apySource: string;
  riskScore: number;
  riskLabel: "LOWER" | "MEDIUM";
  riskMethod: "TAC Seed heuristic, not an external rating";
  available: boolean;
  note?: string;
};

async function morphoApy(fetcher: typeof fetch): Promise<{ apy: number | null; name?: string }> {
  const query = `query { vaultByAddress(address: "${MORPHO_STEAKHOUSE_PRIME_USDC}", chainId: 8453) { name state { avgNetApyExcludingRewards(lookback: THIRTY_DAYS) } } }`;
  const response = await fetcher("https://api.morpho.org/graphql", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`Morpho API returned ${response.status}`);
  const body = await response.json() as { data?: { vaultByAddress?: { name?: string; state?: { avgNetApyExcludingRewards?: number } } }; errors?: unknown[] };
  if (body.errors?.length) throw new Error("Morpho API query failed");
  const vault = body.data?.vaultByAddress;
  return { apy: typeof vault?.state?.avgNetApyExcludingRewards === "number" ? vault.state.avgNetApyExcludingRewards * 100 : null, name: vault?.name };
}

export class DefiOpportunityService {
  constructor(private readonly provider: JsonRpcProvider, private readonly fetcher: typeof fetch = fetch) {}

  async read(): Promise<{ enabled: false; activationThresholdJpy: number; opportunities: DefiOpportunity[] }> {
    const aave = new Contract(AAVE_BASE_DATA_PROVIDER, AAVE_ABI, this.provider);
    const [aaveResult, morphoResult] = await Promise.allSettled([
      aave.getReserveData(BASE_USDC_ADDRESS) as Promise<{ liquidityRate: bigint } & Array<unknown>>,
      morphoApy(this.fetcher),
    ]);
    const aaveApy = aaveResult.status === "fulfilled" ? rayAprToApy(aaveResult.value.liquidityRate) : null;
    const morpho = morphoResult.status === "fulfilled" ? morphoResult.value : { apy: null };
    return {
      enabled: false,
      activationThresholdJpy: 100_000,
      opportunities: [
        {
          protocol: "Aave V3", chain: "Base", asset: "USDC", address: AAVE_BASE_DATA_PROVIDER,
          apyPercent: aaveApy, apySource: "Aave on-chain liquidityRate", riskScore: 80, riskLabel: "LOWER",
          riskMethod: "TAC Seed heuristic, not an external rating", available: aaveApy != null,
          note: aaveApy == null ? "On-chain read unavailable" : "Protocol pool exposure; APY is variable",
        },
        {
          protocol: "Morpho", chain: "Base", asset: "USDC", address: MORPHO_STEAKHOUSE_PRIME_USDC,
          apyPercent: morpho.apy, apySource: "Morpho API 30-day net APY excluding rewards", riskScore: 65, riskLabel: "MEDIUM",
          riskMethod: "TAC Seed heuristic, not an external rating", available: morpho.apy != null,
          note: morpho.apy == null ? "API data unavailable; do not infer an APY" : "Adds curator, vault, oracle, and collateral-market risk",
        },
      ],
    };
  }
}
