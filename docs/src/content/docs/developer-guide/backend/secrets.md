---
title: "Secrets platform"
description: "How Checkstack manages secrets centrally with pluggable backends, resolves them for runs, and masks their values out of every user-facing output."
---

The Secrets platform is the central, plugin-agnostic home for secrets. Secrets are created and managed in one place, stored by a pluggable backend (a local AES-256-GCM store by default), referenced from descriptors and configs via `${{ secrets.NAME }}`, and resolved on demand by any plugin through a service reference. No endpoint ever returns a secret value to a browser, and a Jenkins-style masking layer redacts known secret values out of any output before it is persisted or returned.

This page is the canonical contract for the platform. It covers the backend extension point, `${{ secrets.NAME }}` / `secret()` resolution, the `secretEnv` env-mapping with least-privilege injection, the masking guarantee (and its documented limit), satellite just-in-time delivery, the Vault backend, internal secrets, and the test-panel behavior.

> [!NOTE]
> Satellite-direct-Vault (a satellite reading Vault itself for core-unreachable topologies) is a deferred follow-up; core-mediated delivery is the default and already routes through whichever backend is active, including Vault.

## Packages

- `@checkstack/secrets-common` - schemas (`secretNameSchema`, the `${{ secrets.NAME }}` template, the secret metadata DTO, the secret to env mapping, the backend-config DTOs), the oRPC contract, the `secrets.secret.read` / `secrets.secret.manage` / `secrets.secret-reference.operate` access rules, the pure secret-reference write authorization (`authorizeSecretReferences`), the `secrets.secret.changed` hook id, and the pure masking utilities (`maskSecrets`, `maskSecretsDeep`, `maskScriptRunOutput`).
- `@checkstack/secrets-backend-api` - the contract other plugins import: `SecretBackend` (a `RegistryDefinition`) with `secretBackendExtensionPoint`, and `SecretReferenceContributor` with `secretReferenceExtensionPoint` plus the pure `collectSecretReferenceCandidates` helper. No implementation.
- `@checkstack/secrets-backend` - the backend registry, the promoted schema-driven resolver (`resolveSecretsBySchema`), the cross-plugin `coreServices.secrets` facade (`resolver` / `internal`) / `internalSecretsRef` services, the run-scoped `SecretMaskingContext`, the `secrets.secret.changed` hook emitter, the active-backend selection (persisted via `ConfigService`), and the RPC router.
- `@checkstack/secrets-backend-local` (`plugins/secrets-backend-local`) - the default backend: AES-256-GCM values in the `secrets` table. Owns the table (promoted from gitops).
- `@checkstack/secrets-backend-vault` (`plugins/secrets-backend-vault`) - the HashiCorp Vault backend (optional / opt-in). Owns a name → KV v2 path index table.
- `@checkstack/secrets-frontend` - the admin Settings page (create / rotate / delete, a storage status strip and the storage backend setup page, values write-only).

## Backend extension point

A secret backend plugin depends on `@checkstack/secrets-backend-api` only (never on `@checkstack/secrets-backend`) and registers a `SecretBackend` with `secretBackendExtensionPoint`. The backend is a `RegistryDefinition`: `label`, `description` and `icon` are what people see, `config` is the stored shape of its connection config as a `Versioned`.

```ts
interface SecretBackend<TConfig = unknown>
  extends RegistryDefinition<TConfig, SecretBackendCapabilities> {
  /** `<pluginId>.<localId>`, e.g. `secrets-backend-local.local`. Persisted. */
  id: string;
  label: Text; // "Local encrypted store"
  config: Versioned<TConfig>;
  capabilities: {
    write: boolean; // set + delete are implemented, Checkstack may write
    default: boolean; // the platform default (at most one, must be writable)
    versions: boolean;
    rotate: boolean;
  };
  get(input: { name: string; signal?: AbortSignal }): Promise<{ value: string; version?: string; expiresAt?: Date } | undefined>;
  set?(input: { name: string; value: string; description?: string; createdBy?: string }): Promise<void>;
  delete?(input: { name: string }): Promise<void>;
  /** Metadata only, NEVER values. Paginated: a Vault mount can hold thousands of keys. */
  list(input: { cursor?: string; limit: number; signal?: AbortSignal }): Promise<{ items: SecretMetadata[]; nextCursor?: string }>;
  test?(): Promise<ConnectionTestOutcome>;
  /** A backend with a connection (an external store) describes it here. */
  connection?: SecretBackendConnection;
  /** Release caches and sessions when the plugin is uninstalled. */
  dispose?(): Promise<void> | void;
}

interface SecretBackendConnection {
  /** zod + field.* hints; credentials are `field.secret`. */
  form: DefinedForm;
  /** Store validated values. A secret left out is kept; `clearSecrets` lists the cleared ones. */
  configure(input: { values: Record<string, unknown>; clearSecrets: string[] }): Promise<void>;
  /** The stored values WITHOUT secrets, plus which secret fields are stored. */
  load(): Promise<{ values: Record<string, unknown>; storedSecretFields: string[] } | undefined>;
  /** Check a draft without saving it (the `testBackend` dry run). */
  testDraft?(input: { values: Record<string, unknown> }): Promise<ConnectionTestOutcome>;
}
```

