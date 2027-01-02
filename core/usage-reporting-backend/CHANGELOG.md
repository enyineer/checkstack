# @checkstack/usage-reporting-backend

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/outbound-proxy-backend-api@1.0.1
  - @checkstack/usage-reporting-backend-api@1.0.1
  - @checkstack/usage-reporting-common@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: Every registry is built on the owned registry: duplicate ids throw naming both plugins, spoofed namespaces are rejected where contributors pass qualified ids (embed, status-page, command, problems, tips, dashboards), and an uninstalled plugin's contributions are removed.

  BREAKING CHANGES:

  - A duplicate registration now throws instead of overwriting or keeping the first (queue and cache backends, secret backends, storage adapters, auth strategies, readiness probes, satellite capabilities, status-page widgets, voice engines, AI system scope, health-state provider, template filters).
  - Integration providers implement `testConnection({ config })` and return `ConnectionTestOutcome`.
  - Registry classes take `{ ..., owner }` object arguments; the extension point handles are unchanged.

- fe5dedc: One init phase and scoped extension-point handles for backend plugins.

  BREAKING CHANGES:

  - `env.getExtensionPoint(ref)` returns a handle bound to the calling plugin and may only be used from `init` (or later); calling it in `register()` throws. Calls made before the owner registers are buffered and replayed in order.
  - Extension-point registrations take ONE argument. The trailing `pluginMetadata` parameter is removed from every `register*`, `add*`, `contribute` and `registerKind*` method; the owner receives the contributing plugin from its factory.
  - `env.registerExtensionPoint(ref, ({ plugin }) => handle)` registers a per-contributor factory.
  - `init` may return a value that `afterPluginsReady` receives as `initResult`. Replace module-level holders with it.
  - `registerSearchProvider` from `@checkstack/command-backend` is now `searchProviderExtensionPoint`.
  - Subscription specs are declared once in `init` via `notificationSubscriptionExtensionPoint.registerSubscriptionSpec(spec)`. `env.registerSubscriptionSpecs` and the RPC `registerSubscriptionSpec` call are removed.
  - `rpc.implement` / `implementContract(contract)` returns the oRPC builder with correlation and auth middleware applied; `autoAuthMiddleware` and `correlationMiddleware` are no longer exported.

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

- fe5dedc: Extensibility 1.0, dashboards / command / usage-reporting / tips contracts.

  BREAKING CHANGES:

  - Contracts moved out of the implementation packages. `searchProviderExtensionPoint`, `CommandDefinition`, `createFilterAccessibleIds` and `FilterAccessibleIds` now come from `@checkstack/command-backend-api`; `usageMetricsExtensionPoint` and its definition types from `@checkstack/usage-reporting-backend-api`; `tourChapterExtensionPoint` from `@checkstack/tips-backend-api`. The old exports of `@checkstack/command-backend`, `@checkstack/usage-reporting-backend` and `@checkstack/tips-backend` are removed (no re-exports); depend on the `-api` package.
  - Command palette: `register({ provider })` is now `register({ providers: [...] })` (a plugin may contribute several; a duplicate id throws naming both plugins). A provider's `search(query, context)` is now `search({ query, context })` with `context = { principal, locale, limit, signal, userAccessRules, filterAccessibleIds }`; results gain `score`. `BackendSearchProvider` is now `SearchProviderDefinition`. Titles, subtitles, categories and the provider `name` are `Text`; `COMMAND_CATEGORY` is a `Text` message ref exported from `@checkstack/command-common`. Result `requiredAccessRules` are `AccessRule` objects and are served unchanged (no plugin prefix is added), so a plugin may require another plugin's rule. A dotted result id must start with the contributing plugin id (or a declared `aliasNamespaces` entry). The provider registry is instance-owned instead of module-global.
  - Usage reporting: every metric declares `label` and `description` (`Text`), optional `unit` and `level` (`size` defaults to `basic`; gauges and counters are `usage`), and gauges/counters accept a `labels` allow-list (list or pattern). `size` uses `name` instead of `key`. `collect` takes `{ signal }`. `getStatus` returns `contributedMetrics`, shown under the report preview.
  - Tips: `TourContribution` is branded and can only be built with `defineTourContribution`. `defineTourChapter` accepts `after` / `before` anchors; ordering is done by `orderChapters` on the backend and in the browser.
  - Dashboards: `dashboardBlockExtensionPoint.register` takes an explicit `kind: "dataSource" | "widget"` (no property sniffing) and an optional `aliasNamespaces`. `defineDashboardWidgetSpec` qualifies widget ids; ids are verified against the registering plugin. Stored panel queries and visualization options are versioned: `queryVersion` / `queryMigrations` on `defineDashboardDataSourceSpec`, `optionsVersion` / `optionsMigrations` on visualization specs; the version lives in a reserved `$v` key and an unstamped stored document is version 1 (no data migration needed, existing dashboards keep working). The starter templates no longer name `healthcheck.*` / `slo.*` data sources: plugins contribute template panels through `DashboardTemplatePanelsSlot`; the AI building-blocks example panel is built from the first registered time-series data source.

