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
  const response = await fetch(`${environment("TAC_API_URL").replace(/\/$/, "")}${path}`, {
    headers: { authorization: `Bearer ${environment("TAC_READ_API_TOKEN")}` },
    next: { revalidate },
  });
  if (!response.ok) throw new Error(`TAC Seed API returned ${response.status}`);
  return response.json() as Promise<T>;
}
