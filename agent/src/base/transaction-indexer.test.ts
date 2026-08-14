import assert from "node:assert/strict";
import test from "node:test";
import { getAddress } from "ethers";
import type { LedgerEntry, LedgerStore } from "../v0/ledger.js";
import { ledgerDedupeKey } from "../v0/ledger.js";
import { BaseTransactionIndexer, type BaseIndexerCheckpoint, type BaseIndexerCheckpointStore } from "./transaction-indexer.js";
import type { BaseTransaction, BaseTransactionSource } from "./transaction-source.js";

const wallet = getAddress("0x0000000000000000000000000000000000000001");
const other = getAddress("0x0000000000000000000000000000000000000002");
const blockHash = `0x${"ab".repeat(32)}`;

class MemoryLedger implements LedgerStore {
  entries: LedgerEntry[] = [];
  async append(entry: Omit<LedgerEntry, "timestamp">): Promise<void> {
    this.entries.push({ timestamp: new Date().toISOString(), ...entry });
  }
  async upsert(entry: Omit<LedgerEntry, "timestamp">, key: string): Promise<boolean> {
    if (this.entries.some((item) => item.metadata?.dedupeKey === key)) return false;
    await this.append({ ...entry, metadata: { ...entry.metadata, dedupeKey: key } });
    return true;
  }
  async read(): Promise<LedgerEntry[]> { return this.entries; }
  async initialCapital(): Promise<bigint> { return 0n; }
}

class MemoryCheckpoints implements BaseIndexerCheckpointStore {
  value: BaseIndexerCheckpoint | null = null;
  writes = 0;
  async read(): Promise<BaseIndexerCheckpoint | null> { return this.value; }
  async write(value: BaseIndexerCheckpoint): Promise<void> { this.value = value; this.writes += 1; }
}

function transaction(index: number, direction: "incoming" | "outgoing"): BaseTransaction {
  return {
    chainId: 8453,
    txHash: `0x${index.toString(16).padStart(64, "0")}`,
    blockNumber: 100,
    blockHash,
    from: direction === "outgoing" ? wallet : other,
    to: direction === "outgoing" ? other : wallet,
    direction,
    kind: "native",
  };
}

function source(transactions: BaseTransaction[], queries: number[]): BaseTransactionSource {
  return {
    providerId: "fixture-indexer",
    async read(query) {
      queries.push(query.fromBlock);
      return { transactions, checkpointBlockNumber: 100, checkpointBlockHash: blockHash, headBlockNumber: 105, nextCursor: "next" };
    },
  };
}

function receipt(tx: BaseTransaction, status: "0x0" | "0x1" = "0x1") {
  return {
    transactionHash: tx.txHash,
    blockNumber: "0x64",
    blockHash,
    gasUsed: "0x5208",
    effectiveGasPrice: "0x3b9aca00",
    status,
  };
}

test("records successful and failed outgoing gas from receipts, skips incoming, and remains idempotent", async () => {
  const outgoingSuccess = transaction(1, "outgoing");
  const outgoingFailed = transaction(2, "outgoing");
  const incoming = transaction(3, "incoming");
  const queries: number[] = [];
  const ledger = new MemoryLedger();
  const checkpoints = new MemoryCheckpoints();
  const rpc = { receipt: async (hash: string) => receipt(hash === outgoingFailed.txHash ? outgoingFailed : outgoingSuccess, hash === outgoingFailed.txHash ? "0x0" : "0x1") };
  const indexer = new BaseTransactionIndexer(wallet, source([outgoingSuccess, outgoingFailed, incoming], queries), rpc, ledger, checkpoints, 20, true);

  const first = await indexer.run();
  const second = await indexer.run();
  assert.equal(first.recorded, 2);
  assert.equal(first.incomingSkipped, 1);
  assert.equal(second.duplicates, 2);
  assert.equal(ledger.entries.length, 2);
  assert.equal(ledger.entries[0]?.amountEth, "0.000021");
  assert.equal(ledger.entries[1]?.metadata?.receiptStatus, "failed");
  assert.deepEqual(queries, [0, 80]);
});

test("manual GAS record prevents an automatic duplicate", async () => {
  const outgoing = transaction(4, "outgoing");
  const ledger = new MemoryLedger();
  await ledger.upsert({ type: "GAS", chainId: 8453, txHash: outgoing.txHash, amountEth: "0.1", metadata: { source: "manual" } }, ledgerDedupeKey(8453, outgoing.txHash, "GAS"));
  const result = await new BaseTransactionIndexer(wallet, source([outgoing], []), { receipt: async () => receipt(outgoing) }, ledger, new MemoryCheckpoints(), 20, true).run();
  assert.equal(result.duplicates, 1);
  assert.equal(ledger.entries.length, 1);
  assert.equal(ledger.entries[0]?.metadata?.source, "manual");
});

test("does not advance checkpoint after a receipt failure", async () => {
  const checkpoints = new MemoryCheckpoints();
  const outgoing = transaction(5, "outgoing");
  const indexer = new BaseTransactionIndexer(wallet, source([outgoing], []), { receipt: async () => { throw new Error("rpc down"); } }, new MemoryLedger(), checkpoints, 20, true);
  await assert.rejects(() => indexer.run(), /rpc down/);
  assert.equal(checkpoints.writes, 0);
});

test("fails closed on a corrupt checkpoint", async () => {
  const checkpoints = new MemoryCheckpoints();
  checkpoints.value = { chainId: 8453, wallet, blockNumber: 100, blockHash: "broken", updatedAt: new Date().toISOString() };
  const indexer = new BaseTransactionIndexer(wallet, source([], []), { receipt: async () => null }, new MemoryLedger(), checkpoints, 20, true);
  await assert.rejects(() => indexer.run(), /CHECKPOINT_INVALID/);
});
