import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";
import { computeAddress, SigningKey, Transaction } from "ethers";
import { ethereumAddressFromPem, GoogleKmsSigner, parseDerSignature } from "./google-kms-signer.js";

function derInteger(value: bigint): Buffer {
  let hex = value.toString(16); if (hex.length % 2) hex = `0${hex}`;
  let body = Buffer.from(hex, "hex"); if (body[0]! & 0x80) body = Buffer.concat([Buffer.from([0]), body]);
  return Buffer.concat([Buffer.from([2, body.length]), body]);
}
function der(r: bigint, s: bigint): Buffer {
  const body = Buffer.concat([derInteger(r), derInteger(s)]); return Buffer.concat([Buffer.from([0x30, body.length]), body]);
}

test("parses DER and normalizes high-s", () => {
  const n = BigInt("0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141");
  assert.deepEqual(parseDerSignature(der(7n, n - 9n)), { r: 7n, s: 9n });
});

test("derives address and serializes a recoverable EIP-1559 transaction", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "secp256k1" });
  const pem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const jwk = privateKey.export({ format: "jwk" });
  const signingKey = new SigningKey(`0x${Buffer.from(jwk.d!, "base64url").toString("hex")}`);
  assert.equal(ethereumAddressFromPem(pem), computeAddress(signingKey.publicKey));
  const keyName = "projects/test/locations/us/keyRings/r/cryptoKeys/k/cryptoKeyVersions/1";
  const kms = {
    getPublicKey: async () => [{ pem, algorithm: "EC_SIGN_SECP256K1_SHA256", protectionLevel: "HSM" }],
    asymmetricSign: async ({ digest }: { digest?: { sha256?: Uint8Array } }) => {
      const signature = signingKey.sign(`0x${Buffer.from(digest!.sha256!).toString("hex")}`);
      return [{ name: keyName, signature: der(BigInt(signature.r), BigInt(signature.s)) }];
    },
  } as never;
  const signer = new GoogleKmsSigner(keyName, kms);
  const raw = await signer.signTransaction({ type: 2, chainId: 1, nonce: 0, to: "0x0000000000000000000000000000000000000001", value: 0, gasLimit: 21000, maxFeePerGas: 2, maxPriorityFeePerGas: 1 });
  const parsed = Transaction.from(raw);
  assert.equal(parsed.from, await signer.getAddress());
  assert.equal(parsed.chainId, 1n);
});

test("rejects unpinned key versions", () => {
  assert.throws(() => new GoogleKmsSigner("projects/test/locations/us/keyRings/r/cryptoKeys/k/cryptoKeyVersions/latest"), /numeric key version/);
});
