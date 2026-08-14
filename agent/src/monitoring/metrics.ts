import { randomUUID } from "node:crypto";

export type MetricEvent =
  | "http_request" | "rpc_attempt" | "price_fetch" | "snapshot_generation"
  | "indexer_run" | "alert_transition" | "alert_delivery" | "rate_limit";

const secretKey = /authorization|token|secret|password|credential|webhook|rpcUrl|endpoint/i;

function safeValue(value: unknown): string | number | boolean | null | undefined {
  if (value == null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    if (typeof value === "string" && /https?:\/\/[^\s]+@/i.test(value)) return "[REDACTED]";
    return value;
  }
  return String(value);
}

export function structuredEvent(
  event: MetricEvent,
  fields: Record<string, unknown> = {},
  severity = "INFO",
): Record<string, string | number | boolean | null | undefined> {
  const safe = Object.fromEntries(Object.entries(fields)
    .filter(([key]) => !secretKey.test(key))
    .map(([key, value]) => [key, safeValue(value)]));
  return { event, severity, timestamp: new Date().toISOString(), ...safe };
}

export function emitMetric(event: MetricEvent, fields: Record<string, unknown> = {}, severity = "INFO"): void {
  console.info(JSON.stringify(structuredEvent(event, fields, severity)));
}

export function newRequestId(): string {
  return randomUUID();
}
