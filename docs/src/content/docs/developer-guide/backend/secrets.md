---
title: "Secrets platform"
description: "How Checkstack manages secrets centrally with pluggable backends, resolves them for runs, and masks their values out of every user-facing output."
---

The Secrets platform is the central, plugin-agnostic home for secrets. Secrets are created and managed in one place, stored by a pluggable backend (a local AES-256-GCM store by default), referenced from descriptors and configs via `${{ secrets.NAME }}`, and resolved on demand by any plugin through a service reference. No endpoint ever returns a secret value to a browser, and a Jenkins-style masking layer redacts known secret values out of any output before it is persisted or returned.

This page covers the backend extension point, `${{ secrets.NAME }}` / `secret()` resolution, the `secretEnv` mapping, the masking guarantee and its limit, and the Vault backend. Satellite delivery, internal secrets and the test panel are in [Secrets internals](/checkstack/developer-guide/internals/secrets/).

## Packages

- `@checkstack/secrets-common` - schemas (`secretNameSchema`, the `${{ secrets.NAME }}` template, the secret metadata DTO, the secret to env mapping, the backend-config DTOs), the oRPC contract, the `secrets.secret.read` / `secrets.secret.manage` / `secrets.secret-reference.operate` access rules, the pure secret-reference write authorization (`authorizeSecretReferences`), the `secrets.secret.changed` hook id, and the pure masking utilities (`maskSecrets`, `maskSecretsDeep`, `maskScriptRunOutput`).
- `@checkstack/secrets-backend-api` - the contract other plugins import: `SecretBackend` (a `RegistryDefinition`) with `secretBackendExtensionPoint`, and `SecretReferenceContributor` with `secretReferenceExtensionPoint` plus the pure `collectSecretReferenceCandidates` helper. It also has `assertSettingsSecretUse`: call it before you save or test connection settings with secrets (a storage, a phone provider, a speech server), so a saved secret does not follow a changed `x-destination` field unless the caller may use secrets. No implementation.
- `@checkstack/secrets-backend` - the backend registry, the promoted schema-driven resolver (`resolveSecretsBySchema`), the cross-plugin `coreServices.secrets` facade (`resolver` / `internal`) / `internalSecretsRef` services, the run-scoped `SecretMaskingContext`, the `secrets.secret.changed` hook emitter, the active-backend selection (persisted via `ConfigService`), and the RPC router.
- `@checkstack/secrets-backend-local` (`plugins/secrets-backend-local`) - the default backend: AES-256-GCM values in the `secrets` table. Owns the table (promoted from gitops).
- `@checkstack/secrets-backend-vault` (`plugins/secrets-backend-vault`) - the HashiCorp Vault backend (optional / opt-in). Owns a name → KV v2 path index table.
- `@checkstack/secrets-frontend` - the admin Settings page (create / replace / delete, a strip that names the store and the page that changes it, values write-only).

## Backend extension point

A secret backend plugin depends on `@checkstack/secrets-backend-api` only (never on `@checkstack/secrets-backend`) and registers a `SecretBackend` with `secretBackendExtensionPoint`. The backend is a `RegistryDefinition` without `config`: `label`, `description` and `icon` are what people see, and a backend that needs settings declares them as `connection`.

