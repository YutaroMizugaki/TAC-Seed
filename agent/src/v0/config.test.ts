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
  assert.deepEqual(config.monitoredWallets, [{ role: "operational", address: "0x0000000000000000000000000000000000000001" }]);
});

test("separates an operational wallet from legacy monitoring", () => {
  const config = loadConfig({
    TAC_WALLET_ADDRESS: "0x0000000000000000000000000000000000000001",
    TAC_MONITORED_WALLETS: "operational=0x0000000000000000000000000000000000000001,legacy=0x0000000000000000000000000000000000000002",
  }, "/tmp");
  assert.deepEqual(config.monitoredWallets.map((wallet) => wallet.role), ["operational", "legacy"]);
  assert.throws(() => loadConfig({
    TAC_WALLET_ADDRESS: "0x0000000000000000000000000000000000000002",
    TAC_MONITORED_WALLETS: "operational=0x0000000000000000000000000000000000000001",
  }, "/tmp"), /must equal/);
});

test("pins KMS versions and fixed execution limits", () => {
  assert.throws(() => loadConfig({ TAC_SIGNER_BACKEND: "google-kms", TAC_KMS_KEY_VERSION: "projects/p/locations/l/keyRings/r/cryptoKeys/k/cryptoKeyVersions/latest" }, "/tmp"), /numeric/);
  assert.throws(() => loadConfig({ TAC_MAX_TRANSACTION_JPYC: "1001" }, "/tmp"), /fixed limit/);
  const config = loadConfig({ TAC_SIGNER_BACKEND: "google-kms", TAC_KMS_KEY_VERSION: "projects/p/locations/l/keyRings/r/cryptoKeys/k/cryptoKeyVersions/1", EXECUTION_MODE: "dry-run" }, "/tmp");
  assert.equal(config.executionMode, "dry-run");
});
