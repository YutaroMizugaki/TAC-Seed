import type { TacSeedReadService } from "../cloud/read-service.js";
import type { Stores } from "../v0/store-factory.js";
import type { BaseTreasuryService } from "./treasury-service.js";
import type { DefiOpportunityService } from "./defi-opportunities.js";

export function createBaseTreasuryReadService(service: BaseTreasuryService, stores: Stores, opportunities?: DefiOpportunityService): TacSeedReadService {
  return {
    async portfolio() {
      try {
        return await service.read();
      } catch (error) {
        const cached = await stores.snapshots?.getBaseCurrent();
        if (!cached) throw error;
        return { ...cached, risk: "STALE" };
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