```ts
interface SecretBackend
  extends Omit<RegistryDefinition<unknown, SecretBackendCapabilities>, "config"> {
  /** Your local id (`local`); stored as `<pluginId>.<id>` (`secrets-backend-local.local`). */
  id: string;
  label: Text; // "Local encrypted store"
  capabilities: {
    write: boolean; // set + delete are implemented, Checkstack may write
    isDefault: boolean; // the platform default (at most one, must be writable)
    versions: boolean;
    rotate: boolean;
  };
  get(input: { name: string; signal?: AbortSignal }): Promise<{ value: string; version?: string; expiresAt?: Date } | undefined>;
  set?(input: { name: string; value: string; description?: string; createdBy?: string }): Promise<void>;
  delete?(input: { name: string }): Promise<void>;
  /** Metadata only, NEVER values. Paginated: a Vault mount can hold thousands of keys. */
  list(input: { cursor?: string; limit: number; signal?: AbortSignal }): Promise<{ items: SecretMetadata[]; nextCursor?: string }>;
  testConnection?(): Promise<ConnectionTestOutcome>;
  /** A backend with a connection (an external store) describes it here. */
  connection?: SecretBackendConnection;
  /** Release caches and sessions when the plugin is uninstalled. */
  dispose?(): Promise<void> | void;
}

interface SecretBackendConnection {
  /** zod + field.* hints; credentials are `field.secret`. */
  form: FormDefinition;
  /** Store validated values. A secret left out is kept; `clearSecrets` lists the cleared ones. */
  configure(input: { values: Record<string, unknown>; clearSecrets: string[] }): Promise<void>;
  /** The stored values WITHOUT secrets, plus which secret fields are stored. */
  load(): Promise<{ values: Record<string, unknown>; storedSecretFields: string[] } | undefined>;
  /** Check a draft without saving it (the `testBackend` dry run). */
  testConnection?(input: { values: Record<string, unknown> }): Promise<ConnectionTestOutcome>;
}
```

A minimal read-through backend:

```ts
import { secretBackendExtensionPoint } from "@checkstack/secrets-backend-api";

env.getExtensionPoint(secretBackendExtensionPoint).register({
  id: "acme", // stored as "<your plugin id>.acme"
  label: "Acme vault",
  capabilities: { write: false, isDefault: false, versions: false, rotate: false },
  get: async ({ name }) => ({ value: await acme.read({ name }) }),
  list: async ({ cursor, limit }) => acme.listMetadata({ cursor, limit }),
});
```

Rules the registry enforces at registration, with the error naming the contributing plugin:

- The host qualifies your local id with your plugin id (`<pluginId>.<id>`); an id in another plugin's namespace is rejected, and so is a duplicate.
- Writability is DECLARED: `capabilities.write` requires both `set` and `delete`, and `set` / `delete` without the flag are rejected. The platform never infers it from which methods exist.
- The default backend is DECLARED with `capabilities.isDefault` (the local store does). At most one backend may be the default, and it must be writable: platform-internal secrets (`coreServices.secrets.internal`) always use it. The platform names no backend id.
- An uninstalled plugin's backend is removed and `dispose()` runs.

The active backend id is persisted (Settings > Organization > Secrets) in the `backend-config` settings row, version 2. Version 1 rows named a backend by its bare id (`local`, `vault`); the settings migration rewrites them to the qualified ids (`secrets-backend-local.local`, `secrets-backend-vault.vault`), so an existing choice survives. When nothing is stored, or the stored backend's plugin is gone, the backend that declares `capabilities.isDefault` is used. Read-through backends implement `get` / `list` plus the optional `testConnection` and `connection`. The secrets platform (`secrets-common`, `secrets-frontend`) names no concrete backend: `getBackendConfig` serves every registered backend with its label and its `connection.form` as JSON Schema, and the storage backend setup page (`/settings/secrets/backend/setup`, built on the connector setup kit) renders that form as sections. The same form validates `setBackendConfig` (a `CONFIG_VALIDATION` error with every issue keyed by field) and the AI dry run (the `secrets.backends` config registry). A guard test (`scripts/secrets-platform-backend-neutral.test.ts`) fails when a backend's name appears in the platform packages. Switching the active backend re-routes resolution dynamically (see `createActiveBackendStore`). Secrets are NOT copied between backends: the old backend keeps its secrets untouched, but every `${{ secrets.NAME }}` reference now resolves in the new one.

## The secrets.secret.changed hook

