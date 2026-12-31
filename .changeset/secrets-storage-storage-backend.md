---
"@checkstack/storage-backend": major
---

Adapters and namespaces sit in owned registries (duplicate ids throw naming both plugins, an uninstalled plugin's adapters and namespaces leave). The platform keeps one pooled connection per adapter while its saved settings are unchanged, replaces it when the settings change on any pod and calls `StorageBackend.close()`; an uninstalled adapter plugin's connection is closed and dropped. The default adapter of a size class is the one that declares `capabilities.defaultFor`. Adapter settings are read through the adapter's own `Versioned`. Migration `0001_qualify_adapter_ids` rewrites the adapter ids of the object index, an in-flight move and pod reports; on start the plugin renames the saved class selection and `adapter.<id>` settings rows (checked on a populated database by `scripts/qualified-adapter-ids-migration.it.test.ts`).

BREAKING CHANGES:
- Persisted adapter ids are qualified (`storage-postgres.postgres`, `storage-local.local`, `storage-s3.s3`); existing rows and settings are migrated.
- `createHeadlessStorageService` takes `owner` (the plugin the process acts for) and returns `{ storage, close }`.
