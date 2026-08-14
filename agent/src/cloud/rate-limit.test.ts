import assert from "node:assert/strict";
import test from "node:test";
import { InMemoryRateLimitBackend, RouteRateLimiter, rateLimitHttpResponse, tokenFingerprint } from "./rate-limit.js";

test("enforces route and identity buckets with Retry-After", async () => {
  const limiter = new RouteRateLimiter({
    mode: "enforce",
    windowSeconds: 60,
    limits: { health: 2, authenticated: 1, "auth-failure": 1, scheduler: 1 },
  }, new InMemoryRateLimitBackend());
  assert.equal((await limiter.check("authenticated", "token-a", 1_000)).allowed, true);
  const denied = await limiter.check("authenticated", "token-a", 1_001);
  assert.equal(denied.allowed, false);
  assert.equal(denied.retryAfterSeconds, 60);
  assert.equal((await limiter.check("authenticated", "token-b", 1_001)).allowed, true);
  const response = rateLimitHttpResponse(denied.retryAfterSeconds);
  assert.equal(response.status, 429);
  assert.equal(response.headers["retry-after"], "60");
  assert.doesNotMatch(JSON.stringify(response), /token-a/);
});

test("observe mode records overage without rejecting and fingerprints do not expose tokens", async () => {
  const limiter = new RouteRateLimiter({
    mode: "observe",
    windowSeconds: 60,
    limits: { health: 1, authenticated: 1, "auth-failure": 1, scheduler: 1 },
  });
  await limiter.check("auth-failure", "ip", 1_000);
  const observed = await limiter.check("auth-failure", "ip", 1_001);
  assert.equal(observed.allowed, true);
  assert.equal(observed.overLimit, true);
  assert.doesNotMatch(tokenFingerprint("plain-secret-token", "fingerprint-key"), /plain-secret-token/);
});