`secrets.secret.changed` carries `{ name, change }` where `change` is `created`, `rotated` or `deleted` today (`SECRET_CHANGE_KINDS` in `@checkstack/secrets-common`). The set can grow: the payload types `change` as an open string, and a subscriber MUST ignore a value it does not know instead of throwing or treating it as one of the three.

```ts
onHook({
  hook: secretsChangedHook,
  listener: async ({ name, change }) => {
    if (change !== "rotated" && change !== "deleted") return; // ignore unknown kinds
    await resyncReferences({ name });
  },
  // Writes to the database: one pod does it, and it is retried.
  options: { mode: "work-queue", workerGroup: "my-secret-resync", staleAfterSeconds: "never" },
});
```

## Lifecycle announcements

Every secret write also announces `core.resource.created`, `core.resource.updated` or `core.resource.deleted` for `secretsResourceTypes.secret`. The resource id is the secret NAME (the key its team grants use); a value never travels on a hook. A first write is `created`, a rotation is `updated` with `changedFields: ["value"]`, and a delete is `deleted`. `updateSecretPolicy` and `markSecretRotated` announce `updated` with `["rotateEveryDays"]` and `["rotatedAt"]`. All value writes funnel through the admin service, so the UI, the agent and the GitOps proxy announce identically. `secrets.secret.changed` stays for subscribers that care about the `change` kind (the old id `secrets.secret.changed` is still drained).

```ts
onHook({
  hook: coreHooks.resourceUpdated,
  listener: async ({ resourceType, ids, changedFields }) => {
    if (resourceType !== secretsResourceTypes.secret) return;
    if (!changedFields?.includes("value")) return;
    await recheckReferences({ names: ids });
  },
  options: { mode: "work-queue", workerGroup: "my-secret-recheck", staleAfterSeconds: "never" },
});
```

## Vault backend

`@checkstack/secrets-backend-vault` is an optional, opt-in `SecretBackend` against HashiCorp Vault. Install the plugin and select HashiCorp Vault as the active backend. Its connection form (`vaultConfigForm` in the plugin) has the address, KV mount, namespace (advanced), auth method (token, AppRole, OIDC / JWT), role and auth mount (hidden for token auth) and the write-only credential. The folder (default `checkstack`) and the key (default `value`) say where in the mount the secrets are.

- **Auth:** token, AppRole (`role_id` + `secret_id`), and OIDC/JWT (`role` + JWT) are all supported. The client logs in once, caches the session until the lease TTL (capped), and logs in again on expiry. When Vault ends a session early (a revoked lease), the first refused read logs in again and is repeated once.
- **Reads:** `get({ name })` reads the KV v2 secret `<mount>/<folder>/<NAME>` and returns the value of the configured key. A row in the plugin's `secret_index` table overrides the path and key of one name. `list({ cursor, limit })` returns the names in the folder, NEVER values, with `timesUnknown: true` because Vault's listing has no dates. Vault is read-through (`capabilities.write: false`, no `set` / `delete`).
- **Caching:** resolved values are cached in memory with a capped TTL so rotated values are re-read. The stored settings are read on every use, so a changed address or credential ends the session and drops the cached values on every pod. Nothing is persisted to disk.
- **Time limit:** each request may take 10 seconds. After one that was never answered, reads fail at once for 10 seconds, so checks do not queue up behind an unreachable Vault.
- **`testBackend`** signs in, looks into the folder and returns status only. With a `config` it is a dry run: the draft is validated against the form, then tested without saving it or recording a last check.
- **Stored credential:** a blank credential uses the stored one only while the address, namespace, sign-in method and auth mount are unchanged. Otherwise a test and a save both ask for it again. The host does this for every backend: mark each such field of your form with `destination: true`.

> [!IMPORTANT]
> **Bootstrapping the Vault auth credential (the chicken/egg).** The Vault auth secret (token / AppRole `secret_id` / OIDC JWT) cannot live in Vault. It is stored as a `secret()` field in the Vault backend's own `ConfigService` config, so it is encrypted at rest with the platform AES-GCM master key (env-provided, `ENCRYPTION_MASTER_KEY`) and stripped by `getRedacted`. It is write-only over the API (`setBackendConfig`), never returned in any DTO, and never logged.

