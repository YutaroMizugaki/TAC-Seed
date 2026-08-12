export const DEFAULT_BASE_WALLET = "0x4ad3A45aaC0350902F9a03861060Eb13cC01D2d9";

export function isHexAddress(value: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(value);
}

export function sameAddress(left: string, right: string): boolean {
  return isHexAddress(left) && isHexAddress(right) && left.toLowerCase() === right.toLowerCase();
}

export function configuredWalletAddress(): string {
  const value = process.env.TAC_BASE_WALLET_ADDRESS ?? DEFAULT_BASE_WALLET;
  if (!isHexAddress(value)) throw new Error("TAC_BASE_WALLET_ADDRESS must be a 20-byte hex address");
  return value;
}

export function addressPreview(address: string): { prefix: string; suffix: string } {
  return { prefix: address.slice(0, 6), suffix: address.slice(-4) };
}
