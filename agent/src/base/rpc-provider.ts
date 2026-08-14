import { createHash } from "node:crypto";
import { JsonRpcProvider } from "ethers";
import { BASE_CHAIN_ID, BASE_USDC_ADDRESS, BASE_USDC_DECIMALS, type BaseTreasuryConfig } from "./config.js";
import type { OnchainBalances } from "./treasury-service.js";

const DECIMALS_CALL = "0x313ce567";
const SYMBOL_CALL = "0x95d89b41";

export type RpcClient = {
  send(method: string, params: unknown[]): Promise<unknown>;
  destroy?(): void;
};

export type RpcProviderEvent = {
  providerId: string;
  outcome: "success" | "failure" | "skipped";
  errorCode?: "CHAIN_OR_ASSET_MISMATCH" | "RPC_ERROR";
};

type ProviderState = {
  id: string;
  client: RpcClient;
  failures: number;
  openUntil: number;
};

function providerId(url: string): string {
  return `rpc-${createHash("sha256").update(url).digest("hex").slice(0, 12)}`;
}

function asHex(value: unknown, name: string): string {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]*$/.test(value)) throw new Error(`${name} RPC result is invalid`);
  return value;
}

function decodeAbiString(value: unknown): string {
  const data = asHex(value, "symbol").slice(2);
  if (data.length < 128) throw new Error("USDC symbol response is invalid");
  const offset = Number(BigInt(`0x${data.slice(0, 64)}`));
  const lengthStart = offset * 2;
  const length = Number(BigInt(`0x${data.slice(lengthStart, lengthStart + 64)}`));
  return Buffer.from(data.slice(lengthStart + 64, lengthStart + 64 + length * 2), "hex").toString("utf8");
}

function balanceCall(wallet: string): string {
  return `0x70a08231${wallet.toLowerCase().replace(/^0x/, "").padStart(64, "0")}`;
}

export class BaseRpcPool {
  private readonly providers: ProviderState[];

  constructor(
    readonly config: BaseTreasuryConfig,
    factory: (url: string) => RpcClient = (url) => new JsonRpcProvider(url, 8453, { staticNetwork: true }),
    private readonly circuitFailureThreshold = 1,
    private readonly circuitCooldownMs = 30_000,
    private readonly now: () => number = Date.now,
    private readonly onEvent: (event: RpcProviderEvent) => void = () => undefined,
  ) {
    this.providers = config.rpcUrls.map((url) => ({ id: providerId(url), client: factory(url), failures: 0, openUntil: 0 }));
  }

  private async validatedRead(provider: ProviderState): Promise<OnchainBalances> {
    const chainId = BigInt(asHex(await provider.client.send("eth_chainId", []), "chainId"));
    if (chainId !== BASE_CHAIN_ID) throw new Error("CHAIN_OR_ASSET_MISMATCH: Base chain ID verification failed");
    const blockHex = asHex(await provider.client.send("eth_blockNumber", []), "blockNumber");
    const block = await provider.client.send("eth_getBlockByNumber", [blockHex, false]) as { hash?: unknown } | null;
    const blockHash = typeof block?.hash === "string" ? block.hash : undefined;
    if (!blockHash || !/^0x[0-9a-fA-F]{64}$/.test(blockHash)) throw new Error("RPC block hash verification failed");
    const [codeValue, decimalsValue, symbolValue, ethValue, usdcValue] = await Promise.all([
      provider.client.send("eth_getCode", [BASE_USDC_ADDRESS, blockHex]),
      provider.client.send("eth_call", [{ to: BASE_USDC_ADDRESS, data: DECIMALS_CALL }, blockHex]),
      provider.client.send("eth_call", [{ to: BASE_USDC_ADDRESS, data: SYMBOL_CALL }, blockHex]),
      provider.client.send("eth_getBalance", [this.config.walletAddress, blockHex]),
      provider.client.send("eth_call", [{ to: BASE_USDC_ADDRESS, data: balanceCall(this.config.walletAddress) }, blockHex]),
    ]);
    const code = asHex(codeValue, "USDC code");
    const decimals = BigInt(asHex(decimalsValue, "USDC decimals"));
    const symbol = decodeAbiString(symbolValue);
    if (code === "0x" || decimals !== BigInt(BASE_USDC_DECIMALS) || symbol !== "USDC") {
      throw new Error("CHAIN_OR_ASSET_MISMATCH: Base canonical USDC verification failed");
    }
    return {
      blockNumber: Number(BigInt(blockHex)),
      blockHash,
      rpcProvider: provider.id,
      wallet: this.config.walletAddress,
      usdcUnits: BigInt(asHex(usdcValue, "USDC balance")),
      ethWei: BigInt(asHex(ethValue, "ETH balance")),
    };
  }

  async readSnapshot(): Promise<OnchainBalances> {
    const errors: string[] = [];
    for (const provider of this.providers) {
      if (provider.openUntil > this.now()) {
        this.onEvent({ providerId: provider.id, outcome: "skipped", errorCode: "RPC_ERROR" });
        continue;
      }
      try {
        const result = await this.validatedRead(provider);
        provider.failures = 0;
        provider.openUntil = 0;
        this.onEvent({ providerId: provider.id, outcome: "success" });
        return result;
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unknown RPC error";
        errors.push(`${provider.id}:${message.startsWith("CHAIN_OR_ASSET_MISMATCH") ? "validation" : "rpc"}`);
        provider.failures += 1;
        if (provider.failures >= this.circuitFailureThreshold) provider.openUntil = this.now() + this.circuitCooldownMs;
        this.onEvent({
          providerId: provider.id,
          outcome: "failure",
          errorCode: message.startsWith("CHAIN_OR_ASSET_MISMATCH") ? "CHAIN_OR_ASSET_MISMATCH" : "RPC_ERROR",
        });
      }
    }
    throw new Error(`RPC_ALL_FAILED: ${errors.join(",") || "all circuits open"}`);
  }

  async assertChainAndAsset(): Promise<void> {
    await this.readSnapshot();
  }

  async receipt(txHash: string): Promise<Record<string, unknown> | null> {
    for (const provider of this.providers) {
      if (provider.openUntil > this.now()) continue;
      try {
        const chainId = BigInt(asHex(await provider.client.send("eth_chainId", []), "chainId"));
        if (chainId !== BASE_CHAIN_ID) throw new Error("CHAIN_OR_ASSET_MISMATCH: Base chain ID verification failed");
        return await provider.client.send("eth_getTransactionReceipt", [txHash]) as Record<string, unknown> | null;
      } catch {
        continue;
      }
    }
    throw new Error("RPC_ALL_FAILED: transaction receipt unavailable");
  }

  destroy(): void {
    for (const provider of this.providers) provider.client.destroy?.();
  }
}

export function safeRpcProviderId(url: string): string {
  return providerId(url);
}
