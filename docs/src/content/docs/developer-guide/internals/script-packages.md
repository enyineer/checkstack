---
title: "Script packages internals"
description: How the backend resolves, stores and distributes a global allowlist of npm packages, so scripts can import them in every editor.
---

This page is for people who change how script packages are installed and run. To run a script from a plugin, read [Script packages](/checkstack/developer-guide/backend/script-packages/).

Script packages let an admin curate a global, pinned allowlist of npm packages that become importable in every script editor (automation `run_script` / `run_shell`, healthcheck collectors, and any future script field). The central backend is the only host that talks to the registry; it resolves the tree, publishes per-package content-addressed blobs, and every host that runs a script reconciles to the desired lockfile by delta-syncing only the blobs it lacks.

## Packages

- `@checkstack/script-packages-common` - schemas, oRPC contract, the `script-packages.script-packages.manage` / `script-packages.script-packages.read` access rules, the `script-packages.package.changed` hook id/payload, and the `script-packages.script_packages_audit_completed` frontend signal.
- `@checkstack/script-packages-backend-api` - what a plugin that runs scripts needs: `scriptPackageRootRef`, see [Script packages](/checkstack/developer-guide/backend/script-packages/).
- `@checkstack/script-packages-backend` - data model, install/resolve service, elected installer, the integrity-to-archive index, and the per-host reconciler. Archives live in the [storage platform](/checkstack/developer-guide/backend/storage/).
- `@checkstack/script-packages-frontend` - the admin Settings page and the `useScriptPackageTypeAcquisition()` editor hook.

## Allowlist and resolution

The allowlist is admin-only and pinned to exact versions (`name@exact-version`). On `installNow`, exactly one core instance is elected via a Postgres advisory lock, writes a generated `package.json` + `.npmrc` + a `bunfig.toml` that disables Bun auto-install, runs `bun install` against the (possibly internal) registry, parses `bun.lock` for the manifest, and publishes each package's Bun cache entry as a content-addressed blob. Packages that are only wanted as an optional dependency and are made for another system are left out, as Bun does.

```ts
import { performInstall } from "@checkstack/script-packages-backend";

const result = await performInstall({
  packages: [{ name: "lodash", version: "4.17.21", enabled: true }],
  ignoreScripts: true, // default-ON RCE mitigation
  resolver,
  blobStore, // BlobPublisher: find(integrity) / put(sha256, bytes) over the storage platform
  blobIndex, // records integrity -> sha256
});
// result.lockfileHash is the durable desired state every host reconciles to.
// result.bunLock is the lockfile every host installs from.
```

Bun runs with a short list of environment variables (`PATH`, `HOME`, proxy and certificate settings). The server's own settings are not among them, because Bun fills `${NAME}` in `.npmrc` from the environment and install scripts inherit it.

### The stored lockfile

A tree can hold several versions of one package: your allowed `dup@2.0.0` next to the `dup@1.0.0` another package needs. The manifest does not say which version belongs where, so the installer stores its `bun.lock` with the install state (`script_package_install_state.bun_lock`), and every host installs from it with `--frozen-lockfile`. Tarball addresses are removed from the stored copy, and archives are packed under the name Bun uses for its default registry. A host can so install packages of any registry from its own cache, without knowing that registry.

The lockfile is part of the hash: such a hash starts with `lock-`, and a host that gets it without a lockfile (from a server of an earlier version) waits instead of building a wrong tree. An install stored before the lockfile was kept is built from the manifest. When its manifest has several versions of one package, the next start resolves it again.

> [!IMPORTANT]
> `--ignore-scripts` is a default-on admin toggle. It is both the RCE mitigation (postinstall is the attack vector) and the size guardrail. Heavy / native / postinstall packages are an explicit non-goal: they will not work and their footprint defeats fan-out. The admin UI enforces a configurable total-size cap (warn at 150 MB, block at 300 MB).

## Distribution and reconciliation

The unit of distribution is the per-package archive (a gzip tar of the Bun cache entry). It is stored in the storage platform under its SHA-256, and the `script_package_blob` table maps the package `integrity` to that SHA-256. A host reconciles by diffing the desired manifest against its local cache, pulling only the missing blobs, then running `bun install --offline --frozen-lockfile` to materialize `node_modules` and atomically flipping the `current` symlink. The tree is built in `.tree-build/` and moves to `trees/<lockfileHash>/` when it is complete, so an install that fails or is interrupted never leaves a half-filled tree in use.

