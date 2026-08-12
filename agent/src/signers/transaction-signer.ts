import type { TransactionRequest } from "ethers";

export interface TransactionSigner {
  getAddress(): Promise<string>;
  signTransaction(tx: TransactionRequest): Promise<string>;
}
