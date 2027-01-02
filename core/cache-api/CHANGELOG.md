# @checkstack/cache-api

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: Every registry takes one definition shape and every extension point one verb, `register`.

  Registries (`RegistryDefinition`: `id`, `label`, `description`, `icon`, `config: Versioned`): health-check strategies and collectors, queue and cache backends, notification strategies, automation actions and triggers, telemetry source types, status-page widget types, dashboard blocks, integration providers. Auth strategies keep their flat config fields but register on the same verb. Registered ids and stored configs are unchanged (pinned by `scripts/registry-id-stability.test.ts` and `scripts/registry-stored-config-compat.test.ts`); no data migration.

  BREAKING CHANGES:

  - `displayName` is `label` on every registry definition; a bare `configSchema` is `config: new Versioned({ version: 1, schema })` for telemetry source types and status-page widget types.
  - The verbs `addStrategy`, `addProvider`, `registerTrigger`, `registerWidgetType`, `registerSourceType`, `registerTool`, `registerSkill`, `registerChapters`, `registerSearchProvider`, `registerSink`, `connectTap`, `registerKind`, `registerBlobStore`, `registerSecretBackend`, `registerAudienceSink`, `registerResourceAccessResolver`, `registerSubscriptionSpec`, `registerCapability`, `registerCheckBridge`, `registerScope`, `registerWallView`, `registerSystemScope`, `registerHealthStateProvider`, `registerResolver`, `registerPublicPath`, `registerAction` and `contribute` on extension points are all `register(definition)`. Use `register`.
  - `usageMetricsExtensionPoint`: `registerSizeMetric`, `registerFeatureGauge` and `registerFeatureCounter` are `register({ kind: "size" | "gauge" | "counter", ... })`.
  - `dashboardBuildingBlocksExtensionPoint`, `dashboardSnapshotExtensionPoint` and `dashboardWidgetSnapshotExtensionPoint` are replaced by `dashboardBlockExtensionPoint.register({ ...spec, snapshot })`. A snapshot reader no longer carries `dataSourceId` or `widgetId`.
  - `betterAuthExtensionPoint` is `authStrategyExtensionPoint`; the `providerExtensionPoint` alias of `integrationProviderExtensionPoint` is removed.
  - Queue and cache backends and the health-check strategy and collector registries are extension points (`queueBackendExtensionPoint`, `cacheBackendExtensionPoint`, `healthCheckStrategyExtensionPoint`, `healthCheckCollectorExtensionPoint`); `coreServices.queuePluginRegistry` and `coreServices.cachePluginRegistry` are removed, and `healthCheckRegistry` / `collectorRegistry` are read-only.
  - Extension point ids are `<owner>.<noun>` (for example `auth.strategy`, `integration.provider`, `notification.audience`, `secrets.backend`, `triage.issues`). They are in-process only and persisted nowhere.
  - In development and test, notification strategy, automation action and trigger, telemetry source and auth strategy configs are audited with `enforceConfigBounds` at registration: describe every field and bound every string, number and array.

- fe5dedc: Settings, config schemas, secrets and registries share one shape.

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

