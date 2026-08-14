import type { TacConfig } from "./config.js";
import { createFirestore, FirestoreIndexerCheckpointStore, FirestoreLedgerStore, FirestorePauseStore, FirestoreSnapshotStore } from "./firestore-stores.js";
import { FileLedgerStore, type LedgerStore } from "./ledger.js";
import { FilePauseStore, type PauseStore } from "./pause-store.js";
import type { BaseIndexerCheckpointStore } from "../base/transaction-indexer.js";

export type Stores = {
  ledger: LedgerStore;
  pause: PauseStore;
  snapshots?: FirestoreSnapshotStore;
  indexerCheckpoints?: BaseIndexerCheckpointStore;
};

export function createStores(config: TacConfig): Stores {
  if (config.storeMode === "firestore") {
    const firestore = createFirestore(config.gcpProjectId);
    return {
      ledger: new FirestoreLedgerStore(firestore, config.firestoreLedgerCollection),
      pause: new FirestorePauseStore(firestore, config.firestorePauseDocument),
      snapshots: new FirestoreSnapshotStore(firestore),
      indexerCheckpoints: new FirestoreIndexerCheckpointStore(firestore),
    };
  }
  return {
    ledger: new FileLedgerStore(config.ledgerPath),
    pause: new FilePauseStore(config.statePath),
  };
}
