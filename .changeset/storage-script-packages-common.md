---
"@checkstack/script-packages-common": major
---

Script package archives now live in the storage platform.

BREAKING CHANGES:

- Removed the procedures `getStorageConfig`, `listStorageBackends`, `setStorageBackend`, `migrateStorage`, `getStorageMigrationState`, `gcBlobs` and `getBlobGcState` (and their AI tools). Use the `storage` plugin: `getOverview`, `selectAdapter`, `startMove`, `runGc`.
- Removed the schemas and types `StorageConfigSchema`, `StorageBackendIdSchema`, `MigrationStatusSchema`, `BlobGcSummarySchema`, `BlobGcStateSchema` and the constant `DEFAULT_BLOB_GC_GRACE_MS` (the grace period is now the storage namespace's).
- The `installNow` result no longer refuses for a running storage migration (there is none).
