---
"@checkstack/storage-backend": patch
---

The speech prefetch init container now finds the large-file storage an administrator configured before storage adapter ids were qualified. After an upgrade the saved selection and adapter settings still name the adapter by its bare id (`local`, `s3`) until the upgraded app starts and renames them, so a prefetch that ran first saw no usable storage and downloaded the models on every pod instead of filling the shared storage. The headless storage service now resolves a bare id to the one installed adapter it names, read-only (it never rewrites the settings).
