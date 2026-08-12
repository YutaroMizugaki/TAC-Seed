import assert from "node:assert/strict";
import test from "node:test";
import { Interface, parseUnits } from "ethers";
import { ERC20_ABI, VAULT_ABI } from "../v0/contracts.js";
import { JPYC_ADDRESS, VAULT_ADDRESS } from "../v0/constants.js";
import { buildDryRunProposal } from "./proposals.js";

const wallet = "0x0000000000000000000000000000000000000011";
const amount = parseUnits("10", 18);

test("builds an exact approve for only the Vault", () => {
  const proposal = buildDryRunProposal("approve", "10", wallet);
  assert.equal(proposal.transaction.to, JPYC_ADDRESS);
  assert.equal(proposal.amountJpyc, amount);
  const decoded = new Interface(ERC20_ABI).decodeFunctionData("approve", String(proposal.transaction.data));
  assert.equal(decoded[0], VAULT_ADDRESS);
  assert.equal(decoded[1], amount);
});

test("builds a deposit whose receiver is the operational wallet", () => {
  const proposal = buildDryRunProposal("deposit", "10", wallet);
  assert.equal(proposal.transaction.to, VAULT_ADDRESS);
  const decoded = new Interface(VAULT_ABI).decodeFunctionData("deposit", String(proposal.transaction.data));
  assert.equal(decoded[0], amount);
  assert.equal(decoded[1], wallet);
});

test("builds a withdrawal whose receiver and owner are the operational wallet", () => {
  const proposal = buildDryRunProposal("withdraw", "10", wallet);
  const decoded = new Interface(VAULT_ABI).decodeFunctionData("withdraw", String(proposal.transaction.data));
  assert.equal(decoded[0], amount);
  assert.equal(decoded[1], wallet);
  assert.equal(decoded[2], wallet);
});

test("rejects zero and negative amounts", () => {
  assert.throws(() => buildDryRunProposal("deposit", "0", wallet), /greater than zero/);
  assert.throws(() => buildDryRunProposal("deposit", "-1", wallet), /greater than zero/);
});
