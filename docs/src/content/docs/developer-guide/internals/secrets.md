---
title: "Secrets internals"
description: "How secrets stay out of browsers, logs, satellites and stored configs: masking, internal secrets and the extraction channel."
---

This page is for people who change the secrets platform or how it is wired into core plugins. To use secrets from a plugin, read [Secrets platform](/checkstack/developer-guide/backend/secrets/).

## Satellite just-in-time delivery

Healthcheck collectors run on satellites, which must NEVER persist a secret to disk, and a secret must NEVER ride the (persisted) assignment payload. So secrets are delivered per-run over the existing authenticated WebSocket channel, request/reply (mirrors the script-package manifest/blob precedent):

1. Just before a satellite runs a collector that declares a `secretEnv`, it sends `request_run_secrets { requestId, configId, collectorId, runId }`.
2. Core reads the collector's declared `secretEnv` from that satellite's OWN persisted assignment (the satellite does not choose which secrets), resolves ONLY those refs via `resolveForRun`, and replies with `run_secrets { requestId, env }` (or `{ requestId, error }`).
3. The satellite injects `env` into the run's runner env, holds it in memory keyed to the run, runs, and drops it on completion. It is never written to disk.

If delivery fails or a required secret can't resolve, the collector run errors clearly ("required secret not available on this satellite") rather than running without it.

Source-side masking is applied on the satellite: the collector runs `maskSecrets` over its `stdout` / `stderr` / `result` / `error` using the run's delivered values BEFORE the result leaves the satellite, so a secret is redacted at the source even if the result is logged downstream. A satellite never talks to Vault itself: core reads through the active backend, Vault included.

## Test panel: placeholders + overrides

The in-UI test panel (`testScript` / `testCollectorScript`) NEVER resolves real secret values. For each declared `secretEnv` entry it injects a named placeholder (`__SECRET_<NAME>__`), or a user-supplied per-secret override value when the operator wants a realistic run. Override values are user-supplied (they stay client-side until sent as an explicit test input) and are masked out of the test result, so even an override can't round-trip to the surface unmasked. The shared `buildTestSecretEnv` helper (in `@checkstack/secrets-common`) builds the test env + the override mask set.

The shared `ScriptTestPanel` (in `@checkstack/ui`) wires this end to end. The DynamicForm `ScriptTestRenderer` callback receives the value of the SIBLING `x-secret-env` field - located by the annotation, not by a hard-coded field name - so a testable script field forwards the action's declared mapping to the panel without any feature-specific code. The panel derives the distinct referenced secret names (`distinctSecretNames`), renders one optional override input per name, and builds the `secretOverrides` payload (`buildSecretOverrides`, dropping blank or unreferenced drafts) that the owning page sends to `testScript`. With no override, the script sees `process.env.<ENV_NAME> === "__SECRET_<NAME>__"`; with an override, it sees the typed value, masked from the output. The script collectors of the health checks declare the same field, so their test panel offers the same overrides.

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

## Binding the channel to a scope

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

The shared service also provides `collectScopeSecretValues` (the `path -> value` map a satellite reply ships), `redactSecretFields` (what a read returns), and the lifecycle pair `deleteScopeSecrets` / `pruneScopeSecrets`.

> [!CAUTION]
> Extract and inflate key the internal secret by the SCHEMA leaf's `id` (`getSecretId`), NEVER by an id parsed out of the marker string stored in the config. A forged marker in a stored config therefore cannot make the channel read another scope's secret.

## Lifecycle: never orphan

A stored marker is the ONLY index into its internal secret, so every write path that can drop a marker MUST clean up the value it pointed at:

- **Delete** the whole scope (delete a connection / configuration): call `deleteScopeSecrets` on the stored config BEFORE removing it, so its markers are scanned and the internal secrets deleted.
- **Update** a scope: call `pruneScopeSecrets(oldConfig, newConfig)` after re-extracting, so a secret whose field switched to a `${{ secrets.* }}` reference or was cleared is removed. A marker whose exact key still appears in the new config is kept (an in-place rotation reuses the same stable key).