- fe5dedc: Freeze the queue and cache backend contracts for 1.0. `api-snapshots/queue.v1.json` and `api-snapshots/cache.v1.json` were regenerated with `--accept-breaking` (the queue and cache RPC shapes below changed inside the unreleased v1).

  New: backends declare what they are. `QueuePlugin.capabilities` (`distributed`, `persistent`, `recurring`, `delay`, `priority`) and `CachePlugin.capabilities` (`distributed`, `persistent`, `stats`, `listEntries`) are required, and the in-process backend declares `isDefault`. The platform never branches on a backend id any more: the settings pages warn for any backend whose `capabilities.distributed` is `false`, the managers start a fresh install on the backend that declares `isDefault` (at most one, and its config must parse `{}`; a second one throws naming both plugins), and the cache runtime panel offers stats and entries from the declared `stats` / `listEntries`. The ids `memory`, `bullmq` and `redis` are persisted data and stay as they are, so stored configuration keeps working.

  New: declared lifecycle and connection tests. `CacheProvider.close?()` replaces the `"stop" in provider` duck typing; `CacheProvider.testConnection?()` and `Queue.testConnection()` answer with a `ConnectionTestOutcome`. New `queue.testConnection` and `cache.testConnection` RPCs and a Test panel on both settings tabs check a draft before it is saved; `setActiveBackend` refuses to switch when the check fails. When the plugin that contributed the ACTIVE backend is uninstalled, the managers close and drop what they built from it, log an error and report `unavailable` (`getActiveState()`, `status` / `unavailableReason` on `getConfiguration`) instead of serving a dead backend; reinstalling the plugin rebuilds it from the stored configuration. A contributor that forgets `contributes: [queueBackendExtensionPoint]` / `[cacheBackendExtensionPoint]` now fails its boot with a clear message (`scripts/extension-point-ordering.test.ts` checks it statically).

  BREAKING CHANGES:

  - `QueuePlugin.createQueue({ name, config, logger })` (was `createQueue(name, config, logger)`) and `CachePlugin.createProvider({ config, logger })` (was `createProvider(config, logger)`). `CreateQueueArgs` and `CreateProviderArgs` are exported.
  - `QueuePlugin` and `CachePlugin` require `capabilities`; `label` and `description` are `Text`, `icon` is optional.
  - `Queue.enqueue({ data, options })`, `consume({ consumer, options })`, `scheduleRecurring({ data, options })`, `cancelRecurring({ jobId })`, `getRecurringJobDetails({ jobId })` take one object. `EnqueueOptions` and `ScheduleRecurringOptions` are exported. `Queue.testConnection()` returns `Promise<ConnectionTestOutcome>` (was `Promise<void>` that threw).
  - `CacheProvider.get({ key })`, `set({ key, value, ttlMs })`, `delete({ key })`, `deleteByPrefix({ prefix })`, `has({ key })`. `getStats` and `listEntries` are implemented if and only if the plugin declares `capabilities.stats` / `capabilities.listEntries`. `stop()` is replaced by `close()`.
  - `CachedScope` (`@checkstack/cache-utils`): `wrap({ key, loader, ttlMs })`, `wrapMany({ ids, keyFor, loader, ttlMs })`, `wrapManyBatched({ ids, keyFor, load, ttlMs })`, `invalidate({ key })`, `invalidatePrefix({ prefix })` and `onError({ op, error })`.
  - `QueueManager.setActiveBackend({ pluginId, config })` and `CacheManager.setActiveBackend({ pluginId, config })`; both managers gain `testBackend({ pluginId, config })` and `getActiveState()`.
  - `UnrecoverableJobError({ message, cause })` takes one object.
  - `queue.getPlugins` and `cache.getPlugins` answer the shared registry metadata (`label`, `description`, `icon`, ...) plus `capabilities` and `isDefault`: `displayName` is now `label`. `getConfiguration` and `updateConfiguration` add `status` (`active` or `unavailable`) and `unavailableReason`. `PluginConfigForm` in `@checkstack/ui` takes `label` instead of `displayName`.
  - `createMockQueueManager` (`@checkstack/test-utils-backend`) follows the new `Queue` and `QueueManager` shapes.

- fe5dedc: Checkstack 1.0.0.

  The platform release (`@checkstack/release`, the Docker tag, About page and
  stamped SDK version) goes from 0.149 to 1.0.0. Every public package takes a
  major bump for the 1.0 release: packages on 0.x
  become 1.0.0, and the few packages already past 1.0 move to their next major.
  From here on the RPC contracts, `*-common` exports, extension points, slots,
  routes, GitOps kinds and the SDK follow semantic versioning and the API
  stability policy (per-plugin contract versions at `/api/<plugin>/v<N>/...` and
  `/rest/<plugin>/v<N>/...`, deprecation before removal, committed API
  snapshots).

  The breaking changes of this release are listed in the individual changesets
  and consolidated in the "Upgrading to 1.0" guide
  (`/checkstack/user-guide/installation/upgrading-to-1-0/`).

  This release fixes three bugs that every 0.x version has. The upgrade repairs
  what they left behind by itself:

  - With the BullMQ queue, failed background work was tried once and then dropped,
    and an event several parts of Checkstack waited for reached only one of them.
  - A secret inside a group of settings could be stored unencrypted and returned
    when the settings were read (the custom CA certificate of an LDAP sign-in, an
    early Vault credential, the backup of integration connections).
  - A plugin that changed its id started with empty tables next to its old data.

  BREAKING CHANGES:

  - Removed packages (no 1.0 release; stop depending on them): `@checkstack/infrastructure-common` and `@checkstack/infrastructure-frontend` are removed. The Queue and cache settings page lives in `@checkstack/queue-frontend` / `@checkstack/cache-frontend` (`/settings/queue-and-cache`); old `/infrastructure/config` URLs redirect.

