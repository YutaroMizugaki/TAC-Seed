import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { loadConfig } from "../v0/config.js";
import { TacSeedCore } from "../v0/core.js";
import { verifyVault } from "../v0/verification.js";
import { readDashboardStatus } from "./status-service.js";
import { createTacSeedReadService } from "./read-service.js";
import { handleMcpHttpRequest } from "../mcp/server.js";
import { loadBaseTreasuryConfig } from "../base/config.js";
import { CoinbaseJpyPriceProvider } from "../base/price-provider.js";
import { BaseTreasuryService } from "../base/treasury-service.js";
import { createBaseTreasuryReadService } from "../base/read-service.js";
import { createStores } from "../v0/store-factory.js";
import { JsonRpcProvider } from "ethers";
import type { TacSeedReadService } from "./read-service.js";
import { DefiOpportunityService } from "../base/defi-opportunities.js";
import { BaseRpcPool } from "../base/rpc-provider.js";
import { loadBaseIndexerSettings } from "../base/transaction-source.js";
import { BaseTransactionIndexer } from "../base/transaction-indexer.js";

const config = loadConfig();
const treasuryMode = process.env.TAC_TREASURY_MODE ?? "base-usdc";
if (treasuryMode !== "base-usdc" && treasuryMode !== "legacy-jpyc") throw new Error("TAC_TREASURY_MODE must be base-usdc or legacy-jpyc");
if (treasuryMode === "legacy-jpyc" && (!config.walletAddress || config.monitoredWallets.length === 0)) {
  throw new Error("An operational and at least one monitored wallet are required for legacy JPYC monitoring");
}
function requiredToken(name: string): string {
  const value = process.env[name];
  if (!value || value.length < 32) throw new Error(`${name} must be at least 32 characters`);
  return value;
}
const readToken = requiredToken("TAC_READ_API_TOKEN");
const schedulerAudience = process.env.TAC_SCHEDULER_AUDIENCE;
const schedulerServiceAccount = process.env.TAC_SCHEDULER_SERVICE_ACCOUNT;
const googleAuth = new OAuth2Client();

const stores = createStores(config);
const core = treasuryMode === "legacy-jpyc" ? new TacSeedCore(config, stores) : undefined;
const baseConfig = treasuryMode === "base-usdc" ? loadBaseTreasuryConfig() : undefined;
const baseRpc = baseConfig ? new BaseRpcPool(baseConfig) : undefined;
const baseMarketProvider = baseConfig ? new JsonRpcProvider(baseConfig.rpcUrls[0], 8453, { staticNetwork: true }) : undefined;
const baseTreasury = baseConfig && baseRpc
  ? new BaseTreasuryService(baseConfig, baseRpc, new CoinbaseJpyPriceProvider(
    baseConfig.ethJpyPrice,
    baseConfig.usdcJpyPrice,
    fetch,
    baseConfig.priceMaxAgeSeconds,
  ), stores.ledger)
  : undefined;
const baseIndexerSettings = baseConfig ? loadBaseIndexerSettings() : undefined;
const baseIndexer = baseConfig && baseRpc && baseIndexerSettings?.source && stores.indexerCheckpoints
  ? new BaseTransactionIndexer(
    baseConfig.walletAddress,
    baseIndexerSettings.source,
    baseRpc,
    stores.ledger,
    stores.indexerCheckpoints,
    baseIndexerSettings.reorgBlocks,
    baseIndexerSettings.mode === "write",
  )
  : undefined;
const read: TacSeedReadService = baseTreasury
  ? createBaseTreasuryReadService(baseTreasury, stores, new DefiOpportunityService(baseMarketProvider!))
  : createTacSeedReadService(core!, config.monitoredWallets);
const port = Number(process.env.PORT ?? "8080");
const mcpAllowedOrigins = new Set(
  (process.env.TAC_MCP_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean),
);

