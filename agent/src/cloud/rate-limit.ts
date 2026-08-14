import { createHmac } from "node:crypto";

export type RateLimitCategory = "health" | "authenticated" | "auth-failure" | "scheduler";
export type RateLimitMode = "disabled" | "observe" | "enforce";
export type RateLimitDecision = { allowed: boolean; overLimit: boolean; retryAfterSeconds: number; remaining: number };

export interface RateLimitBackend {
  consume(key: string, limit: number, windowSeconds: number, nowMs?: number): Promise<RateLimitDecision>;
}

type Bucket = { count: number; resetAt: number };

export class InMemoryRateLimitBackend implements RateLimitBackend {
  private readonly buckets = new Map<string, Bucket>();

  async consume(key: string, limit: number, windowSeconds: number, nowMs = Date.now()): Promise<RateLimitDecision> {
    const current = this.buckets.get(key);
    const bucket = !current || current.resetAt <= nowMs
      ? { count: 0, resetAt: nowMs + windowSeconds * 1_000 }
      : current;
    bucket.count += 1;
    this.buckets.set(key, bucket);
    return {
      allowed: bucket.count <= limit,
      overLimit: bucket.count > limit,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - nowMs) / 1_000)),
      remaining: Math.max(0, limit - bucket.count),
    };
  }
}

export type RateLimitConfig = {
  mode: RateLimitMode;
  windowSeconds: number;
  limits: Record<RateLimitCategory, number>;
};

function integer(value: string | undefined, fallback: number, name: string): number {
  const parsed = Number(value ?? fallback);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new Error(`${name} must be a positive integer`);
  return parsed;
}

export function loadRateLimitConfig(env: NodeJS.ProcessEnv = process.env): RateLimitConfig {
  const mode = env.TAC_RATE_LIMIT_MODE ?? "observe";
  if (!(["disabled", "observe", "enforce"] as const).includes(mode as RateLimitMode)) throw new Error("TAC_RATE_LIMIT_MODE is invalid");
  return {
    mode: mode as RateLimitMode,
    windowSeconds: integer(env.TAC_RATE_LIMIT_WINDOW_SECONDS, 60, "TAC_RATE_LIMIT_WINDOW_SECONDS"),
    limits: {
      health: integer(env.TAC_RATE_LIMIT_HEALTH_MAX, 120, "TAC_RATE_LIMIT_HEALTH_MAX"),
      authenticated: integer(env.TAC_RATE_LIMIT_AUTHENTICATED_MAX, 120, "TAC_RATE_LIMIT_AUTHENTICATED_MAX"),
      "auth-failure": integer(env.TAC_RATE_LIMIT_AUTH_FAILURE_MAX, 20, "TAC_RATE_LIMIT_AUTH_FAILURE_MAX"),
      scheduler: integer(env.TAC_RATE_LIMIT_SCHEDULER_MAX, 12, "TAC_RATE_LIMIT_SCHEDULER_MAX"),
    },
  };
}

export function tokenFingerprint(token: string, secret: string): string {
  return createHmac("sha256", secret).update(token).digest("hex").slice(0, 24);
}

export class RouteRateLimiter {
  constructor(
    readonly config: RateLimitConfig,
    private readonly backend: RateLimitBackend = new InMemoryRateLimitBackend(),
  ) {}

  async check(category: RateLimitCategory, key: string, nowMs?: number): Promise<RateLimitDecision & { enforced: boolean }> {
    if (this.config.mode === "disabled") return { allowed: true, overLimit: false, retryAfterSeconds: 0, remaining: this.config.limits[category], enforced: false };
    const decision = await this.backend.consume(`${category}:${key}`, this.config.limits[category], this.config.windowSeconds, nowMs);
    return { ...decision, allowed: this.config.mode === "observe" ? true : decision.allowed, enforced: this.config.mode === "enforce" };
  }
}

export function rateLimitHttpResponse(retryAfterSeconds: number) {
  return {
    status: 429 as const,
    headers: { "retry-after": String(retryAfterSeconds) },
    body: { error: "rate limit exceeded" },
  };
}