- fe5dedc: 1.0 sweep of the plugin-author API (foundation packages): removes every deprecated or compatibility surface, narrows the package `exports` maps, closes Storybook gaps and brings the plugin scaffold in line with the final APIs. Call sites in the in-repo frontends and backends are updated.

  BREAKING CHANGES:

  - @checkstack/frontend-api: removed `PluginRoute.title` (the page name comes from `route.ia.label` on the `RouteSpec` in `*-common`).
  - @checkstack/frontend-api: removed `PluginRoute.standalone` (use `chrome: "none"`) and the derived `AppRoute.standalone` (read `AppRoute.chrome === "none"`), plus `AppRoute.title`.
  - @checkstack/frontend-api: removed `NavGroups`, `NavGroupName` and `legacyNavGroupToIaNode`, and the runtime mapping of a leftover `nav.group` / `nav.label` / `nav.order` to an IA node. A route without `ia` is no longer placed in the sidebar (`bun run check:ia` fails); declare `ia` on the `RouteSpec`.
  - @checkstack/frontend-api: removed the `NavEntry` type alias (use `NavPresentation`) and `isScopePaused` (use `!isRelativeTimeRange({ range })` together with your explicit pause flag).
  - @checkstack/frontend-api: `package.json` now has an `exports` map (`.` and `./package.json`); deep imports of internal files are no longer resolvable.
  - @checkstack/ui: removed the `success`, `warning` and `info` variants of `Badge` (use `StatusBadge` for a status, or the `secondary` / `outline` variants for a plain label).
  - @checkstack/ui: removed the ignored `icon` prop from `PageLayout` and `PageHeader`.
  - @checkstack/ui: removed the ignored `surface` prop from `DetailCard`, `DetailCardProps` is now plain `HTMLAttributes<HTMLDivElement>`, and removed the duplicate export `detailCardSurfaceFlat` (use `detailCardSurface`).
  - @checkstack/ui: removed `manualLowPower`, `toggleManualLowPower` and `setManualLowPower` from `usePerformance()` (use `reduceMotion` / `setReduceMotion`).
  - @checkstack/ui: `chartCardChromeClass` no longer takes an options argument; call it as `chartCardChromeClass()`.
  - @checkstack/ui: removed the `surface-2` colour token, the `--surface-2` CSS variable and the `bg-surface-2` / `surface.2` Tailwind class (use `surface`, which it always equalled).
  - @checkstack/ui: the `exports` map no longer exposes `./src/*`; only `./src/fonts.css`, `./src/themes.css`, `./src/vite-monaco`, `./src/components/CodeEditor/generateTypeDefinitions`, `./code-editor`, `./tailwind-preset` and `./package.json` resolve.
  - @checkstack/backend-api: removed `RouteOptions`, `getAggregatedFields`, `isChartMeta`, `validateRouter`, `isColorSchema`, `isHiddenSchema`, `isTemplatableSchema` and `getOptionsResolverMetadata`.
  - @checkstack/backend-api: `createMockRpcContext` is no longer exported from the package root (which pulled `bun:test` into the production entry point); import it from `@checkstack/test-utils-backend`.
  - @checkstack/backend-api, @checkstack/cache-api, @checkstack/cache-utils, @checkstack/test-utils-backend: `package.json` now has an `exports` map (`.` and `./package.json`, plus `./test-utils` on backend-api); deep imports of internal files are no longer resolvable.
  - @checkstack/common: removed `ChartMetaAnomalyEnabled` (narrow against `ChartMetaAnomalyNumeric | ChartMetaAnomalyCategorical`), `ExtractOperationType`, `InferProcedureMetadata`, `isMentionHref` (use `parseMentionHref`), `assertValidPluginId` and `isStatusKind`.

  Scaffold changes (`create-checkstack-plugin` / `@checkstack/scripts`, not breaking for existing plugins): the scaffolded contract renames `getItems` to `listItems` (paginated: `limit` default 50 max 200, `offset`), declares `meta.ai` on every procedure and throws `NOT_FOUND` as an `ORPCError`; the scaffolded frontend drops `title` and the `PageLayout` `icon`. The scaffolded standalone root now pins `@checkstack/eslint-plugin` at `^1.0.0` (was `^0.1.0`).

  Also: every exported `@checkstack/ui` component now has a Storybook story (new stories for `CardHeaderRow`, `TableFooter`, `SearchShortcutHint`, `ReferencedItems`, `SystemMultiSelect` and `TemplateInput`) and every story file carries the `autodocs` tag; the backend services guide gains a complete `coreServices` reference.