### Minor Changes

- fe5dedc: Adopt the `instanceAccess` union and the `listFilter` read scope.

  Every list and search that used the `listKey` post-filter (34 endpoints) now applies the caller's read scope inside its query, so pages and totals count only readable rows. Health-check and dependency bulk reads keyed by system id (`getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHeartbeat`, `getBulkSystemHealthMatrix`, `getBulkWarnings`) now authorize on `catalog.system` read instead of a type nobody holds grants on, so team-scoped callers see their systems. Redundant `registerAccessRules` calls are gone (the router registers the rules its contract uses). The scaffold templates use the new API. Rule ids and persisted grants are unchanged.

- fe5dedc: The daily usage report is sent through the outbound network service (proxy and trusted certificates; mirror rules never apply to a POST) instead of reading the proxy settings itself.
- fe5dedc: Adopts the required plugin titles, access rule labels, automation categories, collector instance nouns and required problem stories (see the BREAKING CHANGES changeset `problem-story-required-names`): every plugin declares a title, a resource label and (where it contributes problems) a story on each bad report, and health-check stories name their entries in the collector's own noun. Stream health checks link to their stream from the problem story.
- fe5dedc: Contribute opt-in usage reporting metrics (bucketed sizes, health checks by strategy, incidents opened, automation runs, AI tool calls by tool name) through `usageMetricsExtensionPoint`. `backend-api` gains `coreServices.platformInfo` and an unhandled-error listener the backend notifies on genuine 500s; the backend registers the platform info service. Everything is inert unless a platform admin opts in.

  State and scale: counters live in Postgres (usage-reporting-backend), written write-behind in batches; one report per cluster per day from a scheduled queue job.

  Only first-party identifiers leave the installation: counter keys, gauge labels, page ids and error fingerprints that name a third-party plugin are dropped or folded into `other` / `third_party` / `unknown`, error classes are reduced to an allowlist, and `platformInfo.listLoadedPlugins` now returns both backend and frontend plugin rows (`type`). The report schema is versioned (`usageReportSchemas`) so the ingest Worker keeps accepting older versions, `basic.version`, runtime and infrastructure fields are strictly validated, and the unmeasured `nodes` field is removed. The consent level can no longer be changed by an AI agent.

### Patch Changes

