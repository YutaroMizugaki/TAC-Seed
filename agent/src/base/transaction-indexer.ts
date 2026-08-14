import { getAddress, formatEther } from "ethers";
import type { LedgerStore } from "../v0/ledger.js";
import { ledgerDedupeKey } from "../v0/ledger.js";
import type { BaseRpcPool } from "./rpc-provider.js";
import type { BaseTransaction, BaseTransactionSource } from "./transaction-source.js";

export type BaseIndexerCheckpoint = {
  chainId: 8453;
  wallet: string;
  blockNumber: number;
  blockHash: string;
  cursor?: string;
  updatedAt: string;
};

export interface BaseIndexerCheckpointStore {
  read(wallet: string): Promise<BaseIndexerCheckpoint | null>;
  write(checkpoint: BaseIndexerCheckpoint): Promise<void>;
}

export type BaseIndexerResult = {
  providerId: string;
  processed: number;
  recorded: number;
  duplicates: number;
  incomingSkipped: number;
  unverified: number;
  checkpointBlockNumber: number;
  lagBlocks: number;
  shadow: boolean;
};

function hexBigInt(value: unknown, name: string): bigint {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]+$/.test(value)) throw new Error(`Receipt ${name} is invalid`);
  return BigInt(value);
}

function verifyReceipt(transaction: BaseTransaction, receipt: Record<string, unknown>): {
  gasCostWei: bigint;
  status: "success" | "failed";
} {
  const receiptHash = typeof receipt.transactionHash === "string" ? receipt.transactionHash : "";
  const blockHash = typeof receipt.blockHash === "string" ? receipt.blockHash : "";
  if (receiptHash.toLowerCase() !== transaction.txHash.toLowerCase() || blockHash.toLowerCase() !== transaction.blockHash.toLowerCase()) {
    throw new Error("Receipt transaction or block hash mismatch");
  }
  if (Number(hexBigInt(receipt.blockNumber, "blockNumber")) !== transaction.blockNumber) throw new Error("Receipt block number mismatch");
  const gasUsed = hexBigInt(receipt.gasUsed, "gasUsed");
  const effectiveGasPrice = hexBigInt(receipt.effectiveGasPrice, "effectiveGasPrice");
  const statusValue = hexBigInt(receipt.status, "status");
  if (statusValue !== 0n && statusValue !== 1n) throw new Error("Receipt status is invalid");
  return { gasCostWei: gasUsed * effectiveGasPrice, status: statusValue === 1n ? "success" : "failed" };
}

function validateCheckpoint(value: BaseIndexerCheckpoint, wallet: string): BaseIndexerCheckpoint {
  if (value.chainId !== 8453 || getAddress(value.wallet) !== getAddress(wallet) || !Number.isSafeInteger(value.blockNumber) || value.blockNumber < 0 ||
    !/^0x[0-9a-fA-F]{64}$/.test(value.blockHash) || !Number.isFinite(Date.parse(value.updatedAt))) {
    throw new Error("INDEXER_CHECKPOINT_INVALID");
  }
  return value;
}

export class BaseTransactionIndexer {
  constructor(
    private readonly wallet: string,
    private readonly source: BaseTransactionSource,
    private readonly rpc: Pick<BaseRpcPool, "receipt">,
    private readonly ledger: LedgerStore,
    private readonly checkpoints: BaseIndexerCheckpointStore,
    private readonly reorgBlocks = 20,
    private readonly writeEnabled = false,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async run(): Promise<BaseIndexerResult> {
    const saved = await this.checkpoints.read(this.wallet);
    const checkpoint = saved ? validateCheckpoint(saved, this.wallet) : null;
    const fromBlock = Math.max(0, (checkpoint?.blockNumber ?? 0) - this.reorgBlocks);
    const page = await this.source.read({
      wallet: this.wallet,
      fromBlock,
      ...(checkpoint?.cursor && this.reorgBlocks === 0 && { cursor: checkpoint.cursor }),
    });
    let recorded = 0;
    let duplicates = 0;
    let incomingSkipped = 0;
    let unverified = 0;

    for (const transaction of page.transactions) {
      if (transaction.chainId !== 8453) throw new Error("CHAIN_OR_ASSET_MISMATCH: Indexer returned a non-Base transaction");
      if (transaction.direction === "incoming") {
        incomingSkipped += 1;
        continue;
      }
      const receipt = await this.rpc.receipt(transaction.txHash);
      if (!receipt) {
        unverified += 1;
        continue;
      }
      let verified: ReturnType<typeof verifyReceipt>;
      try {
        verified = verifyReceipt(transaction, receipt);
      } catch {
        unverified += 1;
        continue;
      }
      if (!this.writeEnabled) continue;
      const inserted = await this.ledger.upsert({
        type: "GAS",
        chainId: 8453,
        txHash: transaction.txHash,
        blockNumber: transaction.blockNumber,
        amountEth: formatEther(verified.gasCostWei),
        metadata: {
          chain: "Base",
          chainId: 8453,
          source: "indexer",
          indexerProvider: this.source.providerId,
          blockHash: transaction.blockHash,
          receiptStatus: verified.status,
          receiptVerified: true,
        },
        note: "Automatically verified Base outgoing transaction fee",
      }, ledgerDedupeKey(8453, transaction.txHash, "GAS"));
      if (inserted) recorded += 1;
      else duplicates += 1;
    }

    if (this.writeEnabled) {
      await this.checkpoints.write({
        chainId: 8453,
        wallet: getAddress(this.wallet),
        blockNumber: page.checkpointBlockNumber,
        blockHash: page.checkpointBlockHash,
        ...(page.nextCursor && { cursor: page.nextCursor }),
        updatedAt: this.now().toISOString(),
      });
    }
    return {
      providerId: this.source.providerId,
      processed: page.transactions.length,
      recorded,
      duplicates,
      incomingSkipped,
      unverified,
      checkpointBlockNumber: page.checkpointBlockNumber,
      lagBlocks: Math.max(0, page.headBlockNumber - page.checkpointBlockNumber),
      shadow: !this.writeEnabled,
    };
  }
}
