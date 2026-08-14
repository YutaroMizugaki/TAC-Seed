import assert from "node:assert/strict";
import test from "node:test";
import { HttpBaseTransactionSource, loadBaseIndexerSettings } from "./transaction-source.js";

test("keeps the Indexer disabled when its token is absent", () => {
  const settings = loadBaseIndexerSettings({ TAC_BASE_INDEXER_MODE: "write", TAC_BASE_INDEXER_URL: "https://indexer.example/tx" });
  assert.equal(settings.mode, "disabled");
  assert.equal(settings.source, undefined);
});

test("rejects credentials embedded in an Indexer URL", () => {
  assert.throws(() => new HttpBaseTransactionSource("https://user:secret@indexer.example/tx", "token"), /credential-free/);
});

test("normalizes a provider response and checks wallet direction", async () => {
  const wallet = "0x0000000000000000000000000000000000000001";
  const hash = `0x${"01".repeat(32)}`;
  const blockHash = `0x${"02".repeat(32)}`;
  const fetcher = async () => new Response(JSON.stringify({
    transactions: [{
      chainId: 8453,
      txHash: hash,
      blockNumber: 10,
      blockHash,
      from: wallet,
      to: "0x0000000000000000000000000000000000000002",
      direction: "outgoing",
      kind: "native",
    }],
    checkpointBlockNumber: 10,
    checkpointBlockHash: blockHash,
    headBlockNumber: 11,
  }), { status: 200, headers: { "content-type": "application/json" } });
  const source = new HttpBaseTransactionSource("https://indexer.example/tx", "token", fetcher as typeof fetch);
  const page = await source.read({ wallet, fromBlock: 0 });
  assert.equal(page.transactions[0]?.direction, "outgoing");
  assert.equal(page.headBlockNumber, 11);
});
