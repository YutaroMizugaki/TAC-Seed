import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { loadConfig } from "../v0/config.js";
import { TacSeedCore } from "../v0/core.js";
import { readReferenceApr } from "../v0/market-data.js";
import { verifyVault } from "../v0/verification.js";
import { readDashboardStatus } from "./status-service.js";

const config = loadConfig();
if (!config.walletAddress) throw new Error("TAC_WALLET_ADDRESS is required for the read-only cloud API");
function requiredToken(name: string): string {
  const value = process.env[name];
  if (!value || value.length < 32) throw new Error(`${name} must be at least 32 characters`);
  return value;
}
const readToken = requiredToken("TAC_READ_API_TOKEN");
const schedulerAudience = process.env.TAC_SCHEDULER_AUDIENCE;
const schedulerServiceAccount = process.env.TAC_SCHEDULER_SERVICE_ACCOUNT;
const googleAuth = new OAuth2Client();

const core = new TacSeedCore(config);
const port = Number(process.env.PORT ?? "8080");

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
    json(response, 200, { ok: true, mode: "read-only", autoDepositEnabled: false });
    return;
  }

  if (request.method === "POST" && url.pathname === "/internal/monitor") {
    if (!await schedulerIdentityMatches(request)) return json(response, 401, { error: "unauthorized" });
    if (!core.stores.snapshots) return json(response, 503, { error: "cloud snapshot store unavailable" });
    await verifyVault(core.provider);
    const snapshot = await readDashboardStatus(core, config.walletAddress!);
    await core.stores.snapshots.setCurrent(snapshot);
    console.info(JSON.stringify({ event: "hourly_status", timestamp: snapshot.timestamp, blockNumber: snapshot.blockNumber, risk: snapshot.risk }));
    return json(response, 200, snapshot);
  }

  if (!tokenMatches(request, readToken)) return json(response, 401, { error: "unauthorized" });
  if (request.method !== "GET") return json(response, 405, { error: "read-only API" });

  if (url.pathname === "/api/v1/portfolio") {
    const cached = await core.stores.snapshots?.getCurrent();
    const status = cached ?? await readDashboardStatus(core, config.walletAddress!);
    const ageMs = Date.now() - Date.parse(status.timestamp);
    const safeStatus = ageMs > 2.5 * 60 * 60 * 1_000 ? { ...status, risk: "STALE" } : status;
    const referenceApr = await readReferenceApr().catch(() => null);
    return json(response, 200, { ...safeStatus, referenceApr });
  }
  if (url.pathname === "/api/v1/transactions") {
    const requested = Number.parseInt(url.searchParams.get("limit") ?? "50", 10);
    const limit = Number.isFinite(requested) ? Math.min(Math.max(requested, 1), 100) : 50;
    return json(response, 200, { transactions: await core.ledger.read(limit) });
  }
  if (url.pathname === "/api/v1/system") {
    const [vault, pause] = await Promise.all([verifyVault(core.provider), core.pauseStore.read()]);
    return json(response, 200, {
      mode: "read-only",
      wallet: config.walletAddress,
      autoDepositEnabled: false,
      pause,
      limits: { maxPositionJpyc: config.maxPosition.toString(), maxTransactionJpyc: config.maxTransaction.toString() },
      vault,
    });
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
  process.on(signal, () => server.close(() => { core.provider.destroy(); process.exit(0); }));
}
