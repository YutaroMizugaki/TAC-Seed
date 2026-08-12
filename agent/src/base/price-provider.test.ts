import assert from "node:assert/strict";
import test from "node:test";
import { CoinbaseJpyPriceProvider, parseJpyMicros } from "./price-provider.js";

test("parses JPY prices without floating point loss", () => {
  assert.equal(parseJpyMicros("152.345678"), 152_345_678n);
  assert.throws(() => parseJpyMicros("1.1234567"), /Invalid/);
});

test("uses configured prices without network access", async () => {
  const prices = await new CoinbaseJpyPriceProvider("500000", "150").read();
  assert.equal(prices.ethJpyMicros, 500_000_000_000n);
  assert.equal(prices.usdcJpyMicros, 150_000_000n);
  assert.equal(prices.source, "configured");
});
