import assert from "node:assert/strict";
import test from "node:test";
import { getAddress } from "ethers";
import { BASE_USDC_ADDRESS, type BaseTreasuryConfig } from "./config.js";
import { BaseRpcPool, type RpcClient } from "./rpc-provider.js";

const wallet = getAddress("0x0000000000000000000000000000000000000001");
const symbolUsdc = `0x${(32n).toString(16).padStart(64, "0")}${(4n).toString(16).padStart(64, "0")}${Buffer.from("USDC").toString("hex").padEnd(64, "0")}`;
const config: BaseTreasuryConfig = {
  rpcUrl: "https://primary.example",
  rpcUrls: ["https://primary.example", "https://secondary.example"],
  walletAddress: wallet,
  usdcAddress: BASE_USDC_ADDRESS,
  targetUsdcBps: 7_000n,
  targetEthBps: 3_000n,
  allocationToleranceBps: 500n,
  minGasWei: 1n,
  priceMaxAgeSeconds: 900,
};

function client(options: { chainId?: string; fail?: boolean; block?: string; badAsset?: boolean } = {}): RpcClient {
  return { async send(method, params) {
    if (options.fail) throw new Error("offline");
    if (method === "eth_chainId") return options.chainId ?? "0x2105";
    if (method === "eth_blockNumber") return options.block ?? "0x64";
    if (method === "eth_getBlockByNumber") return { hash: `0x${"ab".repeat(32)}` };
    if (method === "eth_getCode") return options.badAsset ? "0x" : "0x6000";
    if (method === "eth_getBalance") return "0x2";
    if (method === "eth_call") {
      const data = (params[0] as { data: string }).data;
      if (data === "0x313ce567") return "0x6";
      if (data === "0x95d89b41") return symbolUsdc;
      return "0x1";
    }
    throw new Error(`unexpected ${method}`);
  } };
}

test("restarts the whole snapshot on secondary after primary failure", async () => {
  const clients = [client({ fail: true }), client({ block: "0xc8" })];
  const pool = new BaseRpcPool(config, () => clients.shift()!);
  const snapshot = await pool.readSnapshot();
  assert.equal(snapshot.blockNumber, 200);
  assert.equal(snapshot.ethWei, 2n);
  assert.equal(snapshot.usdcUnits, 1n);
  assert.match(snapshot.rpcProvider ?? "", /^rpc-/);
});

test("rejects a chain mismatch provider and uses a verified secondary", async () => {
  const clients = [client({ chainId: "0x1" }), client()];
  const events: string[] = [];
  const pool = new BaseRpcPool(config, () => clients.shift()!, 1, 30_000, Date.now, (event) => events.push(event.errorCode ?? event.outcome));
  assert.equal((await pool.readSnapshot()).blockNumber, 100);
  assert.ok(events.includes("CHAIN_OR_ASSET_MISMATCH"));
});

test("rejects an unverified canonical asset provider", async () => {
  const clients = [client({ badAsset: true }), client()];
  const events: string[] = [];
  const pool = new BaseRpcPool(config, () => clients.shift()!, 1, 30_000, Date.now, (event) => events.push(event.errorCode ?? event.outcome));
  assert.equal((await pool.readSnapshot()).blockNumber, 100);
  assert.ok(events.includes("CHAIN_OR_ASSET_MISMATCH"));
});

test("opens the failed primary circuit before the next request", async () => {
  let primaryCalls = 0;
  const primary: RpcClient = { send: async () => { primaryCalls += 1; throw new Error("offline"); } };
  const pool = new BaseRpcPool(config, (url) => url.includes("primary") ? primary : client(), 1, 30_000, () => 1_000);
  await pool.readSnapshot();
  await pool.readSnapshot();
  assert.equal(primaryCalls, 1);
});