function tokenMatches(request: IncomingMessage, expected: string): boolean {
  const supplied = request.headers.authorization?.replace(/^Bearer\s+/i, "") ?? "";
  const left = Buffer.from(supplied);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

async function schedulerIdentityMatches(request: IncomingMessage): Promise<boolean> {
  if (!schedulerAudience || !schedulerServiceAccount) return false;
  const idToken = request.headers.authorization?.replace(/^Bearer\s+/i, "");
  if (!idToken) return false;
  try {
    const ticket = await googleAuth.verifyIdToken({ idToken, audience: schedulerAudience });
    const payload = ticket.getPayload();
    return payload?.email_verified === true && payload.email === schedulerServiceAccount;
  } catch {
    return false;
  }
}

function json(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "private, max-age=0, no-store",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
  });
  response.end(JSON.stringify(body));
}

async function handler(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url ?? "/", "http://localhost");
  if (request.method === "GET" && url.pathname === "/healthz") {
    json(response, 200, { ok: true, mode: "read-only", treasuryMode, autoDepositEnabled: false });
    return;
  }

  if (request.method === "POST" && url.pathname === "/internal/monitor") {
    if (!await schedulerIdentityMatches(request)) return json(response, 401, { error: "unauthorized" });
    if (!stores.snapshots) return json(response, 503, { error: "cloud snapshot store unavailable" });
    if (!baseTreasury) await verifyVault(core!.provider);
    const snapshot = baseTreasury
      ? await baseTreasury.read()
      : await readDashboardStatus(core!, config.monitoredWallets);
    if (baseTreasury) await stores.snapshots.setBaseCurrent(snapshot as Awaited<ReturnType<BaseTreasuryService["read"]>>);
    else await stores.snapshots.setCurrent(snapshot as Awaited<ReturnType<typeof readDashboardStatus>>);
    if (baseIndexer) {
      try {
        const result = await baseIndexer.run();
        console.info(JSON.stringify({ event: "base_indexer_run", ...result }));
      } catch (error) {
        console.error(JSON.stringify({ event: "base_indexer_failed", errorType: error instanceof Error ? error.name : "UnknownError" }));
      }
    }
    console.info(JSON.stringify({ event: "hourly_status", treasuryMode, timestamp: snapshot.timestamp, blockNumber: snapshot.blockNumber, risk: snapshot.risk }));
    return json(response, 200, snapshot);
  }

  if (!tokenMatches(request, readToken)) return json(response, 401, { error: "unauthorized" });
  if (url.pathname === "/mcp") {
    await handleMcpHttpRequest(request, response, read, mcpAllowedOrigins);
    return;
  }
  if (request.method !== "GET") return json(response, 405, { error: "read-only API" });

  if (url.pathname === "/api/v1/balances") {
    if (!baseTreasury) return json(response, 404, { error: "Base balances unavailable in legacy mode" });
    return json(response, 200, await baseTreasury.readBalances());
  }
  if (url.pathname === "/api/v1/portfolio") {
    return json(response, 200, await read.portfolio());
  }
  if (url.pathname === "/api/v1/transactions") {
    const requested = Number.parseInt(url.searchParams.get("limit") ?? "50", 10);
    const limit = Number.isFinite(requested) ? Math.min(Math.max(requested, 1), 100) : 50;
    return json(response, 200, await read.transactions(limit));
  }
  if (url.pathname === "/api/v1/system") {
    return json(response, 200, await read.system());
  }
  if (url.pathname === "/api/v1/opportunities") {
    return json(response, 200, read.opportunities ? await read.opportunities() : { enabled: false, opportunities: [] });
  }
  return json(response, 404, { error: "not found" });
}

const server = createServer((request, response) => {
  handler(request, response).catch((error: unknown) => {
    console.error(JSON.stringify({ event: "request_error", errorType: error instanceof Error ? error.name : "UnknownError" }));
    if (!response.headersSent) json(response, 500, { error: "internal error" });
    else response.end();
  });
});

server.requestTimeout = 30_000;
server.headersTimeout = 10_000;
server.listen(port, "0.0.0.0", () => console.info(JSON.stringify({ event: "server_started", port, mode: "read-only" })));

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => server.close(() => { core?.provider.destroy(); baseRpc?.destroy(); baseMarketProvider?.destroy(); process.exit(0); }));
}
