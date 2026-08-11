import { formatUnits, parseUnits } from "ethers";
import { BPS, JPYC_DECIMALS } from "./constants.js";

export function parseJpyc(value: string): bigint {
  const amount = parseUnits(value, JPYC_DECIMALS);
  if (amount <= 0n) throw new Error("JPYC amount must be greater than zero");
  return amount;
}

export function formatJpyc(value: bigint): string {
  return formatUnits(value, JPYC_DECIMALS);
}

export function ratioBps(part: bigint, whole: bigint): bigint {
  return whole === 0n ? 0n : (part * BPS) / whole;
}
