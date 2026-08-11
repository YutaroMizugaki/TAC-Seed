import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig } from "./config.js";

test("rejects plaintext private keys", () => {
  assert.throws(() => loadConfig({ PRIVATE_KEY: "secret" }, "/tmp"), /unsupported/);
});

test("rejects a different chain or Vault", () => {
  assert.throws(() => loadConfig({ TAC_CHAIN_ID: "137" }, "/tmp"), /Mainnet/);
  assert.throws(() => loadConfig({ TAC_VAULT_ADDRESS: "0x0000000000000000000000000000000000000001" }, "/tmp"), /fixed/);
});

test("deposit automation is disabled by default", () => {
  assert.equal(loadConfig({}, "/tmp").autoDepositEnabled, false);
});

test("validates cloud store mode and wallet address", () => {
  assert.throws(() => loadConfig({ TAC_STORE_MODE: "unknown" }, "/tmp"), /file or firestore/);
  const config = loadConfig({ TAC_STORE_MODE: "firestore", TAC_WALLET_ADDRESS: "0x0000000000000000000000000000000000000001" }, "/tmp");
  assert.equal(config.storeMode, "firestore");
  assert.equal(config.walletAddress, "0x0000000000000000000000000000000000000001");
});
