import { appendFile, chmod, readFile } from "node:fs/promises";
import { ensurePrivateParent } from "./files.js";

export type LedgerEventType =
  | "DEPOSIT_TO_FUND" | "VAULT_DEPOSIT" | "VAULT_WITHDRAW" | "YIELD" | "GAS" | "GRANT";

export type LedgerEntry = {
  timestamp: string;
  type: LedgerEventType;
  amountJpyc?: string;
  amountEth?: string;
  amountUsdc?: string;
  txHash?: string;
  blockNumber?: number;
  chainId?: number;
  navJpyc?: string;
  metadata?: Record<string, string | number | boolean | null>;
  note?: string;
};

export interface LedgerStore {
  append(entry: Omit<LedgerEntry, "timestamp">): Promise<void>;
  upsert(entry: Omit<LedgerEntry, "timestamp">, key: string): Promise<boolean>;
  read(limit?: number): Promise<LedgerEntry[]>;
  initialCapital(): Promise<bigint>;
}

export abstract class BaseLedgerStore implements LedgerStore {
  abstract append(entry: Omit<LedgerEntry, "timestamp">): Promise<void>;
  abstract upsert(entry: Omit<LedgerEntry, "timestamp">, key: string): Promise<boolean>;
  abstract read(limit?: number): Promise<LedgerEntry[]>;

  async initialCapital(): Promise<bigint> {
    return (await this.read())
      .filter((entry) => entry.type === "DEPOSIT_TO_FUND")
      .reduce((sum, entry) => sum + BigInt(entry.amountJpyc ?? "0"), 0n);
  }
}

export class FileLedgerStore extends BaseLedgerStore {
  constructor(private readonly ledgerPath: string) { super(); }

  async append(entry: Omit<LedgerEntry, "timestamp">): Promise<void> {
    await ensurePrivateParent(this.ledgerPath);
    await appendFile(this.ledgerPath, `${JSON.stringify({ timestamp: new Date().toISOString(), ...entry })}\n`, {
      encoding: "utf8", mode: 0o600,
    });
    await chmod(this.ledgerPath, 0o600);
  }

  async upsert(entry: Omit<LedgerEntry, "timestamp">, key: string): Promise<boolean> {
    const existing = await this.read();
    if (existing.some((item) => item.metadata?.dedupeKey === key)) return false;
    await this.append({ ...entry, metadata: { ...entry.metadata, dedupeKey: key } });
    return true;
  }

  async read(limit?: number): Promise<LedgerEntry[]> {
    try {
      const body = await readFile(this.ledgerPath, "utf8");
      const entries = body.split("\n").filter(Boolean).map((line) => JSON.parse(line) as LedgerEntry);
      return limit == null ? entries : entries.slice(-limit).reverse();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

}

// Backward-compatible local name used by V0 callers.
export class Ledger extends FileLedgerStore {}

export function ledgerDedupeKey(chainId: number, txHash: string, ledgerType: LedgerEventType): string {
  return `${chainId}:${txHash.toLowerCase()}:${ledgerType}`;
}
