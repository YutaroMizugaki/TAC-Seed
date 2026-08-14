import { createHash } from "node:crypto";
import { getAddress } from "ethers";

export type BaseTransactionDirection = "incoming" | "outgoing";
export type BaseTransactionKind = "native" | "usdc" | "contract-call";

export type BaseTransaction = {
  chainId: 8453;
  txHash: string;
  blockNumber: number;
  blockHash: string;
  from: string;
  to?: string;
  direction: BaseTransactionDirection;
  kind: BaseTransactionKind;
};

export type BaseTransactionPage = {
  transactions: BaseTransaction[];
  nextCursor?: string;
  checkpointBlockNumber: number;
  checkpointBlockHash: string;
  headBlockNumber: number;
};

export type BaseTransactionQuery = {
  wallet: string;
  fromBlock: number;
  cursor?: string;
};

export interface BaseTransactionSource {
  readonly providerId: string;
  read(query: BaseTransactionQuery): Promise<BaseTransactionPage>;
}

export type BaseIndexerMode = "disabled" | "shadow" | "write";

export type BaseIndexerSettings = {
  mode: BaseIndexerMode;
  source?: BaseTransactionSource;
  reorgBlocks: number;
  maxLagBlocks: number;
};

function nonNegativeInteger(value: string | undefined, fallback: number, name: string): number {
  const parsed = Number(value ?? fallback);
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error(`${name} must be a non-negative integer`);
  return parsed;
}

function validateTransaction(value: unknown, wallet: string): BaseTransaction {
  if (value == null || typeof value !== "object") throw new Error("Indexer transaction is invalid");
  const tx = value as Partial<BaseTransaction>;
  if (tx.chainId !== 8453 || typeof tx.txHash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(tx.txHash)) {
    throw new Error("Indexer transaction chain or hash is invalid");
  }
  if (!Number.isSafeInteger(tx.blockNumber) || typeof tx.blockHash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(tx.blockHash)) {
    throw new Error("Indexer transaction block is invalid");
  }
  if (!tx.from || !tx.direction || !tx.kind) throw new Error("Indexer transaction fields are incomplete");
  const from = getAddress(tx.from);
  const to = tx.to ? getAddress(tx.to) : undefined;
  const expectedDirection = from === getAddress(wallet) ? "outgoing" : "incoming";
  if (tx.direction !== expectedDirection) throw new Error("Indexer transaction direction is inconsistent with the monitored wallet");
  if (!(["native", "usdc", "contract-call"] as const).includes(tx.kind)) throw new Error("Indexer transaction kind is invalid");
  return { ...tx, from, ...(to && { to }) } as BaseTransaction;
}

export class HttpBaseTransactionSource implements BaseTransactionSource {
  readonly providerId: string;

  constructor(
    private readonly endpoint: string,
    private readonly token: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    const url = new URL(endpoint);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) throw new Error("Indexer URL must be credential-free HTTP(S)");
    this.providerId = `indexer-${createHash("sha256").update(url.origin).digest("hex").slice(0, 12)}`;
  }

  async read(query: BaseTransactionQuery): Promise<BaseTransactionPage> {
    const url = new URL(this.endpoint);
    url.searchParams.set("chainId", "8453");
    url.searchParams.set("wallet", getAddress(query.wallet));
    url.searchParams.set("fromBlock", String(query.fromBlock));
    if (query.cursor) url.searchParams.set("cursor", query.cursor);
    const response = await this.fetcher(url, {
      headers: { accept: "application/json", authorization: `Bearer ${this.token}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Indexer request failed with status ${response.status}`);
    const body = await response.json() as Partial<BaseTransactionPage>;
    if (!Array.isArray(body.transactions) || !Number.isSafeInteger(body.checkpointBlockNumber) ||
      typeof body.checkpointBlockHash !== "string" || !Number.isSafeInteger(body.headBlockNumber)) {
      throw new Error("Indexer response is invalid");
    }
    return {
      transactions: body.transactions.map((transaction) => validateTransaction(transaction, query.wallet)),
      ...(typeof body.nextCursor === "string" && { nextCursor: body.nextCursor }),
      checkpointBlockNumber: body.checkpointBlockNumber!,
      checkpointBlockHash: body.checkpointBlockHash,
      headBlockNumber: body.headBlockNumber!,
    };
  }
}

export function loadBaseIndexerSettings(env: NodeJS.ProcessEnv = process.env, fetcher: typeof fetch = fetch): BaseIndexerSettings {
  const requested = env.TAC_BASE_INDEXER_MODE ?? "disabled";
  if (!(["disabled", "shadow", "write"] as const).includes(requested as BaseIndexerMode)) {
    throw new Error("TAC_BASE_INDEXER_MODE must be disabled, shadow, or write");
  }
  const reorgBlocks = nonNegativeInteger(env.TAC_BASE_INDEXER_REORG_BLOCKS, 20, "TAC_BASE_INDEXER_REORG_BLOCKS");
  const maxLagBlocks = nonNegativeInteger(env.TAC_BASE_INDEXER_MAX_LAG_BLOCKS, 100, "TAC_BASE_INDEXER_MAX_LAG_BLOCKS");
  const endpoint = env.TAC_BASE_INDEXER_URL;
  const token = env.TAC_BASE_INDEXER_TOKEN;
  if (requested === "disabled" || !token) return { mode: "disabled", reorgBlocks, maxLagBlocks };
  if (!endpoint) throw new Error("TAC_BASE_INDEXER_URL is required when the Indexer is enabled");
  return { mode: requested as BaseIndexerMode, source: new HttpBaseTransactionSource(endpoint, token, fetcher), reorgBlocks, maxLagBlocks };
}