```ts
import { reconcileToHash } from "@checkstack/script-packages-backend";

await reconcileToHash({ lockfileHash, manifest, bunLock, deps });
// Idempotent: a host already at lockfileHash is a no-op.
```

Reconciliation is triggered on the `script-packages.package.changed` broadcast hook (every core instance subscribes in `mode: "broadcast"`), on startup, and every five minutes, so a pod that missed the broadcast still converges. A pass that fails is tried again after 15 seconds. The stored hash is what is installed whatever the status says: while an install runs, or after one failed, every pod keeps the packages of the last good install. The runner's resolution root points at `<store>/current`; new runs follow the new symlink while in-flight runs keep their old tree.

### Blob integrity

The SRI `integrity` key hashes the upstream npm tarball, not the distributed blob (our gzip tar of the Bun cache entry), so it can't verify the transported bytes. Each manifest entry therefore carries a `blobSha256` (sha-256 of the blob, computed at publish time), and every host verifies it before extraction (on both the core shared-store path and the satellite WS path). A mismatch errors clearly and refuses to materialize the blob. The field is optional for backward compatibility: entries published before it skip verification until a re-install regenerates the manifest. Extraction also rejects archive entries with absolute paths or `..` components (zip-slip), and rejects any non-regular entry - symlinks, hardlinks, devices - so a link with a safe name but an escaping target (for example `-> /etc` or `-> ../../..`) can't be written through by a later entry to escape the target dir. Reconstructed Bun-cache trees are plain files and dirs, so links are never expected.

## Runner resolution root

The shared ESM runner takes an optional `resolutionRoot`:

```ts
import { defaultEsmScriptRunner } from "@checkstack/backend-api/sandbox";

await defaultEsmScriptRunner.run({
  script,
  context,
  timeoutMs,
  resolutionRoot, // <store>/current - module resolution walks up to its node_modules
});
```

When unset it falls back to `os.tmpdir()` (no `node_modules` visible). The subprocess only receives `SAFE_ENV_VARS`, so packages cannot read backend secrets. The remaining risk is at install time; admin-only access, pinned versions and `--ignore-scripts` limit it.

Every user-script execution call site resolves the root per run and passes it to the runner: the `run_script` automation action, the inline-script health-check collector (on core and satellites), and the in-UI `testScript` / `testCollectorScript` endpoints (so testing matches runtime). The root comes from the local store. Shell scripts (`run_shell`, the shell collector) run via `sh -c` and don't resolve npm modules, so they get no resolution root.

> [!IMPORTANT]
> The runner ALWAYS writes a per-run `bunfig.toml` with `[install] auto = "disable"` and runs with that dir as CWD. Without it, Bun silently auto-installs any imported package from the registry (verified), defeating the managed allowlist. With it, an `import` resolves only against the reconciled `current/node_modules` (when set) and otherwise fails fast - the degradation the feature requires, independent of whether a resolution root is set.

### Filesystem isolation and the managed tree

The OS-level script sandbox can confine a run to its per-run scratch dir through a namespace wrapper (`bwrap` or `nsjail`). Its `scratch-plus-ro` filesystem mode read-only binds the reconciled `<resolutionRoot>/node_modules` tree into the namespace, so managed-package imports still resolve while the rest of the host filesystem stays invisible. The runner derives that bind path from the same `resolutionRoot` shown above; when no resolution root is set there is nothing to bind and `scratch-plus-ro` behaves like `scratch-only`.

This layer is **opt-in**: the default policy keeps `filesystem.mode: "off"`. Enable it in the global sandbox policy (`setSandboxPolicy`, see [Script sandbox](/checkstack/developer-guide/security/script-sandbox/)) with `filesystem: { mode: "scratch-plus-ro" }`. On a host without a namespace wrapper or unprivileged user namespaces (macOS, restricted containers, a `firejail`-only host), the layer gracefully degrades to `off` and the dropped layer is surfaced in the run's `EffectiveSandbox` report; set the policy's `onUnavailable: "fail"` to refuse to run instead.

## Satellite distribution

