---
"@checkstack/secrets-common": minor
"@checkstack/secrets-backend": minor
"@checkstack/secrets-frontend": minor
"@checkstack/secrets-backend-vault": minor
"@checkstack/secrets-backend-local": patch
"@checkstack/ui": minor
---

Secrets backends are a registry with their own connection forms. Each backend registers:

- a label and a description;
- optionally, a `config` with a zod form (credentials as `field.secret`).

The storage settings drawer renders the chosen backend's form, and the platform packages no longer know about any concrete backend. The Vault form (address, mount, namespace, auth method, role, auth mount and credential) now lives in `secrets-backend-vault`.

Contract changes:

- `getBackendConfig` returns `backends` (with `configured` and `configSchema`) and, for managers, `configs` (stored values and `storedSecretFields`, never a credential).
- `setBackendConfig` takes `{ activeBackend, config? }`, validated against the backend's form, with every issue reported on its field.
- `testBackend` with a `config` is a dry run that tests the draft without saving it.
- Stored backend config is unchanged.

`@checkstack/ui` adds `prepareConfigSubmit` and `configSaveErrors` for editors that render a server-served config form.
