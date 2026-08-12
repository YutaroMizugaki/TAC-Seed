import type { IncomingMessage, ServerResponse } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod/v4";
import type { TacSeedReadService } from "../cloud/read-service.js";
import { calculateNonSellRebalance } from "../base/non-sell-rebalance.js";

const JSON_MIME = "application/json";

function jsonResource(uri: string, value: unknown) {
  return {
    contents: [{ uri, mimeType: JSON_MIME, text: JSON.stringify(value, null, 2) }],
  };
}

function toolResult(value: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
  };
}

export function createTacSeedMcpServer(read: TacSeedReadService): McpServer {
  const server = new McpServer({ name: "tac-seed-read-only", version: "0.2.0" });

  server.registerResource(
    "current-portfolio",
    "tac-seed://portfolio/current",
    { title: "TAC Seed current portfolio", description: "Current treasury NAV, allocation, gas costs, and risk status.", mimeType: JSON_MIME },
    async (uri) => jsonResource(uri.href, await read.portfolio()),
  );
  server.registerResource(
    "recent-transactions",
    "tac-seed://transactions/recent",
    { title: "TAC Seed recent transactions", description: "The 50 most recent audit-ledger entries.", mimeType: JSON_MIME },
    async (uri) => jsonResource(uri.href, await read.transactions(50)),
  );
  server.registerResource(
    "system-status",
    "tac-seed://system/status",
    { title: "TAC Seed system status", description: "Read-only mode, safety limits, pause state, and verified vault configuration.", mimeType: JSON_MIME },
    async (uri) => jsonResource(uri.href, await read.system()),
  );

  server.registerTool(
    "calculate_deposit_allocation",
    {
      title: "Calculate no-sell deposit allocation",
      description: "Recommend how a new JPY deposit should be split between USDC and ETH to approach the 70/30 target without selling. This tool never signs, swaps, or submits transactions.",
      inputSchema: { depositAmountJpy: z.number().int().min(1).max(100_000_000).describe("New deposit amount in whole Japanese yen") },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async ({ depositAmountJpy }) => {
      const portfolio = await read.portfolio() as {
        assets?: { usdc?: { valueJpy?: string; targetBps?: string }; eth?: { valueJpy?: string } };
      };
      const usdc = portfolio.assets?.usdc?.valueJpy;
      const eth = portfolio.assets?.eth?.valueJpy;
      if (usdc == null || eth == null) throw new Error("No-sell allocation is available in Base USDC mode only");
      const micros = (value: string) => {
        if (!/^\d+(\.\d{1,6})?$/.test(value)) throw new Error("Portfolio returned an invalid JPY value");
        const [whole, fraction = ""] = value.split(".");
        return BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, "0"));
      };
      return toolResult(calculateNonSellRebalance(
        micros(usdc), micros(eth), BigInt(depositAmountJpy), BigInt(portfolio.assets?.usdc?.targetBps ?? "7000"),
      ));
    },
  );
  server.registerTool(
    "get_portfolio",
    {
      title: "Get TAC Seed portfolio",
      description: "Read the current treasury portfolio, costs, allocation, and risk status. This tool never signs or submits transactions.",
      inputSchema: {},
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async () => toolResult(await read.portfolio()),
  );
  server.registerTool(
    "list_transactions",
    {
      title: "List TAC Seed transactions",
      description: "Read recent TAC Seed audit-ledger entries. This tool never signs or submits transactions.",
      inputSchema: { limit: z.number().int().min(1).max(100).default(50).describe("Number of newest entries to return") },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ limit }) => toolResult(await read.transactions(limit)),
  );
  server.registerTool(
    "get_system_status",
    {
      title: "Get TAC Seed system status",
      description: "Verify read-only mode, pause state, safety limits, and fixed vault configuration. This tool never changes system state.",
      inputSchema: {},
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async () => toolResult(await read.system()),
  );

  return server;
}

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 1_048_576) throw new Error("MCP request body exceeds 1 MiB");
    chunks.push(buffer);
  }
  if (chunks.length === 0) return undefined;
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export function originAllowed(origin: string | undefined, allowedOrigins: ReadonlySet<string>): boolean {
  if (!origin) return true;
  return allowedOrigins.has(origin);
}

function rpcError(response: ServerResponse, status: number, message: string): void {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  response.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }));
}

export async function handleMcpHttpRequest(
  request: IncomingMessage,
  response: ServerResponse,
  read: TacSeedReadService,
  allowedOrigins: ReadonlySet<string>,
): Promise<void> {
  if (request.method !== "POST") return rpcError(response, 405, "Method not allowed");
  if (!originAllowed(request.headers.origin, allowedOrigins)) return rpcError(response, 403, "Origin not allowed");
  if (!request.headers["content-type"]?.toLowerCase().includes("application/json")) {
    return rpcError(response, 415, "Content-Type must be application/json");
  }

  let body: unknown;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    const tooLarge = error instanceof Error && error.message.includes("exceeds 1 MiB");
    return rpcError(response, tooLarge ? 413 : 400, tooLarge ? error.message : "Invalid JSON request body");
  }

  response.setHeader("cache-control", "no-store");
  response.setHeader("x-content-type-options", "nosniff");
  response.setHeader("x-frame-options", "DENY");
  response.setHeader("referrer-policy", "no-referrer");
  const server = createTacSeedMcpServer(read);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  try {
    await server.connect(transport);
    await transport.handleRequest(request, response, body);
  } finally {
    await transport.close();
    await server.close();
  }
}
