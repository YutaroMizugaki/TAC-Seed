import { createPublicKey } from "node:crypto";
import { KeyManagementServiceClient } from "@google-cloud/kms";
import { computeAddress, getAddress, recoverAddress, Signature, Transaction, type TransactionRequest } from "ethers";
import type { TransactionSigner } from "./transaction-signer.js";

const CURVE_N = BigInt("0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141");
const HALF_N = CURVE_N / 2n;

function readLength(data: Uint8Array, offset: number): [number, number] {
  const first = data[offset];
  if (first == null) throw new Error("Invalid DER length");
  if ((first & 0x80) === 0) return [first, offset + 1];
  const bytes = first & 0x7f;
  if (bytes < 1 || bytes > 2) throw new Error("Unsupported DER length");
  let length = 0;
  for (let i = 0; i < bytes; i++) length = (length << 8) | (data[offset + 1 + i] ?? 0);
  return [length, offset + 1 + bytes];
}

function readInteger(data: Uint8Array, offset: number): [bigint, number] {
  if (data[offset] !== 0x02) throw new Error("Invalid DER integer");
  const [length, start] = readLength(data, offset + 1);
  const bytes = data.slice(start, start + length);
  if (bytes.length !== length || length === 0) throw new Error("Truncated DER integer");
  return [BigInt(`0x${Buffer.from(bytes).toString("hex")}`), start + length];
}

export function parseDerSignature(der: Uint8Array): { r: bigint; s: bigint } {
  if (der[0] !== 0x30) throw new Error("Invalid DER sequence");
  const [length, start] = readLength(der, 1);
  if (start + length !== der.length) throw new Error("Invalid DER signature length");
  const [r, next] = readInteger(der, start);
  const [s, end] = readInteger(der, next);
  if (end !== der.length || r <= 0n || r >= CURVE_N || s <= 0n || s >= CURVE_N) throw new Error("Invalid ECDSA values");
  return { r, s: s > HALF_N ? CURVE_N - s : s };
}

export function ethereumAddressFromPem(pem: string): string {
  const jwk = createPublicKey(pem).export({ format: "jwk" });
  if (jwk.crv !== "secp256k1" || !jwk.x || !jwk.y) throw new Error("KMS key is not secp256k1");
  const x = Buffer.from(jwk.x, "base64url");
  const y = Buffer.from(jwk.y, "base64url");
  return computeAddress(`0x04${x.toString("hex")}${y.toString("hex")}`);
}

type KmsClient = Pick<KeyManagementServiceClient, "getPublicKey" | "asymmetricSign">;

export class GoogleKmsSigner implements TransactionSigner {
  private address?: string;
  constructor(readonly keyVersionName: string, private readonly kms: KmsClient = new KeyManagementServiceClient()) {
    if (!/\/cryptoKeyVersions\/\d+$/.test(keyVersionName)) throw new Error("TAC_KMS_KEY_VERSION must pin a numeric key version");
  }

  async getAddress(): Promise<string> {
    if (this.address) return this.address;
    const [key] = await this.kms.getPublicKey({ name: this.keyVersionName });
    if (key.algorithm !== "EC_SIGN_SECP256K1_SHA256" || key.protectionLevel !== "HSM" || !key.pem) {
      throw new Error("KMS key must be an HSM EC_SIGN_SECP256K1_SHA256 key");
    }
    return this.address = ethereumAddressFromPem(key.pem);
  }

  async signTransaction(request: TransactionRequest): Promise<string> {
    const tx = Transaction.from(request as never);
    if (tx.type !== 2 || tx.chainId !== 1n) throw new Error("KMS signer only accepts EIP-1559 Ethereum Mainnet transactions");
    const digest = Buffer.from(tx.unsignedHash.slice(2), "hex");
    const [result] = await this.kms.asymmetricSign({ name: this.keyVersionName, digest: { sha256: digest } });
    if (!result.signature || result.name !== this.keyVersionName) throw new Error("KMS returned an invalid signing response");
    const { r, s } = parseDerSignature(result.signature as Uint8Array);
    const expected = await this.getAddress();
    const rHex = `0x${r.toString(16).padStart(64, "0")}`;
    const sHex = `0x${s.toString(16).padStart(64, "0")}`;
    let signature: Signature | undefined;
    for (const yParity of [0, 1] as const) {
      const candidate = Signature.from({ r: rHex, s: sHex, yParity });
      if (getAddress(recoverAddress(tx.unsignedHash, candidate)) === expected) signature = candidate;
    }
    if (!signature) throw new Error("KMS signature recovery did not match the pinned signer address");
    tx.signature = signature;
    return tx.serialized;
  }
}
