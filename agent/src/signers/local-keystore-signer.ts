import type { Signer, TransactionRequest } from "ethers";
import type { TransactionSigner } from "./transaction-signer.js";

export class LocalKeystoreSigner implements TransactionSigner {
  constructor(private readonly signer: Signer) {}
  getAddress(): Promise<string> { return this.signer.getAddress(); }
  signTransaction(tx: TransactionRequest): Promise<string> { return this.signer.signTransaction(tx); }
}
