import assert from "node:assert/strict";
import test from "node:test";
import { VAULT_IMPLEMENTATION } from "./constants.js";
import { parseEip1167Implementation } from "./verification.js";

test("parses only the exact EIP-1167 runtime shape", () => {
  const code = `0x363d3d373d3d3d363d73${VAULT_IMPLEMENTATION.slice(2)}5af43d82803e903d91602b57fd5bf3`;
  assert.equal(parseEip1167Implementation(code), VAULT_IMPLEMENTATION);
  assert.equal(parseEip1167Implementation(`${code}00`), null);
});