### Minor Changes

- fe5dedc: A change to roles, teams, health checks or other cached data is no longer undone by a read that was running at that moment. This now also holds for changes that clear a group of entries, and between several servers that share a Redis cache.

  `CacheProvider.isShared` (optional) tells whether other instances see what this one writes.

- fe5dedc: The queue and cache settings show the configuration that is in use. The form read it from the wrong place and was always empty. `QueueManager.getConfigView` and `CacheManager.getConfigView` return a backend's stored configuration without its secrets.

  The selected cache backend serves as soon as its plugin has started, before the other plugins do. What they cached while starting used to be dropped.

### Patch Changes

- fe5dedc: The package has a README and a description on npm, and says whether plugin authors compile against it. CI reports a changed signature of every such package.
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
  - @checkstack/common@1.0.0

## 0.3.23

### Patch Changes

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
  - @checkstack/common@0.25.0

## 0.3.22

### Patch Changes

- Updated dependencies [adeafe0]
  - @checkstack/common@0.24.1

## 0.3.21

### Patch Changes

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0

## 0.3.20

### Patch Changes

- Updated dependencies [6c8b36b]
  - @checkstack/common@0.23.0

## 0.3.19

### Patch Changes

- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
  - @checkstack/common@0.22.0

## 0.3.18

### Patch Changes

- Updated dependencies [c55d7c6]
  - @checkstack/common@0.21.0

## 0.3.17

### Patch Changes

- Updated dependencies [faf98f5]
  - @checkstack/common@0.20.0

## 0.3.16

### Patch Changes

- Updated dependencies [e430fbe]
- Updated dependencies [0d912a3]
  - @checkstack/common@0.19.0

## 0.3.15

### Patch Changes

- Updated dependencies [defb97b]
  - @checkstack/common@0.18.0

## 0.3.14

### Patch Changes

- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
  - @checkstack/common@0.17.0

## 0.3.13

### Patch Changes

- Updated dependencies [d2077bd]
  - @checkstack/common@0.16.0

## 0.3.12

### Patch Changes

- Updated dependencies [56e7c75]
  - @checkstack/common@0.15.0

## 0.3.11

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1

## 0.3.10

### Patch Changes

