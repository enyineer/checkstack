---
"@checkstack/backend-api": major
"@checkstack/cache-api": major
"@checkstack/common": major
"@checkstack/integration-backend": major
"@checkstack/queue-api": major
---

Settings, config schemas, secrets and registries share one shape.

- `defineSettings` (in `@checkstack/common`) declares a plugin setting once (stored shape, version, migrations, default, access, AI descriptions) and emits the get and update procedures; `env.registerSettings` implements them and `coreServices.settings` reads and writes them from a handler.
- `ConfigService` takes one object and a `Versioned`: `get({ id, config })`, `getRedacted`, `set({ id, config, data })`, `delete({ id })`.
- One secret marker, `secret()` / `secret({ id })`; `configSecret` and `configString({ "x-secret": true })` are removed. `coreServices.secrets` (`resolver`, `internal`) replaces the three secret service references.
- Queue plugins, cache plugins and integration providers use `{ id, label, description?, icon?, config: Versioned }`.
- Config schemas are audited at registration in development and test; `createSingleOwnerExtensionPoint`, contributor-attributed contribution errors and `pluginmanager.listExtensionPoints` are new.

BREAKING CHANGES:
- `ConfigService.get/getRedacted/set/delete` take an object (`{ id, config, data }`) instead of positional `(id, schema, version, migrations)`. Wrap the schema, version and migrations in `new Versioned({ version, schema, migrations })`.
- `configSecret(...)` and `configString({ "x-secret": true })` are removed. Use `secret()` (or `secret({ id })` for the extraction channel); stored values are unchanged.
- `secretResolverRef`, `secretAdminRef` and `internalSecretsRef` are replaced by `coreServices.secrets` (`resolver`, `internal`).
- `QueuePlugin` and `CachePlugin`: `displayName` is `label`; `configVersion`, `configSchema` and `migrations` are folded into `config: Versioned`.
- `IntegrationProvider`: `displayName` is `label` and `connectionSchema` is `config`.
- `registerRouter` no longer accepts a router that implements settings procedures emitted by `defineSettings`; the host implements them.
