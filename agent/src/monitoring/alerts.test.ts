import assert from "node:assert/strict";
import test from "node:test";
import { AlertEngine, InMemoryAlertStateStore, snapshotAlertSignals, snapshotStaleSignal, type AlertDelivery, type AlertSignal } from "./alerts.js";
import type { BaseTreasurySnapshot } from "../base/treasury-service.js";
import type { BaseTreasuryConfig } from "../base/config.js";

const signal = (active: boolean): AlertSignal => ({
  event: "RPC_ALL_FAILED",
  wallet: "0x0000000000000000000000000000000000000001",
  severity: "critical",
  active,
  recoveryEnabled: true,
});

test("suppresses duplicate alerts and sends recovery exactly once", async () => {
  const sent: string[] = [];
  const delivery: AlertDelivery = { send: async (message) => { sent.push(message.transition); } };
  let now = new Date("2026-08-14T00:00:00.000Z");
  const engine = new AlertEngine(new InMemoryAlertStateStore(), {
    mode: "webhook", cooldownSeconds: 3_600, snapshotMaxAgeSeconds: 9_000,
  }, delivery, () => now);
  await engine.evaluate([signal(true)]);
  now = new Date("2026-08-14T00:01:00.000Z");
  await engine.evaluate([signal(true)]);
  await engine.evaluate([signal(false)]);
  await engine.evaluate([signal(false)]);
  assert.deepEqual(sent, ["firing", "recovery"]);
});

test("Webhook failure never rejects alert state processing", async () => {
  const delivery: AlertDelivery = { send: async () => { throw new Error("offline"); } };
  const engine = new AlertEngine(new InMemoryAlertStateStore(), {
    mode: "webhook", cooldownSeconds: 3_600, snapshotMaxAgeSeconds: 9_000,
  }, delivery);
  await assert.doesNotReject(() => engine.evaluate([signal(true)]));
});

test("balance change requires a previous value and both absolute and percentage thresholds", () => {
  const config = { minGasWei: 1n } as BaseTreasuryConfig;
  const alertConfig = {
    mode: "log" as const,
    cooldownSeconds: 3_600,
    snapshotMaxAgeSeconds: 9_000,
    balanceChangeAbsoluteJpy: 10,
    balanceChangePercent: 10,
  };
  const snapshot = (totalValueJpy: string): BaseTreasurySnapshot => ({
    generatedAt: new Date().toISOString(),
    wallet: signal(false).wallet,
    totalValueJpy,
    pricing: null,
    assets: { eth: { balance: "1.0" } },
  } as unknown as BaseTreasurySnapshot);
  assert.equal(snapshotAlertSignals(snapshot("120"), null, config, alertConfig)
    .some((item) => item.event === "BALANCE_CHANGE_HIGH"), false);
  const changed = snapshotAlertSignals(snapshot("120"), snapshot("100"), config, alertConfig)
    .find((item) => item.event === "BALANCE_CHANGE_HIGH");
  assert.equal(changed?.active, true);
  const belowAbsolute = snapshotAlertSignals(snapshot("105"), snapshot("100"), config, alertConfig)
    .find((item) => item.event === "BALANCE_CHANGE_HIGH");
  assert.equal(belowAbsolute?.active, false);
});

test("marks the last successful snapshot stale without changing its timestamp", () => {
  const snapshot = {
    generatedAt: "2026-08-14T00:00:00.000Z",
    wallet: signal(false).wallet,
  } as BaseTreasurySnapshot;
  const stale = snapshotStaleSignal(snapshot, {
    mode: "log",
    cooldownSeconds: 3_600,
    snapshotMaxAgeSeconds: 60,
  }, new Date("2026-08-14T00:02:00.000Z"));
  assert.equal(stale.active, true);
  assert.deepEqual(stale.details, { ageSeconds: 120 });
  assert.equal(snapshot.generatedAt, "2026-08-14T00:00:00.000Z");
});