- fe5dedc: Every hand-written copy of the access-rule check now uses the shared `isRuleGranted`, so holding a higher level of a rule (for example `foo.bar.manage`) satisfies the lower ones (`foo.bar.read`) everywhere: delegation and service-account bind checks (a caller holding `x.manage` may hand out `x.read`), command search and guest commands, automation run-as checks, health check, secrets, dashboards, telemetry sink, navigation, usage-reporting and notification-strategy gates.
- fe5dedc: Capabilities for the platform plugins (access redesign, wave 2).

  - New capabilities for auth ("View users", "Invite and manage users", "View roles", "Manage roles", "View teams", "Manage teams", "Manage sign-in settings", "Manage applications and API keys"), AI ("Use the AI assistant", "Manage AI memory", "Manage AI skills", "Manage AI settings"), queue, cache, plugin manager, API docs and usage reporting. Backends register them with `env.registerCapabilities`.
  - AI: using the assistant is a `view` capability, so every Viewer can chat; `ai.chat.read`, `ai.skill.read` and `ai.memory.read` are now granted to signed-in users by default (the assistant can only use tools the person's own access allows). Saving memories and managing skills are `edit`.
  - OAuth scope bundle `checkstack:write` now also expands to every `*.operate` rule, and narrowing honours level implication, so a token for a principal holding only `manage` still carries the implied `operate` and `read` rules.
  - Frontend: a `parentScope` bulk read keyed by parent id (`recordKey`) is gated on the own rule held globally or a team grant on a parent object (new `recordScoped` gate kind), so `useGatedQuery` no longer fires a call the server answers with FORBIDDEN. The new `auth.myAccessibleTypes` (`{ action?, objectGrantsOnly? }`) answers that gate; `auth.myManageableTypes` is unchanged.
  - Users tab: assigning roles is gated on `auth.users.manage` (the rule `updateUserRoles` enforces), not `auth.roles.manage`.

  BREAKING CHANGES:

  - `auth.users.create.manage` is removed. Use `auth.users.manage` (also covers deleting users, assigning roles and sessions).
  - `auth.roles.create.manage`, `auth.roles.update.manage` and `auth.roles.delete.manage` are removed. Use `auth.roles.manage`, which now means "create, update and delete roles" (it previously described role assignment but guarded nothing). `authAccess.users.create` and `authAccess.roles.create/update/delete` are removed from `@checkstack/auth-common`.
  - `ai.skill-create.manage` is removed. Use `ai.skill.manage` (create, edit and delete skills). `aiAccess.skillCreate` and the unused `aiAccess.mcpManage` are removed from `@checkstack/ai-common`.
  - The unregistered, deprecated `cacheMemoryAccess`, `cacheRedisAccess`, `queueBullmqAccess` and `queueMemoryAccess` exports are removed; those packages now export only their plugin id.

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: Migrate to the 1.0 backend-api surface: import zod from `"zod"` (with `zod` as a runtime dependency), call the `env` and `rpc` registration methods with typed objects, take privileged services from `hostServices`, and use the new resource-resolver, extension-point and pinned-artifact shapes. No behaviour change.
- fe5dedc: Dead-code cleanup with no public API change: drop package dependencies the package never imports (for example unused `zod`, `hono`, `@orpc/*`, `@checkstack/queue-api` and cross-plugin backend entries), remove internal helpers and type aliases with no caller, and wire previously duplicated literals to their named constants.
- fe5dedc: Register resources with `env.registerResource`: the access rules, the resource resolver and the inheritance edge are declared together, and the read rule id of a resolver is derived instead of repeated. No behaviour change; persisted rule ids, resource types and grants are identical. Catalog group and environment resolvers now also carry a read rule id.
- fe5dedc: Flush the buffered usage counters on a graceful backend shutdown (via the new shutdown hook), not only when the plugin is removed.
- fe5dedc: Answers of other servers are limited in size: 32 MiB by default in every shared
  client, with a larger limit for a Backstage catalog and package metadata. New
  `boundedFetch` and `createBoundedFetch` in `@checkstack/backend-api`.
- fe5dedc: Migrate scheduled jobs, queue workers, user cleanup, cross-plugin clients, not-found errors and signal scope to the new plugin helpers. Persisted queue, group, job and signal ids are unchanged.
- fe5dedc: Admin screens say what things are, not how they are stored.

  - The Plugins and About pages list features by their readable title, with package names and versions behind a disclosure. A new test fails if a package name or "monorepo" shows outside it.
  - Secret detail validates the name before any request and shows "not found" for an invalid one. Secrets, backend setup and the phone layout use plain words.
  - The offline bundle dedupes artifacts, shows the owning feature, a readable size and a title for every row.
  - MCP settings, sessions, users, roles, teams, applications and sign-in copy are plain language. The sessions list is capped, people cannot be given the Applications role, and AI agent setup explains itself when MCP is off.
  - GitOps provenance shows entity titles and kinds (new nullable `entityTitle` column, backfilled on the next sync) and plain deletion-policy labels.
  - The command palette uses each page's own icon, hides repeated context and hides keyboard hints on touch screens.
  - Password fields get a show/hide toggle. Appearance motion and settings section links behave consistently.

- fe5dedc: Harden regular expressions against polynomial ReDoS (CodeQL js/polynomial-redos). Every regex that could backtrack super-linearly on long user or external input (chat titles, template spans, filter expressions, markdown links and tags, email checks, GitHub `Link` headers, YAML comment lines, syslog and log-number parsing, update messages, stack frames, RCON status lines, Telegram markdown, base64 padding and slugs) is rewritten as an equivalent linear regex or a small scanner. Results are unchanged for the input each call site receives; each rewrite is pinned against the original regex by differential tests and guarded by a timing test on a long adversarial input.

  `@checkstack/common` adds `trimChars`, `trimCharsStart`, `trimCharsEnd` (linear trimming of a character set) and `replaceMarkdownLinks` (a linear `[label](target)` replacer). `@checkstack/usage-reporting-common` adds linear stack-frame helpers (`lineColumnTailStart`, `lastLineTerminatorBefore`, `isRegexWhitespace`, `isLineTerminator`).

- fe5dedc: Usage reports name only the built-in queue and cache backends; any other is sent as `other`. The public statistics publish rarely reported sizes only as one number of installations, and only from 5 installations up.
- fe5dedc: Add `createExternalFetch` to `@checkstack/backend-api`: a fetch for calls to the public internet that adds no Checkstack auth header, applies a configured egress proxy (falling back to the `HTTPS_PROXY` / `NO_PROXY` environment) and enforces a timeout. `egress-proxy-env` now also exports `noProxyExempts`.

  Fix the usage report leaking a service credential: it was sent through `coreServices.fetch`, which adds the internal service JWT `Authorization` header to the request to the public usage endpoint. It now goes through `createExternalFetch` with the proxy settings read from `@checkstack/outbound-proxy-common`.

- fe5dedc: Usage reporting closes its known gaps. The Home page is now counted (page id `home`, a closed shell id next to `<pluginId>.<routeName>`). The browser sends its last batch with a `keepalive` request when the page is hidden or closed. Keys dropped by the per-day caps or a full buffer are counted and reported in the new optional `usage.dropped` field (older Workers and clients stay compatible). The per-day key caps in the Postgres store are enforced atomically under a per-day advisory lock, so several pods cannot exceed them. The docs index reflects the updated usage reporting pages.

  State and scale: the counters, the caps and the dropped counter all live in the shared Postgres tables, so every pod reads the same answer; nothing new is pod-local.

- fe5dedc: Times, durations, file sizes and names read the same on every page: "5 min ago", "1 min 30 s", "12.4 MB", the 12 or 24 hour clock of the viewer. Every background job of the platform has a readable name in the job table, and every kind of thing has a proper plural.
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
- Updated dependencies [bbd7a96]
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
  - @checkstack/backend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/usage-reporting-common@1.0.0
  - @checkstack/usage-reporting-backend-api@1.0.0
  - @checkstack/outbound-proxy-backend-api@1.0.0
