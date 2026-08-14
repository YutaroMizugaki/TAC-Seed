import assert from "node:assert/strict";
import test from "node:test";
import { CoinbaseJpyPriceProvider, createPriceObservation, parseJpyMicros } from "./price-provider.js";

test("parses JPY prices without floating point loss", () => {
  assert.equal(parseJpyMicros("152.345678"), 152_345_678n);
  assert.equal(parseJpyMicros("301051.290977020579198957"), 301_051_290_977n);
  assert.throws(() => parseJpyMicros("1.2.3"), /Invalid/);
});

test("uses configured prices without network access", async () => {
  const prices = await new CoinbaseJpyPriceProvider("500000", "150").read();
  assert.equal(prices.ethJpyMicros, 500_000_000_000n);
  assert.equal(prices.usdcJpyMicros, 150_000_000n);
  assert.equal(prices.source, "configured");
  assert.equal(prices.stale, false);
  assert.equal(prices.observedAt, prices.fetchedAt);
});

test("rejects future observations and marks expired prices stale without rewriting observedAt", () => {
  const now = new Date("2026-08-14T00:20:00.000Z");
  const stale = createPriceObservation({
    ethJpyMicros: 1n,
    usdcJpyMicros: 1n,
    source: "cache",
    observedAt: "2026-08-14T00:00:00.000Z",
    fetchedAt: "2026-08-14T00:00:01.000Z",
  }, 900, now);
  assert.equal(stale.stale, true);
  assert.equal(stale.ageSeconds, 1_200);
  assert.equal(stale.observedAt, "2026-08-14T00:00:00.000Z");
  assert.throws(() => createPriceObservation({
    ethJpyMicros: 1n,
    usdcJpyMicros: 1n,
    source: "future",
    observedAt: "2026-08-14T00:20:01.000Z",
  }, 900, now), /future/);
});
