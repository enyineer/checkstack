# WPX status: cache-queue (F35, F36, WP1/WP6 queue and cache leftovers)

## Changed APIs (old -> new)

Queue (`@checkstack/queue-api`):
- `QueuePlugin.createQueue(name, config, logger)` -> `createQueue({ name, config, logger })` (`CreateQueueArgs`).
- `QueuePlugin` is `RegistryDefinition<Config, QueueCapabilities>`; `capabilities: { distributed, persistent, recurring, delay, priority }` required; `isDefault?`.
- `Queue.enqueue(data, options)` -> `enqueue({ data, options })`; `consume(consumer, options)` -> `consume({ consumer, options })`; `scheduleRecurring(data, options)` -> `scheduleRecurring({ data, options })`; `cancelRecurring(jobId)` -> `cancelRecurring({ jobId })`; `getRecurringJobDetails(jobId)` -> `getRecurringJobDetails({ jobId })`. `EnqueueOptions`, `ScheduleRecurringOptions` exported. Stale "BREAKING CHANGE" comment removed.
- `Queue.testConnection(): Promise<void>` (threw) -> `Promise<ConnectionTestOutcome>`.
- `QueueManager.setActiveBackend(pluginId, config)` -> `setActiveBackend({ pluginId, config })`; new `testBackend({ pluginId, config })` (via `runConnectionTest`) and `getActiveState()`.
- `new UnrecoverableJobError(message, options)` -> `new UnrecoverableJobError({ message, cause })` (the guard now walks queue-api).

Cache (`@checkstack/cache-api`, `@checkstack/cache-utils`):
- `CachePlugin.createProvider(config, logger)` -> `createProvider({ config, logger })` (`CreateProviderArgs`); `CachePlugin` is a `RegistryDefinition<Config, CacheCapabilities>` with required `capabilities: { distributed, persistent, stats, listEntries }` and `isDefault?`.
- `CacheProvider.get/set/delete/deleteByPrefix/has` take one object (`get({ key })`, `set({ key, value, ttlMs })`, `deleteByPrefix({ prefix })`, ...). New optional `testConnection(): ConnectionTestOutcome` and `close()`; the `"stop" in provider` duck typing is gone (memory `stop()` and redis `stop()` became `close()`). `getStats` / `listEntries` are present if and only if declared in `capabilities`.
- `CacheManager.setActiveBackend({ pluginId, config })`, new `testBackend`, `getActiveState()`.
- `CachedScope` (the helper every plugin uses, 84 call sites): `wrap({ key, loader, ttlMs })`, `wrapMany({ ids, keyFor, loader, ttlMs })`, `wrapManyBatched({ ids, keyFor, load, ttlMs })`, `invalidate({ key })`, `invalidatePrefix({ prefix })`, `onError({ op, error })`.

