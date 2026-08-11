import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Ledger } from "./ledger.js";

test("sums only initial-capital events", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "tac-ledger-"));
  const ledger = new Ledger(path.join(dir, "nested", "ledger.jsonl"));
  await ledger.append({ type: "DEPOSIT_TO_FUND", amountJpyc: "100" });
  await ledger.append({ type: "VAULT_DEPOSIT", amountJpyc: "100" });
  await ledger.append({ type: "DEPOSIT_TO_FUND", amountJpyc: "50" });
  assert.equal(await ledger.initialCapital(), 150n);
});
