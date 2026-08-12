import assert from "node:assert/strict";
import test from "node:test";
import { parseJpyc } from "../v0/amounts.js";
import { loadConfig } from "../v0/config.js";
import type { TacSeedCore } from "../v0/core.js";
import { readDashboardStatus } from "./status-service.js";

function fakeCore(paused = false): TacSeedCore {
  return {
    config: loadConfig({ TAC_AUTO_DEPOSIT_ENABLED: "false" }, "/tmp"),
    assertChain: async () => undefined,
    portfolioProvider: { read: async () => ({
      blockNumber: 10, wallet: "0x0000000000000000000000000000000000000001",
      liquidJpyc: parseJpyc("500"), vaultShares: parseJpyc("9500"), vaultAssets: parseJpyc("9500"),
      maxWithdraw: parseJpyc("9400"), accountingNav: parseJpyc("10000"), withdrawableNav: parseJpyc("9900"),
      liquidNav: parseJpyc("500"), vaultRatioBps: 9_500n, gasWei: 10n ** 18n,
    }) },
    ledger: { initialCapital: async () => parseJpyc("9000") },
    pauseStore: { read: async () => ({ paused, updatedAt: new Date(0).toISOString() }) },
  } as unknown as TacSeedCore;
}

test("creates a read-only dashboard snapshot from the existing core boundaries", async () => {
  const status = await readDashboardStatus(fakeCore(), "0x0000000000000000000000000000000000000001");
  assert.equal(status.risk, "NORMAL");
  assert.equal(status.netYieldJpyc, parseJpyc("1000").toString());
  assert.equal(status.returnPercent, 11.1111);
  assert.equal(status.withdrawablePercent, 99);
  assert.equal(status.autoDepositEnabled, false);
});

test("pause state dominates the cloud risk status", async () => {
  assert.equal((await readDashboardStatus(fakeCore(true), "0x0000000000000000000000000000000000000001")).risk, "PAUSED");
});

test("aggregates operational and legacy wallets while marking legacy monitor-only", async () => {
  const status = await readDashboardStatus(fakeCore(), [
    { role: "operational", address: "0x0000000000000000000000000000000000000001" },
    { role: "legacy", address: "0x0000000000000000000000000000000000000002" },
  ]);
  assert.equal(status.accountingNavJpyc, parseJpyc("20000").toString());
  assert.equal(status.wallets?.length, 2);
  assert.equal(status.wallets?.[1]?.status, "MONITOR_ONLY");
  assert.equal(status.wallet, "0x0000000000000000000000000000000000000001");
});
