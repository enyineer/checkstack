---
"@checkstack/secrets-backend": major
---

The secrets platform consumes the new `@checkstack/secrets-backend-api` contract. A secret backend id is qualified with its plugin and the default backend is declared by `capabilities.default`: the platform names no backend id. The registry rejects an id outside the contributing plugin, a duplicate (naming both plugins), a writability claim without `set` and `delete`, a second or read-only default, and disposes a backend when its plugin is uninstalled. The stored `backend-config` settings row is version 2: its migration rewrites the persisted active backend and last check (`local` to `secrets-backend-local.local`, `vault` to `secrets-backend-vault.vault`), so an existing choice keeps working. Secret reference sources must be the contributing plugin's id (or `<pluginId>.<name>`).

BREAKING CHANGES:
- `secretBackendExtensionPoint`, `secretReferenceExtensionPoint`, `SecretBackend`, `SecretReferenceContributor`, `SecretReferenceCandidate` and `collectSecretReferenceCandidates` moved to `@checkstack/secrets-backend-api` (no re-export). `isBackendWritable` is gone: read `backend.capabilities.write`.
- A backend's `config` is now the stored `Versioned`; the old `config` (form, configure, load, testDraft) is `connection`. `get` returns `{ value, version?, expiresAt? }`, `list({ cursor, limit })` returns `{ items, nextCursor? }`, `label` and `description` are `Text`.
- `createInternalSecretsService({ getLocalBackend })` is `createInternalSecretsService({ getDefaultBackend })`; backend ids are qualified (`secrets-backend-local.local`), which also shows in the `backend` field of secret metadata and the `getBackendConfig` / `setBackendConfig` / `testBackend` ids.
- `@checkstack/secrets-backend-local` and `@checkstack/secrets-backend-vault` moved from `core/` to `plugins/`; their package names are unchanged.
