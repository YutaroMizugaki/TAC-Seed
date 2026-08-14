import { Firestore } from "@google-cloud/firestore";
import { createHash } from "node:crypto";
import { BaseLedgerStore, type LedgerEntry } from "./ledger.js";
import type { PauseState, PauseStore } from "./pause-store.js";
import type { BaseTreasurySnapshot } from "../base/treasury-service.js";
import { assertBaseSnapshotV1, readBaseSnapshotDocument } from "../base/snapshot-schema.js";
import type { BaseIndexerCheckpoint, BaseIndexerCheckpointStore } from "../base/transaction-indexer.js";
import type { AlertState, AlertStateStore } from "../monitoring/alerts.js";

function clean<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;
}

export class FirestoreLedgerStore extends BaseLedgerStore {
  constructor(
    private readonly firestore: Firestore,
    private readonly collectionName = "tac_seed_ledger",
  ) { super(); }

  async append(entry: Omit<LedgerEntry, "timestamp">): Promise<void> {
    const timestamp = new Date().toISOString();
    await this.firestore.collection(this.collectionName).add(clean({ timestamp, ...entry }));
  }

  async upsert(entry: Omit<LedgerEntry, "timestamp">, key: string): Promise<boolean> {
    const id = createHash("sha256").update(key).digest("hex");
    const reference = this.firestore.collection(this.collectionName).doc(id);
    return this.firestore.runTransaction(async (transaction) => {
      const existing = await transaction.get(reference);
      if (existing.exists) return false;
      transaction.create(reference, clean({
        timestamp: new Date().toISOString(),
        ...entry,
        metadata: { ...entry.metadata, dedupeKey: key },
      }));
      return true;
    });
  }

  async read(limit = 100): Promise<LedgerEntry[]> {
    const snapshot = await this.firestore.collection(this.collectionName)
      .orderBy("timestamp", "desc").limit(Math.min(Math.max(limit, 1), 500)).get();
    return snapshot.docs.map((doc) => doc.data() as LedgerEntry);
  }

  async initialCapital(): Promise<bigint> {
    const snapshot = await this.firestore.collection(this.collectionName).where("type", "==", "DEPOSIT_TO_FUND").get();
    return snapshot.docs.reduce((sum, doc) => sum + BigInt((doc.data() as LedgerEntry).amountJpyc ?? "0"), 0n);
  }
}

export class FirestorePauseStore implements PauseStore {
  constructor(
    private readonly firestore: Firestore,
    private readonly documentPath = "tac_seed_state/pause",
  ) {}

  async read(): Promise<PauseState> {
    const document = await this.firestore.doc(this.documentPath).get();
    if (!document.exists) return { paused: true, updatedAt: new Date(0).toISOString(), reason: "safe default" };
    return document.data() as PauseState;
  }

  async set(paused: boolean, reason?: string): Promise<PauseState> {
    const state = clean({ paused, updatedAt: new Date().toISOString(), reason });
    await this.firestore.doc(this.documentPath).set(state);
    return state;
  }
}

export type PortfolioSnapshot = {
  timestamp: string;
  blockNumber: number;
  wallet: string;
  accountingNavJpyc: string;
  withdrawableNavJpyc: string;
  liquidJpyc: string;
  vaultAssetsJpyc: string;
  vaultRatioBps: string;
  initialCapitalJpyc: string;
  netYieldJpyc: string;
  returnPercent: number | null;
  withdrawablePercent: number;
  gasEth: string;
  autoDepositEnabled: boolean;
  paused: boolean;
  risk: string;
  wallets?: Array<{
    role: "operational" | "legacy" | "treasury";
    wallet: string;
    accountingNavJpyc: string;
    withdrawableNavJpyc: string;
    liquidJpyc: string;
    vaultAssetsJpyc: string;
    vaultSharesJpyc: string;
    gasEth: string;
    status: string;
  }>;
};

export class FirestoreSnapshotStore {
  constructor(private readonly firestore: Firestore) {}

  async setCurrent(snapshot: PortfolioSnapshot): Promise<void> {
    await this.firestore.doc("tac_seed_state/current_portfolio").set(snapshot);
  }

  async getCurrent(): Promise<PortfolioSnapshot | null> {
    const document = await this.firestore.doc("tac_seed_state/current_portfolio").get();
    return document.exists ? document.data() as PortfolioSnapshot : null;
  }

  async setBaseCurrent(snapshot: BaseTreasurySnapshot): Promise<void> {
    const validated = assertBaseSnapshotV1(snapshot);
    const firestore = this.firestore;
    const batch = firestore.batch();
    batch.set(firestore.doc("tac_seed_state/base_current_portfolio"), validated);
    batch.create(firestore.collection("tac_seed_portfolio_history").doc(), validated);
    await batch.commit();
  }

  async getBaseCurrent(): Promise<BaseTreasurySnapshot | null> {
    const document = await this.firestore.doc("tac_seed_state/base_current_portfolio").get();
    if (!document.exists) return null;
    const decoded = readBaseSnapshotDocument(document.data());
    if (decoded.legacy) console.warn(JSON.stringify({ event: "legacy_snapshot_converted", schemaFrom: 0, schemaTo: 1 }));
    return decoded.snapshot;
  }
}

export class FirestoreIndexerCheckpointStore implements BaseIndexerCheckpointStore {
  constructor(
    private readonly firestore: Firestore,
    private readonly documentPath = "tac_seed_state/base_indexer_checkpoint",
  ) {}

  async read(_wallet: string): Promise<BaseIndexerCheckpoint | null> {
    const document = await this.firestore.doc(this.documentPath).get();
    return document.exists ? document.data() as BaseIndexerCheckpoint : null;
  }

  async write(checkpoint: BaseIndexerCheckpoint): Promise<void> {
    await this.firestore.doc(this.documentPath).set(checkpoint);
  }
}

export class FirestoreAlertStateStore implements AlertStateStore {
  constructor(
    private readonly firestore: Firestore,
    private readonly collectionName = "tac_seed_alert_state",
  ) {}

  private reference(key: string) {
    return this.firestore.collection(this.collectionName).doc(createHash("sha256").update(key).digest("hex"));
  }

  async read(key: string): Promise<AlertState | null> {
    const document = await this.reference(key).get();
    return document.exists ? document.data() as AlertState : null;
  }

  async write(key: string, state: AlertState): Promise<void> {
    await this.reference(key).set(state);
  }
}

export function createFirestore(projectId?: string): Firestore {
  return new Firestore(projectId ? { projectId } : undefined);
}
