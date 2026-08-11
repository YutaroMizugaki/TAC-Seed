import assert from "node:assert/strict";
import test from "node:test";
import { parseJpyc } from "./amounts.js";
import { loadConfig } from "./config.js";
import type { Portfolio } from "./portfolio-provider.js";
import { checkDepositRisk, checkWithdrawRisk } from "./risk-checks.js";

const portfolio: Portfolio = {
  blockNumber: 1, wallet: "0x1", liquidJpyc: parseJpyc("20000"), vaultShares: 0n,
  vaultAssets: parseJpyc("15000"), maxWithdraw: parseJpyc("15000"), accountingNav: parseJpyc("15000"),
  withdrawableNav: parseJpyc("35000"), liquidNav: parseJpyc("20000"), vaultRatioBps: 5_000n, gasWei: 10n ** 18n,
};

test("deposit requires both env enable and resumed state", () => {
  const disabled = loadConfig({}, "/tmp");
  assert.throws(() => checkDepositRisk(disabled, portfolio, parseJpyc("1000"), false), /disabled/);
  const enabled = loadConfig({ TAC_AUTO_DEPOSIT_ENABLED: "true" }, "/tmp");
  assert.throws(() => checkDepositRisk(enabled, portfolio, parseJpyc("1000"), true), /paused/);
});

test("enforces transaction and total position caps", () => {
  const config = loadConfig({ TAC_AUTO_DEPOSIT_ENABLED: "true" }, "/tmp");
  assert.throws(() => checkDepositRisk(config, portfolio, parseJpyc("10001"), false), /transaction/);
  assert.doesNotThrow(() => checkDepositRisk(config, portfolio, parseJpyc("10000"), false));
  const overLimit = { ...portfolio, accountingNav: parseJpyc("30001") };
  assert.throws(() => checkDepositRisk(config, overLimit, parseJpyc("1000"), false), /NAV/);
});

test("withdraw remains independent from deposit pause but respects maxWithdraw", () => {
  const config = loadConfig({}, "/tmp");
  assert.doesNotThrow(() => checkWithdrawRisk(config, portfolio, parseJpyc("1000")));
  assert.throws(() => checkWithdrawRisk(config, portfolio, parseJpyc("10001")), /transaction/);
  const largerTx = loadConfig({ TAC_MAX_TRANSACTION_JPYC: "20000" }, "/tmp");
  assert.throws(() => checkWithdrawRisk(largerTx, portfolio, parseJpyc("16000")), /maxWithdraw/);
});