- 13373ce: Break the publish-time dependency cycle between `@checkstack/backend-api` and `@checkstack/cache-api` / `@checkstack/queue-api`.

  `cache-api` and `queue-api` only ever used `Logger` and `Migration` from `backend-api` as `import type`, yet declared `@checkstack/backend-api` as a runtime dependency. In the monorepo this is harmless (everything resolves via `workspace:*`), but once published, `bun publish` freezes each `workspace:*` into a concrete pin of the _other_ package's then-current version. Because the dependency is mutual, a consumer installing these packages from the registry must resolve `backend-api -> cache-api -> backend-api -> ...` backward through release history until it reaches ancient versions that shipped raw `workspace:*` ranges and a long-removed `@checkstack/cache-api@0.1.0` pin - which fail to resolve. This surfaced as `bun install` errors (and a missing `checkstack-dev` binary) in freshly scaffolded standalone plugins.

  `Logger` and `Migration` now live in `@checkstack/common` (a dependency-free leaf package). `@checkstack/backend-api` re-exports both for backward compatibility, so existing `import type { Logger, Migration } from "@checkstack/backend-api"` call sites are unchanged. `cache-api` and `queue-api` now depend on `@checkstack/common` instead of `@checkstack/backend-api`, removing the cycle.

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0

## 0.3.9

### Patch Changes

- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
  - @checkstack/backend-api@0.21.0

## 0.3.8

### Patch Changes

- Updated dependencies [a57f7db]
  - @checkstack/backend-api@0.20.0

## 0.3.7

### Patch Changes

- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
  - @checkstack/backend-api@0.19.0

## 0.3.6

### Patch Changes

- Updated dependencies [6d52276]
- Updated dependencies [35bc682]
  - @checkstack/backend-api@0.18.0

## 0.3.5

### Patch Changes

- @checkstack/backend-api@0.17.1

## 0.3.4

### Patch Changes

- Updated dependencies [f23f3c9]
  - @checkstack/backend-api@0.17.0

## 0.3.3

### Patch Changes

- Updated dependencies [a06b899]
- Updated dependencies [a06b899]
  - @checkstack/backend-api@0.16.0

## 0.3.2

### Patch Changes

- Updated dependencies [1909a61]
- Updated dependencies [b33fb4d]
  - @checkstack/backend-api@0.15.3

## 0.3.1

### Patch Changes

- @checkstack/backend-api@0.15.2

## 0.3.0

### Minor Changes

