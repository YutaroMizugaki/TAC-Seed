import { getAddress } from "ethers";

export const TAC_CHAIN_ID = 1n;
export const JPYC_ADDRESS = getAddress("0xE7C3D8C9a439feDe00D2600032D5dB0Be71C3c29");
export const VAULT_ADDRESS = getAddress("0x7a6E3635694952dC00F6bA4d4AD1a7B892028789");
export const VAULT_IMPLEMENTATION = getAddress("0xd8063123bba3b480569244ae66bfe72b6c84b00d");
export const STRATEGY_ADDRESS = getAddress("0x6F6046e59501E484152d46045bA5eECf1Cab8935");
export const JPYC_DECIMALS = 18;
export const TARGET_VAULT_BPS = 9_500n;
export const MIN_VAULT_BPS = 9_000n;
export const MAX_VAULT_BPS = 9_800n;
export const BPS = 10_000n;

export const VERIFIED_ONCHAIN_SNAPSHOT = {
  blockNumber: 25_732_129,
  checkedAt: "2026-08-11T13:43:34.068Z",
  vaultApiVersion: "3.0.4",
  strategyName: "Secured Finance JPYC Lender",
} as const;
