import type { TacConfig } from "./config.js";
import { createFirestore, FirestoreAlertStateStore, FirestoreIndexerCheckpointStore, FirestoreLedgerStore, FirestorePauseStore, FirestoreSnapshotStore } from "./firestore-stores.js";
import { FileLedgerStore, type LedgerStore } from "./ledger.js";
import { FilePauseStore, type PauseStore } from "./pause-store.js";
import type { BaseIndexerCheckpointStore } from "../base/transaction-indexer.js";
import type { AlertStateStore } from "../monitoring/alerts.js";

export type Stores = {
  ledger: LedgerStore;
  pause: PauseStore;
  snapshots?: FirestoreSnapshotStore;
  indexerCheckpoints?: BaseIndexerCheckpointStore;
  alerts?: AlertStateStore;
};

export function createStores(config: TacConfig): Stores {
  if (config.storeMode === "firestore") {
    const firestore = createFirestore(config.gcpProjectId);
    return {
      ledger: new FirestoreLedgerStore(firestore, config.firestoreLedgerCollection),
      pause: new FirestorePauseStore(firestore, config.firestorePauseDocument),
      snapshots: new FirestoreSnapshotStore(firestore),
      indexerCheckpoints: new FirestoreIndexerCheckpointStore(firestore),
      alerts: new FirestoreAlertStateStore(firestore),
    };
  }
  return {
    ledger: new FileLedgerStore(config.ledgerPath),
    pause: new FilePauseStore(config.statePath),
  };
}
