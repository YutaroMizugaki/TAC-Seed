import assert from "node:assert/strict";
import { mkdtemp, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { EncryptedKeystoreWallet } from "./wallet-adapter.js";

test("creates a private encrypted keystore, decrypts it, and refuses overwrite", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "tac-wallet-"));
  const keystorePath = path.join(dir, "secrets", "wallet.json");
  const adapter = new EncryptedKeystoreWallet(keystorePath);
  const address = await adapter.create("correct horse battery staple");
  assert.equal(await (await adapter.unlock("correct horse battery staple")).getAddress(), address);
  assert.equal((await stat(keystorePath)).mode & 0o777, 0o600);
  assert.equal((await stat(path.dirname(keystorePath))).mode & 0o777, 0o700);
  await assert.rejects(() => adapter.create("another password that is long"), /EEXIST/);
});