- aa89bc5: Replace the bespoke `registerInfrastructureTab()` registry with a standard
  slot-extension contract (`InfrastructureTabsSlot` from
  `@checkstack/infrastructure-common`). Plugins now contribute infrastructure
  tabs via `createSlotExtension`, depending only on the slot owner.

  The slot system in `@checkstack/frontend-api` gains a second type parameter
  on `createSlot<TContext, TMetadata>` so extensions can declare typed static
  metadata at registration time (label, icon, access rules, ordering for the
  infrastructure tab bar). A new `useSlotExtensions(slot)` hook returns typed
  extensions and subscribes to plugin lifecycle changes.

  Each tab body now stacks a **Runtime** sub-section (live state, read-only)
  on top of a **Configuration** sub-section (settings, gated by `canUpdate`).

  **Queue runtime panel.** Surfaces aggregated counts (pending / processing /
  completed / failed) plus three sub-tabs of recent jobs: **Active**, **Recent
  failed** (with the failure message), and **Recent completed** (with
  duration). Job payloads are deliberately not surfaced — they may carry
  secrets and need a separate manage-access gate to be shown.

  To support this, `Queue<T>` gains a required `listJobs(opts)` method
  returning `JobSummary[]` (no payloads), and `QueueStats` gains a
  `scope: "instance" | "cluster"` field. The in-memory queue keeps rolling
  ring buffers (200 entries) for completed/failed history and tracks active
  jobs by id; BullMQ uses native `getJobs`. `QueueManager.listJobs` aggregates
  across queues and sorts (most-recent-first for terminal states, FIFO for
  active/waiting/delayed).

  **Cache runtime panel.** Lists the top N entries by size (or by recency) so
  operators can debug a cache filling up. Values are deliberately omitted —
  PII / secret risk. Backends opt in via an optional `listEntries?` method on
  `CacheProvider`; non-supporting backends return `{ supported: false }` and
  the UI renders a "not supported by this backend" hint. The in-memory cache
  implements it using its existing per-entry byte tracking.

  `CacheStats` also gains `scope: "instance" | "cluster"`.

  **Multi-instance scope warning.** A new `<InstanceScopeBanner>` component in
  `@checkstack/ui` renders a yellow banner above any runtime panel whose
  backend reports `scope: "instance"` — i.e. in-memory queue or cache running
  in a horizontally scaled deployment. The banner explains the metrics are
  local to the responding replica and recommends switching to a clustered
  backend (Redis-backed queue / cache) for cluster-wide visibility.

  **Bug fix — stable cache provider proxy.** `CacheManagerImpl.getProvider()`
  now returns a single stable proxy that delegates to whatever provider is
  currently active. Previously, consumers of `createCachedScope` (and any
  direct `cacheManager.getProvider()` caller) captured the active provider
  reference at plugin-init time. After any `setActiveBackend` call — including
  saving the same memory config in the new Cache tab, which reconstructs the
  in-memory cache — those scopes wrote to an orphaned old provider while the
  runtime panel read stats from the new (empty) one, making the runtime panel
  appear to report 0 keys. With the proxy, all consumers share a single stable
  identity and writes always land in the active provider.

  **Bytes tracking on the in-memory cache.** `InMemoryCache.getStats().sizeBytes`
  now returns a running approximation (UTF-8 bytes of the key plus
  `v8.serialize(value).byteLength`, with a JSON fallback) that's kept in sync
  across all eviction paths. Treat the number as a sanity gauge; it doesn't
  include `Map` per-entry overhead.

  **Pagination.** Both `Queue<T>.listJobs` and `CacheProvider.listEntries?`
  are offset-paginated. Inputs gain an `offset: number`; outputs change to
  `{ items, total: number | null, hasMore: boolean }`. `total` is nullable
  so backends that can't compute it cheaply still paginate via `hasMore`.
  The UI uses the existing `<Pagination>` component with a 25-row default
  page size. `QueueManager.listJobs` aggregates by over-fetching
  `[0, offset+limit)` per queue, merge-sorting, then slicing the window —
  optimal for the single-queue case, acceptable for the multi-queue case
  within the UI's reasonable page-depth bounds. BullMQ uses native offset
  ranges via `getJobs(types, start, end)` plus `getJobCounts` for `total`.

  **Pending tab.** The Queue runtime panel exposes a virtual `"pending"`
  state (waiting ∪ delayed, FIFO). It's now the default sub-tab, since
  "what's queued up?" is the most common question. Per-row state is shown
  when viewing the combined list.

  **Recurring schedules visible under Pending.** Cron- and interval-based
  recurring jobs (e.g. healthchecks) are surfaced under Pending/Delayed
  between fires, with a `nextRunAt` countdown column and a "(recurring)"
  label. `JobSummary` gains optional `nextRunAt: Date` and `recurring:
boolean` fields. The in-memory queue synthesises these rows from its
  `recurringJobs` registry; BullMQ already materialises the next fire of
  each scheduler as a delayed job and we now surface its trigger time and
  the `repeatJobKey`-derived `recurring` flag.

  **Bug fix — drop hook emits with no listeners.** `EventBus.emit` no
  longer enqueues a job when zero listeners (distributed or instance-local)
  are registered for the hook. Previously, hooks like
  `core.plugin.initialized` — emitted on every plugin init but subscribed
  to by nothing in the core repo — accumulated one waiting job per emit
  forever. The in-memory queue's `processNext` short-circuits when there
  are zero consumer groups, so its post-loop cleanup never ran for these
  orphaned jobs. The fix drops the emit at the source and logs a debug
  line. Note: in distributed deployments using a Redis-backed queue, this
  means a subscriber on another replica won't receive an event if no
  replica that emits it has a local listener. Plugins needing cross-process
  delivery must register their listener on every replica that should
  receive the hook.

  **Breaking notes (treated as minor under beta semantics)**:

  - `@checkstack/infrastructure-common` removes `registerInfrastructureTab`
    and `getInfrastructureTabs`; former callers must register an extension
    into `InfrastructureTabsSlot`.
  - `@checkstack/queue-api`'s `Queue<T>` interface requires the new
    `listJobs(opts)` method returning `ListJobsResult` (paginated). Both
    bundled queue backends (memory, BullMQ) are updated; out-of-tree
    implementations will need to add it.
  - `QueueStats` and `CacheStats` add a required `scope` field.
  - `CacheProvider.listEntries?` (when implemented) now returns
    `ListEntriesResult` instead of `CacheEntrySummary[]`.
  - `JobState` adds a `"pending"` variant.

