import { GoogleKmsSigner } from "./google-kms-signer.js";

const keyVersion = process.env.TAC_KMS_KEY_VERSION;
if (!keyVersion) throw new Error("TAC_KMS_KEY_VERSION is required");
const address = await new GoogleKmsSigner(keyVersion).getAddress();
if (process.env.TAC_WALLET_ADDRESS && address.toLowerCase() !== process.env.TAC_WALLET_ADDRESS.toLowerCase()) {
  throw new Error("KMS signer address differs from TAC_WALLET_ADDRESS");
}
console.log(`TAC Seed signer:\n${address}`);
