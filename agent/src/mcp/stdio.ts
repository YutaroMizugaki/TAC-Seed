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

const config = loadConfig();
const treasuryMode = process.env.TAC_TREASURY_MODE ?? "base-usdc";
const stores = createStores(config);
const core = treasuryMode === "legacy-jpyc" ? new TacSeedCore(config, stores) : undefined;
if (core && (!config.walletAddress || config.monitoredWallets.length === 0)) throw new Error("A monitored wallet is required for legacy JPYC MCP mode");
const baseConfig = treasuryMode === "base-usdc" ? loadBaseTreasuryConfig() : undefined;
const baseProvider = baseConfig ? new JsonRpcProvider(baseConfig.rpcUrl, 8453, { staticNetwork: true }) : undefined;
const baseService = baseConfig && baseProvider ? new BaseTreasuryService(baseConfig, baseProvider, new CoinbaseJpyPriceProvider(baseConfig.ethJpyPrice, baseConfig.usdcJpyPrice), stores.ledger) : undefined;
const read = baseService ? createBaseTreasuryReadService(baseService, stores, new DefiOpportunityService(baseProvider!)) : createTacSeedReadService(core!, config.monitoredWallets);
const server = createTacSeedMcpServer(read);
await server.connect(new StdioServerTransport());

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, async () => {
    await server.close();
    core?.provider.destroy();
    baseProvider?.destroy();
    process.exit(0);
  });
}
