import { getAddress } from "ethers";
import type { TacSeedReadService } from "../cloud/read-service.js";
import type { Stores } from "../v0/store-factory.js";
import type { DefiOpportunityService } from "./defi-opportunities.js";
import {
  mergeLiveBalancesWithCachedMarket,
  snapshotWithoutMarket,
  type BaseTreasuryService,
  type BaseTreasurySnapshot,
} from "./treasury-service.js";

export function cacheMatchesWallet(cached: { wallet?: string } | null | undefined, configured: string): cached is BaseTreasurySnapshot {
  if (!cached?.wallet) return false;
  try {
    return getAddress(cached.wallet) === getAddress(configured);
  } catch {
    return false;
  }
}

export function createBaseTreasuryReadService(service: BaseTreasuryService, stores: Stores, opportunities?: DefiOpportunityService): TacSeedReadService {
  return {
    async portfolio() {
      let cached: BaseTreasurySnapshot | null | undefined;
      try {
        cached = await stores.snapshots?.getBaseCurrent();
      } catch {
        // Cache availability must never gate a live on-chain balance read.
        cached = undefined;
      }
      const usableCache = cacheMatchesWallet(cached, service.config.walletAddress) ? cached : undefined;
      try {
        const onchain = await service.readOnchain();
        try {
          return await service.readWithMarket(onchain);
        } catch {
          try {
            return usableCache
              ? mergeLiveBalancesWithCachedMarket(service.config, onchain, usableCache)
              : snapshotWithoutMarket(service.config, onchain);
          } catch {
            return snapshotWithoutMarket(service.config, onchain);
          }
        }
      } catch (error) {
        if (!usableCache) throw error;
        return {
          ...usableCache,
          degraded: true,
          wallet: service.config.walletAddress,
          risk: "SNAPSHOT_STALE",
          provenance: { ...usableCache.provenance, cached: true },
        };
      }
    },
    async transactions(limit = 50) {
      const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 100);
      return { transactions: await stores.ledger.read(safeLimit) };
    },
    async system() {
      await service.assertChainAndAsset();
      return {
        mode: "read-only",
        phase: "Phase 0",
        chain: "Base",
        chainId: 8453,
        wallet: service.config.walletAddress,
        signerPresent: false,
        autoExecutionEnabled: false,
        assets: {
          usdc: service.config.usdcAddress,
          eth: "native gas asset",
        },
        targets: {
          usdcBps: service.config.targetUsdcBps.toString(),
          ethBps: service.config.targetEthBps.toString(),
          toleranceBps: service.config.allocationToleranceBps.toString(),
        },
        defi: { enabled: false, activationThresholdJpy: 100_000 },
        btc: { enabled: false, activationThresholdJpy: 100_000 },
      };
    },
    async opportunities() {
      return opportunities?.read() ?? { enabled: false, activationThresholdJpy: 100_000, opportunities: [] };
    },
  };
}
