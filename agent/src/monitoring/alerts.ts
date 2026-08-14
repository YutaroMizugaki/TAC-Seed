import { parseEther } from "ethers";
import type { BaseTreasuryConfig } from "../base/config.js";
import type { BaseTreasurySnapshot } from "../base/treasury-service.js";
import { emitMetric } from "./metrics.js";

export type AlertEvent =
  | "LOW_GAS" | "PRICING_UNAVAILABLE" | "PRICING_STALE" | "BALANCE_CHANGE_HIGH"
  | "SNAPSHOT_STALE" | "RPC_ALL_FAILED" | "INDEXER_LAGGING" | "CHAIN_OR_ASSET_MISMATCH";
export type AlertSeverity = "warning" | "critical";
export type AlertTransition = "firing" | "recovery";

export type AlertSignal = {
  event: AlertEvent;
  wallet: string;
  severity: AlertSeverity;
  active: boolean;
  recoveryEnabled: boolean;
  details?: Record<string, string | number | boolean | null>;
};

export type AlertState = {
  active: boolean;
  lastNotifiedAt?: string;
  updatedAt: string;
};

export interface AlertStateStore {
  read(key: string): Promise<AlertState | null>;
  write(key: string, state: AlertState): Promise<void>;
}

export interface AlertDelivery {
  send(message: { event: AlertEvent; severity: AlertSeverity; transition: AlertTransition; wallet: string; details?: AlertSignal["details"] }): Promise<void>;
}

export class InMemoryAlertStateStore implements AlertStateStore {
  private readonly states = new Map<string, AlertState>();
  async read(key: string): Promise<AlertState | null> { return this.states.get(key) ?? null; }
  async write(key: string, state: AlertState): Promise<void> { this.states.set(key, state); }
}

export class WebhookAlertDelivery implements AlertDelivery {
  constructor(private readonly url: string, private readonly fetcher: typeof fetch = fetch) {
    const parsed = new URL(url);
    if (!/^https?:$/.test(parsed.protocol) || parsed.username || parsed.password) throw new Error("Alert Webhook URL must be credential-free HTTP(S)");
  }

  async send(message: { event: AlertEvent; severity: AlertSeverity; transition: AlertTransition; wallet: string; details?: AlertSignal["details"] }): Promise<void> {
    const response = await this.fetcher(this.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw new Error(`Alert delivery failed with status ${response.status}`);
  }
}

export type AlertConfig = {
  mode: "disabled" | "log" | "webhook";
  cooldownSeconds: number;
  snapshotMaxAgeSeconds: number;
  balanceChangeAbsoluteJpy?: number;
  balanceChangePercent?: number;
};

function positive(value: string | undefined, fallback: number, name: string): number {
  const parsed = Number(value ?? fallback);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`${name} must be positive`);
  return parsed;
}

export function loadAlertConfig(env: NodeJS.ProcessEnv = process.env): AlertConfig {
  const mode = env.TAC_ALERT_MODE ?? "log";
  if (!(["disabled", "log", "webhook"] as const).includes(mode as AlertConfig["mode"])) throw new Error("TAC_ALERT_MODE is invalid");
  return {
    mode: mode as AlertConfig["mode"],
    cooldownSeconds: positive(env.TAC_ALERT_COOLDOWN_SECONDS, 3_600, "TAC_ALERT_COOLDOWN_SECONDS"),
    snapshotMaxAgeSeconds: positive(env.TAC_SNAPSHOT_MAX_AGE_SECONDS, 9_000, "TAC_SNAPSHOT_MAX_AGE_SECONDS"),
    ...(env.TAC_ALERT_BALANCE_CHANGE_ABSOLUTE_JPY && { balanceChangeAbsoluteJpy: positive(env.TAC_ALERT_BALANCE_CHANGE_ABSOLUTE_JPY, 1, "TAC_ALERT_BALANCE_CHANGE_ABSOLUTE_JPY") }),
    ...(env.TAC_ALERT_BALANCE_CHANGE_PERCENT && { balanceChangePercent: positive(env.TAC_ALERT_BALANCE_CHANGE_PERCENT, 1, "TAC_ALERT_BALANCE_CHANGE_PERCENT") }),
  };
}