## Resolving secrets from another plugin

Consumer plugins inject `coreServices.secrets` (one facade) and use its `resolver` to resolve `${{ secrets.NAME }}` in `secret()` fields on demand:

```ts
import { coreServices } from "@checkstack/backend-api";

env.registerInit({
  deps: { secrets: coreServices.secrets },
  init: async ({ secrets }) => {
    const { resolved, warnings } = await secrets.resolver.resolveBySchema({
      value,
      schema,
    });
  },
});
```

`secrets.resolver` is backend-only. Its `resolveSecret`, `resolveBySchema` and `resolveForRun` methods return values and MUST NOT be exposed to a browser. GitOps consumes it instead of reading its own table. `secrets.internal` (`set`, `get`, `delete` by `parts`) is the store the extraction channel uses.

## Who may reference a secret

A `${{ secrets.NAME }}` reference is resolved at run time with no notion of who wrote it, so whoever can save a reference can make a run use that secret (and, with a script or a URL they control, exfiltrate it). The reference is therefore authorized when the configuration that carries it is SAVED:

- Only references **newly added** compared to the stored version are checked. Existing configurations keep saving and running untouched; there is no run-time enforcement. Health checks and automations check a reference they already have again when another field, step, address or script uses it.
- A newly added reference is allowed when the caller holds the **global manage rule of the resource being saved** (for example `healthcheck.healthcheck.manage` for a health check, `automation.automation.manage` for an automation), or holds **`secrets.secret-reference.operate`** ("Reference secrets in configurations you author"). Wildcard admins pass naturally. The rule is NOT default-granted.
- Otherwise the write fails with `FORBIDDEN`, naming every rejected secret. Team-scoped managers (a team grant, no global rule) need `secrets.secret-reference.operate` to add references.
- Trusted service principals (GitOps apply, S2S) are allowed: GitOps repository contributors are trusted to the same degree as the platform itself.

The decision is a pure, platform-owned function in `@checkstack/secrets-common`. The secrets platform never imports a domain package: each owning plugin calls it from its own create/update handler and supplies its own "caller holds the global manage rule" verdict.

```ts
import { authorizeSecretReferences } from "@checkstack/secrets-common";

const verdict = authorizeSecretReferences({
  principal: context.user,
  holdsGlobalManage: hasGlobalFooManage(context.user),
  previous: stored?.config, // undefined on create
  next: input.config,
});
if (!verdict.allowed) {
  throw new ORPCError("FORBIDDEN", { message: verdict.message });
}
```

