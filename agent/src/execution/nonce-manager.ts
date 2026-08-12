import type { Provider } from "ethers";

export class TransactionNonceManager {
  private reserved?: number;
  constructor(private readonly provider: Provider, private readonly address: string) {}

  async reserve(proposed?: number): Promise<number> {
    const [latest, pending] = await Promise.all([
      this.provider.getTransactionCount(this.address, "latest"),
      this.provider.getTransactionCount(this.address, "pending"),
    ]);
    if (pending !== latest) throw new Error("Stuck or pending transaction detected");
    if (proposed != null && proposed !== pending) throw new Error("Nonce mismatch");
    if (this.reserved != null && pending <= this.reserved) throw new Error("Nonce reuse detected");
    return this.reserved = pending;
  }
}
