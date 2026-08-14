import { JsonRpcProvider, parseEther } from "ethers";
import { loadConfig } from "../v0/config.js";
import { createStores } from "../v0/store-factory.js";
import { loadBaseTreasuryConfig } from "./config.js";
import { CoinbaseJpyPriceProvider } from "./price-provider.js";
import { BaseTreasuryService } from "./treasury-service.js";
import { DefiOpportunityService } from "./defi-opportunities.js";
import { BaseRpcPool } from "./rpc-provider.js";

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const command = process.argv[2];
const storageConfig = loadConfig();
const stores = createStores(storageConfig);
const config = loadBaseTreasuryConfig();
const rpc = new BaseRpcPool(config);
const marketProvider = new JsonRpcProvider(config.rpcUrls[0], 8453, { staticNetwork: true });
const service = new BaseTreasuryService(config, rpc, new CoinbaseJpyPriceProvider(
  config.ethJpyPrice,
  config.usdcJpyPrice,
  fetch,
  config.priceMaxAgeSeconds,
), stores.ledger);

try {
  if (command === "portfolio") {
    console.log(JSON.stringify(await service.read(), null, 2));
  } else if (command === "opportunities") {
    await service.assertChainAndAsset();
    console.log(JSON.stringify(await new DefiOpportunityService(marketProvider).read(), null, 2));
  } else if (command === "gas:record") {
    const amount = argument("--eth");
    const txHash = argument("--tx-hash");
    if (!amount || parseEther(amount) <= 0n) throw new Error("--eth must be a positive ETH amount");
    if (txHash && !/^0x[0-9a-fA-F]{64}$/.test(txHash)) throw new Error("--tx-hash must be a 32-byte transaction hash");
    await stores.ledger.append({ type: "GAS", amountEth: amount, txHash, metadata: { chain: "Base", chainId: 8453 }, note: "Manually recorded Base transaction fee" });
    console.log(JSON.stringify({ recorded: true, amountEth: amount, txHash: txHash ?? null, broadcast: false }, null, 2));
  } else {
    throw new Error("Usage: npm run tac:base -- <portfolio|opportunities|gas:record --eth 0.000001 [--tx-hash 0x...]>");
  }
} finally {
  rpc.destroy();
  marketProvider.destroy();
}
