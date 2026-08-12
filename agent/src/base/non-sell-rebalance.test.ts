import assert from "node:assert/strict";
import test from "node:test";
import { calculateNonSellRebalance } from "./non-sell-rebalance.js";

const jpy = (value: number) => BigInt(value) * 1_000_000n;

test("splits a first deposit to the 70/30 target", () => {
  const plan = calculateNonSellRebalance(0n, 0n, 5_000n);
  assert.equal(plan.recommended.usdcJpy, "3500.000000");
  assert.equal(plan.recommended.ethJpy, "1500.000000");
  assert.equal(plan.projected.usdcAllocationBps, "7000");
});

test("uses only USDC when ETH is overweight", () => {
  const plan = calculateNonSellRebalance(jpy(5_000), jpy(5_000), 2_000n);
  assert.equal(plan.recommended.usdcJpy, "2000.000000");
  assert.equal(plan.recommended.ethJpy, "0.000000");
  assert.equal(plan.noSell, true);
});

test("uses only ETH when USDC is overweight", () => {
  const plan = calculateNonSellRebalance(jpy(9_000), jpy(1_000), 2_000n);
  assert.equal(plan.recommended.usdcJpy, "0.000000");
  assert.equal(plan.recommended.ethJpy, "2000.000000");
});

test("rejects a zero deposit", () => {
  assert.throws(() => calculateNonSellRebalance(0n, 0n, 0n), /greater than zero/);
});
