import assert from "node:assert/strict";
import test from "node:test";
import { getAddress, parseEther, parseUnits } from "ethers";
import { cacheMatchesWallet, createBaseTreasuryReadService } from "./read-service.js";
import {
  buildBaseTreasurySnapshot,
  mergeLiveBalancesWithCachedMarket,
  snapshotWithoutMarket,
  type BaseTreasuryService,
  type OnchainBalances,
} from "./treasury-service.js";
import { BASE_USDC_ADDRESS, type BaseTreasuryConfig } from "./config.js";
import type { Stores } from "../v0/store-factory.js";

const walletA = getAddress("0x0000000000000000000000000000000000000001");
const walletB = getAddress("0x0000000000000000000000000000000000000002");

const config: BaseTreasuryConfig = {
  rpcUrl: "http://localhost",
  rpcUrls: ["http://localhost"],
  walletAddress: walletA,
  usdcAddress: BASE_USDC_ADDRESS,
  targetUsdcBps: 7_000n,
  targetEthBps: 3_000n,
  allocationToleranceBps: 500n,
  minGasWei: 50_000_000_000_000n,
  priceMaxAgeSeconds: 900,
};

const onchain: OnchainBalances = {
  blockNumber: 99,
  wallet: walletA,
  usdcUnits: parseUnits("100", 6),
  ethWei: parseEther("1"),
};

const prices = {
  ethJpyMicros: 500_000_000_000n,
  usdcJpyMicros: 150_000_000n,
  source: "configured",
  observedAt: new Date().toISOString(),
  fetchedAt: new Date().toISOString(),
  ageSeconds: 0,
  stale: false,
};

function snapshotFor(wallet: string, blockNumber = 10) {
  return buildBaseTreasurySnapshot(
    { ...config, walletAddress: wallet },
    { ...onchain, wallet, blockNumber, usdcUnits: parseUnits("1", 6), ethWei: parseEther("0.1") },
    prices,
    [],
  );
}

function service(overrides: Partial<BaseTreasuryService> = {}): BaseTreasuryService {
  return {
    config,
    readOnchain: async () => onchain,
    readWithMarket: async () => buildBaseTreasurySnapshot(config, onchain, prices, []),
    assertChainAndAsset: async () => undefined,
    ...overrides,
  } as unknown as BaseTreasuryService;
}

function stores(snapshot: unknown | null, snapshotError?: Error): Stores {
  return {
    ledger: { read: async () => [] },
    pause: { read: async () => ({ paused: true, updatedAt: new Date(0).toISOString() }) },
    snapshots: { getBaseCurrent: async () => {
      if (snapshotError) throw snapshotError;
      return snapshot;
    } },
  } as unknown as Stores;
}

test("cacheMatchesWallet accepts checksum casing but rejects a different wallet", () => {
  assert.equal(cacheMatchesWallet({ wallet: walletA.toLowerCase() }, walletA), true);
  assert.equal(cacheMatchesWallet({ wallet: walletB }, walletA), false);
  assert.equal(cacheMatchesWallet(null, walletA), false);
});

test("portfolio prefers a live chain read over a cached snapshot", async () => {
  const live = buildBaseTreasurySnapshot(config, onchain, prices, []);
  const read = createBaseTreasuryReadService(service({
    readWithMarket: async () => live,
  }), stores(snapshotFor(walletA)));
  const result = await read.portfolio() as { blockNumber: number; wallet: string };
  assert.equal(result.blockNumber, 99);
  assert.equal(result.wallet, walletA);
});

test("portfolio keeps reading live balances when the snapshot store fails", async () => {
  const live = buildBaseTreasurySnapshot(config, onchain, prices, []);
  const read = createBaseTreasuryReadService(service({
    readWithMarket: async () => live,
  }), stores(null, new Error("firestore down")));
  const result = await read.portfolio() as { blockNumber: number; wallet: string };
  assert.equal(result.blockNumber, 99);
  assert.equal(result.wallet, walletA);
});

test("portfolio falls back to a cached snapshot as STALE when the live read fails", async () => {
  const cached = snapshotFor(walletA);
  const read = createBaseTreasuryReadService(service({
    readOnchain: async () => { throw new Error("rpc down"); },
  }), stores(cached));
  const result = await read.portfolio() as { risk: string; wallet: string };
  assert.equal(result.risk, "SNAPSHOT_STALE");
  assert.equal(result.wallet, walletA);
});

test("portfolio does not hide a live-read failure when no cache exists", async () => {
  const read = createBaseTreasuryReadService(service({
    readOnchain: async () => { throw new Error("rpc down"); },
  }), stores(null));
  await assert.rejects(() => read.portfolio(), /rpc down/);
});

test("portfolio does not use a cached snapshot from a different wallet", async () => {
  const read = createBaseTreasuryReadService(service({
    readOnchain: async () => { throw new Error("rpc down"); },
  }), stores(snapshotFor(walletB)));
  await assert.rejects(() => read.portfolio(), /rpc down/);
});

test("portfolio keeps live balances when prices fail and merges matching cached rates", async () => {
  const cached = snapshotFor(walletA);
  const read = createBaseTreasuryReadService(service({
    readWithMarket: async () => { throw new Error("coinbase down"); },
  }), stores(cached));
  const result = await read.portfolio() as {
    wallet: string; blockNumber: number; assets: { usdc: { balance: string } }; pricing: { source: string } | null; risk: string;
  };
  assert.equal(result.wallet, walletA);
  assert.equal(result.blockNumber, 99);
  assert.equal(result.assets.usdc.balance, "100.0");
  assert.match(result.pricing?.source ?? "", /cached rates with live balances/);
  assert.notEqual(result.risk, "SNAPSHOT_STALE");
});

test("portfolio does not adopt an old wallet when prices fail and the cache wallet differs", async () => {
  const read = createBaseTreasuryReadService(service({
    readWithMarket: async () => { throw new Error("coinbase down"); },
  }), stores(snapshotFor(walletB)));
  const result = await read.portfolio() as { wallet: string; blockNumber: number; assets: { usdc: { balance: string } }; risk: string };
  assert.equal(result.wallet, walletA);
  assert.equal(result.blockNumber, 99);
  assert.equal(result.assets.usdc.balance, "100.0");
  assert.equal(result.risk, "PRICING_UNAVAILABLE");
});

test("mergeLiveBalancesWithCachedMarket recomputes JPY from live balances", () => {
  const cached = snapshotFor(walletA);
  const merged = mergeLiveBalancesWithCachedMarket(config, onchain, cached);
  assert.equal(merged.wallet, walletA);
  assert.equal(merged.blockNumber, 99);
  assert.equal(merged.assets.usdc.balance, "100.0");
  assert.notEqual(merged.assets.usdc.valueJpy, cached.assets.usdc.valueJpy);
});

test("snapshotWithoutMarket still reports on-chain token balances", () => {
  const snapshot = snapshotWithoutMarket(config, onchain);
  assert.equal(snapshot.wallet, walletA);
  assert.equal(snapshot.assets.usdc.balance, "100.0");
  assert.equal(snapshot.assets.eth.balance, "1.0");
  assert.equal(snapshot.risk, "PRICING_UNAVAILABLE");
  assert.equal(snapshot.totalValueJpy, null);
  assert.equal(snapshot.assets.usdc.allocationBps, null);
});
