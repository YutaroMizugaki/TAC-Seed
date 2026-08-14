import assert from "node:assert/strict";
import test from "node:test";
import { getAddress, parseEther, parseUnits } from "ethers";
import { BASE_USDC_ADDRESS, type BaseTreasuryConfig } from "./config.js";
import { readBaseSnapshotDocument } from "./snapshot-schema.js";
import { buildBaseTreasurySnapshot } from "./treasury-service.js";

const wallet = getAddress("0x0000000000000000000000000000000000000001");
const config: BaseTreasuryConfig = {
  rpcUrl: "http://localhost",
  rpcUrls: ["http://localhost"],
  walletAddress: wallet,
  usdcAddress: BASE_USDC_ADDRESS,
  targetUsdcBps: 7_000n,
  targetEthBps: 3_000n,
  allocationToleranceBps: 500n,
  minGasWei: 1n,
  priceMaxAgeSeconds: 900,
};

function currentSnapshot() {
  const now = new Date().toISOString();
  return buildBaseTreasurySnapshot(config, {
    blockNumber: 10,
    wallet,
    usdcUnits: parseUnits("1", 6),
    ethWei: parseEther("1"),
  }, {
    ethJpyMicros: 500_000_000_000n,
    usdcJpyMicros: 150_000_000n,
    source: "test",
    observedAt: now,
    fetchedAt: now,
    ageSeconds: 0,
    stale: false,
  }, []);
}

test("accepts schema v1 and rejects unknown future versions", () => {
  const snapshot = currentSnapshot();
  assert.equal(readBaseSnapshotDocument(snapshot).snapshot.schemaVersion, 1);
  assert.throws(() => readBaseSnapshotDocument({ ...snapshot, schemaVersion: 2 }), /Unsupported/);
});

test("converts legacy v0 explicitly and preserves stale price observation time", () => {
  const snapshot = currentSnapshot();
  const legacy = {
    ...snapshot,
    schemaVersion: undefined,
    generatedAt: undefined,
    provenance: undefined,
    pricing: snapshot.pricing && { ...snapshot.pricing, timestamp: "2026-08-14T00:00:00.000Z", observedAt: undefined },
  };
  const result = readBaseSnapshotDocument(legacy, 900, new Date("2026-08-14T00:20:00.000Z"));
  assert.equal(result.legacy, true);
  assert.equal(result.snapshot.pricing?.observedAt, "2026-08-14T00:00:00.000Z");
  assert.equal(result.snapshot.risk, "PRICING_STALE");
  assert.equal(result.snapshot.totalValueJpy, null);
});