A minimal read-through backend:

```ts
import { qualifyId, Versioned } from "@checkstack/common";
import { secretBackendExtensionPoint } from "@checkstack/secrets-backend-api";
import { z } from "zod";

env.getExtensionPoint(secretBackendExtensionPoint).register({
  id: qualifyId({ pluginId: pluginMetadata.pluginId, localId: "acme" }),
  label: "Acme vault",
  config: new Versioned({ version: 1, schema: z.object({}) }),
  capabilities: { write: false, default: false, versions: false, rotate: false },
  get: async ({ name }) => ({ value: await acme.read({ name }) }),
  list: async ({ cursor, limit }) => acme.listMetadata({ cursor, limit }),
});
```

Rules the registry enforces at registration, with the error naming the contributing plugin:

- The id is qualified with the contributing plugin's id (`<pluginId>.<localId>`); an id in another plugin's namespace is rejected, and so is a duplicate.
- Writability is DECLARED: `capabilities.write` requires both `set` and `delete`, and `set` / `delete` without the flag are rejected. The platform never infers it from which methods exist.
- The default backend is DECLARED with `capabilities.default` (the local store does). At most one backend may be the default, and it must be writable: platform-internal secrets (`coreServices.secrets.internal`) always use it. The platform names no backend id.
- An uninstalled plugin's backend is removed and `dispose()` runs.

The active backend id is persisted (Settings > Organization > Secrets) in the `backend-config` settings row, version 2. Version 1 rows named a backend by its bare id (`local`, `vault`); the settings migration rewrites them to the qualified ids (`secrets-backend-local.local`, `secrets-backend-vault.vault`), so an existing choice survives. When nothing is stored, or the stored backend's plugin is gone, the backend that declares `capabilities.default` is used. Read-through backends implement `get` / `list` plus the optional `test` and `connection`. The secrets platform (`secrets-common`, `secrets-frontend`) names no concrete backend: `getBackendConfig` serves every registered backend with its label and its `connection.form` as JSON Schema, and the storage backend setup page (`/settings/secrets/backend/setup`, built on the connector setup kit) renders that form as sections. The same form validates `setBackendConfig` (a `CONFIG_VALIDATION` error with every issue keyed by field) and the AI dry run (the `secrets.backends` config registry). A guard test (`scripts/secrets-platform-backend-neutral.test.ts`) fails when a backend's name appears in the platform packages. Switching the active backend re-routes resolution dynamically (see `createActiveBackendStore`). Secrets are NOT copied between backends: the old backend keeps its secrets untouched, but every `${{ secrets.NAME }}` reference now resolves in the new one.

## The secrets.secret.changed hook

`secrets.secret.changed` carries `{ name, change }` where `change` is `created`, `rotated` or `deleted` today (`SECRET_CHANGE_KINDS` in `@checkstack/secrets-common`). The set can grow: the payload types `change` as an open string, and a subscriber MUST ignore a value it does not know instead of throwing or treating it as one of the three.

```ts
onHook({
  hook: secretsChangedHook,
  listener: async ({ name, change }) => {
    if (change !== "rotated" && change !== "deleted") return; // ignore unknown kinds
    await resyncReferences({ name });
  },
  options: { mode: "work-queue", workerGroup: "my-secret-resync" },
});
```

## Lifecycle announcements

Every secret write also announces `core.resource.created`, `core.resource.updated` or `core.resource.deleted` for `secretsResourceTypes.secret`. The resource id is the secret NAME (the key its team grants use); a value never travels on a hook. A first write is `created`, a rotation is `updated` with `changedFields: ["value"]`, and a delete is `deleted`. `updateSecretPolicy` and `markSecretRotated` announce `updated` with `["rotateEveryDays"]` and `["rotatedAt"]`. All value writes funnel through the admin service, so the UI, the agent and the GitOps proxy announce identically. `secrets.secret.changed` stays for subscribers that care about the `change` kind (the old id `secrets.changed` is still drained).