### Patch Changes

- @checkstack/backend-api@0.15.1

## 0.2.4

### Patch Changes

- Updated dependencies [50e5f5f]
  - @checkstack/backend-api@0.15.0

## 0.2.3

### Patch Changes

- Updated dependencies [302cd3f]
  - @checkstack/backend-api@0.14.1

## 0.2.2

### Patch Changes

- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
  - @checkstack/backend-api@0.14.0

## 0.2.1

### Patch Changes

- @checkstack/backend-api@0.13.1

## 0.2.0

### Minor Changes

- 8d1ef12: ## Per-entity caching with single-flight + safe invalidation across the dashboard hot paths

  ### `@checkstack/cache-api`

  - **Breaking** for backend implementors: `CacheProvider` now requires `deleteByPrefix(prefix: string): Promise<number>` for family-level invalidation. The in-memory provider implements it; downstream providers (Redis, etc.) must add it before upgrading.
  - `createScopedCache` forwards `deleteByPrefix` and keeps prefixes scoped to the calling plugin.

  ### `@checkstack/cache-utils` (new package)

  High-level read-through caching helpers built on `CacheProvider`:

  - `createCachedScope({ cacheManager, pluginId })` returns a scope with `wrap`, `wrapMany`, `invalidate`, and `invalidatePrefix`.
  - **Single-flight**: concurrent cache misses for the same key share one loader.
  - **Per-entity bulk caching** via `wrapMany` so list/bulk RPCs cache by id rather than by the full input shape — overlapping callers share entries and invalidation stays exact.
  - **Race-safe invalidation** via per-key epoch counters: a loader started before a mutation cannot repopulate the cache with stale data after the mutation invalidates it. The mutation invariant is `db.write → cache.invalidate (await) → signals.emit`.
  - Cache failures fall through to the loader so a cache outage cannot break reads.

  ### `@checkstack/backend`

  - The internal null `CacheProvider` (used when no cache backend is configured) now implements the new `deleteByPrefix` method as a no-op. Patch bump only — no behavior change for existing callers.

  ### `@checkstack/healthcheck-backend`

  - `getSystemHealthStatus` and `getBulkSystemHealthStatus` now read through a per-system cache (`healthcheck:status:<systemId>`), eliminating N database queries per dashboard refresh for unchanged systems.
  - Mutation paths (configuration CRUD, system associations, satellite ingest, queue-driven check runs, system/satellite removal hooks) invalidate affected keys before broadcasting their signals so frontend refetches always observe fresh data.

  ### `@checkstack/incident-backend`

  - `listIncidents`, `getIncident`, `getIncidentsForSystem`, and `getBulkIncidentsForSystems` now read through a scoped cache:
    - per-incident at `incident:<id>`
    - per-system at `system:<systemId>`
    - per-filter-shape at `list:<stable-stringify(filters)>` for the few list shapes the dashboard polls
  - Mutations (`createIncident`, `updateIncident`, `addUpdate`, `resolveIncident`, `deleteIncident`) invalidate the incident, every affected system, and every cached list before broadcasting `INCIDENT_UPDATED`.
  - The catalog `systemDeleted` cleanup hook drops that system's cached entries.

  ### `@checkstack/maintenance-backend`

  - `listMaintenances`, `getMaintenance`, `getMaintenancesForSystem`, and `getBulkMaintenancesForSystems` use the same per-entity / per-system / per-filter-shape pattern as incidents.
  - Mutations (`createMaintenance`, `updateMaintenance`, `addUpdate`, `closeMaintenance`, `deleteMaintenance`) invalidate before broadcasting `MAINTENANCE_UPDATED`.

  ### `@checkstack/catalog-backend`

  - Topology reads (`getEntities`, `getSystems`, `getSystem`, `getGroups`, `getSystemGroupIds`) cache under the `entity:` family (25s TTL).
  - Views (`getViews`) and per-system contacts (`getSystemContacts`) cache in their own families.
  - System / group / membership mutations drop the entire `entity:` family (every reader joins the same tables); view and contact mutations drop only their respective scopes.

  ### `@checkstack/slo-backend`

  - `listObjectives`, `getObjective`, `getObjectivesForSystem`, and `getBulkObjectivesForSystems` cache results including the expensive `engine.computeStatus` output.
  - Per-entity caching for the bulk handler so dashboards with overlapping system sets share entries.
  - Mutations (`createObjective`, `updateObjective`, `deleteObjective`) invalidate before broadcasting `SLO_STATUS_CHANGED`.

  ### `@checkstack/anomaly-backend`

  - New `router-cache.ts` adds a cache scope distinct from the existing detector baseline cache, keyed by stable filter hash.
  - `getAnomalies` and `getAnomalyBaselines` cache through this scope (15s TTL).
  - The detector invalidates the router cache before broadcasting `ANOMALY_STATE_CHANGED` on every state transition (suspicious/anomaly/recovered).
  - Config mutations also invalidate.

  ### `@checkstack/notification-backend`

  - `getUnreadCount`, `getNotifications`, and `getSubscriptions` cache per-user.
  - `markAsRead`, `deleteNotification`, `notifyUsers`, and `notifyGroups` invalidate every affected user's cache before sending realtime signals to that user.
  - `subscribe` and `unsubscribe` invalidate the user's subscription cache.

  ### `@checkstack/announcement-backend`

  - `getActiveAnnouncements` caches per-user (or anonymous) and per-`includeDismissed` flag (45s TTL — admin-driven, slowly changing).
  - `listAllAnnouncements` caches under a single key.
  - `dismissAnnouncement` only drops that user's cache; `createAnnouncement`, `updateAnnouncement`, `deleteAnnouncement` drop every user's cache before broadcasting `ANNOUNCEMENT_UPDATED`.
  - The auth `userDeleted` cleanup hook drops that user's cached entries.

