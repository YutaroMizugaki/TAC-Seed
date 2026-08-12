const PRICE_SCALE = 1_000_000n;

export type JpyPrices = {
  ethJpyMicros: bigint;
  usdcJpyMicros: bigint;
  source: string;
  timestamp: string;
};

export interface JpyPriceProvider {
  read(): Promise<JpyPrices>;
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
  ) {}

  async read(): Promise<JpyPrices> {
    const [eth, usdc] = await Promise.all([
      this.configuredEth ?? coinbaseRate("ETH", this.fetcher),
      this.configuredUsdc ?? coinbaseRate("USDC", this.fetcher),
    ]);
    return {
      ethJpyMicros: parseJpyMicros(eth),
      usdcJpyMicros: parseJpyMicros(usdc),
      source: this.configuredEth && this.configuredUsdc ? "configured" : "Coinbase exchange rates",
      timestamp: new Date().toISOString(),
    };
  }
}

export function formatJpyMicros(value: bigint): string {
  const whole = value / PRICE_SCALE;
  const fraction = value % PRICE_SCALE;
  return `${whole}.${fraction.toString().padStart(6, "0")}`;
}
