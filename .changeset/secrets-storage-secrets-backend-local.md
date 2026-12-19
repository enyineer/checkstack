---
"@checkstack/secrets-backend-local": major
---

The default local backend is a `RegistryDefinition` on the new contract: declared `capabilities: { write: true, default: true }`, an id qualified with its plugin, keyset-paginated `list`, and it now lives under `plugins/`. It stays the default backend; the stored choice is migrated by the secrets platform.

BREAKING CHANGES:
- The backend id is `secrets-backend-local.local` (was `local`), also in the `backend` field of the secret metadata it lists.
- The package moved from `core/secrets-backend-local` to `plugins/secrets-backend-local`; the package name is unchanged. It depends on `@checkstack/secrets-backend-api` instead of `@checkstack/secrets-backend`.