RPC (queue-common / cache-common): `getPlugins` serves the shared registry metadata (`label`, `description`, `icon`, ...) plus `capabilities` and `isDefault` (`displayName` is now `label`); `getConfiguration`/`updateConfiguration` add `status` + `unavailableReason`; new `testConnection` on both. `PluginConfigForm` (ui) takes `label`. The cache router answers `getRuntimeStats` / `listEntries` from the DECLARED `capabilities.stats` / `capabilities.listEntries` (the old presence check was always true because the manager's proxy defines both methods).

Frontends: `QueueConfigTab` / `CacheConfigTab` no longer compare the id to `"memory"`: warnings come from `queueBackendWarning` / `cacheBackendWarning` (declared `capabilities.distributed`), an "unavailable backend" error alert is shown from `status`, and both tabs have a `ConnectionTestPanel` using `testConnection`.

Managers (core/backend): no `"memory"` anywhere. The default backend is the registry entry that declares `isDefault` (its config schema must parse `{}`, a second `isDefault` throws naming both plugins; the default config is the schema defaults, not a hardcoded object). Stored ids `memory` / `bullmq` / `redis` keep resolving (ids unchanged, registries stay `idMode: "global"`). The registries keep ownership (`createOwnedRegistry`, duplicate throws naming both plugins, `unregisterByOwner` on uninstall) and now notify the manager (`onRegistered` / `onRemoved`).

Declared lifecycle: when the plugin of the ACTIVE backend is uninstalled the cache manager closes the provider, serves an empty cache, logs an error and reports `unavailable`; the queue manager stops and detaches every queue proxy (an `enqueue` fails with the reason, consumers are kept), logs an error and reports `unavailable`. Neither falls back silently. Reinstalling the plugin rebuilds from the stored config and re-applies consumers. `CacheManagerImpl.startPolling()` (new, wired in `core/backend/src/index.ts`) follows a switch made on another pod (state-and-scale: the pointer was versioned but the cache never polled it).

F35 `contributes` trap: made loud and checked. `assertOrderingDeclared` (plugin-loader) refuses `env.getExtensionPoint(ref)` for a point with `initBeforeConsumersOf` when the plugin did not declare `contributes` (boot fails with a message naming the missing declaration); static guard `scripts/extension-point-ordering.test.ts`.

## Migrations

None. No persisted id or shape changed (ids `memory` / `bullmq` / `redis`, config rows, `queue:active` / `cache:active` pointer unchanged). Populated-DB case: the stored pointer `{ activePluginId: "memory"|"bullmq"|"redis" }` resolves through the registry (tested: a manager restarted over a store that names `redis` / `bullmq` resolves it; a store with no pointer starts on the declared default).

## Guards added or extended

- `scripts/extension-point-ordering.test.ts` (new): every contributor of an `initBeforeConsumersOf` extension point declares `contributes`.
- `scripts/registry-owned.test.ts`: the queue/cache backend registries are owner-tracking and told to the manager; neither the managers nor the queue/cache settings pages contain `"memory"` / `"redis"` / `"bullmq"` literals.
- `scripts/plugin-facing-object-args.test.ts`: my five allow-list entries removed; the guard now also walks `core/queue-api`, `core/cache-api` and `core/cache-utils`.
- `plugin-loader.ordering.test.ts` (unit test of the loader check).

## Tests

New/extended: `cache-manager.test.ts` (default by `isDefault`, stored id resolves, second default throws, required-field default rejected, close on switch, uninstall drops + closes + reports + no silent fallback, reinstall rebuilds, testBackend outcomes, failed test does not switch, polling follows another pod), `queue-manager.test.ts` (same family incl. consumers re-applied), `core/cache-backend/src/router.test.ts` (new), `core/queue-backend/src/router.test.ts`, `queueBackendWarning.logic.test.ts`, `cacheBackendWarning.logic.test.ts`. Silent-runtime fakes found by AST scan and fixed (typecheck cannot catch them): `plugin-jobs.test`, `membership-wakes.test`, `builtin-triggers.test`, automation `test-fixtures.ts`, healthcheck `queue-executor.test` (9 mocks), `schedule-reconciler(.it).test`, `rollup-consumer.test`, `automations.test`, anomaly `detector.test`, auth `auth-cache.test`, logstream `push-token-invalidation.test` and every CacheProvider fake (codemod over all files with `deleteByPrefix`).

## Docs

`developer-guide/backend/{queue-system,cache-system,registries,plugins,config-service}.md`, `examples/queue-patterns.md`, `testing/backend-utilities.md`, `frontend/infrastructure-config.md`, `getting-started/upgrading-to-1-0.md` (table rows + capabilities bullet). The extension catalog page is generated and unchanged. Docs index NOT regenerated (lead does it).

## Changesets

`.changeset/queue-cache-extensibility-1-0.md` (major: queue-api, cache-api, queue-common, cache-common, cache-utils; minor: queue/cache backend + frontend, the four backend plugins, backend, test-utils-backend, ui; BREAKING CHANGES list; states the `--accept-breaking` api-snapshot regeneration), `.changeset/queue-cache-call-sites.md` (patch, every other package whose call sites/fakes the codemod touched), `.changeset/queue-cache-docs-index.md` (ai-backend patch).

## api-snapshots / export snapshots

`api-snapshots/queue.v1.json` and `cache.v1.json` regenerated (`check-api-stability --write --accept-breaking`, already in place), export snapshots up to date (`generate:export-snapshots:check`).

## Considered and accepted

- **Ids stay unqualified** (`memory`, `bullmq`, `redis`; registries `idMode: "global"`). The active-backend pointer AND the backend's config row are keyed by that id, and the brief allows keeping ids. Qualifying would need a config-store data migration and buys nothing: the platform no longer recognises backends by id. The `// WP5: qualify` comments are replaced by this explanation.
- **No queue/cache scaffolder templates exist** (`core/scripts/src/templates` has only generic backend/frontend/common templates, none mentions queue or cache signatures), so there was nothing to update.
- **`CacheProvider.getMany/setMany/getOrSet/namespaces` (F36)**: additive after 1.0 (the audit marks it additive); `CachedScope.wrap/wrapMany/wrapManyBatched` already cover read-through and bulk reads.
- **The cache backend stays selectable only by one active provider** (no per-plugin cache backend): unchanged design.
- **`QueueStats.scope` / `CacheStats.scope`** stay as runtime figures next to the new declared `distributed` capability (the stats scope is a measurement of what the backend actually reports, the capability is the declaration used for warnings).
- **`UnrecoverableJobError` subclasses**: `HookPayloadMismatchError` in core/backend was migrated to the object constructor.

## Verification

- `tsgo -p <pkg> --noEmit` over EVERY `core/*` and `plugins/*` package (the shared `tsgo -b` skips projects whose dependency has errors, so I checked each package on its own): 0 errors that mention queue/cache/CachedScope/UnrecoverableJobError. 13 remaining errors are other agents' in-flight work (healthcheck-gitops-kinds test namespace types, dashboard-frontend test, core/scripts doctor).
- ESLint (`--max-warnings 0`) on my packages and the 95 touched files: clean.
- Tests: queue/cache packages and plugins 187 + 10 pass; core/backend + every package whose fakes were migrated: 9084 pass, 4 fail, none mine (owned-registries "every package that owns an extension point" lists the `*-backend-api` splits of other agents; `plugin-facing-object-args` lists automation `inStateForMs/inStateSince`; `no-owner coverage gap` in triage; one flaky backend-api-surface run that passes on rerun). Guards: `registry-owned` (my describes pass), `extension-point-ordering`, `check-dependency-direction` OK.

## Not done

Nothing in scope. Cross-scope notes for the lead: (1) an AI-reachable `queue.testConnection` / `cache.testConnection` were added to the contracts, so the AI tool catalogue changes with them; (2) `bun.lock` gained `@checkstack/test-utils-backend` and `zod` as dev deps of `@checkstack/cache-backend` (router test).
