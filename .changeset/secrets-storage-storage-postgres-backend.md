---
"@checkstack/storage-postgres-backend": major
---

The Postgres adapter is a `RegistryDefinition` on the new storage contract (`label`, `icon`, `Versioned` `config`, async-capable `connect`, `defaultFor`). It declares `defaultFor: ["small"]`, so it stays the default for small files.

BREAKING CHANGES:
- The exported adapter id constant is qualified (`storage-postgres.postgres`, was the bare id); stored objects and settings are migrated by `@checkstack/storage-backend`.
