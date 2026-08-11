import assert from "node:assert/strict";
import test from "node:test";
import { PolicyEngine } from "./policy-engine.js";
import type { Portfolio } from "./portfolio-provider.js";

function portfolio(vaultRatioBps: bigint): Portfolio {
  return { blockNumber: 1, wallet: "0x1", liquidJpyc: 1n, vaultShares: 1n, vaultAssets: 1n,
    maxWithdraw: 1n, accountingNav: 2n, withdrawableNav: 2n, liquidNav: 1n, vaultRatioBps, gasWei: 1n };
}

test("reports the 90–98% allocation band", () => {
  const policy = new PolicyEngine();
  assert.equal(policy.allocation(portfolio(8_999n)).status, "BELOW_BAND");
  assert.equal(policy.allocation(portfolio(9_500n)).status, "IN_BAND");
  assert.equal(policy.allocation(portfolio(9_801n)).status, "ABOVE_BAND");
});
