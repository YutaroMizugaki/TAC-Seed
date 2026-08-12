import { Firestore } from "@google-cloud/firestore";
import { appendFile, chmod, readFile } from "node:fs/promises";
import { ensurePrivateParent } from "../v0/files.js";

export type AuditOperation = "approve" | "deposit" | "withdraw" | "redeem";
export type ExecutionAudit = {
  timestamp: string;
  walletAddress: string;
  target: string;
  function: AuditOperation;
  amountJpyc: string;
  policyResult: "allowed" | "denied";
  simulationResult: "passed" | "failed" | "not-run";
  txHash?: string;
  status: "rejected" | "dry-run" | "signed" | "broadcast" | "failed";
  reason?: string;
};

export interface ExecutionAuditStore {
  append(entry: ExecutionAudit): Promise<void>;
  sumSince(operation: "deposit" | "withdraw", since: Date): Promise<bigint>;
}

export class MemoryExecutionAuditStore implements ExecutionAuditStore {
  readonly entries: ExecutionAudit[] = [];
  async append(entry: ExecutionAudit): Promise<void> { this.entries.push(entry); }
  async sumSince(operation: "deposit" | "withdraw", since: Date): Promise<bigint> {
    return this.entries.filter((entry) => (entry.function === operation || (operation === "withdraw" && entry.function === "redeem")) && entry.status === "broadcast" && new Date(entry.timestamp) >= since)
      .reduce((sum, entry) => sum + BigInt(entry.amountJpyc), 0n);
  }
}

export class FileExecutionAuditStore implements ExecutionAuditStore {
  constructor(private readonly path: string) {}
  async append(entry: ExecutionAudit): Promise<void> {
    await ensurePrivateParent(this.path);
    await appendFile(this.path, `${JSON.stringify(entry)}\n`, { encoding: "utf8", mode: 0o600 });
    await chmod(this.path, 0o600);
  }
  async sumSince(operation: "deposit" | "withdraw", since: Date): Promise<bigint> {
    let entries: ExecutionAudit[];
    try { entries = (await readFile(this.path, "utf8")).split("\n").filter(Boolean).map((line) => JSON.parse(line) as ExecutionAudit); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return 0n; throw error; }
    return entries.filter((entry) => (entry.function === operation || (operation === "withdraw" && entry.function === "redeem")) && entry.status === "broadcast" && new Date(entry.timestamp) >= since)
      .reduce((sum, entry) => sum + BigInt(entry.amountJpyc), 0n);
  }
}

export class FirestoreExecutionAuditStore implements ExecutionAuditStore {
  constructor(private readonly firestore: Firestore, private readonly collection = "tac_seed_execution_audit") {}
  async append(entry: ExecutionAudit): Promise<void> { await this.firestore.collection(this.collection).add(entry); }
  async sumSince(operation: "deposit" | "withdraw", since: Date): Promise<bigint> {
    const operations = operation === "withdraw" ? ["withdraw", "redeem"] : [operation];
    const snapshot = await this.firestore.collection(this.collection)
      .where("timestamp", ">=", since.toISOString()).get();
    return snapshot.docs.map((doc) => doc.data() as ExecutionAudit)
      .filter((entry) => operations.includes(entry.function as "deposit" | "withdraw") && entry.status === "broadcast")
      .reduce((sum, entry) => sum + BigInt(entry.amountJpyc), 0n);
  }
}
