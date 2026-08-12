import { formatEther } from "ethers";
import { BPS, MAX_VAULT_BPS, MIN_VAULT_BPS } from "../v0/constants.js";
import type { TacSeedCore } from "../v0/core.js";
import type { PortfolioSnapshot } from "../v0/firestore-stores.js";
import type { MonitoredWallet } from "../v0/config.js";

export async function readDashboardStatus(core: TacSeedCore, monitored: string | MonitoredWallet[]): Promise<PortfolioSnapshot> {
  await core.assertChain();
  const monitoredWallets = typeof monitored === "string" ? [{ role: "operational" as const, address: monitored }] : monitored;
  if (monitoredWallets.length === 0) throw new Error("At least one monitored wallet is required");
  const [portfolios, initialCapital, pause] = await Promise.all([
    Promise.all(monitoredWallets.map(async (wallet) => ({ wallet, portfolio: await core.portfolioProvider.read(wallet.address) }))),
    core.ledger.initialCapital(),
    core.pauseStore.read(),
  ]);
  const total = portfolios.reduce((sum, item) => ({
    accountingNav: sum.accountingNav + item.portfolio.accountingNav,
    withdrawableNav: sum.withdrawableNav + item.portfolio.withdrawableNav,
    liquidJpyc: sum.liquidJpyc + item.portfolio.liquidJpyc,
    vaultAssets: sum.vaultAssets + item.portfolio.vaultAssets,
  }), { accountingNav: 0n, withdrawableNav: 0n, liquidJpyc: 0n, vaultAssets: 0n });
  const operational = portfolios.find((item) => item.wallet.role === "operational") ?? portfolios[0];
  const netYield = total.accountingNav - initialCapital;
  const returnPercent = initialCapital === 0n ? null : Number(netYield * 1_000_000n / initialCapital) / 10_000;
  const withdrawablePercent = total.accountingNav === 0n
    ? 100
    : Number(total.withdrawableNav * BPS / total.accountingNav) / 100;
  const vaultRatioBps = total.accountingNav === 0n ? 0n : total.vaultAssets * BPS / total.accountingNav;
  const risk = pause.paused
    ? "PAUSED"
    : total.accountingNav > core.config.maxPosition
      ? "POSITION_LIMIT"
      : operational.portfolio.gasWei < core.config.minGasWei
        ? "LOW_GAS"
        : vaultRatioBps < MIN_VAULT_BPS || vaultRatioBps > MAX_VAULT_BPS
          ? "ALLOCATION_OUT_OF_BAND"
          : "NORMAL";

  return {
    timestamp: new Date().toISOString(),
    blockNumber: Math.max(...portfolios.map((item) => item.portfolio.blockNumber)),
    wallet: operational.wallet.address,
    accountingNavJpyc: total.accountingNav.toString(),
    withdrawableNavJpyc: total.withdrawableNav.toString(),
    liquidJpyc: total.liquidJpyc.toString(),
    vaultAssetsJpyc: total.vaultAssets.toString(),
    vaultRatioBps: vaultRatioBps.toString(),
    initialCapitalJpyc: initialCapital.toString(),
    netYieldJpyc: netYield.toString(),
    returnPercent,
    withdrawablePercent,
    gasEth: formatEther(operational.portfolio.gasWei),
    autoDepositEnabled: core.config.autoDepositEnabled,
    paused: pause.paused,
    risk,
    wallets: portfolios.map(({ wallet, portfolio }) => ({
      role: wallet.role,
      wallet: wallet.address,
      accountingNavJpyc: portfolio.accountingNav.toString(),
      withdrawableNavJpyc: portfolio.withdrawableNav.toString(),
      liquidJpyc: portfolio.liquidJpyc.toString(),
      vaultAssetsJpyc: portfolio.vaultAssets.toString(),
      vaultSharesJpyc: portfolio.vaultShares.toString(),
      gasEth: formatEther(portfolio.gasWei),
      status: wallet.role === "legacy" ? "MONITOR_ONLY" : "OPERATIONAL_CANDIDATE",
    })),
  };
}
