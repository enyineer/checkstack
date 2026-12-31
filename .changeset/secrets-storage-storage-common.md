---
"@checkstack/storage-common": major
---

Storage adapters are identified by plugin-qualified ids and the default adapter of a size class is declared, not named. `StorageAdapterIdSchema` accepts `<pluginId>.<id>`; `AdapterCapabilities` gains `defaultFor` (the size classes the adapter is the platform default for).

BREAKING CHANGES:
- `DEFAULT_SMALL_ADAPTER_ID` is removed: the adapter that declares `capabilities.defaultFor: ["small"]` is the default.
- Adapter ids on the wire are qualified (`storage-postgres.postgres`, `storage-local.local`, `storage-s3.s3`; were `postgres`, `local`, `s3`), and `capabilities` carries `defaultFor`. The saved class selection, the `adapter.<id>` settings rows and every stored object row are migrated.
