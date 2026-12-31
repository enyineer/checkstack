---
"@checkstack/secrets-backend-vault": major
---

The Vault backend is a `RegistryDefinition` on the new contract: declared read-only `capabilities.write: false`, an id qualified with its plugin, paginated `list`, `connection` (the form) next to a `Versioned` stored `config`, `dispose` that drops the cached session and values, and it now lives under `plugins/`. Its stored connection config is unchanged.

BREAKING CHANGES:
- The backend id is `secrets-backend-vault.vault` (was `vault`); the secrets platform migrates a stored choice.
- The package moved from `core/secrets-backend-vault` to `plugins/secrets-backend-vault`; the package name is unchanged. It depends on `@checkstack/secrets-backend-api` instead of `@checkstack/secrets-backend`.
