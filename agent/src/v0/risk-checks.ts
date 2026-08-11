import type { Portfolio } from "./portfolio-provider.js";
import type { TacConfig } from "./config.js";

export function checkDepositRisk(
  config: TacConfig,
  portfolio: Portfolio,
  amount: bigint,
  paused: boolean,
): void {
  if (!config.autoDepositEnabled) throw new Error("Deposits disabled: TAC_AUTO_DEPOSIT_ENABLED is not true");
  if (paused) throw new Error("Deposits paused by emergency state");
  if (amount <= 0n) throw new Error("Deposit amount must be greater than zero");
  if (amount > config.maxTransaction) throw new Error("Deposit exceeds the per-transaction limit");
  // A Vault deposit reallocates JPYC already included in NAV; it does not add new capital.
  if (portfolio.accountingNav > config.maxPosition) throw new Error("Current NAV exceeds the total position limit");
  if (amount > portfolio.liquidJpyc) throw new Error("Insufficient liquid JPYC");
  if (portfolio.gasWei < config.minGasWei) throw new Error("Insufficient ETH gas reserve");
}

export function checkWithdrawRisk(config: TacConfig, portfolio: Portfolio, amount: bigint): void {
  if (amount <= 0n) throw new Error("Withdrawal amount must be greater than zero");
  if (amount > config.maxTransaction) throw new Error("Withdrawal exceeds the per-transaction limit");
  if (amount > portfolio.maxWithdraw) throw new Error("Withdrawal exceeds the Vault maxWithdraw value");
  if (portfolio.gasWei === 0n) throw new Error("No ETH available for gas");
}
