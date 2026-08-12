const JPYC_DECIMALS = 18n;
const JPYC_SCALE = 10n ** JPYC_DECIMALS;

export function formatJpyc(raw?: string, digits = 2): string {
  if (!raw) return "—";
  const value = BigInt(raw);
  const absolute = value < 0n ? -value : value;
  const whole = absolute / JPYC_SCALE;
  const fraction = (absolute % JPYC_SCALE) * 10n ** BigInt(digits) / JPYC_SCALE;
  const decimal = digits === 0 ? "" : `.${fraction.toString().padStart(digits, "0")}`;
  return `${value < 0n ? "-" : ""}${new Intl.NumberFormat("ja-JP").format(whole)}${decimal}`;
}

export function compactAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function signed(value: number | null, suffix = "%"): string {
  if (value == null) return "—";
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}${suffix}`;
}

export function formatCurrency(value?: string): string {
  if (value == null) return "—";
  return new Intl.NumberFormat("ja-JP", { style: "currency", currency: "JPY", maximumFractionDigits: 2 }).format(Number(value));
}

export function formatPercentFromBps(value: string): string {
  return `${(Number(value) / 100).toFixed(2)}%`;
}
