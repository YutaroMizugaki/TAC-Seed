import { appendFile, chmod, readFile } from "node:fs/promises";
import { ensurePrivateParent } from "./files.js";

export type LedgerEventType =
  | "DEPOSIT_TO_FUND" | "VAULT_DEPOSIT" | "VAULT_WITHDRAW" | "YIELD" | "GAS" | "GRANT";

export type LedgerEntry = {
  timestamp: string;
  type: LedgerEventType;
  amountJpyc?: string;
  amountEth?: string;
  txHash?: string;
  blockNumber?: number;
  note?: string;
};

export class Ledger {
  constructor(private readonly ledgerPath: string) {}

  async append(entry: Omit<LedgerEntry, "timestamp">): Promise<void> {
    await ensurePrivateParent(this.ledgerPath);
    await appendFile(this.ledgerPath, `${JSON.stringify({ timestamp: new Date().toISOString(), ...entry })}\n`, {
      encoding: "utf8", mode: 0o600,
    });
    await chmod(this.ledgerPath, 0o600);
  }

  async read(): Promise<LedgerEntry[]> {
    try {
      const body = await readFile(this.ledgerPath, "utf8");
      return body.split("\n").filter(Boolean).map((line) => JSON.parse(line) as LedgerEntry);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  async initialCapital(): Promise<bigint> {
    return (await this.read())
      .filter((entry) => entry.type === "DEPOSIT_TO_FUND")
      .reduce((sum, entry) => sum + BigInt(entry.amountJpyc ?? "0"), 0n);
  }
}
