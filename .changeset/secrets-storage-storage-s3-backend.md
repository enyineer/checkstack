---
"@checkstack/storage-s3-backend": major
---

The S3-compatible adapter is a `RegistryDefinition` on the new storage contract (`label`, `icon`, `Versioned` `config`, async-capable `connect`, `defaultFor`).

BREAKING CHANGES:
- The exported adapter id constant is qualified (`storage-s3.s3`, was the bare id); stored objects and settings are migrated by `@checkstack/storage-backend`.