Both are schema-free (they scan markers by prefix) and idempotent, so they clean up even when the owning plugin is uninstalled.

## Just-in-time delivery to satellites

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
const marker = `__autosecret__:${scopeToken}:${secretId}`;
// Internal-secret key:
const key = ["automation", automationId, scopeToken, secretId];
```

- **Write paths:** `createAutomation`, `updateAutomation` (including the AI `automation.propose` / update tools, which call them), the GitOps `Automation` reconciler and deletes all run the channel. A blank or absent secret keeps the stored value (a step pairs with the stored step of the same `id`, or the same position and action when it has none), the clear sentinel drops it, and `pruneScopeSecrets` / `deleteScopeSecrets` remove what a write orphans. A duplicated step gets its own copy of the secret. A marker copied from another automation or another field is rejected with a `BAD_REQUEST` that asks you to enter the value again. Writes to one automation are serialized under a per-automation advisory lock.
- **Read paths:** `getAutomation`, `listAutomations` and the create / update / toggle results return the marker (an opaque handle, never a value) or the `${{ secrets.NAME }}` reference, so the editor and AI agents round-trip an untouched secret losslessly. A literal not yet migrated is returned as `""`.
- **Run path:** the dispatch engine resolves every `x-secret` field of a step right before `execute`, for every provider step including those nested in `choose`, `parallel`, `repeat` and `sequence`. The resolved values join the run's mask set before the action runs, and a resuming pod re-resolves them when it re-seeds the mask set. A reference that cannot resolve, or a marker whose internal secret is gone, fails the step with a clear error; the marker or reference text is never sent. **Test this step** resolves the same way for **Dry run** and **Run for real...**, masks the values out of the whole result, and shows a just-typed value as `[redacted]` in the previewed inputs.
- **Existing data:** a boot backfill in `afterPluginsReady` (advisory-locked, idempotent, fail-open per row) moves literals written before this channel into the internal store. Until it has run, a bare literal still works at run time.

- **New uses of a stored secret:** the shared rule (see "Use the shared rule in your plugin" on that page) applies per step, for `updateAutomation` (and the AI update / propose tools that call it) and for `testStep` in modes `dryRun` and `execute`. A step may use a stored secret or a `${{ secrets.NAME }}` reference when some stored step of the same action uses it in the same field, with the same `x-destination` values and, for a `secretEnv` mapping, the same text that can read it. So renaming, moving or copying a step is allowed. Another step, address or script needs the global automation manage rule, `secrets.secret-reference.operate` or `*`; otherwise the call is `FORBIDDEN` until the secret is re-entered or cleared. GitOps apply runs as a trusted service and is exempt, as it is for health checks. The decision is `resolveStepSecretAccess` in `automation-backend/src/destination-secret-access.ts`. Destinations are compared as written, so a templated destination counts as unchanged while the variables it reads change.
- **GitOps literals:** a reconciled `Automation` spec with a literal (non-reference) value in a secret field is still applied (the value moves into the internal store), but the entity's provenance gets a sync warning telling the author to use a `${{ secrets.<name> }}` reference, because the plain value sits in the repository. A kind reports such warnings through the optional `context.addWarning(message)` on the GitOps `ReconcileContext`.
- **Editor display:** `isStoredSecretMarker` in `@checkstack/common` recognizes a stored-secret marker. The `DynamicForm` secret fields in `@checkstack/ui` show it as **Stored secret** with **Replace** and **Clear**, never the marker text. Leaving it untouched keeps the marker, **Clear** writes the clear sentinel, and **Replace** opens an empty input (emptying it again keeps the stored secret).

## Migration from GitOps

The legacy GitOps `secrets` table is promoted into the local backend's table without loss: a guarded, idempotent migration copies existing rows (skipping name conflicts) and leaves the gitops table in place. GitOps switches to resolving and managing secrets through the platform's service refs, so there is a single source of truth.

GitOps listens to the `secretsChangedHook` and clears the `lastSyncHash` of every provenance row that references a changed secret, so a rotated secret re-syncs its entities.