export class AlertEngine {
  constructor(
    private readonly store: AlertStateStore,
    private readonly config: AlertConfig,
    private readonly delivery?: AlertDelivery,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async evaluate(signals: AlertSignal[]): Promise<void> {
    if (this.config.mode === "disabled") return;
    for (const signal of signals) {
      const key = `${signal.event}:${signal.wallet.toLowerCase()}`;
      const previous = await this.store.read(key);
      const now = this.now();
      const lastNotified = previous?.lastNotifiedAt ? Date.parse(previous.lastNotifiedAt) : 0;
      const cooldownElapsed = now.getTime() - lastNotified >= this.config.cooldownSeconds * 1_000;
      const transition: AlertTransition | null = signal.active
        ? (!previous?.active || cooldownElapsed ? "firing" : null)
        : previous?.active && signal.recoveryEnabled ? "recovery" : null;
      if (transition) {
        emitMetric("alert_transition", { alertEvent: signal.event, transition, wallet: signal.wallet, alertSeverity: signal.severity });
        if (this.config.mode === "webhook" && this.delivery) {
          try {
            await this.delivery.send({ event: signal.event, severity: signal.severity, transition, wallet: signal.wallet, details: signal.details });
            emitMetric("alert_delivery", { alertEvent: signal.event, transition, outcome: "success" });
          } catch (error) {
            emitMetric("alert_delivery", { alertEvent: signal.event, transition, outcome: "failure", errorType: error instanceof Error ? error.name : "UnknownError" }, "ERROR");
          }
        }
      } else if (signal.active) {
        emitMetric("alert_transition", { alertEvent: signal.event, transition: "suppressed", wallet: signal.wallet });
      }
      await this.store.write(key, {
        active: signal.active,
        ...(transition ? { lastNotifiedAt: now.toISOString() } : previous?.lastNotifiedAt ? { lastNotifiedAt: previous.lastNotifiedAt } : {}),
        updatedAt: now.toISOString(),
      });
    }
  }
}

export function snapshotAlertSignals(
  snapshot: BaseTreasurySnapshot,
  previous: BaseTreasurySnapshot | null,
  treasury: BaseTreasuryConfig,
  alerts: AlertConfig,
  now = new Date(),
): AlertSignal[] {
  const wallet = snapshot.wallet;
  const pricingUnavailable = snapshot.pricing == null;
  const pricingStale = snapshot.pricing?.stale === true;
  const signals: AlertSignal[] = [
    { event: "LOW_GAS", wallet, severity: "warning", active: parseEther(snapshot.assets.eth.balance) < treasury.minGasWei, recoveryEnabled: true },
    { event: "PRICING_UNAVAILABLE", wallet, severity: "warning", active: pricingUnavailable, recoveryEnabled: true },
    { event: "PRICING_STALE", wallet, severity: "warning", active: pricingStale, recoveryEnabled: true, details: { ageSeconds: snapshot.pricing?.ageSeconds ?? null } },
    snapshotStaleSignal(snapshot, alerts, now),
  ];
  const currentValue = snapshot.totalValueJpy == null ? null : Number(snapshot.totalValueJpy);
  const previousValue = previous?.totalValueJpy == null ? null : Number(previous.totalValueJpy);
  if (currentValue != null && previousValue != null && previousValue > 0 &&
    alerts.balanceChangeAbsoluteJpy != null && alerts.balanceChangePercent != null) {
    const absolute = Math.abs(currentValue - previousValue);
    const percent = absolute / previousValue * 100;
    signals.push({
      event: "BALANCE_CHANGE_HIGH",
      wallet,
      severity: "warning",
      active: absolute >= alerts.balanceChangeAbsoluteJpy && percent >= alerts.balanceChangePercent,
      recoveryEnabled: false,
      details: { absoluteJpy: absolute, percent },
    });
  }
  return signals;
}

export function snapshotStaleSignal(
  snapshot: BaseTreasurySnapshot,
  alerts: AlertConfig,
  now = new Date(),
): AlertSignal {
  const parsed = Date.parse(snapshot.generatedAt);
  const ageSeconds = Number.isFinite(parsed)
    ? Math.max(0, Math.floor((now.getTime() - parsed) / 1_000))
    : Number.POSITIVE_INFINITY;
  return {
    event: "SNAPSHOT_STALE",
    wallet: snapshot.wallet,
    severity: "critical",
    active: ageSeconds > alerts.snapshotMaxAgeSeconds,
    recoveryEnabled: true,
    details: { ageSeconds },
  };
}
