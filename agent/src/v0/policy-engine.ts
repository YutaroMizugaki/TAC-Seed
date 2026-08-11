import { MAX_VAULT_BPS, MIN_VAULT_BPS, TARGET_VAULT_BPS } from "./constants.js";
import type { Portfolio } from "./portfolio-provider.js";

export class PolicyEngine {
  allocation(portfolio: Portfolio) {
    const status = portfolio.accountingNav === 0n
      ? "EMPTY"
      : portfolio.vaultRatioBps < MIN_VAULT_BPS
        ? "BELOW_BAND"
        : portfolio.vaultRatioBps > MAX_VAULT_BPS ? "ABOVE_BAND" : "IN_BAND";
    return { status, targetVaultBps: TARGET_VAULT_BPS, minVaultBps: MIN_VAULT_BPS, maxVaultBps: MAX_VAULT_BPS };
  }
}
