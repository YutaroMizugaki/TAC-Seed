import { readReferenceApr } from "../v0/market-data.js";
import type { TacSeedCore } from "../v0/core.js";
import type { MonitoredWallet } from "../v0/config.js";
import { verifyVault } from "../v0/verification.js";
import { readDashboardStatus } from "./status-service.js";

export type TacSeedReadService = {
  portfolio(): Promise<unknown>;
  transactions(limit?: number): Promise<unknown>;
  system(): Promise<unknown>;
  opportunities?(): Promise<unknown>;
};

export function createTacSeedReadService(core: TacSeedCore, wallets: string | MonitoredWallet[]) {
  const monitoredWallets = typeof wallets === "string" ? [{ role: "operational" as const, address: wallets }] : wallets;
  return {
    async portfolio() {
      const cached = await core.stores.snapshots?.getCurrent();
      const status = cached?.wallets ? cached : await readDashboardStatus(core, monitoredWallets);
      const ageMs = Date.now() - Date.parse(status.timestamp);
      const safeStatus = ageMs > 2.5 * 60 * 60 * 1_000 ? { ...status, risk: "STALE" } : status;
      const referenceApr = await readReferenceApr().catch(() => null);
      return { ...safeStatus, referenceApr };
    },

    async transactions(limit = 50) {
      const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 100);
      return { transactions: await core.ledger.read(safeLimit) };
    },

    async system() {
      const [vault, pause] = await Promise.all([verifyVault(core.provider), core.pauseStore.read()]);
      return {
        mode: "read-only" as const,
        wallet: monitoredWallets.find((item) => item.role === "operational")?.address,
        wallets: monitoredWallets,
        autoDepositEnabled: false,
        pause,
        limits: {
          maxPositionJpyc: core.config.maxPosition.toString(),
          maxTransactionJpyc: core.config.maxTransaction.toString(),
        },
        vault,
      };
    },
  };
}