Satellites are not on the backend event bus, so each core instance's `script-packages.package.changed` broadcast handler pushes a `refresh_script_packages { lockfileHash }` control message to its currently connected satellites over the existing WS channel. The desired hash is also carried in the `authenticated` / `config_updated` assignment payloads as the durable convergence backstop: a satellite that was offline (or missed the push) reconciles on its next connect regardless.

A satellite reconciles with the same reconciler the core instances use (`reconcileToHash` + `createReconcileFsDeps`), differing only in transport - it pulls the manifest and blobs from core over the WS channel, never from the registry. It diffs the desired manifest against its local cache, pulls only the missing blobs (delta), materializes via `bun install --offline`, and atomically flips `current`. After each attempt it reports its sync state back to core, which persists it for the admin UI. Reconciles are serialized, coalesced to the latest desired hash, and idempotent (already-at-hash is a no-op). A satellite tries a failed reconcile again after 30 seconds.

### Protocol messages

The contract lives in `@checkstack/satellite-common`'s protocol. Script-package distribution adds these messages over the existing authenticated WS channel:

| Direction | Message | Purpose |
| --- | --- | --- |
| core to satellite | `authenticated` / `config_updated` (`scriptPackagesLockfileHash`) | Carry the desired lockfile hash with assignments - the durable convergence backstop. Optional for version-skew safety. |
| core to satellite | `refresh_script_packages { lockfileHash }` | Best-effort push telling connected satellites to reconcile to a new hash. |
| satellite to core | `request_script_package_manifest { lockfileHash }` | Ask core for the manifest to diff against the local cache. |
| core to satellite | `script_package_manifest { lockfileHash, entries, bunLock? }` | Reply with the manifest entries and the lockfile to install from. |
| satellite to core | `request_script_package_blob { integrity }` | Ask core for one content-addressed blob. |
| core to satellite | `script_package_blob { integrity, data }` | Reply with the blob bytes (base64), or `null` if core lacks it. |
| satellite to core | `script_package_sync_state { lockfileHash, status, errorMessage? }` | Report reconcile state; core persists it for the admin UI. |

> [!NOTE]
> Blobs travel over the authenticated WS channel as base64 rather than a separate satellite HTTP endpoint, so there is no extra satellite auth surface. (The `getManifest` / `downloadBlob` RPC endpoints still exist for horizontally-scaled core instances, which share the blob store directly.) This is bounded by the same size cap and lightweight-pure-JS regime as core.

Graceful degradation: a satellite that can't reconcile (a blob fetch fails) records an `error` sync state and does not materialize a tree, so any package import fails clearly rather than hitting the registry or resolving a stale tree. Bun auto-install stays disabled (`bunfig.toml [install] auto = "disable"`) on every materialized tree.

## Storage

Package archives are objects of the storage platform's `script-packages` namespace (size class `small`), so the adapter (Postgres by default, S3-compatible storage or a local folder when an administrator chooses) is configured in **Settings > Platform > Storage**, not here. See the [storage platform](/checkstack/developer-guide/backend/storage/) for the contract, moves between adapters and clean-up.

```ts
import { storageServiceRef } from "@checkstack/storage-backend-api";

storage.registerNamespace({
  id: "script-packages",
  label: "Script packages",
  sizeClass: "small",
  description: "Package archives that scripts import (one per package version).",
  // The archives of the current install and the previous N installs.
  listReferenced: async () => archives.referencedSha256({ manifests: retainedManifests }),
});
```

How the pieces fit:

- **Publish.** The installer builds the archive in memory (packages are small by design; the size cap blocks above 300 MB in total), hashes it and calls `storage.put` with the SHA-256 it computed. The platform verifies the bytes while writing.
- **Reuse, never overwrite.** The archive is not byte-deterministic (tar embeds mtimes). When the storage already holds an archive for an `integrity`, the installer stamps THAT archive's SHA-256 in the manifest and publishes nothing, so every host's integrity check agrees with the stored bytes.
- **Fetch.** `fetchBlob({ integrity })` resolves integrity to SHA-256 through the index and reads the archive with `storage.getBytes`. A missing archive throws `BlobUnavailableError`; like a hash mismatch it triggers the reconcile self-heal, which resolves the installed packages again once (from the stored lockfile, never from an allowlist edited since) to republish what is missing.
- **Satellites.** They still pull through the authenticated `downloadBlob` RPC (and the WS channel), which reads through the storage platform, so a satellite never needs storage credentials.