```ts
onHook({
  hook: coreHooks.resourceUpdated,
  listener: async ({ resourceType, ids, changedFields }) => {
    if (resourceType !== secretsResourceTypes.secret) return;
    if (!changedFields?.includes("value")) return;
    await recheckReferences({ names: ids });
  },
  options: { mode: "work-queue", workerGroup: "my-secret-recheck" },
});
```

## Vault backend

`@checkstack/secrets-backend-vault` is an optional, opt-in `SecretBackend` against HashiCorp Vault. Install the plugin and select HashiCorp Vault as the active backend. Its connection form (`vaultConfigForm` in the plugin) has the address, KV mount, namespace (advanced), auth method (token, AppRole, OIDC / JWT), role and auth mount (hidden for token auth) and the write-only credential.

- **Auth:** token, AppRole (`role_id` + `secret_id`), and OIDC/JWT (`role` + JWT) are all supported. The client logs in once, caches the session until the lease TTL (capped), and re-logs in on expiry.
- **Reads:** `get({ name })` maps the name via the backend's own `secret_index` table (name to a KV v2 path + key), reads `<mount>/data/<path>`, and returns the chosen key. `list({ cursor, limit })` returns one page of index metadata only, NEVER values. Vault is read-through (`capabilities.write: false`, no `set` / `delete`); secrets are authored in Vault and indexed here.
- **Caching:** resolved values are cached in memory with a capped TTL so rotated values are re-read; the cache is cleared on config change. Nothing is persisted to disk.
- **`testBackend`** validates auth/connectivity and returns status only. With a `config` it is a dry run: the draft is validated against the form, then tested (a blank credential uses the stored one) without saving it or recording a last check.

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

- Only references **newly added** compared to the stored version are checked. Existing configurations keep saving and running untouched; there is no run-time enforcement.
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

