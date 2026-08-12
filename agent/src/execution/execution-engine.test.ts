import assert from "node:assert/strict";
import test from "node:test";
import { Interface, parseEther, parseUnits } from "ethers";
import { VAULT_ABI } from "../v0/contracts.js";
import { VAULT_ADDRESS } from "../v0/constants.js";
import { MemoryExecutionAuditStore } from "./audit-store.js";
import { SecureTransactionExecutor } from "./execution-engine.js";
import { ExecutionSecurityPolicy } from "./security-policy.js";

const wallet = "0x0000000000000000000000000000000000000011";
const amount = parseUnits("1", 18);
function fixtures(call: () => Promise<string> = async () => "0x") {
  const audit = new MemoryExecutionAuditStore();
  const pause = { read: async () => ({ paused: false, updatedAt: new Date().toISOString() }), set: async () => ({ paused: false, updatedAt: new Date().toISOString() }) };
  const policy = new ExecutionSecurityPolicy(pause, audit, { maxTransaction: parseUnits("1000", 18), maxDailyDeposit: parseUnits("1000", 18), maxDailyWithdraw: parseUnits("1000", 18) });
  const provider = {
    getTransactionCount: async () => 0, getFeeData: async () => ({ maxFeePerGas: 2n, maxPriorityFeePerGas: 1n }),
    call, estimateGas: async () => 100_000n, broadcastTransaction: async () => ({ hash: "0xabc" }),
  } as never;
  const signer = { getAddress: async () => wallet, signTransaction: async () => "0x02" };
  const portfolio = { read: async () => ({ gasWei: parseEther("1"), liquidJpyc: amount, maxWithdraw: amount }) } as never;
  const engine = new SecureTransactionExecutor(provider, signer, policy, audit, portfolio, "dry-run", { maxGasLimit: 500_000n, maxGasPriceWei: 100n, minGasWei: 1n }, wallet, async () => ({}));
  const data = new Interface(VAULT_ABI).encodeFunctionData("deposit", [amount, wallet]);
  return { audit, engine, proposal: { operation: "deposit" as const, amountJpyc: amount, transaction: { to: VAULT_ADDRESS, data, chainId: 1, value: 0 } } };
}

test("dry-run validates and simulates without signing or broadcasting", async () => {
  const { audit, engine, proposal } = fixtures();
  assert.equal((await engine.execute(proposal)).status, "dry-run");
  assert.equal(audit.entries.at(-1)?.status, "dry-run");
});

test("simulation failure is fail-closed and audited", async () => {
  const { audit, engine, proposal } = fixtures(async () => { throw new Error("simulation reverted"); });
  await assert.rejects(() => engine.execute(proposal), /simulation reverted/);
  assert.equal(audit.entries.at(-1)?.status, "failed");
});
