import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "../v0/config.js";
import { TacSeedCore } from "../v0/core.js";
import { createTacSeedReadService } from "../cloud/read-service.js";
import { createTacSeedMcpServer } from "./server.js";

const config = loadConfig();
if (!config.walletAddress || config.monitoredWallets.length === 0) throw new Error("An operational and at least one monitored wallet are required for the read-only MCP server");

const core = new TacSeedCore(config);
const server = createTacSeedMcpServer(createTacSeedReadService(core, config.monitoredWallets));
await server.connect(new StdioServerTransport());

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, async () => {
    await server.close();
    core.provider.destroy();
    process.exit(0);
  });
}