References are collected schema-free: every `${{ secrets.NAME }}` template anywhere in the value, plus bare secret names inside any `secretEnv` mapping. Health checks (`createConfiguration`, `updateConfiguration`, `createAndAssign`) and automations (`createAutomation`, `updateAutomation`, which covers script actions' `secretEnv`) enforce it today. Integration connections are managed with the global `integration.manage` rule only, so their writers always hold global manage.

### Kept secrets and destination changes

The configuration editor round-trips a redacted config, so a blank or absent `secret()` field means "keep the stored value". Without a guard, a team-scoped manager could change where a check connects while keeping a credential they never saw, and the platform would send it to the new destination. Health-check updates (`updateConfiguration`) therefore apply a second handler-enforced rule:

- Plugins mark every field that defines where a probe connects or sends credentials with the `x-destination` metadata: hosts, URLs, base URLs, ports, and proxy URLs. Mark them in every strategy and collector config schema that also has `x-secret` fields.
- When an update changes any `x-destination` value AND keeps any stored `secret()` value (blank or absent, or a `${{ secrets.NAME }}` reference sent back unchanged), the caller must hold the global `healthcheck.healthcheck.manage` rule, hold `secrets.secret-reference.operate` (or `*`), or be a trusted service (GitOps apply, S2S).
- Otherwise the update fails with `FORBIDDEN` and a message such as "Re-enter password when changing host". The error data lists the field paths (`secretFields`, `destinationFields`, for example `config.password` and `collectors[<entryId>].url`).
- Re-entering the secret (a non-blank value) or clearing it passes. Edits that change no destination are unaffected.
- The check spans the whole configuration, because a secret in one scope can be sent to a destination in another: the HTTP strategy's bearer token goes to the HTTP request collector's `url`. A new collector entry's destination counts as changed.
- Destination values compare raw: a templated value such as `{{ environment.host }}` only counts as changed when its text changes. A blank value equals the field's schema default.

```ts
import { configNumber, configString, secret } from "@checkstack/common";

export const fooConfigSchema = baseStrategyConfigSchema.extend({
  host: configString({ "x-templatable": true, "x-destination": true }),
  port: configNumber({ "x-destination": true }).int().default(5432),
  password: secret({ id: "password" }),
});
```

The decision is a pure function (`resolveDestinationSecretAccess` in `core/healthcheck-backend/src/destination-secret-access.ts`) pinned by behavioral tests, and is documented on the procedure through its `accessNote`.

## Secret to env-var injection for scripts

A script-running consumer declares a least-privilege `secretEnv` allowlist on its config (validated by `secretEnvMappingSchema`):

```ts
import { secretEnvMappingSchema } from "@checkstack/secrets-common";
import { withConfigMeta } from "@checkstack/backend-api";

const config = z.object({
  script: z.string(),
  // { ENV_NAME: "${{ secrets.NAME }}" }. `x-secret-env` makes the editor
  // render the secret -> env mapping picker with name autocomplete.
  secretEnv: withConfigMeta(secretEnvMappingSchema, { "x-secret-env": true })
    .optional(),
});
```

The canonical (stored and serialized) form of each mapping value is the `${{ secrets.NAME }}` template, which the UI picker shows and writes by secret name. As a forgiving input, `secretEnvMappingSchema` also accepts a **bare secret name** as a value (e.g. authored via YAML shorthand `secretEnv: { API_TOKEN: jira_token }`, or legacy data) and normalizes it to the canonical `${{ secrets.NAME }}` template on parse - so downstream resolution, placeholder building, and masking (which parse the template) keep working unchanged. Only a pure secret reference (a whole-value or inline `${{ secrets.NAME }}` template) or a pure bare secret name is accepted; a value that is neither is rejected. The bare-name display tolerance lives in the UI's `parseSecretName` too, so the picker shows the same name for both forms.

At execution the action resolves ONLY the declared secrets via `secrets.resolver.resolveForRun({ secretEnv })`, which returns the concrete env map plus a run-scoped `SecretMaskingContext`. The resolved values are injected into the runner env for that run only (the ESM runner gained a per-run `env` option; the shell runner already had one) and are never persisted. The script reads them as `process.env.ENV_NAME` (TypeScript) or `$ENV_NAME` (shell). A referenced secret that cannot resolve fails the run with a clear error rather than running without it. Decision 5: there is no ambient access; only the named secrets are resolved and injected.

The automation `run_script` / `run_shell` actions implement this on the central backend. Healthcheck collectors carry the `secretEnv` field too; they are resolved + injected both when a check runs centrally (the queue executor) and when it runs on a satellite (see below).

## Satellite just-in-time delivery

Healthcheck collectors run on satellites, which must NEVER persist a secret to disk, and a secret must NEVER ride the (persisted) assignment payload. So secrets are delivered per-run over the existing authenticated WebSocket channel, request/reply (mirrors the script-package manifest/blob precedent):

1. Just before a satellite runs a collector that declares a `secretEnv`, it sends `request_run_secrets { requestId, configId, collectorId, runId }`.
2. Core reads the collector's declared `secretEnv` from that satellite's OWN persisted assignment (the satellite does not choose which secrets), resolves ONLY those refs via `resolveForRun`, and replies with `run_secrets { requestId, env }` (or `{ requestId, error }`).
3. The satellite injects `env` into the run's runner env, holds it in memory keyed to the run, runs, and drops it on completion. It is never written to disk.

If delivery fails or a required secret can't resolve, the collector run errors clearly ("required secret not available on this satellite") rather than running without it.

Source-side masking is applied on the satellite: the collector runs `maskSecrets` over its `stdout` / `stderr` / `result` / `error` using the run's delivered values BEFORE the result leaves the satellite, so a secret is redacted at the source even if the result is logged downstream. (Satellite-direct-Vault, a satellite resolving from Vault itself using its own identity for core-unreachable topologies, is deferred to a follow-up; core-mediated delivery works for Vault today since the resolver simply reads through the active backend.)

## Test panel: placeholders + overrides

The in-UI test panel (`testScript` / `testCollectorScript`) NEVER resolves real secret values (decision 4). For each declared `secretEnv` entry it injects a named placeholder (`__SECRET_<NAME>__`), or a user-supplied per-secret override value when the operator wants a realistic run. Override values are user-supplied (they stay client-side until sent as an explicit test input) and are masked out of the test result, so even an override can't round-trip to the surface unmasked. The shared `buildTestSecretEnv` helper (in `@checkstack/secrets-common`) builds the test env + the override mask set.

The shared `ScriptTestPanel` (in `@checkstack/ui`) wires this end to end. The DynamicForm `ScriptTestRenderer` callback receives the value of the SIBLING `x-secret-env` field - located by the annotation, not by a hard-coded field name - so a testable script field forwards the action's declared mapping to the panel without any feature-specific code. The panel derives the distinct referenced secret names (`distinctSecretNames`), renders one optional override input per name, and builds the `secretOverrides` payload (`buildSecretOverrides`, dropping blank or unreferenced drafts) that the owning page sends to `testScript`. With no override, the script sees `process.env.<ENV_NAME> === "__SECRET_<NAME>__"`; with an override, it sees the typed value, masked from the output. Health-check collectors have no `x-secret-env` field in their config, so their test panel shows no override UI.

## No value ever crosses to a browser

The RPC contract exposes only metadata:

- `listSecrets` returns `SecretMetadata` (`id`, `name`, `description`, `hasValue`, `backend`, timestamps) - never the value. Internal secrets (see below) are excluded.
- `listSecretNames` returns names only (for editor autocomplete + the env-mapping UI).
- `setSecret` is write-only (create or rotate); `deleteSecret` removes by name.
- `getBackendConfig` returns the active backend id, every registered backend (`id`, `label`, `writable`, `configured`, and its `configSchema`), a `writable` capability boolean, and (to `secrets.secret.manage` holders, wildcard admins and services only) each backend's stored connection values in `configs` with `storedSecretFields` - never a credential. Read-only callers do not receive any address, mount, role, or namespace. `writable` is `true` only when the active backend implements both `set` and `delete` (the local backend); read-through backends report `false`, and the admin UI hides its create / rotate / delete controls accordingly instead of inviting writes that always fail.
- `setBackendConfig` takes `{ activeBackend, config? }`. The config is validated against the backend's form; a credential is write-only (blank keeps the stored one, the clear sentinel removes it) and never returned. Activating a configurable backend that was never configured is refused. `testBackend` returns connectivity/auth status only.

The settings page keeps a compact storage strip (active backend, its last check, and a "Change backend" or "Edit settings" link). The setup page is the one place the backend is changed: **Type** lists the registered backends (the active one badged "Active"; picking it edits its settings, picking another switches), then the backend's form sections, then **Test** (a dry run of the draft through `testBackend` with `config`, nothing saved). When you pick another backend a **Switch** section explains what happens to the existing secrets and holds a confirmation checkbox; Save stays blocked, with a jump link, until it is ticked. A failed test only warns in the save bar, because the admin may be fixing a broken backend. After a save the page checks the new active backend once (so the strip shows its health) and returns to the secrets page.

There is no `getSecret` / `resolveSecret` on the browser-facing contract. Resolution to values is the service-only `coreServices.secrets` (`resolver` / `internal`).

## Universal masking (the leak guarantee)

`maskSecrets({ text, values })` replaces every literal occurrence of each known secret value with `****`, skipping trivially short values (under 4 chars) to avoid over-masking. A run-scoped `SecretMaskingContext` holds only the run's resolved values (least privilege), and `maskScriptRunOutput` applies redaction to a run's `result` / `stdout` / `stderr` / `error` at the output boundary before it is persisted or returned. This is wired into the automation `run_script` / `run_shell` actions and the in-UI test panel, so even a script that echoes a secret it was given is redacted.

### Run-wide masking at the persistence choke point

Source-side masking covers script and collector output, but a run also writes step `result_payload` / `error_message` and a run-level `error_message` for EVERY action (provider calls, `log`, etc.), and a provider HTTP error could embed a resolved connection credential. So the automation dispatch run accumulates every secret value it resolves into a run-scoped registry (`RunSecretRegistry`): the engine wraps each run's `getService` so resolving the secret resolver or the connection store registers the resolved values (least-privilege, in memory only, dropped when the run goes terminal). The run-state store then masks step + run output with these values BEFORE persisting, so every downstream read / DTO / run-detail page is masked by construction. This is the run-wide net; the script / satellite-collector source-side masking stays as defense in depth.

The choke point covers EVERY persisted run surface, not just step / run output. The same `RunSecretRegistry` is threaded into the **run-state scope snapshot** (`RunStateStore.upsert` masks `scopeSnapshot` before write) and into **produced artifacts** (`ArtifactStore.record` masks `data` before insert). This matters because the replay endpoint `getRunScopeForReplay` (gated only on `automationAccess.read`) reads the persisted `scope_snapshot` and `automation_artifacts` rows back verbatim - so a resolved credential threaded into `scope.variables` or surfaced into an artifact would otherwise reach a read-only user unmasked. Masking happens at persist time on purpose: the registry is in-memory and gone by replay time, so the persisted row is the only place the guarantee can be enforced.

The masking guarantee therefore now genuinely covers, for every action: step `result_payload` / `error_message`, the run-level `error_message`, the durable **scope snapshot**, and produced **artifact data** - all masked by construction before they can be read or replayed.

The integration `testConnection` / `testProviderConnection` RPCs sit outside a dispatch run (no `RunSecretRegistry`), so they build a per-call mask set from the resolved/submitted connection config's string leaves and run any provider error through `maskSecrets` before returning - a provider error that echoes a token can't cross back to the browser unmasked.

```ts
import { maskSecrets } from "@checkstack/secrets-common";

const safe = maskSecrets({
  text: "Authorization: Bearer gh_realToken123",
  values: ["gh_realToken123"],
});
// => "Authorization: Bearer ****"
```

> [!IMPORTANT]
> Masking is by literal occurrence only. Encoded or transformed forms of a secret (base64, hashed, split across lines) cannot be detected. Scripts must not transform-then-print a secret they were given.

> [!WARNING]
> Values shorter than `MIN_MASKABLE_LENGTH` (4 characters) are NOT auto-redacted - masking such a short value would over-mask coincidental substrings of normal output. `setSecret` logs a warning when given a too-short value so the operator knows it won't be scrubbed from logs / errors. The threshold is intentionally not lowered.

## Internal (platform-managed) secrets

Some secrets back a specific feature rather than being user-managed named secrets. These use `coreServices.secrets.internal` (get/set/delete) and are:

- stored under the reserved `__internal__:` name prefix, so the user-facing Secrets UI (`listSecrets` / `listSecretNames`) never shows them and they aren't `${{ secrets.NAME }}`-referenceable;
- ALWAYS kept on the local (always-writable, AES-GCM) backend, never the active external backend. Vault is read-through with no `set`, so routing internal writes through the active backend would break when Vault is selected.

The script-package registry auth token is stored this way. The `script_package_registry_config.authSecretRef` column holds a stable marker (the internal secret name) once the token lives in the platform; a one-time, idempotent, parity-verified migration moves any legacy inline ciphertext into the internal store and only rewrites the column after the platform copy reads back identically (so the legacy value is never dropped prematurely). Resolution falls back to decrypting legacy ciphertext until the migration runs.

## The three secret mechanisms (choose deliberately)

A secret rides a plugin config in exactly ONE of three ways. Picking the wrong one is the single most common source of duplicated secret code, so choose by the question **"who reads this config, and where?"**

| Mechanism | Declared with | At rest the field holds | Resolved by | Use when |
| --- | --- | --- | --- | --- |
| **ConfigService encryption** | `secret()` on a `ConfigService`-stored schema | the value, AES-GCM encrypted IN PLACE | `ConfigService.get` (decrypts); `getRedacted` strips it | only the OWNING backend ever reads the config (auth providers, notification / queue / cache backends, the Vault backend's own auth credential) |
| **Reference** | `secret()` holding `${{ secrets.NAME }}` | a pointer to a platform-managed named secret | `coreServices.secrets.resolver` against the ACTIVE backend (local or Vault) | the value should live in the central Secrets store / Vault and be shared and rotated independently (`secretEnv` env-mapping is this) |
| **Extraction channel** | `secret({ id })` | an OPAQUE marker; the value moves to an internal secret keyed by `id` | the shared `ConfigSecretChannel` (`coreServices.secrets.internal`, or a reference through `coreServices.secrets.resolver`) | the config is RELAYED (to a satellite), PROJECTED (to AI tools), or DIFFED (gitops), so inline ciphertext would leak or break (health-check strategy / collector credentials, integration connection credentials, automation action config) |

The deciding question for extraction-vs-encryption is **"does anything other than the owning backend read this config?"** If the config is relayed, projected, or diffed, inline ciphertext is wrong, so EXTRACT. If only the owning backend decrypts it in place, ConfigService encryption is simpler and correct. Never re-implement extraction inside a plugin; bind the shared channel (below).

> [!IMPORTANT]
> There is ONE marker, `secret()`, and the optional `id` selects the mechanism. `secret()` without an `id` is mechanisms 1 and 2 (encrypt-in-place or `${{ secrets.* }}` reference). `secret({ id })` is mechanism 3 (extraction). Boot validation (`validateSecretIds`) rejects a `secret()` field on an extraction-channel schema that lacks an `id`, so a health-check strategy / collector, integration provider or automation action MUST use `secret({ id })` (a plain `secret()` at a fixed object field gets its field path as the id).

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

The `id` MUST be non-empty, unique within a schema, and NOT nested inside a `z.array` (the internal-secret key has no element index, so array elements would collapse onto one stored value). `validateSecretIds({ schema, label })` enforces all three at plugin registration, so a misconfigured schema fails boot rather than mis-keying at run time.

### Binding the channel to a scope

A `ConfigSecretChannel` is `{ markerPrefix, keyParts(secretId) => string[] }`. The plugin supplies the marker prefix and the internal-secret key layout for its scope; the shared service does the rest:

```ts
import { extractScopeSecrets, inflateScopeSecrets } from "@checkstack/secrets-backend";

const channel = {
  markerPrefix: "__connref__:",
  keyParts: (secretId) => ["connection", providerId, connectionId, secretId],
};
// Write path: extract inline values into internal secrets, leave markers.
const { config: stored } = await extractScopeSecrets({ channel, schema, config, internalSecrets });
// Run path: inflate markers / references back to values.
const { config: live } = await inflateScopeSecrets({ channel, schema, config: stored, internalSecrets, secretResolver });
```

The shared service also provides `collectScopeSecretValues` (the `path -> value` map a satellite reply ships), `redactSecretFields` / `mergeSecretFields` / `listPopulatedSecretKeys` (read-path masking + editor merge), and the lifecycle pair `deleteScopeSecrets` / `pruneScopeSecrets`.

> [!CAUTION]
> Extract and inflate key the internal secret by the SCHEMA leaf's `id` (`getSecretId`), NEVER by an id parsed out of the marker string stored in the config. A forged marker in a stored config therefore cannot make the channel read another scope's secret.

### Lifecycle: never orphan

A stored marker is the ONLY index into its internal secret, so every write path that can drop a marker MUST clean up the value it pointed at:

- **Delete** the whole scope (delete a connection / configuration): call `deleteScopeSecrets` on the stored config BEFORE removing it, so its markers are scanned and the internal secrets deleted.
- **Update** a scope: call `pruneScopeSecrets(oldConfig, newConfig)` after re-extracting, so a secret whose field switched to a `${{ secrets.* }}` reference or was cleared is removed. A marker whose exact key still appears in the new config is kept (an in-place rotation reuses the same stable key).

Both are schema-free (they scan markers by prefix) and idempotent, so they clean up even when the owning plugin is uninstalled.

### Just-in-time delivery to satellites

Health-check configs run on satellites, which must never persist a secret. The satellite relays only the marker / reference; just before a run it asks core (`request_config_secrets`), core resolves the scope's `x-secret` fields with `collectScopeSecretValues` and replies with a `path -> value` map, and the satellite applies it onto an in-memory config copy. It then fails CLOSED: if any marker or `${{ secrets.* }}` reference survives resolution, the run is refused rather than probing with a bogus credential. The detection is schema-free (it catches a secret nested in a Zod union that a schema walk would miss) and skips the `secretEnv` key, whose `${{ secrets.* }}` templates belong to the separate run-secrets channel and legitimately survive.

## Connection credentials through the unified channel

Integration connection credentials are one BINDING of the extraction channel above. The provider's `config` marks each credential field with `secret({ id })` (id equal to the flat field name), and the connection store binds the channel to the `["connection", providerId, connectionId, secretId]` key under the `__connref__:` marker prefix. There are two entry forms:

- **Reference form:** the field holds a `${{ secrets.NAME }}` template, resolved through the ACTIVE backend (local or Vault) via `coreServices.secrets.resolver`. This is the "credential originates from Vault" capability.
- **Inline form:** an operator-typed value is extracted into an internal secret on the local backend, and the stored config keeps only an internal-reference marker. It resolves via `coreServices.secrets.internal`.

`getConnectionWithCredentials` inflates both forms; `listConnections` / `getConnection` stay redacted (a reference shows the reference, an inline shows the redacted marker, never resolved plaintext). The `ConnectionStore` public API is unchanged, and `createConnection` / `updateConnection` return the redacted preview (never echo submitted credentials). `deleteConnection` deletes the extracted internal secrets before removing the config, and `updateConnection` prunes any orphaned by the change, so an inline credential never outlives its connection.

A one-time, idempotent, parity-verified, REVERSIBLE migration (run in `afterPluginsReady`, once every provider's `config` is registered) walks each existing connection, backs up its raw config to a backup `ConfigService` entry, extracts inline `x-secret` values into internal secrets, and rewrites the stored config to the reference form. It only rewrites a connection after inflating the rewritten config back and confirming it resolves to the SAME values as the original, so no live connection breaks and no value is dropped before its platform copy is proven identical. Connections already in reference form are skipped.

## Automation action config through the unified channel

A `secret()` field in an automation action's config schema (for example the **Send webhook** step's bearer token, Basic password and auth header value) is another binding of the extraction channel. The action registry runs `validateSecretIds` on every action config schema at registration, so a misplaced secret field fails boot.

An automation is an editable TREE of steps that are re-ordered, nested and duplicated, and most steps have no `id`. Keying the internal secret by position would let a moved step resolve another step's secret, so each step gets a random scope token the first time one of its secrets is extracted. The token travels with the step inside its markers:

```ts
// Marker stored in the definition (`automation-backend/src/action-config-secrets.ts`):
"__autosecret__:<scopeToken>:<secretId>"
// Internal-secret key:
["automation", automationId, scopeToken, secretId]
```

- **Write paths:** `createAutomation`, `updateAutomation` (including the AI `automation.propose` / update tools, which call them), the GitOps `Automation` reconciler and deletes all run the channel. A blank or absent secret keeps the stored value (`mergeSecretFields`; a step pairs with the stored step of the same `id`, or the same position and action when it has none), the clear sentinel drops it, and `pruneScopeSecrets` / `deleteScopeSecrets` remove what a write orphans. A duplicated step gets its own copy of the secret. A marker copied from another automation or another field is rejected with a `BAD_REQUEST` that asks you to enter the value again. Writes to one automation are serialized under a per-automation advisory lock.
- **Read paths:** `getAutomation`, `listAutomations` and the create / update / toggle results return the marker (an opaque handle, never a value) or the `${{ secrets.NAME }}` reference, so the editor and AI agents round-trip an untouched secret losslessly. A literal not yet migrated is returned as `""`.
- **Run path:** the dispatch engine resolves every `x-secret` field of a step right before `execute`, for every provider step including those nested in `choose`, `parallel`, `repeat` and `sequence`. The resolved values join the run's mask set before the action runs, and a resuming pod re-resolves them when it re-seeds the mask set. A reference that cannot resolve, or a marker whose internal secret is gone, fails the step with a clear error; the marker or reference text is never sent. **Test this step** resolves the same way for **Dry run** and **Run for real...**, masks the values out of the whole result, and shows a just-typed value as `[redacted]` in the previewed inputs.
- **Existing data:** a boot backfill in `afterPluginsReady` (advisory-locked, idempotent, fail-open per row) moves literals written before this channel into the internal store. Until it has run, a bare literal still works at run time.

- **Destination changes:** the same rule as health checks (see "Kept secrets and destination changes") applies per step. When `updateAutomation` (and the AI update / propose tools that call it) changes a step's `x-destination` field, such as the **Send webhook** step's `url`, while that step keeps a stored secret (an untouched marker, a blank or absent field, the same reference, or a marker copied from another step), the caller needs the global automation manage rule, `secrets.secret-reference.operate` or `*`. Otherwise the update is `FORBIDDEN` until the secret is re-entered or cleared. GitOps apply runs as a trusted service and is exempt, as it is for health checks. The per-scope walk is shared: `scanDestinationSecretScope` in `@checkstack/secrets-backend`; the automation decision is `resolveAutomationDestinationSecretAccess` in `automation-backend/src/destination-secret-access.ts`.
- **GitOps literals:** a reconciled `Automation` spec with a literal (non-reference) value in a secret field is still applied (the value moves into the internal store), but the entity's provenance gets a sync warning telling the author to use a `${{ secrets.<name> }}` reference, because the plain value sits in the repository. A kind reports such warnings through the optional `context.addWarning(message)` on the GitOps `ReconcileContext`.
- **Editor display:** `isStoredSecretMarker` in `@checkstack/common` recognizes a stored-secret marker. The `DynamicForm` secret fields in `@checkstack/ui` show it as **Stored secret** with **Replace** and **Clear**, never the marker text. Leaving it untouched keeps the marker, **Clear** writes the clear sentinel, and **Replace** opens an empty input (emptying it again keeps the stored secret).

## Migration from GitOps

The legacy GitOps `secrets` table is promoted into the local backend's table without loss: a guarded, idempotent migration copies existing rows (skipping name conflicts) and leaves the gitops table in place. GitOps switches to resolving and managing secrets through the platform's service refs, so there is a single source of truth.

GitOps listens to the `secretsChangedHook` and clears the `lastSyncHash` of every provenance row that references a changed secret, so a rotated secret re-syncs its entities.

## Team ownership

`secrets.secret` is a team-scopable resource type (`secretsResourceTypes.secret`), keyed by the secret NAME. The owner team is a relation-tuple grant, not a column:

| Procedure | `instanceAccess` |
| --- | --- |
| `createSecret` | `{ by: "create", teamIdParam: "teamId", idField: "name" }` - a create-capability grant (or the global manage rule) authorizes it and the owning team is granted on the new name |
| `setSecret`, `updateSecretPolicy`, `markSecretRotated`, `deleteSecret` | `{ by: "id", param: "name" }` |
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
    sourceId: "automation",
    // A `Text`: a plain string or a message reference.
    kindLabel: "Automation",
    // Read rule guarding the referencing objects, checked per object id.
    access: { pluginMetadata, rule: automationAccess.read },
    async listReferences({ secretNames }) {
      const rows = await db
        .select({ id: t.id, name: t.name, definition: t.definition })
        .from(t);
      return collectSecretReferenceCandidates({
        objects: rows.map((r) => ({ id: r.id, name: r.name, value: r.definition })),
        objectType: "automation.automation",
        secretNames,
      });
    },
  },
  pluginMetadata,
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

