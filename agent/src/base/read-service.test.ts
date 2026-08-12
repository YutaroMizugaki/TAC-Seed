import assert from "node:assert/strict";
import test from "node:test";
import { createBaseTreasuryReadService } from "./read-service.js";
import type { BaseTreasuryService } from "./treasury-service.js";
import type { Stores } from "../v0/store-factory.js";

const live = { timestamp: "live", risk: "IN_BAND", wallet: "0x1" };
const cached = { timestamp: "cached", risk: "IN_BAND", wallet: "0x1" };

function service(read: () => Promise<unknown>): BaseTreasuryService {
  return { read, assertChainAndAsset: async () => undefined, config: {} } as unknown as BaseTreasuryService;
}

function stores(snapshot: unknown | null): Stores {
  return {
    ledger: { read: async () => [] },
    pause: { read: async () => ({ paused: true, updatedAt: new Date(0).toISOString() }) },
    snapshots: snapshot === undefined ? undefined : { getBaseCurrent: async () => snapshot },
  } as unknown as Stores;
}

test("portfolio prefers a live chain read over a cached snapshot", async () => {
  const read = createBaseTreasuryReadService(service(async () => live), stores(cached));
  assert.deepEqual(await read.portfolio(), live);
});

test("portfolio falls back to a cached snapshot as STALE when the live read fails", async () => {
  const read = createBaseTreasuryReadService(service(async () => { throw new Error("rpc down"); }), stores(cached));
  assert.deepEqual(await read.portfolio(), { ...cached, risk: "STALE" });
});

test("portfolio does not hide a live-read failure when no cache exists", async () => {
  const read = createBaseTreasuryReadService(service(async () => { throw new Error("rpc down"); }), stores(null));
  await assert.rejects(() => read.portfolio(), /rpc down/);
});
