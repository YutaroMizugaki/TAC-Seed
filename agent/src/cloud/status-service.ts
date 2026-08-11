import { formatEther } from "ethers";
import { BPS, MAX_VAULT_BPS, MIN_VAULT_BPS } from "../v0/constants.js";
import type { TacSeedCore } from "../v0/core.js";
import type { PortfolioSnapshot } from "../v0/firestore-stores.js";

export async function readDashboardStatus(core: TacSeedCore, wallet: string): Promise<PortfolioSnapshot> {
  await core.assertChain();
  const [portfolio, initialCapital, pause] = await Promise.all([
    core.portfolioProvider.read(wallet),
    core.ledger.initialCapital(),
    core.pauseStore.read(),
  ]);
  const netYield = portfolio.accountingNav - initialCapital;
  const returnPercent = initialCapital === 0n ? null : Number(netYield * 1_000_000n / initialCapital) / 10_000;
  const withdrawablePercent = portfolio.accountingNav === 0n
    ? 100
    : Number(portfolio.withdrawableNav * BPS / portfolio.accountingNav) / 100;
  const risk = pause.paused
    ? "PAUSED"
    : portfolio.accountingNav > core.config.maxPosition
      ? "POSITION_LIMIT"
      : portfolio.gasWei < core.config.minGasWei
        ? "LOW_GAS"
        : portfolio.vaultRatioBps < MIN_VAULT_BPS || portfolio.vaultRatioBps > MAX_VAULT_BPS
          ? "ALLOCATION_OUT_OF_BAND"
          : "NORMAL";

  return {
    timestamp: new Date().toISOString(),
    blockNumber: portfolio.blockNumber,
    wallet,
    accountingNavJpyc: portfolio.accountingNav.toString(),
    withdrawableNavJpyc: portfolio.withdrawableNav.toString(),
    liquidJpyc: portfolio.liquidJpyc.toString(),
    vaultAssetsJpyc: portfolio.vaultAssets.toString(),
    vaultRatioBps: portfolio.vaultRatioBps.toString(),
    initialCapitalJpyc: initialCapital.toString(),
    netYieldJpyc: netYield.toString(),
    returnPercent,
    withdrawablePercent,
    gasEth: formatEther(portfolio.gasWei),
    autoDepositEnabled: core.config.autoDepositEnabled,
    paused: pause.paused,
    risk,
  };
}
