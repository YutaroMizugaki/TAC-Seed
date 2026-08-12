import "server-only";

export type PortfolioStatus = {
  timestamp: string;
  blockNumber: number;
  wallet: string;
  accountingNavJpyc: string;
  withdrawableNavJpyc: string;
  liquidJpyc: string;
  vaultAssetsJpyc: string;
  vaultRatioBps: string;
  initialCapitalJpyc: string;
  netYieldJpyc: string;
  returnPercent: number | null;
  withdrawablePercent: number;
  gasEth: string;
  autoDepositEnabled: boolean;
  paused: boolean;
  risk: string;
  referenceApr?: { trailingNetAprPercent: number | null; forwardNetAprPercent: number | null } | null;
  wallets?: WalletStatus[];
};

export type BasePortfolioStatus = {
  phase: string;
  chain: string;
  chainId: number;
  timestamp: string;
  blockNumber: number;
  wallet: string;
  readOnly: boolean;
  totalValueJpy: string;
  assets: {
    usdc: { address: string; balance: string; valueJpy: string; allocationBps: string; targetBps: string };
    eth: { balance: string; valueJpy: string; allocationBps: string; targetBps: string; gasReserve: boolean };
  };
  costs: { recordedTransactions: number; totalGasEth: string; totalGasJpy: string; averageGasJpy: string; costRatioBps: string };
  pricing: { source: string; timestamp: string; ethJpy: string; usdcJpy: string };
  allocationStatus: string;
  risk: string;
  defi: { enabled: boolean; activationThresholdJpy: string; candidates: string[] };
  btc: { enabled: boolean; activationThresholdJpy: string };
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

export type DefiOpportunities = {
  enabled: boolean;
  activationThresholdJpy: number;
  opportunities: Array<{
    protocol: string; chain: string; asset: string; address: string;
    apyPercent: number | null; apySource: string; riskScore: number;
    riskLabel: string; riskMethod: string; available: boolean; note?: string;
  }>;
};

export type WalletStatus = {
  role: "operational" | "legacy" | "treasury";
  wallet: string;
  accountingNavJpyc: string;
  withdrawableNavJpyc: string;
  liquidJpyc: string;
  vaultAssetsJpyc: string;
  vaultSharesJpyc: string;
  gasEth: string;
  status: string;
};

export type Transaction = {
  timestamp: string;
  type: string;
  amountJpyc?: string;
  amountEth?: string;
  amountUsdc?: string;
  txHash?: string;
  blockNumber?: number;
  note?: string;
};

function environment(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not configured`);
  return value;
}

export async function api<T>(path: string, revalidate = 3600): Promise<T> {
  try {
    const response = await fetch(`${environment("TAC_API_URL").replace(/\/$/, "")}${path}`, {
      headers: { authorization: `Bearer ${environment("TAC_READ_API_TOKEN")}` },
      next: { revalidate },
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) throw new Error(`TAC Seed API returned ${response.status}`);
    return response.json() as Promise<T>;
  } catch (error) {
    console.warn("Primary TAC Seed API unavailable; using read-only Base fallback", error);
    const { directBaseFallback } = await import("./direct-base");
    return directBaseFallback<T>(path);
  }
}
