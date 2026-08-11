import type { TacConfig } from "./config.js";
import { createFirestore, FirestoreLedgerStore, FirestorePauseStore, FirestoreSnapshotStore } from "./firestore-stores.js";
import { FileLedgerStore, type LedgerStore } from "./ledger.js";
import { FilePauseStore, type PauseStore } from "./pause-store.js";

export type Stores = {
  ledger: LedgerStore;
  pause: PauseStore;
  snapshots?: FirestoreSnapshotStore;
};

export function createStores(config: TacConfig): Stores {
  if (config.storeMode === "firestore") {
    const firestore = createFirestore(config.gcpProjectId);
    return {
      ledger: new FirestoreLedgerStore(firestore, config.firestoreLedgerCollection),
      pause: new FirestorePauseStore(firestore, config.firestorePauseDocument),
      snapshots: new FirestoreSnapshotStore(firestore),
    };
  }
  return {
    ledger: new FileLedgerStore(config.ledgerPath),
    pause: new FilePauseStore(config.statePath),
  };
}
