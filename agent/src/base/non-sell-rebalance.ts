const JPY_SCALE = 1_000_000n;

function clamp(value: bigint, minimum: bigint, maximum: bigint): bigint {
  return value < minimum ? minimum : value > maximum ? maximum : value;
}

function bps(value: bigint, total: bigint): bigint {
  return total === 0n ? 0n : value * 10_000n / total;
}

function formatJpy(value: bigint): string {
  const whole = value / JPY_SCALE;
  const fraction = value % JPY_SCALE;
  return `${whole}.${fraction.toString().padStart(6, "0")}`;
}

export type NonSellRebalancePlan = ReturnType<typeof calculateNonSellRebalance>;

/** Allocate only new cash so the post-deposit portfolio gets as close as possible to its target without selling. */
export function calculateNonSellRebalance(
  currentUsdcJpyMicros: bigint,
  currentEthJpyMicros: bigint,
  depositJpy: bigint,
  targetUsdcBps = 7_000n,
) {
  if (currentUsdcJpyMicros < 0n || currentEthJpyMicros < 0n) throw new Error("Current asset values cannot be negative");
  if (depositJpy <= 0n) throw new Error("Deposit amount must be greater than zero");
  if (targetUsdcBps < 0n || targetUsdcBps > 10_000n) throw new Error("USDC target must be between 0 and 10000 bps");

  const depositMicros = depositJpy * JPY_SCALE;
  const postTotal = currentUsdcJpyMicros + currentEthJpyMicros + depositMicros;
  const desiredUsdc = postTotal * targetUsdcBps / 10_000n;
  const usdcDeposit = clamp(desiredUsdc - currentUsdcJpyMicros, 0n, depositMicros);
  const ethDeposit = depositMicros - usdcDeposit;
  const postUsdc = currentUsdcJpyMicros + usdcDeposit;
  const postEth = currentEthJpyMicros + ethDeposit;

  return {
    strategy: "DEPOSIT_ONLY",
    noSell: true,
    executionEnabled: false,
    depositAmountJpy: depositJpy.toString(),
    recommended: {
      usdcJpy: formatJpy(usdcDeposit),
      ethJpy: formatJpy(ethDeposit),
    },
    projected: {
      totalValueJpy: formatJpy(postTotal),
      usdcAllocationBps: bps(postUsdc, postTotal).toString(),
      ethAllocationBps: bps(postEth, postTotal).toString(),
    },
    targets: {
      usdcBps: targetUsdcBps.toString(),
      ethBps: (10_000n - targetUsdcBps).toString(),
    },
    note: "Recommendation only. No sell, swap, signature, or transaction is executed.",
  };
}
