import { getAddress } from "ethers";

export const TAC_CHAIN_ID = 1n;
export const JPYC_ADDRESS = getAddress("0xE7C3D8C9a439feDe00D2600032D5dB0Be71C3c29");
export const VAULT_ADDRESS = getAddress("0x7a6E3635694952dC00F6bA4d4AD1a7B892028789");
export const VAULT_IMPLEMENTATION = getAddress("0xd8063123bba3b480569244ae66bfe72b6c84b00d");
export const STRATEGY_ADDRESS = getAddress("0x6F6046e59501E484152d46045bA5eECf1Cab8935");
export const CONTRACT_CODE_HASHES = {
  jpyc: "0xed040fe509076fecc53768e957b9b52a3b3fba907d9d0ed4dc029c86ec3e904e",
  vault: "0x9cbbbf6a1173fae2d7728e88b6e98819cdb39903e9df82fef7b439675b52d86a",
  strategy: "0xa99b0bc133afcba763282b7912660ae077d7f31a969a71790a267aa1cf356cb7",
  implementation: "0xcf95c532cb05bdfdbcfcb5ade8957e84b69091d0260b667ebc5627ca9efbfd65",
} as const;
export const JPYC_DECIMALS = 18;
export const JPYC_NAME = "JPY Coin";
export const JPYC_SYMBOL = "JPYC";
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
