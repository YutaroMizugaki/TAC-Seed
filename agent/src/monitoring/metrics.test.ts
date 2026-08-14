import assert from "node:assert/strict";
import test from "node:test";
import { structuredEvent } from "./metrics.js";

test("structured metrics remove token and credential-bearing fields", () => {
  const event = structuredEvent("http_request", {
    route: "/api/v1/portfolio",
    token: "secret-token",
    authorization: "Bearer secret-token",
    rpcUrl: "https://user:secret@example.invalid",
    status: 200,
  });
  const encoded = JSON.stringify(event);
  assert.equal(event.route, "/api/v1/portfolio");
  assert.equal(event.status, 200);
  assert.doesNotMatch(encoded, /secret-token|user:secret/);
});
