import assert from "node:assert/strict";
import test from "node:test";
import { BASE_USDC_ADDRESS, loadBaseTreasuryConfig } from "./config.js";

const wallet = "0x0000000000000000000000000000000000000001";

test("loads the fixed Base 70/30 policy", () => {
  const config = loadBaseTreasuryConfig({ TAC_BASE_WALLET_ADDRESS: wallet });
  assert.equal(config.usdcAddress, BASE_USDC_ADDRESS);
  assert.equal(config.targetUsdcBps, 7_000n);
  assert.equal(config.targetEthBps, 3_000n);
  assert.equal(config.priceMaxAgeSeconds, 900);
});

test("rejects an unknown USDC contract or invalid allocation", () => {
  assert.throws(() => loadBaseTreasuryConfig({ TAC_BASE_WALLET_ADDRESS: wallet, TAC_BASE_USDC_ADDRESS: wallet }), /must remain fixed/);
  assert.throws(() => loadBaseTreasuryConfig({ TAC_BASE_WALLET_ADDRESS: wallet, TAC_BASE_TARGET_USDC_BPS: "8000" }), /must total/);
  assert.throws(() => loadBaseTreasuryConfig({ TAC_BASE_WALLET_ADDRESS: wallet, TAC_PRICE_MAX_AGE_SECONDS: "0" }), /positive integer/);
});