### Importing archives stored before the storage platform

Earlier releases kept archives in their own stores: Postgres (`script_package_blob_data`, base64 text) or S3 (`CHECKSTACK_SCRIPT_PACKAGES_S3_*`). The schema migration keeps every `script_package_blob` row, drops its NOT NULL on `backend` (now `legacyBackend`) and adds a nullable `sha256`. At startup, one pod (elected with the installer lock) runs `importLegacyBlobs`: for each row without a SHA-256 it reads the bytes from the old store, stores them in the platform namespace, verifies them with `storage.has`, then records the SHA-256 and clears `legacyBackend`. Nothing is deleted from the old stores. A row whose bytes cannot be read is left for the reconcile self-heal (a re-install republishes it).

```ts
await importLegacyBlobs({
  rows: await blobIndex.listLegacy(),
  readers: { postgres: createLegacyPostgresReader({ db }), s3: createLegacyS3Reader() },
  storage,
  markImported: (args) => blobIndex.markImported(args),
  logger,
});
```

## Garbage collection

Two things accumulate as the allowlist changes over time: archives in the shared storage and per-host materialized `trees/<lockfileHash>/` dirs on each host's disk.

### Archive clean-up (shared storage)

The storage platform cleans the `script-packages` namespace daily (and on demand from the Storage page) using `listReferenced`: the archives referenced by the current manifest plus the previous `N` manifests (`DEFAULT_BLOB_GC_RETAIN_PREVIOUS`, default `1`, for rollback and in-flight reconciles toward a just-superseded hash), read from the install state and `script_package_lockfile_history` (pruned to that window after each install). An unreferenced archive is deleted only past the namespace's 24-hour grace period. If `listReferenced` throws, nothing is deleted.

### Tree GC (host-local disk)

After a successful symlink flip (and on every reconcile), each host sweeps its own `trees/` dir, deleting non-current tree dirs older than a grace window. `current`'s target is never a candidate.

- **Active-run safety via conservative grace.** The runner pins an in-flight run to the tree it started on (its `resolutionRoot` dereferences `current` at run start), so deleting a non-current tree with a live run would break it. There is no robust cross-process refcount available (runs are throwaway Bun subprocesses with no reliable release signal, and a crashed run would leak a refcount), so the sweep uses a grace window (`DEFAULT_TREE_GC_GRACE_MS`, default 1h) chosen to comfortably exceed the longest possible run timeout. A tree only becomes eligible once it has been non-current longer than any run could still be using it.
- **Grace is keyed on retirement time, not dir mtime.** A tree's mtime reflects when it was materialized, not when it stopped being `current`. A tree that served as `current` for days has an ancient mtime, so keying the grace window on mtime would make it eligible for deletion the instant it is superseded - and the sweep runs right after a flip, so it would delete a tree an in-flight run is still pinned to. Instead, the atomic flip stamps a `.retired-at` sentinel (epoch ms) into the superseded tree's dir, and the grace window is measured from that timestamp. A non-current tree with no marker (for example one superseded before this scheme existed, or where the flip-time write failed) is retained and lazily back-filled with the current time, so it ages out on a later sweep instead of leaking - but is never deleted on a missing signal.
- **Shared on core and satellites.** The sweep lives in the materialize/flip adapter (`reconcile-fs.ts`), so it applies identically to core pods and satellites. It is best-effort: a sweep failure never fails a reconcile (the new tree is already live).

## Vulnerability auditing

A scheduled pass runs `bun audit --json` against the installed package tree, persists the advisories, and reports every advisory at or above the threshold as a "Script package vulnerability" problem (`script-packages.vulnerability`), so `script-packages.script-packages.manage` holders hear about it once when it appears and once when it is gone. This closes the gap where a CVE published against an already-installed pinned version would otherwise go unnoticed.

### Storage (state-and-scale)

Audit results are cluster-wide state, so they live in two plugin-owned Postgres tables - never in the pod-local on-disk `node_modules` tree:

