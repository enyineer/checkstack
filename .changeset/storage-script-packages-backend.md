---
"@checkstack/script-packages-backend": major
---

Script package archives now live in the storage platform (namespace `script-packages`, size class `small`).

BREAKING CHANGES:

- Removed the blob-store contract: `blobStoreExtensionPoint`, `BlobStore`, `BlobStoreExtensionPoint`, `createBlobStoreRegistry` and `BlobStoreRegistry`. A new store is now a storage adapter (see `@checkstack/storage-backend-api`).
- Removed `runStorageMigration`, `resumeCrashedMigration`, `runBlobGc`, `createBlobGcTrigger`, `createBlobGcStateStore` and the `blob-gc` scheduled job. Moving files between adapters and cleaning up unreferenced archives are done by the storage platform.
- `BlobPublisher` is now `find({ integrity })` / `put({ sha256, bytes })` and `BlobIndex.record` takes `sha256` instead of `backend`; `InstallControllerDeps.isMigrationInFlight` was removed.
- Removed the packages `@checkstack/script-packages-store-postgres` and `@checkstack/script-packages-store-s3` (replaced by the storage adapters `storage-postgres-backend` and `storage-s3-backend`).
- The S3 settings are no longer read from `CHECKSTACK_SCRIPT_PACKAGES_S3_*` (set up the S3-compatible adapter in Settings > Platform > Storage). The variables are still read once to import existing archives.

Data is kept. The migration drops `script_package_storage_config` and `script_package_blob_gc_state` (their roles moved to the storage platform), adds `script_package_blob.sha256` and makes `backend` nullable (`legacyBackend`). At startup, one pod imports every existing archive (from the old Postgres table `script_package_blob_data`, or from S3) into the storage platform and records its SHA-256, so every package keeps working with no reinstall. The old tables and objects are left in place. An archive that cannot be read from its old store, or that is missing from storage later, is republished from the registry by the reconcile self-heal.
