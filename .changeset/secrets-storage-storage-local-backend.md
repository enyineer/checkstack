---
"@checkstack/storage-local-backend": major
---

The local folder adapter is a `RegistryDefinition` on the new storage contract (`label`, `icon`, `Versioned` `config`, async-capable `connect`, `defaultFor`).

BREAKING CHANGES:
- The exported adapter id constant is qualified (`storage-local.local`, was the bare id); stored objects and settings are migrated by `@checkstack/storage-backend`.
