import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "../v0/config.js";
import { TacSeedCore } from "../v0/core.js";
import { createTacSeedReadService } from "../cloud/read-service.js";
import { createTacSeedMcpServer } from "./server.js";
import { loadBaseTreasuryConfig } from "../base/config.js";
import { CoinbaseJpyPriceProvider } from "../base/price-provider.js";
import { BaseTreasuryService } from "../base/treasury-service.js";
import { createBaseTreasuryReadService } from "../base/read-service.js";
import { createStores } from "../v0/store-factory.js";
import { JsonRpcProvider } from "ethers";
import { DefiOpportunityService } from "../base/defi-opportunities.js";
import { BaseRpcPool } from "../base/rpc-provider.js";

const config = loadConfig();
const treasuryMode = process.env.TAC_TREASURY_MODE ?? "base-usdc";
const stores = createStores(config);
const core = treasuryMode === "legacy-jpyc" ? new TacSeedCore(config, stores) : undefined;
if (core && (!config.walletAddress || config.monitoredWallets.length === 0)) throw new Error("A monitored wallet is required for legacy JPYC MCP mode");
const baseConfig = treasuryMode === "base-usdc" ? loadBaseTreasuryConfig() : undefined;
const baseRpc = baseConfig ? new BaseRpcPool(baseConfig) : undefined;
const baseMarketProvider = baseConfig ? new JsonRpcProvider(baseConfig.rpcUrls[0], 8453, { staticNetwork: true }) : undefined;
const baseService = baseConfig && baseRpc ? new BaseTreasuryService(baseConfig, baseRpc, new CoinbaseJpyPriceProvider(
  baseConfig.ethJpyPrice,
  baseConfig.usdcJpyPrice,
  fetch,
  baseConfig.priceMaxAgeSeconds,
), stores.ledger) : undefined;
const read = baseService ? createBaseTreasuryReadService(baseService, stores, new DefiOpportunityService(baseMarketProvider!)) : createTacSeedReadService(core!, config.monitoredWallets);
const server = createTacSeedMcpServer(read);
await server.connect(new StdioServerTransport());

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, async () => {
    await server.close();
    core?.provider.destroy();
    baseRpc?.destroy();
    baseMarketProvider?.destroy();
    process.exit(0);
  });
}
