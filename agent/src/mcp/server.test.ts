import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { TacSeedReadService } from "../cloud/read-service.js";
import { createTacSeedMcpServer, originAllowed } from "./server.js";

function stubReadService(): TacSeedReadService {
  return {
    portfolio: async () => ({
      risk: "NORMAL",
      assets: { usdc: { valueJpy: "0.000000", targetBps: "7000" }, eth: { valueJpy: "0.000000" } },
    }) as never,
    transactions: async (limit = 50) => ({ transactions: [{ type: "YIELD", limit }] }) as never,
    system: async () => ({ mode: "read-only", autoDepositEnabled: false }) as never,
  };
}

test("MCP exposes four read-only TAC Seed tools", async () => {
  const server = createTacSeedMcpServer(stubReadService());
  const client = new Client({ name: "tac-seed-test", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await server.connect(serverTransport);
  await client.connect(clientTransport);
  try {
    const tools = await client.listTools();
    assert.deepEqual(tools.tools.map((tool) => tool.name).sort(), [
      "calculate_deposit_allocation",
      "get_portfolio",
      "get_system_status",
      "list_transactions",
    ]);
    assert.ok(tools.tools.every((tool) => tool.annotations?.readOnlyHint === true));
    assert.ok(tools.tools.every((tool) => tool.annotations?.destructiveHint === false));

    const portfolio = await client.callTool({ name: "get_portfolio", arguments: {} });
    assert.match(JSON.stringify(portfolio.content), /NORMAL/);
    const transactions = await client.callTool({ name: "list_transactions", arguments: { limit: 7 } });
    const transactionText = (transactions as { content: Array<{ type: string; text?: string }> }).content[0];
    assert.equal(transactionText.type, "text");
    if (transactionText.type !== "text" || !transactionText.text) throw new Error("Expected MCP text content");
    assert.equal(JSON.parse(transactionText.text).transactions[0].limit, 7);
    const allocation = await client.callTool({ name: "calculate_deposit_allocation", arguments: { depositAmountJpy: 5_000 } });
    const allocationText = (allocation as { content: Array<{ type: string; text?: string }> }).content[0];
    if (allocationText.type !== "text" || !allocationText.text) throw new Error("Expected MCP text content");
    const plan = JSON.parse(allocationText.text);
    assert.equal(plan.recommended.usdcJpy, "3500.000000");
    assert.equal(plan.recommended.ethJpy, "1500.000000");
    assert.equal(plan.noSell, true);
  } finally {
    await client.close();
    await server.close();
  }
});

test("MCP exposes portfolio, transaction, and system resources", async () => {
  const server = createTacSeedMcpServer(stubReadService());
  const client = new Client({ name: "tac-seed-test", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await server.connect(serverTransport);
  await client.connect(clientTransport);
  try {
    const resources = await client.listResources();
    assert.deepEqual(resources.resources.map((resource) => resource.uri).sort(), [
      "tac-seed://portfolio/current",
      "tac-seed://system/status",
      "tac-seed://transactions/recent",
    ]);
    const result = await client.readResource({ uri: "tac-seed://system/status" });
    assert.match(JSON.stringify(result.contents), /read-only/);
  } finally {
    await client.close();
    await server.close();
  }
});

test("remote MCP allows missing or configured Origins only", () => {
  const allowed = new Set(["https://allowed.example"]);
  assert.equal(originAllowed(undefined, allowed), true);
  assert.equal(originAllowed("https://allowed.example", allowed), true);
  assert.equal(originAllowed("https://denied.example", allowed), false);
});
