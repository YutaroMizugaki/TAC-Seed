const PRICE_SCALE = 1_000_000n;

export type JpyPrices = {
  ethJpyMicros: bigint;
  usdcJpyMicros: bigint;
  source: string;
  observedAt: string;
  fetchedAt: string;
  ageSeconds: number;
  stale: boolean;
};

export interface JpyPriceProvider {
  read(): Promise<JpyPrices>;
}

export function priceAgeSeconds(observedAt: string, now = new Date()): number {
  const observed = Date.parse(observedAt);
  if (!Number.isFinite(observed)) throw new Error("Price observedAt must be an ISO timestamp");
  const age = Math.floor((now.getTime() - observed) / 1_000);
  if (age < 0) throw new Error("Price observedAt must not be in the future");
  return age;
}

export function createPriceObservation(
  values: Pick<JpyPrices, "ethJpyMicros" | "usdcJpyMicros" | "source"> & { observedAt: string; fetchedAt?: string },
  maxAgeSeconds: number,
  now = new Date(),
): JpyPrices {
  const ageSeconds = priceAgeSeconds(values.observedAt, now);
  const fetchedAt = values.fetchedAt ?? now.toISOString();
  if (!Number.isFinite(Date.parse(fetchedAt))) throw new Error("Price fetchedAt must be an ISO timestamp");
  return { ...values, fetchedAt, ageSeconds, stale: ageSeconds > maxAgeSeconds };
}

export function parseJpyMicros(value: string): bigint {
  if (!/^\d+(\.\d+)?$/.test(value)) throw new Error(`Invalid JPY price: ${value}`);
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * PRICE_SCALE + BigInt(fraction.slice(0, 6).padEnd(6, "0"));
}

async function coinbaseRate(asset: "ETH" | "USDC", fetcher: typeof fetch): Promise<string> {
  const response = await fetcher(`https://api.coinbase.com/v2/exchange-rates?currency=${asset}`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`Coinbase price API returned ${response.status}`);
  const body = await response.json() as { data?: { rates?: { JPY?: string } } };
  const rate = body.data?.rates?.JPY;
  if (!rate) throw new Error(`Coinbase price API omitted ${asset}/JPY`);
  return rate;
}

export class CoinbaseJpyPriceProvider implements JpyPriceProvider {
  constructor(
    private readonly configuredEth?: string,
    private readonly configuredUsdc?: string,
    private readonly fetcher: typeof fetch = fetch,
    private readonly maxAgeSeconds = 900,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async read(): Promise<JpyPrices> {
    const [eth, usdc] = await Promise.all([
      this.configuredEth ?? coinbaseRate("ETH", this.fetcher),
      this.configuredUsdc ?? coinbaseRate("USDC", this.fetcher),
    ]);
    const fetchedAt = this.now();
    return createPriceObservation({
      ethJpyMicros: parseJpyMicros(eth),
      usdcJpyMicros: parseJpyMicros(usdc),
      source: this.configuredEth && this.configuredUsdc ? "configured" : "Coinbase exchange rates",
      // Coinbase exchange-rates does not expose a market observation timestamp.
      observedAt: fetchedAt.toISOString(),
      fetchedAt: fetchedAt.toISOString(),
    }, this.maxAgeSeconds, fetchedAt);
  }
}

export function formatJpyMicros(value: bigint): string {
  const whole = value / PRICE_SCALE;
  const fraction = value % PRICE_SCALE;
  return `${whole}.${fraction.toString().padStart(6, "0")}`;
}
