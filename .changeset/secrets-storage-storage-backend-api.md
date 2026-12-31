---
"@checkstack/storage-backend-api": major
---

`StorageAdapter` is a `RegistryDefinition`: `label` / `description` / `requirements` / `pros` / `cons` are `Text`, `icon`, `config` is a `Versioned` (stored settings migrate through the adapter's own chain), `connect` may return a promise and `StorageBackend` gains an optional `close()`. `RegisteredStorageAdapter` is a branded type only `defineStorageAdapter` produces. The namespace `listReferenced` receives `{ signal, namespace }` and `description` is `Text`. `storageServiceRef` is a service bound to each consuming plugin: the namespace you register is yours.

BREAKING CHANGES:
- `StorageAdapter.displayName` is `label`; `configSchema` is `config: new Versioned({ version: 1, schema })`; `description`, `requirements`, `pros` and `cons` are `Text`; `capabilities` carries `defaultFor`; the adapter `id` is `<pluginId>.<id>` (use `qualifyId`).
- `StorageNamespaceDefinition.listReferenced` is `({ signal, namespace }) => ...` (was zero-argument) and `description` is `Text`. A namespace id must be the registering plugin's id or start with `<pluginId>-`; registering it twice, or another plugin's, throws naming the plugins.
- `RegisteredStorageAdapter` can no longer be built by hand: use `defineStorageAdapter`.