References are collected schema-free: every `${{ secrets.NAME }}` template anywhere in the value, plus bare secret names inside any `secretEnv` mapping. Health checks (`createConfiguration`, `updateConfiguration`, `createAndAssign`) and automations (`createAutomation`, `updateAutomation`, which covers script actions' `secretEnv`) enforce it today. Telemetry sources (`createSource`, `updateSource`, `testSourceConfig`, `testExistingSource`) enforce it too, for a test as for a save. Integration connections are managed with the global `integration.integration.manage` rule only, so their writers always hold global manage.

### Kept secrets and destination changes

The configuration editor round-trips a redacted config, so a blank or absent `secret()` field means "keep the stored value". Without a guard, a team-scoped manager could change where a check connects while keeping a credential they never saw, and the platform would send it to the new destination. Saving (`updateConfiguration`) and testing (`testNow`) an existing health check therefore apply a second handler-enforced rule:

- Plugins mark every field that defines where a probe connects or sends credentials with the `x-destination` metadata: hosts, URLs, base URLs, ports, and proxy URLs. Mark them in every strategy and collector config schema that also has `x-secret` fields.
- An address that receives the check's credentials but that the collector renders itself while it runs, such as the URL of a flow step, gets `x-step-destination` instead. It follows the same rule here, but the execution engine does not compare it with the allowed hosts: the collector must do that (see [Templated addresses](#templated-addresses)).
- Using a stored secret somewhere new needs the global `healthcheck.healthcheck.manage` rule, `secrets.secret-reference.operate` (or `*`), or a trusted service (GitOps apply, S2S). New means: a destination changed while a stored `secret()` value is kept (blank or absent, or a `${{ secrets.NAME }}` reference sent back unchanged); a stored value or reference is put into another field, another collector or a check of another type; or a script, step or header changed that can read a secret from the same collector's `secretEnv`.
- Otherwise the call fails with `FORBIDDEN` and a message such as "Re-enter password when changing host". The error data lists the field paths (`secretFields`, `destinationFields`, for example `config.password` and `collectors[<entryId>].url`).
- Re-entering the secret (a non-blank value) or clearing it passes. Other edits are unaffected, and an exact copy of a collector is no new use.
- The check spans the whole configuration, because a secret in one scope can be sent to a destination in another: the HTTP strategy's bearer token goes to the HTTP request collector's `url`. A new collector entry's destination counts as changed.
- Destination values compare raw: a templated value such as `{{ environment.host }}` only counts as changed when its text changes. A blank value equals the field's schema default. Who may change the values behind a template is a different question: see [Templated addresses](#templated-addresses).

```ts
import { configNumber, configString, secret } from "@checkstack/common";

export const fooConfigSchema = baseStrategyConfigSchema.extend({
  host: configString({ "x-templatable": true, "x-destination": true }),
  port: configNumber({ "x-destination": true }).int().default(5432),
  password: secret({ id: "password" }),
});
```

Telemetry sources follow the same rule with their own global rule (`telemetry.source.manage`): a source type marks its address with `x-destination`, and a stored secret is neither saved nor tested with another address (`core/telemetry-backend/src/source-secret-access.ts`).

For health checks the decision is a pure function (`resolveDestinationSecretAccess` in `core/healthcheck-backend/src/destination-secret-access.ts`) pinned by behavioral tests, and is documented on the procedure through its `accessNote`.

Connections, notification channels and the Vault store keep a narrower rule that applies to every caller: when an `x-destination` field changes, the stored secret has to be given again. Use `assertKeptSecretsStayWithDestination` from `@checkstack/secrets-backend-api`, which refuses the save at the secret field. `scripts/secret-destination-marks.test.ts` fails on an address next to a secret that has no marker.

#### Templated addresses

`{{ environment.* }}` and `{{ system.metadata.* }}` are filled in per run with fields that other people may edit: a system's fields belong to whoever manages that system. A check with a credential and a templated address can therefore list the hosts it may connect to. Add the shared field to every strategy that has both:

```ts
import {
  allowedHostsConfig,
  baseStrategyConfigSchema,
} from "@checkstack/healthcheck-backend-api";

export const myConfigSchema = baseStrategyConfigSchema.extend({
  host: configString({ "x-templatable": true, "x-destination": true }),
  password: secret({ id: "password" }),
  ...allowedHostsConfig,
});
```

The execution engine, on the core and on satellites, compares every rendered `x-destination` text of the strategy and of its collectors with the list and fails the run before it connects. When your strategy connects to an address that no such field holds, such as a redirect or a step, call `assertAllowedHost({ allowedHosts: allowedHostsOf({ config }), address })` yourself. A check without a list is not restricted, but one that combines a credential with a template in its host cannot be created, edited or tested until the list is filled in (`findMissingAllowedHosts`, enforced in the one write path of health checks). A text field named `url` counts as an address there even without the marker, because the steps of a flow render their own templates. The list is a destination field too, so changing it asks for the credentials again.

#### Use the shared rule in your plugin

Every plugin that stores a config with secrets and an address needs this rule, for saving AND for testing a draft. Do not write your own comparison: `@checkstack/secrets-common` has it as pure functions.

```ts
import { ORPCError } from "@orpc/server";
import { authorizeStoredSecretUse } from "@checkstack/secrets-common";

const verdict = authorizeStoredSecretUse({
  principal: context.user,
  // Decided by your plugin: the GLOBAL manage rule of the thing being saved.
  holdsGlobalManage,
  // Everything whose secrets and addresses can meet goes into ONE call.
  scopes: [{ path: "config", schema: provider.config.schema, stored, incoming }],
  // Only when you keep secrets behind markers of your own.
  isStoredHandle: (value) => value.startsWith("__mymarker__:"),
});
if (!verdict.allowed) {
  throw new ORPCError("FORBIDDEN", { message: verdict.message, data: verdict });
}
```

It refuses three things, unless the caller is a service, holds your global manage rule or holds `secrets.secret-reference.operate`:

| Kind | What happened |
| --- | --- |
| `destination` | An `x-destination` or `x-step-destination` field changed while a stored secret is kept (blank, a marker, or the same `${{ secrets.NAME }}` reference) |
| `moved` | A reference or marker is in a field that did not hold it before, also at an unchanged address |
| `code` | Text in a scope with a `secretEnv` mapping changed: a script body, a step, a header. Numbers, switches and fixed choices do not count |

- Pass the SAVED value as `stored`, migrated to the current schema. Pass `undefined` for a new entry, or when the saved one was of another type.
- Pass scopes that never share a secret (two automation steps) in separate calls.
- When you can only read the stored config without its secrets, wrap it with `withStoredSecrets({ values, storedSecretFields })`.
- When nobody may skip re-entering the secret, call `findStoredSecretRedirects` and refuse on any result; `formatStoredSecretRedirects` gives the text.

## Secret to env-var injection for scripts

A script-running consumer declares a least-privilege `secretEnv` allowlist on its config (validated by `secretEnvMappingSchema`):

```ts
import { secretEnvMappingSchema } from "@checkstack/secrets-common";

const config = z.object({
  script: z.string(),
  // { ENV_NAME: "${{ secrets.NAME }}" }. `x-secret-env` makes the editor
  // render the secret -> env mapping picker with name autocomplete.
  secretEnv: withConfigMeta({
    schema: secretEnvMappingSchema,
    meta: { "x-secret-env": true },
  }).optional(),
});
```

The canonical (stored and serialized) form of each mapping value is the `${{ secrets.NAME }}` template, which the UI picker shows and writes by secret name. As a forgiving input, `secretEnvMappingSchema` also accepts a **bare secret name** as a value (e.g. authored via YAML shorthand `secretEnv: { API_TOKEN: jira_token }`, or legacy data) and normalizes it to the canonical `${{ secrets.NAME }}` template on parse - so downstream resolution, placeholder building, and masking (which parse the template) keep working unchanged. Only a pure secret reference (a whole-value or inline `${{ secrets.NAME }}` template) or a pure bare secret name is accepted; a value that is neither is rejected. The bare-name display tolerance lives in the UI's `parseSecretName` too, so the picker shows the same name for both forms.

At execution the action resolves ONLY the declared secrets via `secrets.resolver.resolveForRun({ secretEnv })`, which returns the concrete env map plus a run-scoped `SecretMaskingContext`. The resolved values are injected into the runner env for that run only (the ESM runner gained a per-run `env` option; the shell runner already had one) and are never persisted. The script reads them as `process.env.ENV_NAME` (TypeScript) or `$ENV_NAME` (shell). A referenced secret that cannot resolve fails the run with a clear error rather than running without it. There is no ambient access; only the named secrets are resolved and injected.

The automation `run_script` / `run_shell` actions implement this on the central backend. Healthcheck collectors carry the `secretEnv` field too; they are resolved + injected both when a check runs centrally (the queue executor) and when it runs on a satellite (see [Satellite just-in-time delivery](/checkstack/developer-guide/internals/secrets/#satellite-just-in-time-delivery)).

## The three secret mechanisms (choose deliberately)

A secret rides a plugin config in exactly ONE of three ways. Picking the wrong one is the single most common source of duplicated secret code, so choose by the question **"who reads this config, and where?"**

| Mechanism | Declared with | At rest the field holds | Resolved by | Use when |
| --- | --- | --- | --- | --- |
| **ConfigService encryption** | `secret()` on a `ConfigService`-stored schema | the value, AES-GCM encrypted IN PLACE | `ConfigService.get` (decrypts); `getRedacted` strips it, at any depth | only the OWNING backend ever reads the config (auth providers, notification / queue / cache backends, the Vault backend's own auth credential) |
| **Reference** | `secret()` holding `${{ secrets.NAME }}` | a pointer to a platform-managed named secret | `coreServices.secrets.resolver` against the ACTIVE backend (local or Vault) | the value should live in the central Secrets store / Vault and be shared and rotated independently (`secretEnv` env-mapping is this) |
| **Extraction channel** | `secret()`, better `secret({ id })`, on a strategy, collector, provider or action schema | an OPAQUE marker; the value moves to an internal secret keyed by `id` | the shared `ConfigSecretChannel` (`coreServices.secrets.internal`, or a reference through `coreServices.secrets.resolver`) | the config is RELAYED (to a satellite), PROJECTED (to AI tools), or DIFFED (gitops), so inline ciphertext would leak or break (health-check strategy / collector credentials, integration connection credentials, automation action config) |

The deciding question for extraction-vs-encryption is **"does anything other than the owning backend read this config?"** If the config is relayed, projected, or diffed, inline ciphertext is wrong, so EXTRACT. If only the owning backend decrypts it in place, ConfigService encryption is simpler and correct. Never re-implement extraction inside a plugin; bind the shared channel (see [Secrets internals](/checkstack/developer-guide/internals/secrets/)).

> [!IMPORTANT]
> There is ONE marker, `secret()`. The schema's owner decides the mechanism: a schema you store with `ConfigService` is encrypted in place, and the config of a health check strategy or collector, an integration provider or an automation action goes through the extraction channel. There the `id` keys the stored value. Without one the field path is the id, so renaming the field would lose the value: give every such secret an explicit `id`.

## Config-secret extraction channel (`secret({ id })`)

The extraction channel is ONE shared, domain-agnostic service, `ConfigSecretChannel` in `@checkstack/secrets-backend`. Health-checks and integrations both BIND it to their own scope; neither re-implements the walk.

### The primitive

Declare an extraction-channel secret with `secret({ id })` (from `@checkstack/common`). The `id` is a STABLE identifier that keys the internal secret independently of the field name or position, so renaming or reordering a field never orphans its value:

```ts
import { secret } from "@checkstack/common";

const strategyConfig = z.object({
  host: z.string(),
  // Extracted into an internal secret keyed by "password"; the stored config
  // keeps only a marker. `id` must be non-empty and unique within the schema.
  password: secret({ id: "password" }).optional(),
});
```

The `id` MUST be unique within a schema, and the secret must sit at a fixed field of a plain object, at any depth. A secret inside an array, record, tuple, map or intersection is rejected: the key has no element index, so the entries would overwrite each other. `validateSecretIds({ schema, label })` enforces both at plugin registration, so a misconfigured schema fails boot rather than mis-keying at run time.

## Team ownership

`secrets.secret` is a team-scopable resource type (`secretsResourceTypes.secret`), keyed by the secret NAME. The owner team is a relation-tuple grant, not a column:

| Procedure | `instanceAccess` |
| --- | --- |
| `createSecret` | `{ by: "create", teamIdParam: "teamId", idField: "name" }` - a create-capability grant (or the global manage rule) authorizes it and the owning team is granted on the new name |
| `setSecret`, `updateSecretPolicy`, `markSecretRotated`, `deleteSecret` | `{ by: "id", idParam: "name" }` |
| `listSecrets`, `listSecretNames`, `getSecretUsage`, `getBackendConfig` | `{ by: "type" }` |
| `setBackendConfig`, `testBackend` | `{ by: "global" }` (instance-wide storage, admins only) |

Deleting a secret (through the platform or a GitOps proxy) removes its relation tuples and its policy row in the admin-service write lifecycle, so no grant outlives its secret. Teams render grants by name through the `secrets.secret` resource resolver.

## Rotation policy

Each secret may carry `rotateEveryDays` (1 to 3650, or `null`). Checkstack stores it with `rotatedAt` in its own `secret_policy` table, never in the backend:

```ts
computeSecretRotation({ rotateEveryDays: 90, rotatedAt, now });
// -> { status: "ok" | "due" | "overdue" | "unknown" | "none", nextRotationAt }
```

A secret is `due` inside the last 10% of its interval (at least one day) and `overdue` after it. `setSecret` records a rotation. For a read-through backend such as Vault, values change outside Checkstack, so its timestamps are not a rotation signal: the status stays `unknown` until someone records a rotation with `markSecretRotated`. A writable backend without a record falls back to the secret's `updatedAt`.

## Reporting secret references

The secrets platform owns `secretReferenceExtensionPoint` (defined in `@checkstack/secrets-backend-api`); every plugin that stores `${{ secrets.NAME }}` references contributes a `SecretReferenceContributor` from its own `init`. The platform imports no domain plugin. Contributors today: health checks, automations, integration connections, telemetry sources and GitOps provenance.

```ts
import {
  collectSecretReferenceCandidates,
  secretReferenceExtensionPoint,
} from "@checkstack/secrets-backend-api";

env.getExtensionPoint(secretReferenceExtensionPoint).register(
  {
    // Your plugin's id, or `<pluginId>.<name>`; the registry rejects another plugin's.
    id: "automation",
    // A `Text`: a plain string or a message reference.
    label: "Automation",
    // Read rule guarding the referencing objects, checked per object id.
    access: { pluginMetadata, rule: automationAccess.read },
    async listReferences({ secretNames }) {
      const rows = await db
        .select({ id: t.id, name: t.name, definition: t.definition })
        .from(t);
      return collectSecretReferenceCandidates({
        objects: rows.map((r) => ({ id: r.id, name: r.name, value: r.definition })),
        objectType: automationResourceTypes.automation,
        secretNames,
      });
    },
  },
);
```

Rules for a contributor:

- Read shared storage (your own Postgres tables, compute-on-read), so every pod answers the same. Do not add a pod-local cache.
- Return EVERY reference. `aggregateSecretUsage` filters per caller: references to objects the caller may read (global rule or a team grant on the object id) are listed, the rest only add to `hiddenCounts`. A contributor cannot leak names by forgetting a check.
- Never report platform-internal markers (inline credential refs). `collectSecretReferenceCandidates` only matches templates and bare names inside a `secretEnv` mapping, with the field path.
- A contributor that throws is isolated and listed in `inaccessibleSources`.

`deleteSecret` refuses (CONFLICT) while a secret has any visible or hidden reference, or while any source could not be checked, unless the caller passes `force: true`.

### Indexed reads

Contributors must not scan whole tables on every usage call. The health-check, automation and telemetry tables carry a generated `references_secrets` boolean column (true when the stored JSON mentions `secrets.` or a `secretEnv` mapping, a cheap superset of real references) with a partial index, and their contributors filter on it:

```ts
const rows = await db
  .select({ id: t.id, name: t.name, value: t.definition })
  .from(t)
  .where(eq(t.referencesSecrets, true));
```

New contributors storing references in a JSON column should follow the same pattern with a generated migration.

## Inside the platform

To change the platform itself, read [Secrets internals](/checkstack/developer-guide/internals/secrets/).
