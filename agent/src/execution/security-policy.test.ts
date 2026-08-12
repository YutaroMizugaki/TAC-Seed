import assert from "node:assert/strict";
import test from "node:test";
import { Interface, MaxUint256, parseUnits } from "ethers";
import { ERC20_ABI, VAULT_ABI } from "../v0/contracts.js";
import { JPYC_ADDRESS, VAULT_ADDRESS } from "../v0/constants.js";
import { MemoryExecutionAuditStore } from "./audit-store.js";
import { ExecutionSecurityPolicy } from "./security-policy.js";

const wallet = "0x0000000000000000000000000000000000000011";
const amount = parseUnits("1000", 18);
const pause = (paused = false) => ({ read: async () => ({ paused, updatedAt: new Date().toISOString() }), set: async () => ({ paused, updatedAt: new Date().toISOString() }) });
const policy = (paused = false) => new ExecutionSecurityPolicy(pause(paused), new MemoryExecutionAuditStore(), { maxTransaction: amount, maxDailyDeposit: amount, maxDailyWithdraw: amount });
const tx = (to: string, data: string, value = 0n) => ({ to, data, value, chainId: 1 });

test("allows fixed JPYC approve and Vault deposit at 1000 JPYC", async () => {
  const erc20 = new Interface(ERC20_ABI), vault = new Interface(VAULT_ABI), p = policy();
  await p.validate({ operation: "approve", amountJpyc: amount, transaction: tx(JPYC_ADDRESS, erc20.encodeFunctionData("approve", [VAULT_ADDRESS, amount])) }, wallet);
  await p.validate({ operation: "deposit", amountJpyc: amount, transaction: tx(VAULT_ADDRESS, vault.encodeFunctionData("deposit", [amount, wallet])) }, wallet);
});

test("fails closed for unsafe transaction proposals", async () => {
  const erc20 = new Interface(ERC20_ABI), vault = new Interface(VAULT_ABI);
  await assert.rejects(() => policy().validate({ operation: "deposit", amountJpyc: amount + 1n, transaction: tx(VAULT_ADDRESS, vault.encodeFunctionData("deposit", [amount + 1n, wallet])) }, wallet), /1,000/);
  await assert.rejects(() => policy().validate({ operation: "approve", amountJpyc: amount, transaction: tx("0x0000000000000000000000000000000000000022", erc20.encodeFunctionData("approve", [VAULT_ADDRESS, amount])) }, wallet), /Unknown token/);
  await assert.rejects(() => policy().validate({ operation: "deposit", amountJpyc: amount, transaction: tx("0x0000000000000000000000000000000000000022", vault.encodeFunctionData("deposit", [amount, wallet])) }, wallet), /Unknown Vault/);
  await assert.rejects(() => policy().validate({ operation: "deposit", amountJpyc: amount, transaction: tx(VAULT_ADDRESS, "0x12345678") }, wallet));
  await assert.rejects(() => policy().validate({ operation: "approve", amountJpyc: amount, transaction: tx(JPYC_ADDRESS, erc20.encodeFunctionData("approve", [VAULT_ADDRESS, MaxUint256])) }, wallet), /Unlimited/);
  await assert.rejects(() => policy().validate({ operation: "deposit", amountJpyc: amount, transaction: tx(VAULT_ADDRESS, vault.encodeFunctionData("deposit", [amount, wallet]), 1n) }, wallet), /ETH transfer/);
  await assert.rejects(() => policy(true).validate({ operation: "deposit", amountJpyc: amount, transaction: tx(VAULT_ADDRESS, vault.encodeFunctionData("deposit", [amount, wallet])) }, wallet), /paused/);
  await assert.rejects(() => policy().validate({ operation: "deposit", amountJpyc: amount, transaction: { ...tx(VAULT_ADDRESS, vault.encodeFunctionData("deposit", [amount, wallet])), chainId: 137 } }, wallet), /Mainnet/);
});