| Table | Shape | Purpose |
| --- | --- | --- |
| `script_package_audit_advisory` | PK `(lockfile_hash, advisory_id, package_name)`; columns `severity`, `title`, `vulnerable_versions`, `url`, `cvss_score`, `first_seen_at` | The advisories found for a given lockfile hash. The elected runner replaces the whole row set for the current hash on each pass. |
| `script_package_audit_state` | Singleton (`id = "singleton"`) | Last-run summary: `last_run_at`, audited `lockfile_hash`, `total`, per-severity counts, and `error_message`. Drives the settings-page badge. |

Both are read via `createAuditStore` in `stores.ts`. A read returns the same advisories on any pod because it reads Postgres, not the pod-local tree.

### Running the audit

The audit reuses the installer's exact scratch / `.npmrc` / registry-config setup (`resolveRegistryRequestConfig`) so audit and install never drift, then runs `bun audit --json` and parses stdout:

```ts
import { createAuditScanner, parseBunAudit } from "@checkstack/script-packages-backend";

const scanner = createAuditScanner({ scratchDir, cacheDir, registry });
// What an install stored: the package list and its lockfile.
const { advisories } = await scanner.scan({ manifest, bunLock });
```

`bun audit` reports purely from the resolved lockfile against the advisory DB - no package code runs (`--ignore-scripts` is still applied to the install that produces the lockfile). Its exit code is unreliable (non-zero even on a clean tree in some Bun versions), so the runner ignores it and parses stdout; a clean tree emits `{}` (or `[]` with no deps). `parseBunAudit` normalizes severities to npm's scale (`low` | `moderate` | `high` | `critical`; `medium` maps to `moderate`, unknown values to `low`) and sorts deterministically.

### Threshold and problems

`reportVulnerabilityProblems` turns one pass into problem reports; the problems platform owns the de-duplication, so the audit keeps no "already told" state:

- **Record all severities** in `script_package_audit_advisory`, regardless of the threshold.
- **Report `bad`** for every current advisory at or above `AUDIT_NOTIFY_THRESHOLD` (`moderate`: medium, high and critical). Re-reporting an open problem sends nothing; a higher severity sends one "escalated" message.
- **Report `clear`** for an advisory the previous pass had above the threshold that this pass no longer has (fixed, removed or de-escalated below it). The kind's recovery time is 0, so it closes at once with one "recovered" message.
- When a report fails, the previous findings are kept so the next pass retries.

The kind is gated on `script-packages.script-packages.manage` with `defaultFollowers: "gate-rule-holders"`, so every holder is told without following anything (a mute still wins). See [Problem kinds](/checkstack/user-guide/reference/problem-kinds/).

### Scheduling + election

The pass is a daily recurring queue job (`script-packages-audit`, `intervalSeconds: 24*60*60`) wrapped in `createAuditRunner`, which takes `installerLock.tryInstallerLock()` for single-pod election and mutual exclusion with installs. If the lock is held it refuses cleanly (`ran: false` + `reason`) and retries on the next tick. An admin-configurable interval is an explicit follow-up.

```ts
import { createAuditRunner } from "@checkstack/script-packages-backend";

const auditNow = createAuditRunner({
  installerLock, auditStore, loadCurrent, scan,
  reportFindings, emitCompleted,
});
const summary = await auditNow(); // { ran, lockfileHash, total, notified }
```

### RPC + signal surface

- `getAuditState` (query, `manage`) - current advisories + last-run summary for the settings UI.
- `auditNow` (mutation, `manage`) - run an on-demand audit; `ran: false` with a `reason` means the lock was held, retry later.
- `SCRIPT_PACKAGES_AUDIT_COMPLETED_SIGNAL` signal (`{ lockfileHash, total }`) - broadcast on completion so the settings page live-refreshes the advisory list without a reload.

## Data directory

