import { legacyGone, type LegacyApi } from "@checkstack/backend-api";

const movedToStorage = legacyGone({
  message:
    "Package archives moved to the storage platform in Checkstack 1.0. Existing archives were moved for you. Use storage.getOverview to see where files are kept, storage.selectAdapter and storage.startMove to change it, and storage.runGc to clean up.",
});

/** 0.x calls to the unversioned API path (see `LegacyApi` in backend-api). */
export const legacyApi: LegacyApi = {
  getStorageConfig: movedToStorage,
  listStorageBackends: movedToStorage,
  setStorageBackend: movedToStorage,
  migrateStorage: movedToStorage,
  getStorageMigrationState: movedToStorage,
  gcBlobs: movedToStorage,
  getBlobGcState: movedToStorage,
};
