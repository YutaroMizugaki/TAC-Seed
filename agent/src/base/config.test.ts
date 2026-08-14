import assert from "node:assert/strict";
import test from "node:test";
import { BASE_USDC_ADDRESS, loadBaseTreasuryConfig, parseBaseRpcUrls } from "./config.js";

const wallet = "0x0000000000000000000000000000000000000001";

test("loads the fixed Base 70/30 policy", () => {
  const config = loadBaseTreasuryConfig({ TAC_BASE_WALLET_ADDRESS: wallet });
  assert.equal(config.usdcAddress, BASE_USDC_ADDRESS);
  assert.equal(config.targetUsdcBps, 7_000n);
  assert.equal(config.targetEthBps, 3_000n);
  assert.equal(config.priceMaxAgeSeconds, 900);
  assert.deepEqual(config.rpcUrls, ["https://mainnet.base.org"]);
});

test("loads ordered RPC URLs with single URL backward compatibility", () => {
  assert.deepEqual(parseBaseRpcUrls({ TAC_BASE_RPC_URLS: "https://primary.example, https://secondary.example" }), [
    "https://primary.example",
    "https://secondary.example",
  ]);
  assert.deepEqual(parseBaseRpcUrls({ TAC_BASE_RPC_URL: "https://legacy.example" }), ["https://legacy.example"]);
  assert.throws(() => parseBaseRpcUrls({ TAC_BASE_RPC_URLS: "https://one.example," }), /empty/);
  assert.throws(() => parseBaseRpcUrls({ TAC_BASE_RPC_URLS: "ws://one.example" }), /HTTP/);
  assert.throws(() => parseBaseRpcUrls({ TAC_BASE_RPC_URLS: "https://one.example,https://one.example" }), /duplicates/);
});

test("rejects an unknown USDC contract or invalid allocation", () => {
  assert.throws(() => loadBaseTreasuryConfig({ TAC_BASE_WALLET_ADDRESS: wallet, TAC_BASE_USDC_ADDRESS: wallet }), /must remain fixed/);
  assert.throws(() => loadBaseTreasuryConfig({ TAC_BASE_WALLET_ADDRESS: wallet, TAC_BASE_TARGET_USDC_BPS: "8000" }), /must total/);
  assert.throws(() => loadBaseTreasuryConfig({ TAC_BASE_WALLET_ADDRESS: wallet, TAC_PRICE_MAX_AGE_SECONDS: "0" }), /positive integer/);
});