The on-disk package store lives at `<dataDir>/script-packages/`, where `dataDir` is `CHECKSTACK_DATA_DIR` (defaulting to `.data/` under the backend; `bun run dev` points it at the user cache instead, see [Parallel instances](/checkstack/developer-guide/architecture/parallel-instances/#dev-state-outside-the-checkout)). The cold-start cost (a fresh host pulls the full blob set once) is accepted and bounded by the size cap; a persistent cache volume is an optional deployment-side optimization, not required.

## Registry auth

The registry auth token is encrypted at rest (AES-256-GCM via the platform `encrypt`/`decrypt`) and stored as the `auth_secret_ref`. It is decrypted only at install time when rendering `.npmrc`, and is never returned to the client (the DTO carries only `hasAuthToken`) or logged.

A token is only sent to the host it was entered for (scheme, name and port). The main token also covers scoped registries on that host; a scoped registry on another host needs an `authToken` of its own in `setRegistryConfig`. When an address moves to another host, `setRegistryConfig` refuses the change until the token is entered again or cleared. Addresses and tokens with spaces, line breaks or `$` are refused.

The same registry + token resolution is shared by the install path and the live autocomplete RPCs via `resolveRegistryRequestConfig` (registry config → `authSecretRef` → token store), so the two can never drift on how they talk to the registry.

## Live package autocomplete

The `searchPackages` and `getPackageVersions` RPCs (both `manage`-gated) are backend-proxied npm registry lookups powering the "Allowed packages" form's name/version autocomplete. They MUST run server-side: the configured registry can be private with a server-side-only token (the client only ever sees `hasAuthToken`), and browsers can't reach arbitrary registries due to CORS.

`registry-client.ts` is a small `fetch`-based client that:

- Sends `Authorization: Bearer <token>` only when the registry it asks has a token, with an AbortController timeout (~5s) and a capped `size`. Results use the registry's own `-/v1/search` relevance ranking; the endpoint's `popularity` / `quality` / `maintenance` scoring-weight params are intentionally not applied (empirically a no-op on the public npm registry).
- Validates every registry response with zod (`-/v1/search` objects for search; `versions` keys + `dist-tags` for the packument) and maps to the DTO shape. Output `version`/`versions` are relaxed to plain strings so valid-but-unusual versions surface as suggestions; strict `PackageVersionSchema` validation still applies on `addPackage`. The manifest accepts what registries hold, too: names such as `JSONStream` and versions such as `1.0.0-rc.1+build.5` are only bounded in length.
- Selects the scoped registry for a `@scope/x` name from `scopedRegistries` (else the base registry), mirroring the npmrc renderer's scope keys, and URL-encodes the packument path (`@scope%2Fx`).
- Sorts versions newest-first with a tolerant semver-descending comparator: an unparseable version sorts last rather than discarding the whole response.
- Never includes the auth token in any error message; failures throw a typed `RegistryClientError` the router maps to `BAD_GATEWAY`.

A small in-memory TTL cache (~45s, keyed by registry URL + query / name) is a **best-effort, pod-local read cache only** - explicitly not a source of truth (per the state-and-scale rule). Search and version lookups are non-authoritative reads, so a cache miss on another pod simply re-fetches and pod-local divergence is harmless.

## Editor IntelliSense (lazy type acquisition)

Script editors get real autocomplete for installed packages via lazy Automatic Type Acquisition (ATA): the editor fetches a package's declaration files only when an `import`/`require` for it appears in the buffer, and TypeScript's own resolution drives completions. This is why `import { debounce } from "lodash"` autocompletes even though `lodash` ships no own types and the user never imports `@types/lodash`.

### Tree-driven closure extractor

`resolvePackageTypeClosure({ nodeModulesDir, specifier })` resolves the declaration closure for one bare specifier against the materialized tree at `<storeRoot>/trees/<lockfileHash>/node_modules`, mirroring TypeScript's own resolution rather than assuming a `@types` mapping:

- **Own types** - read `package.json` `types`/`typings` and the `exports` map's `types` conditions, falling back to `index.d.ts`. Bundled-types packages (`zod`, `dayjs`) resolve here and have no `@types` companion.
- **`@types` companion** - the DefinitelyTyped dir is computed by the mangling rule (unscoped `lodash` -> `@types/lodash`; scoped `@scope/name` -> `@types/scope__name`, e.g. `@babel/core` -> `@types/babel__core`) and included **only if it actually exists** in the tree.
- Either, both, or neither may be present. Neither yields a graceful `notFound` closure, never a throw.
- Triple-slash `/// <reference path|types>` directives and relative `import`/`require` references are followed (lodash fans out across ~700 files via `/// <reference path>`), as are cross-package `@types` references. Each included package's `package.json` is part of the closure. Files are returned **unwrapped** - no `declare module` envelope - at their real `node_modules/...` paths.
- The closure is bounded by a total-byte ceiling (well above lodash's ~866 KB). If anything is dropped it sets `truncated: true` (surfaced + logged) rather than silently capping.

### Cacheable HTTP route

The closure is served from a raw, HTTP-cacheable route - **not** an oRPC procedure - because oRPC responses in this backend can't set custom HTTP response headers, and the design wants browser-level caching keyed to the install:

```text
GET /api/script-packages/types/:lockfileHash/:encodedSpecifier
Cache-Control: private, max-age=<1y>, immutable
```

The path carries the current `lockfileHash`, so a `(hash, specifier)` closure is immutable for the life of the install; a new install changes the hash and the editor requests a fresh URL. `private` because the registry (and types) may be private. The handler is auth-gated by `script-packages.script-packages.read` (it authenticates the request and checks the same global access the oRPC read endpoints use), returns `409` on a stale hash so the client refetches install state, and never caches a miss. Path build/parse is a shared, unit-tested contract (`buildTypeAcquisitionPath` / `parseTypeAcquisitionPath`).

### Frontend wiring

`@checkstack/ui`'s `CodeEditor` is plugin-agnostic: it accepts an injected `acquireTypes(specifier)` resolver plus an `acquireResetKey`. On a debounced buffer change it parses bare specifiers (a pure, unit-tested function that ignores relative paths, `node:`/`bun` built-ins, and the `context` global), then for each NEW package calls `acquireTypes` and registers the returned files via `addExtraLib` at `file:///node_modules/...`. Compiler options (`moduleResolution: NodeJs`, `baseUrl: "file:///"`, `typeRoots`) make a bare import resolve to its `@types` companion when it has no own types. The acquired-set is shared across editors and resets when `acquireResetKey` (the lockfile hash) changes. The generated `context` ambient global coexists unchanged.

`@checkstack/script-packages-frontend`'s `useScriptPackageTypeAcquisition()` provides the concrete resolver (targets the cacheable route, zod-validates the response) and the current `lockfileHash` as the reset key; the automation Run Script editor and healthcheck collector editors pass both into `DynamicForm`.

### Import-specifier name completion

Lazy ATA can only register a package's types AFTER its name is in the buffer, so while the user is still typing the specifier (`import {} from "lod"`) no module exists yet and the TS worker offers nothing. The `CodeEditor` closes that gap with a dedicated Monaco completion provider (registered once per `typescript`/`javascript`, scoped to the model, disposed on unmount) driven by an injected `importablePackages?: string[]`:

- It fires ONLY when the cursor is inside an import/require module-specifier string, detected by the pure, unit-tested `importSpecifierCompletionContext(lineUpToCursor)` (handles `from "…"`, bare `import "…"`, `require("…")`, dynamic `import("…")`; returns the partial specifier + replace range, or null once the string is closed / outside an import). Trigger characters are `"`, `'`, `/`, and `:` (to advance into a `node:`/`bun:` builtin); manual invoke also works.
- Items are `kind: Module`, insert the bare name into the string range (without touching the quotes), and augment - never replace - the TS worker's own completions. Selecting `lodash` then lets the ATA loop load its `@types/lodash` closure so members complete.

The suggestion list merges two sources (deduped + sorted via the pure `mergeImportCompletionEntries`, each labeled by `detail`):

- **Always-available runtime built-ins** - Node and Bun modules (`node:fs`, bare `fs`, `bun`, `bun:test`, ...), importable in the sandbox regardless of the allowlist. The name list is DERIVED authoritatively at build time from the bundled `@types/node` + `bun-types` declarations: every importable built-in is a top-level `declare module "<spec>"`, so `core/ui/scripts/generate-stdlib-types.ts` parses those names (pure `extractBuiltinModuleSpecifiers`, dropping wildcard / asset-glob shims) and emits `generated/builtin-modules.json` next to the type bundle. No hand-maintained list - it tracks the bundled types automatically. Their types are already loaded ambiently, so completing one needs no acquisition.
- **Installed allowlist packages** - supplied by `useScriptPackageTypeAcquisition().importablePackages`, derived from the installed manifest (what is resolvable at runtime) with `@types/*` companions excluded via the pure `importablePackageNames` helper - you import `lodash`, never `@types/lodash`. Selecting one drives the ATA loop above.
