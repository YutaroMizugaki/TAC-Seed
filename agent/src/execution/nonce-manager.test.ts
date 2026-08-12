import assert from "node:assert/strict";
import test from "node:test";
import { TransactionNonceManager } from "./nonce-manager.js";

test("reserves pending nonce and rejects mismatch", async () => {
  const provider = { getTransactionCount: async (_a: string, block: string) => block === "pending" ? 4 : 4 } as never;
  assert.equal(await new TransactionNonceManager(provider, "0x1").reserve(4), 4);
  await assert.rejects(() => new TransactionNonceManager(provider, "0x1").reserve(5), /mismatch/);
});

test("stops when a pending transaction is detected", async () => {
  const provider = { getTransactionCount: async (_a: string, block: string) => block === "pending" ? 5 : 4 } as never;
  await assert.rejects(() => new TransactionNonceManager(provider, "0x1").reserve(), /Stuck/);
});