- 8d1ef12: ## Infrastructure Configuration Shell & Cache System

  ### New Packages

  - **`@checkstack/cache-api`**: Core cache abstractions — `CacheProvider` interface, `createScopedCache` factory for plugin key isolation, `CachePlugin`/`CacheManager` lifecycle interfaces.
  - **`@checkstack/cache-common`**: Shared cache types, RPC contract (`getPlugins`, `getConfiguration`, `updateConfiguration`), access rules, and plugin metadata.
  - **`@checkstack/cache-backend`**: Cache settings RPC router — exposes plugin discovery, configuration read/write endpoints with access-gated authorization.
  - **`@checkstack/cache-frontend`**: Cache configuration tab component for the Infrastructure Settings page.
  - **`@checkstack/infrastructure-common`**: Infrastructure tab registry, routes, and shared types for the IDE-style configuration shell.
  - **`@checkstack/infrastructure-frontend`**: Infrastructure Settings page with vertical tab bar, per-tab access control, and user menu integration.

  ### Modified Packages

  - **`@checkstack/backend-api`**: Added `cachePluginRegistry` and `cacheManager` to `RpcContext` and `coreServices`.
  - **`@checkstack/backend`**: Registered cache services in boot sequence, added cache config loading, extended dependency sorter for cache plugin ordering.
  - **`@checkstack/queue-frontend`**: Refactored from standalone `/queue/config` route to an infrastructure tab. Queue settings now live inside the Infrastructure Settings page.

  ### Architecture

  The former monolithic Queue Config page is replaced by a pluggable Infrastructure Settings shell (`/infrastructure/config`). Plugins register configuration tabs via `registerInfrastructureTab()` with their own access rules, icons, and components. The shell evaluates per-tab access and only renders tabs the user can see.

### Patch Changes

- Updated dependencies [8d1ef12]
  - @checkstack/backend-api@0.13.0
