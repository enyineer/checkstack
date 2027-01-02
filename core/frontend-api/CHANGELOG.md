# @checkstack/frontend-api

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/signal-common@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: Say which plugin you are in one way

  Every helper that names something for your plugin takes one object with `plugin` and a local `id`, and builds the full id itself. You no longer type your plugin id into a string, so an id can not drift from the plugin that owns it. No id value changed, so stored data and permissions keep working without a migration.

  BREAKING CHANGES:

  - `defineResource`, `defineAccessRule`, `defineCapabilities` and `defineMessages` take one object: `defineResource({ plugin: pluginMetadata, id: "station", ... })`.
  - `createRoutes({ plugin: pluginMetadata, routes })` takes the plugin metadata, not a repeated id string.
  - `createClientDefinition({ plugin: pluginMetadata, contract })` replaces `createClientDefinition(contract, pluginMetadata)`.
  - `createSignal`, `createSlot`, `createExtensionPoint`, `createServiceRef`, `defineHook`, `defineProblemKind`, `defineTourChapter`, `defineAiToolRef`, `defineEmbedWidget` and the dashboard and status page spec helpers take `{ plugin, id, ... }`.
  - `extensionScope(pluginMetadata)` is `extensionScope({ plugin: pluginMetadata })`.
  - `qualifyResourceType(pluginId, resource)` is `qualifyResourceType({ pluginId, resource })`, and `qualifyTipId` takes `{ plugin, id }`.
  - The curried factories are plain functions: `createAlertTypeFactory(plugin).defineAlertType(...)` is `defineAlertType({ plugin, id, ... })`, and `createDiagramExtensionFactory(plugin, id)(...)` is `defineDiagramExtension({ plugin, ... })`. `createCollapseKeyBuilder` and `createSubjectKindBuilder` take one object.

- fe5dedc: Use one word per concept in every contract

  A contribution has an `id`, a `label`, an optional `description`, an `icon` and an `order` (lowest first), whichever extension point it goes to. Voice providers and GitOps provider types are registry definitions now, so they can set `order`, `docsUrl` and `icon` like every other entry. The fields of the API and the stored values keep their names.

  BREAKING CHANGES:

  - The name of a contribution is `label`. It replaces `displayName` (voice providers and engines, mention providers), `name` (search providers, automation templates, AI skills, speech library entries), `title` (triage sources, storage namespaces, AI guidance, AI tools, embed and dashboard widgets) and `kindLabel` (secret references).
  - The own id is `id`. It replaces `sourceId`, `scope`, `view`, `dimension`, `kind` (satellite capability), `name` (usage metric), `dataSourceId`, `widgetId` and `visualizationId`.
  - A position is `order`, lowest first. It replaces `priority` of search providers and triage responders and `rank` of triage task kinds. Search providers sorted the highest first: turn your number around (the default is 100).
  - "The strongest wins" is `precedence`: it replaces `priority` of text-to-speech and speech-to-text engines.
  - `featured` of a check template is `featuredOrder`.
  - An icon is `icon`, not `iconName`, for commands and alert types. An alert type has `label`, `description` and `icon` directly, not in `display`.
  - A connection check is `testConnection`, not `test` or `testDraft`. The result of an action, a delivery and a parse says `ok`, not `success`. The default secrets backend says `isDefault`, not `default`.
  - A dashboard data source has `query: Versioned`, a visualization has `options: Versioned` and a satellite capability has `payload: Versioned`. They replace the separate schema, version and migrations fields. The stored version numbers are the same.
  - A satellite capability handler no longer receives `version`: the platform migrates the payload first.
  - The argument of `register` is the definition. `aiToolExtensionPoint`, `aiScriptContextExtensionPoint` and `problemMuteSourceExtensionPoint` have no wrapper object, and `defineStorageAdapter` takes the adapter. `registerTemplates` is `register`.
  - `storedConfig` of a GitOps provider type is `config`.
  - `ai.title` and `ai.name` of a procedure are `ai.label` and `ai.id`.
  - `order` is optional in the metadata of system tabs, overview cards, settings sections and signals tabs, and `readGate` is `gate`.

- fe5dedc: Settle the last names before 1.0

  A health check strategy can bring its own group when none of the built-in ones fits: set `category` to an id of your plugin and give it a `categoryLabel`. The text of an entity trigger can be translated like every other text. The `pluginInstallerExtensionPoint` contract is complete: `FetchedTarball` and `InstalledArtifact` are exported next to it.

  BREAKING CHANGES:

  - `ReadScope` and `readScopeOf` of `@checkstack/frontend-api` are `ReadCoverage` and `coverageOf`. The `ReadScope` of `@checkstack/common` keeps its name. The unused `ChartMeta` of `@checkstack/backend-api` is removed.
  - The automation health state, satellite check bridge and triage system directory extension points moved to the `/host` entry of their package. They are for the platform only.
  - `triageIssuesExtensionPoint`, `triageTasksExtensionPoint` and their types are `triageIssueSourceExtensionPoint` and `triageTaskSourceExtensionPoint`. Extension point ids are singular and camelCase.
  - `situationRelay` is `defineSituationRelay` and `systemHubChangeHook` is `defineSystemHubChangeHook`.
  - `telemetryPushTokenInvalidatedHook` is `telemetryHooks.pushTokenInvalidated`. The hook id is the same.
  - The slots for the app status and the user menu are `core.shell.app-status` and `core.shell.user-menu.items`, and dashboard widgets go into `core.dashboard.widget`. Import the slot constant and nothing changes for you.
  - A search result of the command API no longer carries `requiredAccessRules` and `manageCapability`. Results were already filtered for the caller, and the server never filled either field.

- fe5dedc: Slot metadata gates with one serializable `Gate`, the `?system=` filter has one helper set in `@checkstack/common`, and no frontend hard-codes an app path (every link goes through `resolveRoute`).

  BREAKING CHANGES:

  - `@checkstack/frontend-api`: slot metadata that used `accessRule` (`HomeSectionSlot`, `ShellRightPanelSlot` and the other gated slots) now takes `gate?: Gate`. `createSlot` rejects a metadata type carrying a bare `AccessRule`. Pass `gate: { anyRule: [rule] }` or `{ procedure }`.
  - `@checkstack/catalog-common`: system tab and `SystemSettingsSectionsSlot` metadata `readAccess` is renamed `readGate` and takes a `Gate`. `systemTabReadAccess` is removed; use the tab's `readGate`.
  - `@checkstack/telemetry-common`: `SignalsExplorerTabMetadata.access` is replaced by `gate: Gate` (the `{ procedure }` of the tab's multi-stream read).
  - `@checkstack/dashboards-common`: `EXPLORE_QUERY_PATH` is removed. Use `resolveRoute` with the dashboards explore route.
  - `@checkstack/automation-frontend`: `automationsForSystemHref` is removed. Use `systemFilterHref` from `@checkstack/common` with the automations route.

  `@checkstack/common` adds `SYSTEM_FILTER_PARAM`, `readSystemFilter`, `readSystemFilterName`, `writeSystemFilter`, `withoutSystemFilter` and `systemFilterHref`.

- fe5dedc: Remove unused routing and mention-provider exports.

  BREAKING CHANGES:

  - `usePluginRoute` is removed. Use `resolveRoute(fooRoutes.routes.x, params)`.
  - `registerMentionProvider` and `listMentionProviders` are no longer exported. Declare mentions with `mentions` on the plugin definition, which registers them through `registerMentionRoutes`.

- fe5dedc: `auditIaPlacement` no longer takes a `configPathAllowlist`: every new `/config` page is rejected.

  BREAKING CHANGES:

  - The `configPathAllowlist` option of `auditIaPlacement` is removed. Fold a management page into its landing page instead of allowlisting it.

- fe5dedc: A frontend API is checked against its ref. `FrontendPlugin.apis` used to accept any factory for any ref, so a wrong implementation compiled and failed in the first component that called it.

  BREAKING CHANGES:

  - `FrontendPlugin.apis` takes `defineApi({ ref, factory })` values. A raw `{ ref, factory }` object no longer compiles, and neither does a factory that returns another type than the ref was created with.

- fe5dedc: Reads and writes of the plugin client have Checkstack's own types. The library that keeps the cache is an implementation detail now, so a new major of it does not break a plugin. Caching, retries and invalidation work as before.

  BREAKING CHANGES:

  - `useGatedQuery` and the other gated reads take `GatedReadOptions` instead of TanStack Query's options: `keepPrevious: true` replaces `placeholderData`, `signalScope: "plugin"` replaces `meta: signalScopeMeta`, a `refetchInterval` function gets the last answer instead of the query object, and `retry` only accepts `false`.
  - `useMutation` takes `MutationProcedureOptions` and returns `MutationResult`, without the fields only TanStack Query knows.
  - `@checkstack/frontend-api` no longer exports `useQueryClient`, `QueryClient`, `QueryClientProvider`, `AppQueryClient`, `retryRead` and `retryReadOnMount`. Refresh another plugin's reads with `usePluginQueryInvalidation()`, and change a cached answer with `client.<procedure>.useCachedRead(input)`.
  - `renderPlugin()` returns `refetchAll()` instead of `queryClient`.

- fe5dedc: Every read is gated by its procedure and returns a discriminated `GatedRead`, so a component can no longer show its empty state for a read that failed or was refused (a false all-clear). `useGatedQuery` derives its verdict from the contract (user type, access rule, instance access, the same input), never fires for a denied caller, and returns `denied | loading | idle | error | ready`; `data` exists only on `ready`, with a `scope` of `all` or `visible` (filtered to the caller's grants). New helpers: `useGatedCustomQuery`, `useGatedQueries`, `useGatedInfiniteQuery` (with `staleTime` / `keepPrevious`), `readyData`, `mapRead`, `mergeReads`, `staticRead`, `emptyStateTitle`. Extensions declare `reads` / `optionalReads`, and `useSlotExtensions` / `ExtensionSlot` drop a filler the caller cannot read.

  BREAKING CHANGES:

  - `useQuery` is removed from plugin client procedures and from the package exports. Use `client.<proc>.useGatedQuery(...)` and narrow on `read.state`.
  - `useGatedQuery` returns a `GatedRead` instead of a TanStack result (`data`, `isLoading`, `isError`, `error` are gone). Narrow on `state === "ready"` for data and handle `"error"` and `"denied"`.
  - `useAllPagesQuery` takes `{ pluginId, name, query: client.<proc>, filters }` instead of `{ procedure, fetchPage }` and returns a `GatedRead`.

- fe5dedc: Home has two bands. The top band (the verdict, "Needs attention") is always shown; the lower band folds each section to one line while Home is red (any Down or Degraded system, or an active incident), hides the sections the user turned off, and ends with a "Customize home" menu. The shell reads the red state, the saved layout and the previous visit from small reporter hooks, so it imports no domain plugin.

  `@checkstack/frontend-api` adds `HomeAttentionInsertSlot`, `HomeVerdictWarningSlot`, `useHomeAttention` / `useReportHomeAttention` / `useReportHomeAttentionState`, `useHomeLastVisit` / `useReportHomeLastVisit`, `useHomeLayout` / `useReportHomeLayout`, and an environment name directory (`useReportEnvironmentDirectory`, `useEnvironmentDirectory`; the catalog's environment picker reports it). `HomeSectionMetadata` gains `band`, `title` and `hideable`. `@checkstack/ui` adds `CollapsedSectionRow`, the one-line form of a collapsed section. The catalog fills the new `TriageOwnerAssignSlot` with the "Assign" link of an ownerless row.

  BREAKING CHANGES:

  - The context of `HomeSectionSlot` changes from `undefined` to `HomeSectionContext` (`{ collapsed: boolean; expand: () => void }`). A filler that declared no props keeps working; a filler that type-checks its props against the slot must accept the new context. Migration: a lower-band section reads `collapsed` and renders ONE `CollapsedSectionRow` (its `title`, a short summary, `onExpand={expand}`) instead of its body, and still renders nothing when it has nothing to say.
  - Sections are in the top band by default. Declare `band: "lower"` (with a `title`) to be collapsible and hideable. Home's former top cards for announcements and the welcome tour are now lower-band sections; `HomeTopSlot` remains for cards that must sit under the title (the guest sign-in card).

- fe5dedc: Home is one page instead of two views. It stacks every `HomeSectionSlot` section the visitor may see, ordered by `order`: what needs attention first (triage, order 0), then the dashboards the user pinned (order 100). Announcements set to show on the dashboard now appear as cards at the top of Home, and stay available as a dashboard widget.

  BREAKING CHANGES:

  - `HomeViewSlot`, `HomeViewMetadata` and `HomeViewContext` are removed from `@checkstack/frontend-api`, and with them the "Triage | Dashboard" switch and `?view=`. Contribute a `HomeSectionSlot` section (`{ id, order?, accessRule? }`) instead.

- fe5dedc: Remove the deprecated `HomePageSlot`.

  BREAKING CHANGES:

  - `@checkstack/frontend-api` no longer exports `HomePageSlot`, and Home no longer offers a filler of it as an extra "Home page" view. Contribute a `HomeViewSlot` view instead.

- fe5dedc: Plugin authoring gets typed registration helpers.

  New: `env.registerJob`, `env.registerWorker` (with a typed `enqueue`), `env.onUserDeleted`, `registerInit({ clients })` with `optional(...)`, `notFound` / `orThrow`, `meta.emits` with `emitsSignal`, and `createMockRpcClient` / `mockApi` / `mockClient` in `@checkstack/test-utils-backend`. Queue names, consumer groups, recurring-job keys, signal ids and hook ids are unchanged.

  BREAKING CHANGES:

  - `@checkstack/signal-common`: `createSignal` requires `scope` (`"plugin"` or `{ resourceKey }`). Add `scope: "plugin"` to keep today's behavior.
  - `@checkstack/frontend-api`: the `signals:` registry on `createFrontendPlugin` is removed. Invalidation derives from the `resourceKey` in the signal envelope; delete the registry.
  - `@checkstack/auth-backend`: `authHooks.userDeleted` is removed. Use `env.onUserDeleted(handler)`.
  - `@checkstack/automation-backend`: `ActionDefinition.requiredAccessRules` takes access rule objects instead of qualified id strings, and `connectionProviderId` is typed `<pluginId>.<providerId>`.

- fe5dedc: Single serializable `Gate`, synthesized settings routes and typed route placement.

  BREAKING CHANGES:

  - `PluginRoute` loses `accessRule`, `manageCapability`, `nav` and `isVisible` and takes a required `gate` (`{ procedure }`, `{ signedIn }`, `{ anyRule }`, `{ managesAnyTeam }`, `{ inAnyTeam }`, `{ public }`, `{ all }`, `{ any }`). One evaluator (`evaluateGate`) guards the route, the sidebar entry, the settings landing and the command palette. Use `{ procedure: <write procedure> }` where you used `accessRule` + `manageCapability`.
  - `AccessApi.useRouteAccess` is replaced by `useGateAccess(gate)` and `useGatePrincipal()`. `SettingsGate`, `evaluateSettingsGate`, `SettingsPrincipal` and `describeWhoCanChangeRoute` are removed; section gates are `Gate`s and `describeWhoCanChange({ gate })` is the single text entry.
  - Settings pages produce their routes: hand-written `/settings/<page>` route specs are removed, `defineSettingsPage` takes `routes`, `section.route` and `subRoutes`, and plugins export `settingsRouteMap(page)`. `iconName` is renamed `icon`. The frontend registers `settings.pages: [{ descriptor, load, ... }]`.
  - `RouteSpec` requires `ia`; a listed placement requires `icon` (a Lucide icon name); `parentRoute` is a local route key (or a route object for another plugin); `mount` is typed from `RESERVED_MOUNTS`. The `nav-visibility` helpers and the `missing-ia`, `nav-without-listed` and `settings-group-mismatch` audit kinds are removed.
  - Tour anchors are built with `navAnchor(...)` (same strings); the unused `tourNodeAnchor`, `tourNavAnchor` and `tourSettingsAnchor` helpers of `@checkstack/tips-common` are removed.
  - `@checkstack/telemetry-common`: `canSeeSignalsExplorer` is replaced by the `SIGNALS_EXPLORER_GATE` gate.
  - `@checkstack/catalog-common`: a system tab's `emptyState.actionId` is replaced by `emptyState.action`, a typed extension reference.

  Route ids, paths and legacy redirects are unchanged; six settings pages gain a `:section` deep-link route.

- fe5dedc: Extensions are branded: `FrontendPlugin.extensions` accepts only values built by `createSlotExtension`, `defineMetadataExtension`, `defineHeadless`, `defineDashboardWidget` or an `extensionScope(pluginMetadata)` (`ext.slot`, `ext.metadata`, `ext.headless`, `ext.dashboardWidget`), which prefixes ids with the plugin id. Adds `tour` and `mentions` fields to `createFrontendPlugin`, makes `apis` optional, and adds `createSlot(id, { contextKey })` for per-row slots plus a dev-mode warning for unstable slot context values.

  BREAKING CHANGES:

  - A raw `{ id, slot, component }` literal in `extensions` no longer compiles. Build it with `extensionScope(pluginMetadata).slot(...)` or `createSlotExtension(...)`.
  - `metadata` is required when the slot declares a metadata type, and a metadata-only extension uses `ext.metadata(...)` instead of `component: () => null`.
  - `ExtensionSlot` compares context values (or the slot's `contextKey`) instead of relying on the object identity; memoize arrays and objects in slot contexts.

- fe5dedc: An installed plugin runs on the platform's own copy of the `@checkstack/*` packages, `zod`, `drizzle-orm` and `@orpc/*`.

  Security: before, an installed plugin could bring its own copy, and the platform then did not know which of its settings are secret. Such values were stored in plain text and returned to the browser. Values that were stored that way are encrypted automatically once the platform and the plugin have started. A package that would load another copy is refused.

  State that has to be one per process (registries, React contexts, brands) is now shared between copies in the backend and in the browser, and every error about a plugin carries a stable code such as `[CSP410]`, explained on the "Boot rules and errors" page.

  BREAKING CHANGES:

  - Ids are checked where they are written. `definePluginMetadata`, `defineHook`, `createSlot`, `createExtensionPoint`, `createServiceRef`, `createApiRef`, `defineFieldKind`, `defineOptionsResolver` and `defineConfigRegistry` throw on an id that is not `<pluginId>.<name>`.
  - `defineFieldKind` throws when the id exists with another value schema.
  - The result viewer kinds are renamed: `tlsCertificateChain`, `dnsRecords` and `sqlResultGrid` to `healthcheck.<same name>`, `browserSteps` to `healthcheck-browser.steps`, `httpSteps` to `healthcheck-http.steps`.
  - A hook payload schema that transforms to another type no longer compiles, and emitting a payload the schema rejects is an error in development.
  - `DEFINED_ACTION`, `DEFINED_TRIGGER`, `DEFINED_OUTCOME` and `DEFINED_ENTITY_TRIGGER` are strings, so the compiler says `use defineAction()` for a plain object.
  - Display-name namespaces of an installed plugin start with its plugin id.

- fe5dedc: Porcelain app shell: the classic header and sidebar are replaced in place.

  BREAKING CHANGES:

  - `NavbarLeftSlot`, `NavbarCenterSlot` and `NavbarRightSlot` are removed from `@checkstack/frontend-api`. Mount headless components (synchronizers, guards, registrars) on the new `ShellHeadlessSlot`, the search trigger on `TopBarSearchSlot` and top bar controls on `TopBarActionsSlot` (`metadata: { position: "notifications" | "account", priority? }`).

  Other changes:

  - The account menu no longer holds the theme, reduce motion and density toggles; they moved to the new Settings > Personal > Appearance page (`/settings/appearance`, `themeRoutes` in `theme-common`). Signed-out visitors keep the theme / reduce motion toggles in the top bar. Account menu priorities are now Profile 10, Notification preferences 20, Appearance 30, Help 40 (now with the Documentation link), About 50, Sign out 100; "Logout" is renamed "Sign out".
  - Incident and maintenance detail links carry the originating system as `?fromSystem=<id>` instead of `?from=<id>` (`from` belongs to the global time range). Old `?from=<id>` links are still read (`readFromSystemParam` / `FROM_SYSTEM_PARAM` in `catalog-common`).

  New:

  - Shell slots in `frontend-api`: `ShellHeadlessSlot`, `TopBarSearchSlot`, `TopBarScopeSlot`, `TopBarActionsSlot`, `ShellRightPanelSlot`, `SidebarTopBandSlot`, `IaBadgeSlot`, `NavItemDecoratorSlot`, `BreadcrumbActionsSlot`, `IaLandingStatSlot`.
  - Route options `scope` (`{ environment?, time? }`), `kiosk` and `recent` (starrable / recorded in Recent).
  - `useGlobalScope()` / `useGlobalScopeDefaults()` / `useReportDefaultEnvironment()`: environment and time range in the URL (`env`, `from`, `to`, `refresh`), sticky across navigation, with pause (signal-driven invalidations are buffered while paused). The time-range grammar (`TimeRangeSchema`, `resolveTimeRange`, presets, refresh intervals) moved to `@checkstack/common`; `dashboards-common` re-exports it.
  - `usePageContext()`, `useBreadcrumbLabel()`, `useDeclarePageSubjects()`, `useCrossAreaLink()` and `readNavigationOrigin()` for IA breadcrumbs and "Back to" links; `useKioskMode()` / `KIOSK_PARAM` for wall mode.
  - Shell: Starred / Recent band, six IA level-1 entries with an 88px labelled rail (icon above label, flyouts, `[` to toggle), top bar with search, freshness marker, environment picker (contributed by catalog), time range, Assistant panel toggle (`mod+J`), notifications and account menu; IA breadcrumbs; `/monitors`, `/explore` and `/settings` landing pages; `?kiosk` wall mode on Home and dashboards (forced dark theme via the new `ThemeProvider forcedTheme` prop, not persisted; clock; Esc exits; idle cursor hides).
  - `signal-frontend`: `useSignalActivity()` (throttled time of the newest signal).
  - `command-frontend`: the palette indexes every page the user can open (listed IA pages, param-less child pages, sections as `?tab=`) with their keywords; the exported `GlobalShortcuts` now navigates in-app instead of reloading.
  - `ai-frontend`: an Assistant right-hand panel (placeholder that opens the full assistant).
  - Catalog system, incident, maintenance and dashboard pages set their breadcrumb label and opt in to Starred / Recent.

- fe5dedc: Information architecture as data: flat-noun URLs, IA placement on every route,
  and permanent client-side redirects from the old URLs.

  - `createRoutes(pluginId, routes, { mount })` accepts `RouteSpec` entries
    (`{ path, ia, legacy }`). Every `RouteDefinition` now carries `fullPath`
    (the mounted path), `ia` and `legacy`; `resolveRoute` returns `fullPath`.
    New `mergeRoutes`, `IaNodes`, `IA_LEVEL1`, `IA_SETTINGS`,
    `IA_SETTINGS_SECTIONS` and `RESERVED_MOUNTS` in `@checkstack/common`.
  - The plugin registry builds the IA tree, throws a `RouteConflictError` on
    duplicate paths or shadowing legacy paths, and registers a `replace`
    redirect (query and hash preserved) for every legacy path and every
    `FrontendPlugin.redirects` entry.
  - The sidebar groups entries by IA node (Systems, Monitors, Incidents,
    Explore, Automations, Settings: Personal / Organization / Platform) and
    highlights the nearest listed IA ancestor of the current page.
  - New `bun run check:ia` audit (also in CI) and `.claude/rules/ia-placement.md`.
  - Read-only users can open the health-check index (`/health-checks`).
  - Stream plugins and the notification OAuth callback resolve their URLs from
    route definitions instead of hard-coded paths.

  BREAKING CHANGES:

  - Most app URLs moved. Examples: `/catalog/` -> `/systems`,
    `/catalog/system/:id` -> `/systems/:id`, `/healthcheck/config` ->
    `/health-checks`, `/incident/` -> `/incidents`, `/slo/` -> `/slos`,
    `/automation/` -> `/automations`, `/ai/chat` -> `/assistant`,
    `/auth/settings` -> `/settings/access`, `/notification/settings` ->
    `/settings/notifications`, `/logstream/` -> `/signals/logs/streams`, and
    every admin page under `/settings/<page>`. Old URLs redirect, but code that
    compares `location.pathname` against hard-coded old paths must switch to
    `resolveRoute`.
  - `NavEntry` lost `group`, `label` and `order`; placement comes from
    `RouteSpec.ia`. `NAV_GROUP_ORDER` and `NAV_GROUPS_COLLAPSED_BY_DEFAULT` were
    removed and `NavGroups` is deprecated. A built plugin that still sets
    `nav.group` is mapped to an IA node at runtime with a warning.
  - `PluginRoute.title` and `PluginRoute.standalone` are deprecated (use
    `ia.label` and `chrome: "none"`).
  - `createRoutes` throws when a plugin mounts outside its default
    `/<pluginId>` or a reserved noun listed for it.
  - `@checkstack/queue-common`: `queueRoutes.routes.config` is removed. The queue
    page is `queueRoutes.routes.settings` / `settingsSection`
    (`/settings/queue-and-cache`, `/settings/queue-and-cache/:section`); the old
    `/infrastructure/config?tab=*` URLs redirect.
  - `about-frontend` and `api-docs-frontend` routes moved to
    `@checkstack/about-common` / `@checkstack/api-docs-common` (the frontend
    re-exports are deprecated).
  - The plugin scaffold template places new plugins under Settings: Platform.

  See the "Migrating a plugin to IA routes" developer guide page.

- fe5dedc: Problem story foundation: the problem page now leads with what is wrong in plain language and never shows a raw id.

  - `@checkstack/common`: `StoredText` (`StoredTextSchema`, `toStoredText({ ref, params })`, `resolveStoredText`) for text that is persisted as JSON and still translatable.
  - `@checkstack/frontend-api`: `useText()` resolves `StoredText`; the `DisplayNameRegistry` (`registerDisplayNameNamespace`, `FrontendPlugin.displayNames`, `useDefinitionNameLookup`) lets the owning plugin name its ids with a batched, deduplicated lookup; `usePluginClientFactory`.
  - `@checkstack/ui`: `DefinitionName`, `useDefinitionName(s)` (stored label, then registry, then "Unknown {noun}", skeleton while loading, raw id only as a tooltip).
  - `@checkstack/problems-common`: `ProblemStorySchema` (findings, groups, items, facts, links), `diffStories`, `defineStoryLinkResolver` and `resolveStoryLinks`; `ProblemDetail` gains `story`, `storyAtOpen` and `hasStory`, `ProblemSummary` gains `trend`.
  - `@checkstack/problems-backend-api` / `@checkstack/problems-backend`: `report()` accepts an optional `story`; stored in three new nullable columns (new migration), recomputed on every report and at close, with `trend`. Old rows read back a default story built from title and summary. An unknown kind shows "Unknown problem type" instead of its id.
  - `@checkstack/problems-frontend`: the problem page is rebuilt: headline and trend, action bar, grouped findings with then-to-now deltas, "Where to look" links resolved through their owners, timeline and technical details folded away; kinds without a story keep their evidence renderer in the findings position.
  - `@checkstack/healthcheck-backend`: test fixtures follow the new snapshot shape.

  BREAKING CHANGES:

  - `ProblemSnapshot` and `ProblemDetail` carry a required `story`; `DisplayNameNamespace.noun` is required.
  - `useText()` now accepts `Text | StoredText`.

- fe5dedc: Names are now required where a plugin declares something people read, and a problem's story is required.

  BREAKING CHANGES:

  - `PluginMetadata.title` is required. Add a `title` to your plugin metadata. Tests build metadata with `testPluginMetadata({ pluginId })`; the host uses `corePluginMetadata`; service-registry code that only needs the id takes `PluginIdentity`.
  - `defineAccessRule` requires a resource `label` (`AccessRule.resourceLabel`): add the noun people read, for example "Health check".
  - Automation actions, triggers, entity triggers and numeric-state triggers require a `category` (the picker group heading): add the group your item belongs to. The "Uncategorized" fallback is gone.
  - `CollectorStrategy.instanceNoun` (`{ singular, plural }`) is required, so health-check problems say "4 of 5 requests": add `{ singular, plural }` to your collector.
  - `report()` of a problem kind requires a `story` when `condition` is `"bad"`. Add a `story` to every bad report. A `"clear"` report may omit it: the platform keeps the latest story and freezes it at close.
  - Health-check strategies and collectors may contribute story links with the optional `storyLinks` hook; stream strategies add "Open stream" as the primary link and the story links the catalog system.
  - Problem story link resolvers hide a link only when the target is forbidden or gone (`hideUnavailableTarget`, `isAccessDeniedError`); other failures surface.
  - `ProblemSummary.headline`: problem lists show what is wrong under the title.
  - Team grant editors group resource kinds under their owning plugin.
  - The `no-raw-id-display` lint rule also covers `*.logic.ts` for plugin-defined ids.

- fe5dedc: Clearer failures, and small fixes to what plugins build on.

  - A failed database query is logged with its reason, and a rejected request names the field that was wrong.
  - A system's Overview no longer stays blank for eight seconds because of one card that does not report its state.
  - Switching the cache backend is saved before it takes effect, so a failed save leaves every server on the old one.
  - A readiness probe that hangs is reported as failed after five seconds.
  - The id of a request (`x-correlation-id`) follows it into other plugins. An id that is not a plain token of at most 128 characters is replaced.
  - Refreshing a read you may not see, or that is switched off, sends nothing.

  BREAKING CHANGES:

  - `instanceAccess: { by: "id", param }` is now `{ by: "id", idParam }`, the name every other mode uses.
  - `useInitOnceForKey` takes one object: `{ value, key, onInit }`.
  - `<Tip>` and `<TipBanner>` require `gate`.
  - `CORRELATION_ID_HEADER` is exported by `@checkstack/common`, not `@checkstack/backend-api`.
  - `enabled` of a gated query is a boolean; a function never worked.
  - A `clear` problem report no longer needs `severity`.

- fe5dedc: @checkstack/frontend-api exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

  BREAKING CHANGES:

  - Moved to `@checkstack/frontend-api/host`, which is for the platform only: `DEFAULT_REFRESH_SECONDS`, `HostApi`, `KIOSK_PARAM`, `KioskContext`, `PageContextContext`, `PageContextController`, `PlaceholderApiBoundary`, `RuntimeConfigProvider`, `SHELL_QUERY_META`, `ShellQueries`, `TextResolverProvider`, `applyStickyScope`, `auditIaPlacement`, `auditManageCapabilities`, `buildIaTree`, `buildRedirectRules`, `createApiResolver`, `effectiveEnvironmentId`, `fetchRuntimeConfigOnce`, `getExtensionOwner`, `iaRootOf`, `isKioskActive`, `isPlaceholderApi`, `listedAncestorOf`, `markNavigationSourceFromClick`, `normalizePattern`, `placeholderApi`, `queryScopeOf`, `readBootstrap`, `readNavigationOrigin`, `registerDisplayNameNamespace`, `remoteEntryFor`, `reportCaughtError`, `resolveAppRoute`, `resolveDefaultEnvironment`, `resolveMobilePresentation`, `revealTarget`, `unregisterDisplayNameNamespace`, `useRuntimeConfigContext`, `useRuntimeConfigLoading`, `withRedirectHash`.
  - Moved to `@checkstack/frontend-api/host/federation-shared`, which is for the platform only: `FEDERATION_EDITOR_KEY`, `FEDERATION_SHARED`, `FederationShare`.
  - No longer exported, because no plugin used them: `BOOTSTRAP_GLOBAL`, `CORE_API_REF_NAMESPACE`, `CapabilityGap`, `ContributionFallbackContext`, `DEFAULT_PANEL_MOBILE_PRESENTATION`, `DEFAULT_SENTENCE_CASE_ALLOWLIST`, `DefineFederationRemoteOptions`, `DefinitionNameEntry`, `ExtensionConflictError`, `FEDERATION_HOST_NAME`, `FEDERATION_SHARED_LEAN`, `FrontendBootstrap`, `HOST_OWNED_API_REF_IDS`, `IaGap`, `IaGapKind`, `IaRouteInfo`, `LegacyRouteInfo`, `MAX_MENTION_REFS`, `NAVIGATION_SOURCE_MAX_AGE_MS`, `NAV_ANCHOR_PREFIX`, `PluginErrorBoundary`, `PluginErrorBoundaryProps`, `QueryScope`, `ReadQuerySnapshot`, `RouteConflict`, `RouteConflictError`, `SettingsTreeRouteGap`, `assertApisProvidable`, `assertDisplayNameNamespaceFree`, `auditSettingsTreeRoutes`, `bestMatch`, `collectMentionRefs`, `combineHomeAttention`, `combineHomeTopSettled`, `comparePatternRank`, `compareSlotExtensions`, `defineFederationHost`, `environmentName`, `federationRemoteName`, `findRouteConflicts`, `formatFailureToast`, `gatedQueryEnabled`, `getDisplayNameNamespace`, `getMentionProvider`, `getOrBuildWrappedClient`, `hostShared`, `iaRouteChain`, `isSentenceCase`, `isSettingsSectionShown`, `matchPattern`, `mentionRefKey`, `mentionRefsKey`, `namespaceNoun`, `notifyMutationFailure`, `notifyMutationSuccess`, `placeholderApiKey`, `readQueryOptions`, `registerMentionRoutes`, `remoteShared`, `resetRuntimeConfigRequestForTests`, `resolveAllPluginRoutes`, `resolveDefinitionNames`, `resolveMentionRoute`, `resolveReadState`, `resolveViewableMentions`, `resolveViewableRoute`, `searchMentions`, `setSettingsRegistrySource`, `slotContextEquals`, `truncateToastMessage`, `unregisterMentionRoutes`, `useQueryScopeMeta`.
  - `pluginRegistry` is a read-only view (`PluginRegistryView`). A plugin can no longer register, reset or remove the plugins, slots and routes of another plugin through it. The host's writable registry is `hostPluginRegistry` in `/host`.
  - Display names and mention providers are registered by the host only, from what you declare on `createFrontendPlugin`.
  - `setMentionSearch` and `setMentionResolve` take one object: `setMentionSearch({ mention, search })`, `setMentionResolve({ mention, resolveRefs })`, where `mention` is your own declaration.
  - `@checkstack/frontend-api/federation` exports `defineFederationRemote` and the type `FederationSharedSet` only.
  - Instead of `useQueryScopeMeta`, `readQueryOptions`, `gatedQueryEnabled` and `resolveReadState`, use the generated query hooks and `useGatedCustomQuery`, `useGatedQueries` or `useGatedInfiniteQuery`. Instead of `searchMentions`, `resolveViewableMentions` and `getMentionProvider`, use `useMentions` and `useMentionResolution`.

  Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.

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

- fe5dedc: Every plugin-defined id now carries a REQUIRED human name, so the UI never has to show a raw id.

  BREAKING CHANGES:

  - `FilterDefinition.label` (automation-backend-api), `ReadinessCheck.label` and `PluginReadinessCheck.label` (backend-api), git-ops `EntityKindDefinition.label`, `TriageIssueSource.title`, `TriageTaskSource.title`, `TriageTimelineProvider.title`, `CallConversationEngine.displayName`, `StorageNamespaceDefinition.title`, `ProblemMuteSource.noun` and `NotificationAcknowledgeAction.label` are required (previously optional and defaulted to the id or the name).
  - New required fields: `PinnedArtifactProvider.label` (outbound-proxy-backend-api), `EntityLinkProvider.label` (embed-backend-api) and `PublicHostResolver.label` (backend-api).
  - `HomeSectionMetadata.title` and `DashboardSectionMetadata.title` (frontend-api) are required.
  - Add the missing field to every registration; see `plans/problem-page/NAME-INVENTORY.md` for the full before and after.

- fe5dedc: Folding is one feature of `SectionCard`, and a section that folds can always be unfolded and folded again. `SectionCard` gains `collapsible` (with `collapsed`, `defaultCollapsed`, `onCollapsedChange` and `summary`): the title becomes the one toggle button, with a chevron, a real `aria-expanded` and `aria-controls`, and focus stays on it. A folded section is just its header (the summary replaces the meta line). Home keeps the user's fold choices in a map the data never rewrites, so a refetch or a new attention state no longer undoes them, and a section can be folded even while Home is green.

  `@checkstack/ui` also adds `useDisclosure` and `Disclosure` (controlled or uncontrolled, always a way back to closed), `ClickableCard` (a named, focusable group; Enter and Space open it; nested controls keep their meaning) and `isOwnControl`. `DataTable`'s `onRowClick` no longer fires from a click on a link, button or field inside the row (nor from a portal'd menu), so rows need no `stopPropagation` wrappers. `PageLayout` gains `createAction` and `EmptyState` / `ListEmptyState` gain `ownsCreateAction`: while an empty state that carries the create call to action is on screen the header copy is hidden, so "Create X" is offered once (`useCreateActionScope` does the same for a section with its own header). The "More options" toggle of forms folds even when a hidden field has an error (it then says "Has errors"). A searchable options field is a combobox (`role="combobox"`, listbox of options), the action card's toggle label and state come from one value, and the triage table reuses the shared `isOwnControl`. The triage queue freezes each row's default expansion at first sight, so a refetch that moves the group count across the limit no longer flips rows nobody touched.

  BREAKING CHANGES:

  - `@checkstack/ui` no longer exports `CollapsedSectionRow` or `CollapsedSectionRowProps`. Render a `SectionCard` with `collapsible`, `collapsed`, `onCollapsedChange` and `summary` instead; it keeps the same footprint and its title is the toggle.
  - `HomeSectionContext` (`@checkstack/frontend-api`) changes from `{ collapsed: boolean; expand: () => void }` to `{ collapsed: boolean; setCollapsed: (collapsed: boolean) => void }`. Pass `collapsed` and `onCollapsedChange={setCollapsed}` to a collapsible `SectionCard`; a section no longer renders a separate collapsed row.
  - `HomeGetStartedView` (`@checkstack/tips-frontend`) takes `onCollapsedChange` instead of `onExpand`, and `DashboardAnnouncements` (`@checkstack/announcement-frontend`) takes `onCollapsedChange` instead of `onExpand`.

- fe5dedc: The environment switch in the top bar shows only on a page that asks for it.

  BREAKING CHANGES:

  - A route shows the environment switch only with `scope: { environment: true }`. Before, every page had it unless it said otherwise. Declare it on a page that reads `useGlobalScope().environmentId`, itself or through a component it renders.

- fe5dedc: Home is one list of what needs attention: an incident has one row, a system has a row when it has a problem of its own, worst first. What somebody is handling sits in the closed group "Being handled". The bar above says it in one sentence ("1 critical incident, 2 systems down"), and a critical incident outside your scope is listed too. Before the first system exists, one welcome card says how to start. "Snooze" is now "Remind me later". SLOs show the downtime that is left, on two lines on a phone.

  Changing the scope or a failed refresh no longer throws away what was opened below the list or loads everything again. A failed read says "Couldn't check, trying again".

  Wall screens grow with the width of the screen, show dashes instead of zeros until the first answer, and offer nothing to click. The list of wall links shows the name of the dashboard instead of its id, and a new link is shown once in the shared dialog.

  `DataTable` measures again when other rows are shown, so one long name no longer keeps a list narrow. New: `ShowMoreRow` and `PageLayout flushBottom` in `@checkstack/ui`, `useWallZoomStyle` in `@checkstack/frontend-api`, `TriageNoSystemsSlot` in `@checkstack/triage-common`, and `spanningIssues` in the answer of `triage.getIssues`.

  On a phone the bar with the sentence scrolls with the page instead of covering its top. An address opened in the same tab starts at the top, not at the scroll position of the page before it.

  BREAKING CHANGES:

  - The slot `HomeAttentionInsertSlot` (`core.home.attention-insert`) was removed. Contribute an issue through `triageIssueSourceExtensionPoint`, so it appears in the one list.
  - The metadata of a `WallLinkViewSlot` filler needs `TargetName`, a component that shows the name of a stored target. `onChange` of `TargetPicker` takes only `{ id }`.
  - `outsideScope` of `triage.getIssues` no longer counts systems whose only problems are listed in `spanningIssues`.
  - `SHELL_STICKY_TOP_CLASS` left the index of `@checkstack/ui`: write `top-[var(--shell-top-offset,0px)]`. `countGroupsByTone` left `@checkstack/triage-common`: use `countTones` with `groupTone`.

- fe5dedc: A server that is away no longer looks like "signed out", and the app recovers by itself.

  - While the session or the access rules cannot be loaded, the app keeps its loading frame. After five seconds it says "Checkstack cannot be reached. Trying again..." with "Try again now". It opens the page you were on as soon as the server is back. Only a real answer signs you out, and a read that is refused with a 401 makes the app check the session at once.
  - Failed reads follow one policy: a 4xx is final, a server fault is asked once more, no answer twice. A section that is taken away and put back while its data fails no longer repeats the request many times a second.
  - Pages that failed because the server was away load again on their own when it answers.
  - A page whose code could not be fetched says that the server is away and loads by itself when it is back.
  - The first request for the app's settings is repeated too, so a restart of the server no longer shows the setup screen for a wrong `BASE_URL`.
  - The sign-in, sign-up and password pages show plain sentences instead of raw error text.

  BREAKING CHANGES:

  - `useAccessFactQuery` returns `{ data, isLoading, failure }` instead of the full query result. Read `failure` where you read `error`.
  - `AuthApi.useSession` returns `failure` instead of `error`. Use `failure.error` and `failure.retry`.
  - `RuntimeConfigContextValue.error` is only set for a wrong `BASE_URL`. A server that does not answer is `failure`.

- fe5dedc: The page frame is one set of parts with one order: name, status, facts, main button, further buttons, star, "...". New: `NotFound` with `subject` and `backTo`, `PageNotFound`, `PageBleed` (a block that runs to both edges of the page without making it wider), `SettingsLink` (the name of a settings page as a link), `usePageCreateAction` (a tab puts its button into the page header), `moreActions` on `PageLayout`, and `status` with the object's own word. Pages no longer scroll sideways on a phone, long names wrap, and there is no empty row above the title. A phone shows one link back to the parent instead of a shortened breadcrumb.

  The freshness text looks only at the data the page uses now. When one part failed it says "Some data could not be loaded" and offers "Try again" instead of "Live". A page whose object is missing shows no star and no freshness.

  BREAKING CHANGES:

  - `NotFound` takes `subject` and a required `backTo` instead of a free title and text. It replaces the page: render it instead of `PageLayout`, not inside it. Use `PageNotFound` for an unknown address.
  - `PageLayout` takes `allowed` only together with `loading`.
  - `AccessDenied` takes `pageTitle`, `reason` and `ask`. `describeWhoCanOpen` from `@checkstack/common` gives the texts.
  - The slot `core.shell.breadcrumb.actions` is now `core.page.actions` (`PageActionsSlot`), drawn in the title row.
  - `SectionCard` and `SectionHeader` take no icon.
  - `SettingsPageLayout` has two widths, `form` (default) and `table`.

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

- fe5dedc: Frontend extension surface frozen for 1.0 (WP7 of the extensibility work).

  BREAKING CHANGES:

  - Slot ids follow ONE convention, `<pluginId>.<area>[.<name>]` (`core.<area>` for shell slots): the `plugin.` prefix is gone (`plugin.catalog.system-tabs` is `catalog.system-tabs`), camelCase ids are kebab-case (`dashboards.dataSource` is `dashboards.data-source`, `triage.wallLink.view` is `triage.wall-link.view`, `statuspage.widgetRenderer` is `statuspage.widget-renderer`, `voice.flowNodeEditor` is `voice.flow-node-editor`), the bare `dashboard` slot is `core.dashboard`, `core.home-section` is `core.home.section` and `forms.field-renderer` / `forms.options-resolver` are `core.forms.field-renderer` / `core.forms.options-resolver`. A plugin built against the old `*-common` carries the old id and must be rebuilt. Slot ids are not persisted in the database; the persisted dashboard widget ids (extension ids) are unchanged.
  - One ordering vocabulary: `order` (lower first, `SlotOrdering`). `priority` is renamed `order` in `DashboardSectionMetadata`, `TopBarActionsMetadata`, `SidebarTopBandMetadata`, `UserMenuItemsMetadata`, `AboutSectionsSlot` and `defineDashboardWidget`. `rank` is renamed `precedence` where it means override (`FieldRendererMetadata`, `defineFieldRenderer`).
  - `createSlot` defaults the metadata type to `SlotOrdering` instead of `undefined`; a filler may omit `metadata` whenever every field of the slot's metadata is optional, so adding an optional metadata field later is non-breaking. `SlotExtensionEntry.metadata` is `| undefined` for such slots.
  - The registry returns a slot's fillers in a deterministic order (`order`, then plugin id, then extension id) and the per-slot sort in `ExtensionSlot` is gone.
  - The registry rejects (throws) a duplicate plugin id (it used to warn and ignore), a duplicate `slot id + extension id`, a plugin installed at runtime whose extension ids, api refs, mention types or settings page ids are not prefixed with its plugin id, a plugin that provides a host-owned api (`core.logger`, `core.fetch`, `core.rpc`) or an api another plugin provides, and a runtime plugin whose routes sit under a reserved platform noun. `unregister` removes only the unregistering plugin's own extensions and its mention providers.
  - Eager `component` fillers render inside the per-plugin error boundary, like lazy ones.
  - `FrontendPlugin.apis` factories are resolved lazily and memoized (`createApiResolver`): `deps.get` works whichever plugin registered first and unrelated registrations no longer rebuild every API.
  - `RESERVED_MOUNTS` (a table naming first-party plugin ids) is replaced by `RESERVED_MOUNT_NOUNS` (the nouns only) plus `isReservedMountPath`; `MountOf<P>` is `/<P>` or a reserved noun. Only plugins bundled with the host may mount under a noun, enforced by the registry.
  - The `tour` field of `createFrontendPlugin` and `TOUR_CHAPTERS_SLOT_ID` / `PluginTour` are removed: list `defineTourChapters({ scope, contribution, stepDone })` (from `@checkstack/tips-common`) in `extensions`. `createFrontendPlugin` is the identity function.
  - `UserMenuItemsContext` is `{ userId }`: the raw `accessRules` list and `hasCredentialAccount` are removed (gate with `reads` or `accessApi.useGateAccess`).
  - `AppBannerSlot` (`core.shell.banner`) is added; the app shell no longer imports `@checkstack/announcement-frontend` (the announcement plugin fills the slot, and no longer re-exports `AnnouncementBanner`).
  - `TopBarScopeMetadata.kind` is an open `string`; `PaletteSlotResult` takes `Text` labels and an `IconName`; `MentionProvider.displayName` is `Text`.
  - The frontend loader takes the `default` export of a plugin module (or its single named plugin export) and fails on an ambiguous module instead of picking the first export; remote plugins load in parallel and register in a stable order; a remote that reuses a bundled plugin id is rejected loudly.
  - A slot context may not declare `key` or `ref` (compile error in `createSlot`).

- fe5dedc: Plugin tooling and API-stability guards for 1.0.

  - A declaration-level API report of the plugin-facing packages (`bun run generate:api-report`, `api-report/*.api.md`): the shape of every export of `frontend-api`, `backend-api`, `common`, `ui` and every `*-common` and `*-backend-api`, with `generate:api-report:check` in CI and an advisory base compare (`check:api-report`, enforced with `--enforce` once 1.0 is tagged).
  - `checkstack.apiVersion` (`PLUGIN_API_VERSION`, 1): the plugin API generation a plugin was built against. The installer and the boot-time compatibility pass refuse a plugin that needs a newer one; `doctor` flags a missing or malformed value and unknown fields of the `checkstack` block.
  - `checkstack.type` has one vocabulary, `CHECKSTACK_PACKAGE_TYPES`, including `tooling` (never installable; the install schema says so).
  - `doctor` flags a `zod` range that cannot overlap the host's (`HOST_SHARED_DEPENDENCIES`) and a frontend whose derived Module Federation remote name collides with another package's; the installer refuses the collision (`remote-name-collision`).
  - New `@checkstack/satellite-backend-api` holds the satellite capability and check-bridge contracts (`satelliteCapabilityExtensionPoint`, `satelliteCheckBridgeExtensionPoint` and their types), moved out of `@checkstack/satellite-backend`.
  - Every extension point declares a description and `since`.
  - The health-check automation actions `enable_assignment` and `disable_assignment` announce `core.resource.updated` in the write's transaction.
  - `@checkstack/test-utils-backend` gains `createHookOutboxTable`, `createOutboxEmitHook` and `readHookOutbox` to prove write and outbox event commit or roll back together; IT coverage for the voice call flows and the automation writes.
  - `check:migrations` has a `migrate:dry-run` mode that also validates uncommitted migration files.

  BREAKING CHANGES:

  - `@checkstack/satellite-backend` no longer exports `satelliteCapabilityExtensionPoint`, `satelliteCheckBridgeExtensionPoint`, `SatelliteCapabilityHandler`, `SatelliteCapabilityRegistry`, `AdvertisedCapability`, `SatelliteCheckBridge`, `SatelliteCheckBridgeRegistry` or `SatelliteConfigSecrets`; import them from `@checkstack/satellite-backend-api`.
  - `mfRemoteName` moved from `@checkstack/frontend-api` to `@checkstack/common` (the derivation is unchanged).
  - `new ToolValidationError({ message, issues })` takes one object (was `(message, issues)`).
  - `BoundTelemetrySink.emit({ signal, records })` takes one object (was `(signal, records)`).

### Minor Changes

- fe5dedc: Accept the `operate` team action wherever a grant action is typed (`useResourceAccess`, `useManageableResources`, the triage and AI system-access resolvers) and the `responder` relation in grant backfills.
- fe5dedc: The list of automations shows and searches all automations, not only the first 100, in a fixed order by name. The runs of an automation can be loaded past the first 50.

  `useCachedAllPages` updates the cached answer of a `useAllPagesQuery`.

- fe5dedc: A default environment that is deleted is cleared for everyone who chose it. Pages ignore an environment that no longer exists or that you may not see, so Home does not report that all is well while it hides the problems of the other environments.

  `useReportEnvironmentDirectory` takes `undefined` while the list is not loaded.

- fe5dedc: An open editor stays on the page when a background refresh fails, for example while the server restarts. It was replaced by an error before, and what you had typed was lost. The same holds for the settings of a system and of a log, metric or trace stream, for a half-written update of an incident or maintenance, for a secret you are replacing, and for a dependency you are editing. The page says that what it shows could not be refreshed and offers to try again.

  What you type in the settings of a system or in your profile while a save is running stays an unsaved edit. It was thrown away or shown as saved before.

  Plugins: set `keepOnError: true` next to `gcTime: 0` on a read that seeds a form. `useEditorForm` does it for you. The failure of the last refresh stands in `refreshError` of the ready read. `QueryBoundary` shows it; elsewhere use the new `RefreshFailedNotice` of `@checkstack/ui`.

- fe5dedc: A contributed field renderer can change its siblings in the same update: `FieldRendererProps.onFormChange({ patch })` replaces several top-level fields of the form at once (so a renderer that keeps a derived field in step no longer drops an edit by calling `onChange` twice), and `FieldRendererProps.secretNames` lists the stored secrets the host knows. `StepPanelLayout` takes `dockMinWidth` for an editor nested in a page that already has columns. The step card header no longer grows past its card on a narrow screen (the Move and menu buttons were cut off).

  A field renderer can also report problems the schema cannot express with `FieldRendererProps.reportIssues`: while any are reported the form is invalid (`onValidChange` is false and Save is blocked), in `DynamicForm` and `SchemaForm`. `FieldRendererProps.completionProvider` hands the host form's template completion (`environment.*` and so on) to a renderer's own template inputs, and `TemplateValueInput` takes an `inputRef` so a caller can read the caret.

- fe5dedc: Plugins declare the Checkstack host versions they support as `checkstack.engines` (a semver range of the platform release, e.g. `"^1.0.0"`).

  - The installer refuses a plugin whose range excludes the host, and a third-party plugin that declares none, in the validate step: before the artifact is stored, the `plugins` row is written or anything is migrated. First-party `@checkstack/*` packages ship with the host and may omit it.
  - At boot every runtime plugin's range is evaluated before any plugin is imported, registered, sorted or migrated. An incompatible plugin (and a plugin that needs it, and the rest of its bundle) leaves the load set, so none of its migrations run; the host keeps booting, logs the reason, records a failed `in-process-load` event and leaves its frontend remote out. A plugin installed before the field existed and still without it keeps loading.
  - `@checkstack/common` exports `enginesRangeSchema`, `hostEnginesRange` and `isFirstPartyPackage`; the `checkstack` block schema gains an optional `engines`.
  - Scaffolds (`create`, `create-checkstack-plugin`) emit `engines` as `^<host major>.0.0`, derived from the host version at scaffold time.
  - `checkstack-scripts doctor` (and so `plugin-pack`) gains a `compatibility` check (`engines` present, a valid bounded range that includes the host release the `@checkstack/*` dependencies belong to) and a `shared-deps` check (frontend dependencies on the Module Federation singletons match what the host shares; the vite config builds through `defineFederationRemote`).
  - `@checkstack/frontend-api` splits the shared-singleton declaration into `@checkstack/frontend-api/federation-shared` (re-exported by `/federation`) so tooling can read it without loading Vite.

  BREAKING CHANGES:

  - Installing a third-party plugin package without `checkstack.engines` is refused. Add `"checkstack": { "engines": "^<host major>.0.0" }` and re-pack.

- fe5dedc: Add the shared field system for config forms.

  - `@checkstack/common`: `field.*` builders (`text`, `textarea`, `number`, `percent`, `boolean`, `color`, `duration`, `enum`, `secret`, `code`, `keyValue`, `resource`, `options`, `custom`, `ui`) that attach labels, sections, More options, order, labelled enums, placeholders, examples and help to plain zod schemas; `defineForm` for sections and a summary line; duration helpers (`formatDuration`, `parseDurationLiteral`, `storedDurationToMs`, `msToStoredDuration`, ...) so `field.duration({ storedAs })` edits existing stored values without a data migration; `defineFieldKind`, `defineOptionsResolver`, `defineConfigRegistry` and the `registryConfig` contract marker.
  - `@checkstack/frontend-api`: the typed, ranked `FieldRendererSlot` (`defineFieldRenderer`), the `OptionsResolverSlot` (`defineOptionsResolverExtension`) and `useOptionalApi`.
  - `@checkstack/ui`: `SchemaForm` (error summary on submit, inline errors after the first submit then live, format errors on blur, sticky save bar, More options that lists changed values and opens on an error), the caller-scoped `ResourcePicker`, `FormHostProvider` for host values, and a unit-aware `DurationInput` with presets, a custom value and min/max validation. `DynamicForm` renders the new hints too and keeps its API.

- fe5dedc: The breadcrumb and the sidebar always name the same area. Team channel pages live under `/settings/team-channels/...` and show the settings sidebar with "Teams and access" marked; the notification inbox is a main page, so its breadcrumb no longer starts with "Settings". The old addresses, including links in notifications that were already sent, forward to the new ones.

  `auditIaPlacement` (and `bun run check:ia`) reports the new gap `sidebar-area-mismatch` for a page whose place in the navigation and whose address belong to different areas.

- fe5dedc: A page you may not open offers a way back, like a page that does not exist: a button to the page above it (when you may open that one) and one to Home. `PageContextValue` has the new optional `parentPage` (`ParentPage`: label, address and gate) for it.
- fe5dedc: Home no longer shows "Access denied" to anonymous visitors. A Home view can
  declare an `accessRule`; Home only offers the views the visitor may see, so a
  guest without the triage rule gets the dashboard. The dashboard's home menu
  ("Choose home dashboard…") is hidden from visitors who cannot read dashboards.
- fe5dedc: Adopt the `instanceAccess` union and the `listFilter` read scope.

  Every list and search that used the `listKey` post-filter (34 endpoints) now applies the caller's read scope inside its query, so pages and totals count only readable rows. Health-check and dependency bulk reads keyed by system id (`getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHeartbeat`, `getBulkSystemHealthMatrix`, `getBulkWarnings`) now authorize on `catalog.system` read instead of a type nobody holds grants on, so team-scoped callers see their systems. Redundant `registerAccessRules` calls are gone (the router registers the rules its contract uses). The scaffold templates use the new API. Rule ids and persisted grants are unchanged.

- fe5dedc: Home (`/`) is now the triage queue: current problems grouped by system, worst first, with a Starred / My teams / All scope switch (kept in `?scope=` and per browser), the top bar's environment, folded counts ("3 checks · 18 alerts", "downstream of X"), maintenance-demoted issues dimmed, Open incident / Open system, Acknowledge (only for users who can manage the system, gated from the contract), a personal Snooze (1 h, 4 h, 24 h, until tomorrow 9:00), "Your tasks", a healthy-systems footer and a calm "All systems healthy" empty state. It updates live on `TRIAGE_ISSUES_CHANGED`.

  - New `@checkstack/triage-frontend`: the Home triage view, the Home sidebar badge (unacknowledged systems via `triage.getIssueCount`) and the live favicon source (`getIssueCount().worstStatus`).
  - `@checkstack/frontend-api`: new `HomeViewSlot` (metadata `{ id, title, order? }`, context `{ viewSwitch }`). The shell renders one view, chosen by `?view=<id>`, the user's last choice (per browser) or the lowest order, and hands it a "Triage | Dashboard" switch.
  - `@checkstack/dashboards-frontend`: the configurable home dashboard is now Home's `dashboard` view (`/?view=dashboard`).
  - `@checkstack/healthcheck-frontend`: removed the health-only favicon source; triage reports the favicon status across every issue source in one read.

  Upgrade notes (not a breaking change to any package API):

  - `HomePageSlot` is deprecated in favour of `HomeViewSlot`. A remaining filler still renders, as an extra Home view titled "Home page" listed after every `HomeViewSlot` view; it is removed in a later minor.
  - `/` no longer opens the home dashboard by default; use `/?view=dashboard` (or the view switch, which is remembered).

- fe5dedc: Settings shell: every settings page is registered through a settings descriptor.

  - `createFrontendPlugin({ settings: { pages, sections } })` registers settings pages (`sectionLayout: "tabs" | "stack"`) and sections contributed to another plugin's page (with a lazy `load`, rendered by `SettingsContributedSections`, or owning their own route).
  - New hooks `useSettingsPage()` and `useSettingsSectionShown(id)`; new `SettingsPageLayout` and `SettingsSection` in `@checkstack/ui`.
  - The settings shell renders a left navigation with search over pages, sections and fields, grouped into Personal, Organization and Platform.
  - The command palette's settings results link sections as path segments (`/settings/<page>/<section>`).
  - `command-backend` registers the descriptors of host-owned pages without a backend plugin (Developer tools, Plugins).
  - `RESERVED_MOUNTS["/settings"]` drops `infrastructure` and adds `queue`, `logstream`, `metricstream` and `tracestream`.

  Not breaking relative to 0.x: `SettingsPageLayout`, the settings descriptors and `RESERVED_MOUNTS` are new in 1.0; the `/settings` list above is the final state.

- fe5dedc: Add opt-in findability telemetry (Settings > Platform > Findability, `/settings/findability`): aggregate, on-instance counters for search-then-navigate, dead ends (not found, quick back, empty-state exits) and time to reach a page from app start or Home, with an admin report.

  - Off by default. While off, browsers record and send nothing, and the server drops any batch.
  - Only per-day counters per route id are stored; no user id, session, raw URL or raw search text. Normalized search terms are kept only when the admin turns that on. Retention 7-365 days (default 90), swept hourly; "Delete collected data" clears everything.
  - `@checkstack/frontend-api`: new generic findability event bus (`emitFindabilityEvent`, `subscribeFindabilityEvents`, `useFindabilityPageEvent`). `NotFound` and `EmptyState` in `@checkstack/ui` and the command palette emit into it; with no subscriber emitting is a no-op.
  - `@checkstack/navigation-common`: new access rule `navigation.findability.manage` (not granted by default), routes `navigationRoutes`, settings descriptor `findabilitySettingsPage`, and procedures `getFindabilityStatus`, `recordFindability`, `getFindabilitySettings`, `setFindabilitySettings`, `getFindabilityReport`, `clearFindabilityData` (admin ones exposed to AI agents).
  - `@checkstack/common`: `navigation` may mount under `/settings`; new docs slug `findabilityTelemetry`.

  State and scale: counters live in the navigation plugin's `findability_daily` Postgres table (new migration) and are written with one atomic upsert-increment per key, so every pod reads and writes the same rows; settings live in the shared plugin config table. Nothing is duplicated and there is no pod-local state (the client-side buffer is per browser tab only).

- fe5dedc: Keep an open right-hand panel open while you navigate. Clicking the sidebar entry the tour highlights closed the tour, because the link's URL left out `?panel=`; the Assistant closed the same way. The shell now carries the open panel to the next page until you close it (Back and Forward still restore the page as it was), and closing it also removes the params it owns.

  `ShellRightPanelMetadata` gains `keepParams`: other URL params a panel owns (the tour's `chapter`), carried and cleared together with `?panel=`.

- fe5dedc: Add the `@checkstack/frontend-api/federation` subpath with `defineFederationRemote()`, `defineFederationHost()` and the single-sourced shared dependency list, export `mfRemoteName` / `remoteEntryFor` (object arguments), and let `auditIaPlacement` accept `externalRouteIds`. `@module-federation/vite`, `@vitejs/plugin-react` and `vite` are optional peer dependencies.
- fe5dedc: Plugin UX hooks. `useMutation` / `useGatedMutation` take `toast: { ok?, fail }` and every in-repo mutation toast uses it. `@checkstack/ui` adds `useConfirm` with `ConfirmProvider` (mounted once by the host), `useEditorForm` and `QueryBoundary`; confirmation dialogs, editor pages and list ladders across the frontends are migrated to them, and redundant same-plugin `refetch()` calls after mutations are removed. `@checkstack/catalog-common` adds `defineSystemTab` and `defineSystemTabSection`, and every system hub declares its tab from one typed query procedure with the read access derived from the contract (the dependencies tab is now gated by its query's read rule). `@checkstack/frontend-api` exports `createRegisteredContext`, the mutation feedback context and the typed query procedure helpers. `@checkstack/ui` also adds `withToast`, `useUnsavedChangesGuard` and the `QueryBoundary` `queries` / `idle` / `isMissing` props; `toast.fail` is optional. Nothing public was removed or changed incompatibly (additive only), so the bumps are minor. `DashboardView` (not exported from the package) loses its unused `deleting` prop.
- fe5dedc: Porcelain app mark and live worst-status favicon.

  - `@checkstack/frontend-api`: new `AppStatusSlot` (`core.layout.app-status`). Plugins render a filler that reports a `StatusKind` per source id; the host aggregates the reports into the favicon and title prefix.
  - `@checkstack/frontend`: the header uses the new `AppMark`; the static favicon is the ink mark with a dark-mode variant; the shell swaps the favicon for the worst reported status (down, degraded, maintenance) and prefixes the document title.
  - `@checkstack/healthcheck-frontend`: contributes the health-based `AppStatusSlot` filler (worst health across readable systems).
  - `@checkstack/status-page-frontend`: public status pages without a custom logo show the overall status in the favicon.
  - `@checkstack/about-frontend`: the About hero uses `AppMark`.

  Upgrade notes (not a breaking change to any package API):

  - the favicon and document title now change while the app is open when a system is degraded, down or in maintenance.

- fe5dedc: Final pre-1.0 UI QA sweep. Dialog footers use the shared `DialogCancel`; the health check and satellite lists keep one visible action and move the rest into a row menu; percentage charts are capped at 100; detail pages that cannot find their record name what is missing; the system health status-page widget now publishes its public system labels (`defineWidgetType` accepts and forwards `publicSystemLabels`).

  Shared components: one clock convention everywhere (a 12-hour clock has no leading zero and a screen never mixes 12h and 24h; new `formatClockTime` and `formatWeekdayDateTime`), a date-only mode for `DateTimePicker`, `AccessDenied` with a clearer title and a way back to Home, a single-item breadcrumb trail is hidden, the save bar of a settings page built on the create kit reads "No changes" until something changes, the connector enable switch sits on the right, key-value rows stack on phones, sheet close buttons show a focus ring only on keyboard focus, and the Explore and Monitors hubs describe each card. `SettingsForm` no longer claims a never-saved secret is stored (new optional `storedSecretFields`).

  `SettingsForm` shows a secret as stored only when it is listed in the new `storedSecretFields` prop; callers that relied on every secret reading as stored must pass the stored keys.

- fe5dedc: Last pre-1.0 QA pass of the interface. The problems list gets system and kind filters kept in the URL and a total count. The Home reliability list says how fast the error budget burns in words ("2.7x too fast"). The system Checks tab groups the environment rows under each check and labels the last run. The status page builder no longer repeats a block's title and truncates it on phones. An empty error-budget bar reads as used up. The Add system link has a plus icon, the Embeds nav item has its own icon, and empty-state descriptions no longer contain spaced hyphens. The group editor uses the same "Who can change this" control when adding and editing. A denied system or environment page tells you who can grant access.
- fe5dedc: A change made while a list is still loading shows up in that list. When you created a team, a system or anything else before the page had finished loading its list, or when a live update arrived in that moment, the list could stay without the change until you reloaded the page. The page now shows the first answer and refreshes it once more.

  Plugin authors: `@checkstack/frontend-api` exports `AppQueryClient`, the query client the app uses. Create it in tests that depend on this behavior.

- fe5dedc: Load the new code when a runtime plugin is reinstalled at another version, without a restart or a page reload.

  - Every runtime install unpacks into its own store directory under `runtime_plugins/.store/`, linked from `runtime_plugins/node_modules/<package>`. The backend imports a runtime plugin through the link's real path, so a reinstalled version (and its own dependencies) is a fresh module instead of the cached old one. Unreferenced store directories are pruned.
  - Frontend remotes are built and served under a versioned base, `/assets/plugins/<package>/@<version>/` (`pluginAssetBase` / `parsePluginAssetPath` in `@checkstack/common`). The unversioned path still serves remotes built before this change; a version that is no longer installed gets a 404.
  - `/api/plugins`, the inlined boot list, the `pluginInstalled` hook and the `PLUGIN_INSTALLED` signal carry the installed `version`. `remoteEntryFor` and `loadSinglePlugin` take it, and the loader replaces an already registered remote (`registerRemotes(..., { force: true })`).
  - Usage-report error fingerprints drop the version segment, so a release keeps the same fingerprint.
  - `defineFederationRemote` builds a remote with that versioned base (from the plugin's `package.json` version). The helper it uses imports no other workspace package, so a plugin's `vite.config.ts` still loads.
  - `getLazyContribution` caches a component per loader, not only per id, so a page of a reinstalled plugin renders the new version instead of the component cached for the old one.

- fe5dedc: `auditIaPlacement` accepts `settingsPages` and reports `settings-group-mismatch` when a settings page's menu group and its route's IA section disagree. `check:ia` now runs it over every settings page.
- fe5dedc: Settings is its own mode. Under `/settings` the app sidebar's contents are replaced by the settings navigation: "Back to app" on top (returns to the last location outside Settings, falling back to Home), the settings search, then the Personal / Organization / Platform page list. A phone's drawer shows the same list and the search moves to the top of the page body. The mode always draws docked (224px), whatever the saved docked or rail choice is.

  - `@checkstack/frontend-api`: new `SidebarModeSlot` (context `{ mode: "docked" | "drawer", onNavigate?, backTo }`, metadata `{ pathPrefix, label }`) with `SidebarModeContext` and `SidebarModeMetadata`. The shell resolves the mode from the URL and never imports the plugin that fills it.
  - `@checkstack/frontend`: the sidebar renders the active sidebar mode, remembers the last app location for "Back to app" and moves focus to the page when the mode changes. New pure helpers `resolveSidebarMode`, `isUnderPathPrefix`, `effectiveSidebarMode` and `nextBackTo`.
  - `@checkstack/settings-frontend`: fills `SidebarModeSlot` for `/settings`. `SettingsShell` no longer renders its own side column (behaviour change: the page gets the full width); `SettingsNav` is always visible and takes `onNavigate`.

- fe5dedc: Settings show only what you can change. Organization and Platform settings pages (Teams and access, Secrets, Integrations, GitOps, Telemetry and its stream sections, Queue and cache, Plugins, Satellites, Script packages) now appear in the settings menu, settings search, the command palette, `command.findSettings`, the sidebar and the route guard only for a person who can change something on them: the manage-level rule (or `operate` for a GitOps sync) or a team capability (owner, editor or creator grant, team manager). Read-only callers such as a Viewer no longer see them, and every signed-in user no longer sees Secrets. Opening such a URL shows the standard "Access denied" state with one line saying who can change it, derived from the gate. Read rules and read procedures are unchanged, so secret pickers, integration pickers and sync status keep working.

  - `@checkstack/common`: new `managesAnyTeam` gate clause and principal fact, and `auditSettingsChangeGates` (run by `bun run check:manage-capabilities`) that fails on a read-level, member-level or open gate on an Organization or Platform section.
  - `@checkstack/auth-common`: `getMyAccessRules` also returns `managesAnyTeam`, `getMyTeams` also returns `managedTeams`, and a new service-only `isTeamManager` procedure lets the command palette and agents use the same team-manager gate. Teams and access is gated on managing a team instead of membership. Profile gains a read-only "Your teams" section listing the person's teams and role in each.
  - `@checkstack/command-backend`: the settings principal includes `managesAnyTeam` so `findSettings` and palette settings results match the UI.
  - `@checkstack/frontend-api`: `NavVisibilityContext` and `isNavEntryVisible` carry `managesAnyTeam`.
  - Welcome tour: telemetry and GitOps steps that opened a settings page are now offered at the level that can change it.
  - `@checkstack/common`: `describeWhoCanChange` and `describeWhoCanChangeRoute` derive that line from a settings gate or a route guard (global rule, team capability or procedure gate).
  - `@checkstack/ui`: `AccessDenied` takes an optional `hint` line; new stories for `SchemaTree`, `TimeZoneBoundary`, `CaptionWithDelimiters` and the hinted denied state.

- fe5dedc: App shell follow-ups.

  - Starred rows can be reordered by dragging a handle or by keyboard (Space, arrow keys, Space); rows jump instead of sliding under reduced motion.
  - Starred and Recent systems show a status glyph (health-check plugin, `NavItemDecoratorSlot`). (Not breaking, new in 1.0: `NavItemDecoratorContext` gained a required `siblingIds` field; one shared bulk read serves every row.)
  - The command palette lists Recent first when the query is empty (new `PaletteResultsSlot`, filled by the navigation plugin).
  - The right panel opens as a sheet on narrow screens, and a panel can declare `accessRule` in its `ShellRightPanelSlot` metadata; the Assistant toggle, shortcut and panel now appear only for users who may use the assistant.
  - `listStarred` and `listRecent` only return resources the caller can still read (read access is checked per resource type through the new `ResourceResolver.readAccessRuleId`). (Not breaking, the navigation plugin is new in 1.0: resource items whose type has no registered resolver, or whose resolver sets no `readAccessRuleId`, are no longer returned. Catalog systems, dashboards, incidents and maintenances set it.)
  - Removed duplicated "Back to ..." / "All ..." links that repeated the breadcrumb on the log, metric and trace stream detail pages, provider connections, automation edit and run detail.

- fe5dedc: Home's page title comes first for every visitor. A guest saw the "Sign in to see your systems" card above the "Home" title, and a signed-in user saw the welcome tour card above "Needs attention". A Home section that renders the page title now declares `pageTitle: true` in its `HomeSectionSlot` metadata and renders the `HomeTopSlot` cards under its header; with no such section the shell renders a "Home" title with the cards under it.
- fe5dedc: Stop showing Settings > Organization > Telemetry to readers. The log, metric and trace stream detail pages (read-gated, opened from the Signals explorer) were placed under the stream lists in Settings > Organization > Telemetry, so a Viewer or a team member with read access got that settings trail in the breadcrumbs, sidebar highlight and command palette. They now sit under Explore > Signals; URLs and route ids are unchanged.

  The "settings show only what you can change" guard (`bun run check:manage-capabilities`) now also audits every route placed under an Organization or Platform settings page (`auditSettingsTreeRoutes`) and every settings sub-route with its own gate, and judges a gate by its structure (`auditChangeLevelGate`): every alternative of an `any` must be change-level, and an `all` is change-level when one clause is.

- fe5dedc: System hub follow-ups.

  - Automations tab on the system page: the automations that acted on the system and their latest runs, linking to the run page. It reads `automation.listRunsForSystem` (post-filtered per automation, so team-scoped readers only see automations they can read) and is only shown when there is something to see.
  - Shared "add the first X" empty state for configurable hub tabs: `SystemTabMetadata.emptyState` (title, description and an `actionId` naming a `SystemActionsSlot` entry as the call to action, gated by that action's own access check). Health checks and SLOs declare it, so a manager never sees a blank tab.
  - Breadcrumb names the system's group (Systems > group > system; the first group by browse order) through the new `useBreadcrumbInsert` hook. (Not breaking, new in 1.0: `PageContextController` gained a required `setInsertedCrumbs`.)
  - `?kind=maintenance` on the Incidents tab scrolls to and focuses the Maintenance section.
  - The hub's banner status now comes from triage on the backend too: `catalog.getSystemSituation` uses the system's triage group status when the caller may read it (contributors keep per-environment statuses and stay in charge when triage has no opinion or is denied). `SystemHubPlatformClients` gained `triage`; `SituationStatusSource.read` now receives `clients` and may return `null`.
  - The Assistant receives a one-line situation summary (status, open incident, breaching SLOs) with the page subject (`PageSubject.summary`, `ChatPageSubject.summary`).

- fe5dedc: Labels and descriptions on plugin definitions (routes and IA, settings pages and sections, slots, registry definitions, access resources, rules and capabilities, tour chapters, dashboard blocks, GitOps spec docs) are now `Text`: a plain string or a `MessageRef` made with the new plugin-scoped `defineMessages`. Adds `resolveText`, `resolveOptionalText` and `isMessageRef` to `@checkstack/common` and `useText` / `TextResolverProvider` to `@checkstack/frontend-api`. Consumers (sidebar, breadcrumbs, command palette, settings search, tour, API and AI output) resolve Text; persisted ids and API output stay unchanged. The incident, maintenance, catalog and navigation plugins declare their labels with `defineMessages`. The docs index is regenerated for the new Translatable labels sections.
- fe5dedc: Right-hand panels can declare how they present themselves on a narrow screen: `ShellRightPanelMetadata.mobilePresentation` is `"sheet"` (default, the modal sheet, unchanged) or `"bottom-dock"` (a non-modal card docked to the bottom edge below `lg` that the panel can fold to one row). `ShellRightPanelContext` now also carries `presentation`, `collapsed` and `setCollapsed`; the shell supplies them, a panel that ignores them keeps working. New `resolveMobilePresentation`.

  New shell capability `useShellNavigation()` / `ShellNavigationContext`: a feature asks the shell to show a sidebar entry by its `data-tour` anchor (`revealNavEntry({ anchor })` opens the mobile drawer and unfolds the group that holds it, `clearReveal()` ends it). Includes `isNavAnchor` and `revealTarget`.

- fe5dedc: The tour finds every menu entry it points at, also while you are in Settings, where the Settings list stands in the place of the main menu. A chapter opens at its first step, and the panel scrolls the active step into view. Each step has one button, and only the one to do next is highlighted. The list starts with the chapters that fit you best; the rest is under "All chapters". The steps use plain words. The checklist on Home stays away while it is not known what is done.

  New in `@checkstack/frontend-api`: `PANEL_SCROLL_ATTRIBUTE`, which marks the scroll area of the right panel.

- fe5dedc: Frontend half of opt-in usage reporting. `@checkstack/frontend-api` gains two tiny generic buses so the shell never imports the plugin that measures it: a navigation-source marker (`markNavigationSource`, `markNavigationSourceFromClick`, `consumeNavigationSource`: the sidebar, breadcrumbs and command palette tag the navigation they cause) and a caught-errors bus (`reportCaughtError`, `subscribeCaughtErrors`: the shell and plugin error boundaries report the render errors they contain). `FindabilityEvent` gains `page.legacyRedirect`, emitted by the shell's legacy redirect route; the navigation plugin ignores it. All of it is a no-op without a subscriber.

  `@checkstack/ai-backend` contributes the "Usage reporting" guidance section (how an agent answers "what does Checkstack send?", always previews first and cannot change the level; consent is a human decision) with the other platform guidance, because `usage-reporting-backend` sits below it.

  The consent dialog is a required choice: it has no "Decide later" and cannot be dismissed until an administrator picks a level or "Don't share". Cross-origin "Script error." events with no error object are no longer fingerprinted.

- fe5dedc: A hard load of `/`, onboarding or any deep link no longer crashes the shell. Host defaults that a plugin replaces later are marked with `placeholderApi(...)`, and `PlaceholderApiBoundary` remounts the app once when the real implementation arrives, so no component renders across the swap.
- fe5dedc: The `ok` function of a mutation's `toast` may return `undefined` to show no toast, for a result the page reports in another way.
- fe5dedc: 1.0 API sweep of the monitoring area (health checks, collectors, satellites, SLOs, anomalies, incidents, maintenance, status pages).

  - Every list read now has a default AND a maximum, every bulk read caps its id list, free-text and array fields are bounded, and the fields API/AI callers set carry `.describe()`.
  - GitOps apply of a `Healthcheck` now goes through the same collector duplicate guard and advisory lock as the router (`runWithDuplicateGuard`), so a git push can no longer create a second alert for a log pattern that the UI and API refuse. A conflict fails the reconcile with the collector's message.
  - Removed dead surface: the unused service-only incident procedures, two never-used SLO signals, an unused health check helper and two unused schemas.

  BREAKING CHANGES:

  - @checkstack/healthcheck-common: renamed input field `configId` -> `configurationId` on `getConfigurationAssignments`, `resolveEnqueueEnvironments` and `disassociateSystem`.
  - @checkstack/healthcheck-common: renamed input fields `from` / `to` -> `startDate` / `endDate` on `getBulkSystemHeartbeat` (and on `GetBulkSystemHeartbeatInputSchema`).
  - @checkstack/healthcheck-common: `getHistory` / `getDetailedHistory` now require `limit` to be an integer 1-100 (default 10) and `offset` an integer >= 0; `getRunsForAnalysis.limitPerAssignment` must be an integer 1-1000; `maxBuckets` / `targetPoints` must be integers; `systemIds` on the bulk reads (`getBulkAssignedHealthCheckCounts`, `getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHealthMatrix`, `getBulkHealthState`) accepts at most 1000 ids (`MAX_BULK_SYSTEM_IDS`).
  - @checkstack/healthcheck-common: create/update configuration input now bounds `name` (200), `strategyId` (200), `collectors` (50), per-collector `assertions` (100) and the assignment arrays `satelliteIds` (100) / `environmentIds` (200); larger payloads are rejected.
  - @checkstack/healthcheck-common: removed the deprecated output field `bucketSize` from `AggregatedBucketBase` (use `bucketIntervalSeconds`), and removed the unused exports `GetHealthCheckHistoryQuerySchema`, `StoredHealthCheckResultSchema`, `StoredHealthCheckResult` and `healthcheckSecretFieldPath`.
  - @checkstack/healthcheck-frontend: removed the `components/editor/IDEStatusBar` re-export (import `IDEStatusBar` from `@checkstack/ui`).
  - @checkstack/slo-common: `SloDowntimeEvent.source` is now always present (was optional); `getDowntimeEvents.limit` is 1-500, `getRecentMilestones.limit` is 1-100, `getBulkObjectivesForSystems.systemIds` accepts at most 1000 ids, `getDailySnapshots` rejects a range longer than 3650 days, and `excludedDependencyIds` accepts at most 200 ids.
  - @checkstack/slo-common: removed the unused signals `SLO_STREAK_UPDATED` and `SLO_ACHIEVEMENT_UNLOCKED`.
  - @checkstack/anomaly-common: renamed input fields `from` / `to` -> `startDate` / `endDate` on `listAnomaliesPage`; `getAnomalies.limit` is now an integer 1-500 (default 50); `listAnomaliesPage.states` accepts at most 10 entries and `cursor` at most 500 characters.
  - @checkstack/incident-common: removed procedures `createAutoIncident` and `resolveAutoIncident` (nothing called them; create and resolve incidents through `createIncident` / `resolveIncident`).
  - @checkstack/incident-common: `listIncidents` now uses the platform pagination shape. Input is `{ limit (1-100, default 20), offset, status, systemId, includeResolved, query }`; the output is `{ items, total, limit, offset }` instead of `{ incidents }` (key renamed, `instanceAccess.listKey` is `"items"`). `total` is exact for team-scoped callers. Callers that need every incident page through with `collectAllPages` (backend) or `useAllPagesQuery` (frontend). Bulk and create inputs bound `title` (200), `description` / `message` (10000), `systemIds` and `ids` (200).
  - @checkstack/maintenance-common: `listMaintenances` now uses the platform pagination shape. Input is `{ limit (1-100, default 20), offset, status, systemId, includeCompleted, query }`; the output is `{ items, total, limit, offset }` instead of `{ maintenances }` (key renamed, `listKey` is `"items"`). Create/update/bulk inputs bound `title` (200), `description` / `message` (10000), `systemIds` and `ids` (200).
  - @checkstack/status-page-common: public reads bound `slug` (200) and subscription tokens (500); `publishedEnvironmentIds`, subscription `categories` and `systemIds` are capped (200 / 20 / 500).
  - @checkstack/satellite-common: satellite `name` and `region` are limited to 200 characters and `tags` to 50 entries of at most 200 characters each.
  - @checkstack/common, healthcheck-common, slo-common, anomaly-common, incident-common, maintenance-common, status-page-common, satellite-common: every id input (`id`, `ids`, `*Id`, `*Ids`) is now bounded to 1-255 characters (`ResourceIdSchema`, `MAX_RESOURCE_ID_CHARS`); longer ids are rejected. Status page block `type` is limited to 100 characters, collector test-run context `name` to 255.
  - @checkstack/backend-api: `baseStrategyConfigSchema.timeout` is now an integer of 100 to 600000 ms (`MAX_TIMEOUT_MS`); every strategy that extends it (including the log, metric and trace stream strategies) rejects larger or fractional timeouts.
  - Strategy and collector configs of all `healthcheck-*-backend` plugins, `collector-hardware-backend` and the log/metric/trace stream health strategies are now bounded; stored configs or GitOps manifests above these limits are rejected: hostnames 253, URLs 2048, identifiers (user, database, service, container, job, node) 255, credentials 1024, PEM material 65536, paths and OIDs 1024, commands and queries 10000, scripts and request bodies 100000, header names 256 / values 8192, list and record entries 100, timeouts integer 100-600000 ms, Redis database 0-255, TLS `minDaysUntilExpiry` 0-3650, collector windows at most 86400 s. Secret and templatable markers are unchanged.
  - @checkstack/secrets-common: a `${{ secrets.NAME }}` reference in a secret env mapping is limited to 256 characters.

- fe5dedc: System page polish. The "Depends on" rail rows show how long each upstream has been down ("down for 12 m"). `automation.listAutomations` takes an optional `systemId`, the Automations list filters on `?system=` (alias `?systemId=`) with a removable chip, and the Automations tab links to it. The Dependencies tab gets an empty-state call to action that opens the add form, gated on the dependency create capability. The group crumb links to the Systems list filtered with `?group=`, lists further groups in a "+N" popover (`PageCrumb.more`), and inserted crumbs sit right after "Systems" on deeper routes.
- fe5dedc: `FieldRendererProps` gains `issues`: the validation problems inside the field's value with paths relative to the field, so a list editor can show each message on the right item. Exports the `FieldIssue` type.

### Patch Changes

- fe5dedc: Add `renderPlugin` to `@checkstack/test-utils-frontend`: it mounts a frontend plugin's route, extension or any element with the app-shell providers (query client, router, API registry with mocked RPC clients, gate evaluation, `ConfirmProvider`, toasts, text resolver) and renders it as a persona (`adminPersona`, `userPersona`, `teamPersona`, `guestPersona`). `mockApi` supplies typed procedure mocks and `result.calls` records what the page called.

  The DOM test setup moves to the new leaf package `@checkstack/test-dom-setup` so `@checkstack/ui` and `@checkstack/frontend-api` can keep using it without a dependency cycle; `@checkstack/test-utils-frontend/setup` still works.

  The backend, frontend and common scaffold templates each ship one real test that uses the harness.

- fe5dedc: Visitors who are not signed in see nothing by default: guest access is opt-in
  through the Anonymous role. Guests get a sign-in card on Home, the sidebar
  hides Settings when the visitor can open no settings page, and the
  organization's default environment is only looked up by visitors who may read
  environments. The command palette shows a guest only the commands whose rules
  the Anonymous role holds (a command without rules is never offered to guests),
  and "Manage SLOs" now requires the SLO read rule. `isNavEntryVisible` (sidebar,
  settings nav and the palette's page results) hides an entry with neither an
  `accessRule` nor an `isVisible` predicate from guests, since such pages need
  an account.

  BREAKING CHANGES:

  - The read rules for systems, groups, environments, health check status,
    incidents, maintenances, SLOs, anomalies and dependencies are no longer
    public defaults. The Anonymous role no longer gets them automatically, and an
    auth migration removes the grants the old default wrote, once. Add them back
    to the Anonymous role to let guests see that data. Published status pages,
    public dashboards and wall links stay public.
  - Anonymous signal sockets only receive broadcasts whose signal declares an
    `accessRule` (new optional field on `createSignal`) that the Anonymous role
    holds. A signal without one no longer reaches anonymous visitors. The
    health check, incident, maintenance, catalog, SLO, anomaly and dependency
    data signals declare their read rule.
  - The Explore > Signals and Settings > Queue and cache sidebar entries are only
    listed for visitors who can read them (`canSeeSignalsExplorer` in
    `@checkstack/telemetry-common`).

- fe5dedc: Open pages keep refreshing on installations with very many health check runs. Before, a steady stream of runs could keep a health check or system page on its old state while it was marked as live. This also holds for a page whose data takes several seconds to load.
- fe5dedc: Small buttons, chips, presets and switches keep their compact look on phones and tablets instead of growing into tall boxes, and text links that stand alone are now as easy to tap as buttons.

  For plugin authors, `@checkstack/ui` has three new classes: `touchTargetSmall` and `touchTargetTiny` for a small control with a border or fill, and `standaloneLinkClass` for a text link outside a sentence.

- fe5dedc: Fix three small product bugs found while updating the browser tests to the new wording.

  - Automation explanations format the "current time" instant explicitly (month, day, year, time, UTC), so the text no longer changes with the ICU version of the runtime.
  - The Secrets page and the Teams tab show their "Add secret" and "New team" button once, instead of twice while the list is empty. The secret detail page no longer says "Unknown storage backend" while the storage settings load.
  - The incidents list keeps its table and filters on screen while "Show resolved" or a status filter loads, instead of swapping the whole page for a spinner. `useAllPagesQuery` gains an optional `keepPrevious` flag for this.

- fe5dedc: A plugin that calls a helper such as `defineHook`, `defineAccessRule` or `createExtensionPoint` without its `plugin` now gets an error that names the function and the missing argument (CSP317), instead of "undefined is not an object". A helper package of your own can report it the same way with `declaringPluginId`.

  `resolveApiVersion` is no longer part of the plugin API: only the host calls it, so it moved to `@checkstack/common/host`. A plugin states its version as `apiVersion` in its metadata.

- fe5dedc: Runtime-installed plugins now load in the frontend dev server. Every plugin remote takes the code editor from the host, and the host only provided it in a production build, so in `vite serve` each remote failed with "Shared module '@checkstack/ui/code-editor' must be provided by host". In dev the host now registers its editor module at run time before the first remote loads. `FEDERATION_EDITOR_KEY` moves to the browser-safe `@checkstack/frontend-api/federation-shared` entry and is still re-exported from `./federation`.
- fe5dedc: API descriptions name things that exist: the example outcome id of an automation condition is `maintenance.maintenance_starts`, and doc comments use the current names of the instance access modes, hooks and wait steps.
- fe5dedc: A new plugin always gets one copy of what it shares with the platform.

  `react`, `react-dom`, `react-router` and `@tanstack/react-query` are peer dependencies with a caret range now, instead of dependencies pinned to one version. A plugin that installed a newer React 19 got a second copy, and its first test failed with "Invalid hook call". The `@orpc/*` and `better-auth` packages are pinned to the exact version the platform is tested with, so a new release of one of them cannot break new plugins.

  For plugin authors: scaffolded plugins need no change. A package that imported React without declaring it has to add it to its own dependencies.

- fe5dedc: Nothing above the fold moves once the real app replaces the boot loader. The shell now mounts only after every bundled plugin has registered and the caller's access facts have arrived (the loader draws the same sidebar frame meanwhile, about 100 ms after the auth swap on a fast connection, about 0.5 to 1 s throttled), so the sidebar is complete in the first frame instead of showing "Home" and "Problems" and growing. Home shows its real header ("Home", the scope switch and facts line as frames) and the verdict and queue skeletons while the triage chunk loads, keeps the lower band ("Get started", ...) back until the top band is in, and the facts line no longer pushes the body down when the first answer lands. `HomeSectionMetadata` gains `fallback` and `ExtensionComponent` gains `fallback`, the frame a lazy contribution shows while its chunk loads.
- fe5dedc: Save the Home view (Triage | Dashboard) and the triage scope (Starred / My teams / All) per user on the server instead of per browser.

  - `triage.getHomePreferences` / `triage.setHomePreferences` (own row only, AI-exposed) backed by the new `triage_home_preferences` table (new migration, removed with the user).
  - A `?view=` / `?scope=` link still overrides for that visit but no longer overwrites the saved choice; only the switches save.
  - The first signed-in load imports the old localStorage choices once when nothing is saved, then stops reading localStorage.
  - The Home sidebar badge and the favicon follow the SAVED scope (not the URL), so they agree across devices. Home renders a skeleton until the saved preference resolves, so the scope switch no longer flashes every scope.
  - Not breaking relative to 0.x (new in 1.0): `checkstack.home.view` / `checkstack.home.scope` in localStorage are no longer read after the one-time import, `selectHomeView` takes `saved` instead of `stored`, and `@checkstack/frontend` now depends on `@checkstack/triage-common`.

- fe5dedc: Recording a Home visit no longer invalidates the triage plugin's queries, so Home stops sending `getHomePreferences` and `getScopeSystemIds` twice per page load. Mutations gain an `invalidatesPluginQueries: false` option for the rare write that changes nothing any read shows.
- fe5dedc: Home's lower band no longer shifts when the queue's first answer lands: the shell holds it back until the top band reports its data settled (`useReportHomeTopSettled` / `useHomeTopSettled`, error and denial count as settled, with a 3 s timeout so a section that never reports cannot hide it forever), and the pinned-dashboards skeleton now matches its most common answer. Tip banners (the late-arriving "What an incident is" card that pushed `/incidents` and `/health-checks` down on a slow connection) reserve the height they took last time on this device, or a typical banner's height on a first visit, while their answers load. Markdown with embedded HTML leaves the raw HTML nodes out until the lazy parser is ready (never as literal text), and the incident, maintenance and status-page event pages preload the parser (`preloadMarkdownHtml`). The static-asset guard now also proves the immutable header and the hard 404 by behaviour.
- fe5dedc: Fix silent truncation in notifications and group the inbox on the server.

  - The inbox and bell paged raw rows and grouped them in the browser, so threads were split across pages and counts were wrong. New `getNotificationThreads` pages over threads (exact `count` / `unreadCount`, up to 25 members each), `markAsRead` accepts `threadKey`, and `deleteNotificationThread` removes a thread.
  - The catalog notification-access resolver sent every system id to auth in one call (cap 500), so above 500 systems every group was hidden. It now chunks.
  - The bulk subscription status query over 500 ids failed silently and every bell showed unsubscribed. It now chunks.
  - `notifyForSubscription` accepted at most 100 resource keys and `NotificationSubjectsInput` 50 subjects, silently dropping large incidents. Limits are raised, and `fields` / `imageUrl` are accepted additively.
  - The bell no longer unmounts its popover while loading, and the test notification no longer hard-codes a settings path.
  - `@checkstack/frontend-api` re-exports `useQuery`.

- fe5dedc: Register on the unified registry shape (`label`, `config: Versioned`, one `register` verb) and fix config schemas that the registration-time bounds audit caught (missing descriptions and bounds). Registered ids and stored configs are unchanged.
- fe5dedc: Pre-1.0 visual QA fixes to the shared UI kit and shell.

  Forms: the show/hide eye of a secret field is centered in the input (and uses the 16px icon like other in-input adornments); a stored secret's placeholder is just dots, the single helper line explains it; array rows are named by the singular noun ("Namespace 1", "Add namespace" instead of "Namespaces #1" / "Add item") with their Remove button inside the card; switch rows align label, description and toggle with the other fields; the required star sits next to the label everywhere; selects say "Select authentication protocol" instead of title-casing mid-sentence; "(stored in seconds)" is dropped from field descriptions; number hints never print the implicit 9,007,199,254,740,991 bound; acronyms in key-derived labels are cased right ("Local SIP port").

  Editor pages: a pristine form no longer shows red "N to fix" badges (section headers and the index wait for the first edit or save attempt); the save bar is exactly as wide as the cards, puts the summary on its own row on a phone and the section header keeps its actions on the title row (icon-only on a phone, "Collapse" / "Expand").

  Components: `SegmentedControl` keeps its natural width in a grid or column parent; `DialogHeader` is left-aligned on a phone and `DialogFooter` buttons have a gap; `ConfirmationModal` shows a check icon (not a warning triangle) for the `info` variant; `DurationInput` presets are 32px chips with full unit words and the echo is hidden when it only repeats the boxes; `Button` neutralizes a caller's `mr-2` icon margin so icon gaps are not doubled; `CountPill` shows one number when everything counted is a problem ("8", not "8/8"), explains itself on hover and accepts `problemNoun` / `totalNoun`; `TimeSeriesChart` reference lines and labels use `hsl(var(--x))` (they were invalid colors, so the SLO target line was invisible); `StatusUpdateTimeline` stacks the badge above the message on a phone and uses the shared date formatter; `DateTimePicker` orders its date fields by the viewer's locale; `LinksEditor` is titled "Links" and opens its add form on demand; `ResourcePicker` says "a user" / "an SLO" correctly; `NotFound` says "Page not found" and takes a `subject` ("System not found"); `.numeric` no longer turns zeros into slashed zeros in prose, and 12-hour times lose their leading zero.

  `EmptyState` is the one empty-state pattern: it always shows an icon, takes a `reason` (why it is empty) next to `description` (what it is) and one primary action, and has an `embedded` mode for use inside an existing card.

  Browser tab: pages built on `PageLayout` now name the tab ("Secrets · Checkstack") through the new `usePageTitle`, the base title is "Checkstack" (was "Checkstack Health Monitor"), and the live status prefix reads "Systems down · " instead of "(down) ".

  Follow button: the instance-wide follow reads "Following everything" instead of "Following via Everything", and the header button uses the default 32px height and an outlined (not filled) not-yet-followed state so the page's create action stays the one primary button.

  Follow-ups: `TimeSeriesChart` takes `maxValue` (100 for percentages) so an availability axis ends at 100% instead of 120%; the `DateTimePicker` clock follows the locale (12-hour with an AM/PM toggle in en-US) and its box, like `TimeOfDayInput`, uses the standard input surface; `Tabs` re-reveals the active tab once the overflow chevrons appear, with padding; the code editor's Expand button sits on its own row above the editor, and Monaco's overview-ruler bar and the touch keyboard glyph are gone; new `DialogCancel` (the one bordered Cancel), `RowActionMenu` ("..." menu; `RowAction` is a 40px target on a phone), `SchemaForm` `card` prop, `x-suggest` / key-inferred suggestions for time-zone and language fields; the run result header uses the shared status glyph + word and moves "Copy JSON" into a "..." menu; text-valued `KpiValue` / `StatTile` use the sans face; `MarkdownBlock` wraps long words and inline code.

- fe5dedc: Opening a health check run keeps the run history as it was: its filters, page, date range and scroll. Routes that render one page now share a page component (the shell reuses it for routes that pass the same `load`), so moving between them no longer remounts it; the runs list also keeps its page in the URL. Tab strips that overflow get scroll chevrons and scroll sideways with the mouse wheel, and the result viewer shows numbers without floating-point noise (`407.4`, not `407.3999999999995`).
- fe5dedc: The plugin scaffold places its sample page under Explore instead of a hand-written route under Settings > Platform, where no settings surface showed it. The IA audit (`check:ia` and `doctor`) now rejects a listed route under a settings node that is not synthesized from a `defineSettingsPage` descriptor.
- fe5dedc: Updates dependencies with known security problems: mysql2, sanitize-html, cron-parser, Module Federation and several build tools. Saved schedules keep their times.

  `@checkstack/queue-api` has a new `parseCron({ cronPattern, after, timezone })`, so plugins read cron patterns the same way as the platform.

- fe5dedc: Security: bump vite to ^8.3.7 (CVE-2026-140097) and semver to ^7.8.6 (CVE-2026-137201). bullmq moves to ^6.7.14, which depends on the fixed semver, so no override is needed. New plugin scaffolds pin the fixed vite.
- fe5dedc: Settings pages list their sections again in the command palette and settings search, including sections other plugins contribute (for example Log streams on Telemetry). Route paths of settings pages are joined without a regular expression. The docs index reflects the settings and routing docs, which now describe generated settings URLs with examples.
- fe5dedc: Settings sub-routes keep their own title. A page under a settings page that is not one of its sections (for example `/settings/plugins/install`, `/settings/plugins/events` or `/settings/integrations/<provider>`) showed the parent page's title and description, so the plugin install wizard read as "Plugins" and a provider's connections page lost the provider name. `SettingsPageView` gains an optional `subRoute` flag, set by the settings shell, and `SettingsPageLayout` then shows the title and description the sub-page passes.
- fe5dedc: Fix Home sometimes opening on the Dashboard view with no view switch: the plugin registry now replaces a slot's extension list on every registration instead of mutating it, so components that memoize the list see plugins that register later.
- fe5dedc: A page load sends each read once. The runtime config is fetched once, plugin-client reads no longer take the abort signal (so the app's remount does not cancel and repeat them), and the account menu caches its account lookup.
- fe5dedc: Fix the command palette (and any other shell chrome) losing its state right after page load. The shell mounted before the auth plugin replaced the placeholder AccessApi, and that swap remounts everything below `PlaceholderApiBoundary`, so a palette opened in that window closed itself. The shell now mounts only behind `AccessApiReady`, once the swap has happened. This also removes the vite pin: vite is back on `^8.4.0` (the pin was a workaround; vite 8.4's chunk timing only made the race frequent). The SSH test helper now trims command output like the production SSH client, so collectors parse the same output in integration tests as in a real run.
- fe5dedc: `rangeMessage`, `midSentence` and `issueText` word the limits of a value and the place of a problem ("Step 2, URL: enter a full URL") the same way everywhere. A field renderer shows the problems inside its value itself; the form only shows a problem of the whole field.
- fe5dedc: Times, durations, file sizes and names read the same on every page: "5 min ago", "1 min 30 s", "12.4 MB", the 12 or 24 hour clock of the viewer. Every background job of the platform has a readable name in the job table, and every kind of thing has a proper plural.
- fe5dedc: Queue and cache settings say how things are, in plain words:

  - One line shows the state ("Working, 12 jobs waiting") and at most one notice follows.
  - Before you save, one sentence says what happens to waiting jobs or to cached data.
  - The chosen queue and cache are shown by name instead of by their technical id.
  - Failed jobs fit a tablet without scrolling sideways. Entries and tips are under "Advanced".
  - "Queue lag" is now called "Too many waiting jobs".

  `registryEntryName` in `@checkstack/common` gives the readable name of a registered option.

  BREAKING CHANGES:

  - `@checkstack/queue-frontend` no longer exports `QueueLagAlert`. The queue page and the chip on Home show the same information.

- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/signal-common@1.0.0

## 0.20.0

### Minor Changes

- 4df3788: The start page can now be replaced by a plugin and its sections reused as dashboard widgets. `@checkstack/frontend-api` adds `HomePageSlot` (the first filler renders `/`; without one the `DashboardSlot` sections render as before) and extends `DashboardSlot` metadata to `DashboardSectionMetadata` with optional `title`, `description`, `icon` and `defaultSize`, which label a section in the dashboards widget picker. The welcome, system health, recent activity, announcements and upcoming maintenance sections now describe themselves this way.
- f47e471: Reorganize the sidebar by task and give each feature a single entry.

  - The sidebar sections are now **Monitoring** (Catalog, Health Checks, SLOs, Dependency Map), **Response** (Incidents, Maintenances, Status pages, Announcements), **Telemetry** (Log / Metric / Trace Streams, Sources), **Automation & AI**, **Settings**, **Platform** (now including Satellites) and **Developer** (now including API Documentation and the Kind Registry). The separate Documentation section is gone; the external **Docs** link sits at the bottom of the sidebar.
  - **Incidents** and **Maintenances** each have ONE entry instead of a "view" and a "Manage ..." entry. The page shows the management table to users who can manage (globally or via a team grant) and the read-only overview to everyone else. **SLOs** has one entry (the dashboard), whose "Manage SLOs" link is now shown only to users who can manage SLOs. The `/incident/config`, `/maintenance/config` and `/slo/config` URLs keep working.
  - Exactly one sidebar entry is highlighted: the longest nav path matching the URL, so a feature's entry stays active on its sub-pages.
  - **Platform** and **Developer** start collapsed; the section containing the current page expands automatically, and an explicit expand/collapse is remembered per browser (new storage key, so earlier collapse choices reset once).
  - `@checkstack/frontend-api` exports `NavGroups`, `NAV_GROUP_ORDER` and `NAV_GROUPS_COLLAPSED_BY_DEFAULT`. **BREAKING CHANGE (sidebar grouping):** the old section names "Workspace", "Reliability", "Automation" and "Documentation" are no longer canonical; a third-party plugin still using them renders in its own section after the built-in ones. Switch `nav.group` to a `NavGroups` constant.

## 0.19.2

### Patch Changes

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
  - @checkstack/common@0.25.0
  - @checkstack/signal-common@0.3.4

## 0.19.1

### Patch Changes

- Updated dependencies [adeafe0]
  - @checkstack/common@0.24.1
  - @checkstack/signal-common@0.3.3

## 0.19.0

### Minor Changes

- c38551f: Fix the `#` mention picker's placement, and let it reach descriptions and closed records

  Three reported problems with cross-entity mentions, all in the authoring half.

  **The picker was clipped by the editor.** It rendered as a `position: absolute`
  list inside the write pane, which put it inside the editor shell's
  `overflow-hidden` (that shell exists to keep the textarea's corners rounded). A
  picker taller than the field - the normal case, since the field defaults to
  three rows - had its top rows painted away, and it was drawn straight over the
  text being typed. It is now a Radix `Popover` anchored to the textarea, the same
  floating layer every other combobox in the kit uses: it portals out of the
  clipping ancestor, flips above the field when there is no room below, and
  inside a modal Dialog portals into the dialog content so the scroll-lock does
  not freeze its internal scrolling. Focus stays in the textarea throughout.

  Worth noting for anyone writing a similar guard: `toBeVisible()` cannot catch
  this. An ancestor's `overflow: hidden` clips painting without changing the
  element's layout box, so a fully clipped list still reports visible at a
  plausible size and position - which is how it shipped. The new e2e assertion is
  on containment and geometry instead.

  **`#` only worked in update messages.** Incident and maintenance DESCRIPTIONS -
  the same `MarkdownEditor`, on both the create and edit dialogs - swallowed `#`
  with no picker, leaving a literal `#Foo`. The asymmetry was invisible from
  either side, because the renderer had always handled descriptions (the
  description is one of the documents fed to `useMentionResolution`), so such a
  reference would have resolved fine on the detail page; there was simply no way
  to author one.

  **Closed records could not be mentioned.** The picker asked for open records
  only, so the moment an incident was resolved or a window completed, every
  reference to it became unauthorable - exactly when you most want one
  ("recurrence of #Checkout degraded" in the follow-up). Resolved, completed and
  cancelled records are now offered, and ranked strictly behind everything still
  live so they cannot crowd out active ones as they accumulate. Note the
  deliberate trade this makes: because active-first outranks relevance, hunting a
  closed record by name will not surface it while eight active records also match
  the query - a few more characters resolves it.

  `filterMentionCandidates` moves to `@checkstack/frontend-api`, next to
  `MentionSuggestion`. It previously existed as a byte-identical copy in
  `incident-frontend` and `maintenance-frontend`, untested in both; two copies of
  a ranking rule drift the moment one is tuned, and the picker would then order
  incidents and maintenances differently within the same dropdown.
  `MentionSuggestion` gains an optional `isActive`, which drives ordering only and
  is treated as active when omitted.

## 0.18.0

### Minor Changes

- 88f4333: Link incidents and maintenances with `#` mentions

  Typing `#` in a markdown field now opens a picker over every mentionable record
  and inserts a reference. Referencing another record previously meant pasting a
  URL, which cannot be right everywhere: an admin URL is meaningless on a public
  status page, a status-page URL is meaningless in the admin UI, and neither works
  in an email.

  A mention therefore stores WHAT it points at, never where:
  `[Database upgrade](checkstack:maintenance/<id>)`. That is an ordinary markdown
  link - readable in the raw source, parsed unchanged by existing tooling - and
  only the href is resolved per render context.

  Resolution may REFUSE: a resolver returning nothing renders the label as plain
  text rather than a link. That is a confidentiality property, not a nicety - an
  internal-only incident referenced from a public status update must not become a
  link that confirms it exists. A renderer given no resolver links nothing.

  Incident and maintenance detail pages gained a **Referenced items** section,
  derived by scanning the authored markdown on each render. Nothing is stored
  twice, so an edit that drops a reference drops it from the list too.

  The platform owns the contract (`registerMentionRoutes` / `setMentionSearch` in
  `@checkstack/frontend-api`); each owning plugin registers its own type, so no
  plugin imports another. Search only ever offers records the caller may read.

  Scope: resolution is wired for the admin UI. Public status pages and notification
  bodies do not resolve mentions yet, so a mention renders there as plain text -
  the safe default above, not a broken link.

  Precisely: the admin resolver maps a well-formed reference to a route WITHOUT
  checking that the target still exists or that this viewer may read it, so a
  mention to a deleted or unreadable record links to a not-found or an access gate.
  That is deliberate - gating on the provider's fetched list would silently
  downgrade valid references to plain text (the incident search excludes resolved
  incidents by default), and silently dropping a valid link is worse than one that
  lands on a gate the backend already enforces. The confidentiality property is
  carried by the public renderers, which resolve nothing.

- 88f4333: Resolve `#` mentions on public status pages, and check viewability in the admin UI

  Cross-entity mentions previously resolved only in the admin UI, and did so
  without asking whether the reader could actually open the target. Public
  surfaces resolved nothing at all. Three changes, one per delivery context.

  **The admin UI now checks viewability.** `useMentionResolution({ documents })`
  collects the references a page is about to render and asks each owning plugin -
  in ONE batched request - which of them this viewer may read. A mention to a
  deleted or unreadable record now renders as plain text instead of a link to a
  not-found page or an access gate. Backed by new `resolveIncidentRefs` /
  `resolveMaintenanceRefs` procedures, which return ids only (so an unreadable
  record is indistinguishable from a deleted one) and carry the same `listKey`
  read post-filter as their list procedures. They are deliberately not a filter
  over the authoring search list, which hides resolved incidents and would
  silently downgrade valid references.

  **Public status pages now resolve mentions.** A reference becomes a link to the
  target's public detail page when - and only when - the same page publishes that
  target, which is exactly the anti-enumeration gate the detail pages already
  apply. So an operator writing "caused by #Database upgrade" in a public update
  gets a working link, while a mention of an internal-only incident stays plain
  text rather than becoming a link that confirms it exists. Widgets opt in by
  declaring a `mentionType`, so the status-page packages take no dependency on any
  domain plugin.

  **BREAKING CHANGE (behavioural, no API change):** the in-app public status page
  at `/statuspage/view/<slug>` now builds detail-page hrefs. Previously it passed
  none, so incident and maintenance titles rendered as plain text there while the
  same page on a custom domain linked them. Both now behave identically.

  **Notification bodies no longer leak the internal scheme.** `checkstack:` is
  meaningless outside a Checkstack renderer, and channels leaked it differently:
  the email sanitiser stripped the href and left a dead anchor, while Slack's
  mrkdwn emitted `<checkstack:maintenance/9f1c-abc|Database upgrade>` straight to
  the recipient (Discord, Telegram and Teams render markdown natively and would
  have passed it through too). `sanitizeUpdateMessage` now flattens every mention
  to its label before the body reaches any channel, so no channel has to know the
  scheme exists. Flattening also happens before the length bound, so the excerpt
  budget is spent on visible text rather than on an internal URI.

### Patch Changes

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0
  - @checkstack/signal-common@0.3.2

## 0.17.0

### Minor Changes

- be74b01: Let team members and managers see and manage their own team without a global rule

  Opening the "Who can change this" team-access modal (e.g. on a system) as a
  team manager failed with "Couldn't load team access. Retry or reopen the
  editor.", because the backend 403'd `getTeams` and denied `listObjectRelations`.
  The team-read procedures were gated on the GLOBAL `auth.teams.read` rule, which
  a team-scoped user (a per-team ReBAC grant, no global rule) does not hold - so
  managers and members were locked out of their own team, and managers who tried
  to add / remove / promote members would have been 403'd too.

  The read/metadata procedures (`getTeams`, `getTeam`, `listObjectRelations`,
  `listObjectRelationsBulk`, `listSubjectRelations`, `listTeamCreateGrants`,
  `searchUsers`, `resolveResourceNames`, `getResourceKinds`) are no longer gated
  on the global rule. Each now scopes in the handler:

  - A caller holding global `auth.teams.read` (or a trusted service) still sees
    every team.
  - Everyone else sees ONLY the team(s) they are a member or manager of.
    `getTeams` returns just those teams, `getTeam` returns `undefined` for a team
    the caller has no stake in (no existence leak), and `listObjectRelations` /
    `listObjectRelationsBulk` hide an object's team grants from a caller with no
    stake while still returning the public flag - a successful, empty response,
    never a 403.
  - `searchUsers` keeps its own guard: the directory is still searchable only by a
    global team-manager or a manager of at least one team.

  Team WRITE procedures (`updateTeam`, `addUserToTeam`, `removeUserFromTeam`,
  `addTeamManager`, `removeTeamManager`) already enforced
  `assertTeamManagementAccess` (service, global `teams.manage`, or manager of the
  specific team) and now pass the middleware so a team manager can actually manage
  their own team. Creating and deleting whole teams stays admin-only
  (`auth.teams.manage`).

  Frontend: the standalone Teams page and its nav entry are now shown to a global
  `auth.teams.read` holder OR any user who is a member/manager of at least one
  team - not unconditionally to every authenticated user, and no longer requiring
  the global rule. A user in no team (and holding no global rule) does not see it.
  This is driven by a new `isInAnyTeam` flag on the app-wide `accessRules` query
  (member OR manager, so manager-only teams count), threaded into the sidebar's
  nav-visibility model and exposed to every route's `isVisible` predicate via a
  new `isInAnyTeam` context field (`@checkstack/frontend-api`). The page
  self-scopes via the now-scoped `getTeams`, and per-team management affordances
  stay gated on managing that team.

  BREAKING CHANGE: `auth.teams.read` no longer gates the team read procedures at
  the middleware. If you relied on that rule to hide team existence from
  authenticated users, note that a user now sees the teams they belong to
  regardless; access to a specific team's data is still limited to its
  members/managers or a global-rule holder.

  Thanks to [@stuajnht](https://github.com/stuajnht) for the valuable feedback.

## 0.16.1

### Patch Changes

- 6c8b36b: Fix a `usePluginClient` wrapped-client cache miss that rebuilt every plugin's
  hook wrappers per component instance. The cache was keyed on
  `pluginUtils = orpcUtils[pluginId]`, but indexing the oRPC `RouterUtils` proxy
  can return a fresh object each render, so gate-heavy pages (e.g. the catalog
  manager, where every system row mounts several auth-gated badges/actions) missed
  the cache and reallocated the whole wrapper (the AuthApi contract alone is ~80
  procedures) per row - a real main-thread GC storm on navigation. The cache is now
  keyed on the stable memoized `orpcUtils` root, so each plugin's wrapper is built
  once app-wide and shared by every instance.
- Updated dependencies [6c8b36b]
  - @checkstack/common@0.23.0
  - @checkstack/signal-common@0.3.1

## 0.16.0

### Minor Changes

- a74fa01: Fix the catalog manage page render storm: with many visible systems, every
  parent render (typing in the filter, any query refresh, opening a dialog)
  re-rendered every row's slot fillers - rows x fillers x auth/query hook trees

  - profiling as a GC-dominated main thread.

  - `ExtensionSlot` now renders each extension through a memoized component
    that bails out on SHALLOW slot-context equality (`slotContextEquals`,
    regression-tested): inline context objects keep working, but an unchanged
    row no longer re-runs its fillers. Call sites must keep context VALUES
    referentially stable - primitives are free, memoize arrays/objects (the
    catalog already memoizes `visibleSystemIds`).
  - `useCanAccessType`/`useSurfaceAccess` (`useTypeSurface`) now resolve the
    global rule and the authenticated gate from ONE `useAccessRules` call
    instead of two, halving the session/rules query observers each gated
    control allocates - noticeable when the gate is mounted once per row.

- 4568dcc: Add per-resource scoping to realtime signal auto-invalidation. Signals may now
  declare an optional `resourceKey` extractor (`createSignal({ ..., resourceKey })`);
  when a received signal carries one and it yields an id, `SignalAutoInvalidator`
  narrows invalidation from the whole owning plugin's react-query cache to only
  the queries whose key contains that resource id, plus queries that opted into
  whole-plugin refresh with `meta: { signalScope: "plugin" }` (exported as
  `signalScopeMeta`). A plugin registers its resource-scoped signal defs on its
  frontend config's new `signals` field so the invalidator can recover the
  extractor from a received signal's id. The invalidation coalescer now buckets on
  `pluginId` + `resourceId`, so bursts for different resources stay independent.

  This is fully backward compatible: a signal WITHOUT a `resourceKey` keeps the
  original blanket-plugin invalidation, so every existing signal behaves exactly
  as before. Foreign (`foreignSignals`) invalidation also stays blanket.

  Logstream adopts it: `LOGSTREAM_ACTIVITY` and `LOGSTREAM_IMPORTANT_EVENT` scope
  to their `streamId`, so a viewer on one stream's detail page is no longer
  refetched (including the heavy list-page summaries) whenever any other stream
  ingests. The stream list page opts its two resource-agnostic queries back into
  whole-plugin refresh with `signalScopeMeta`.

### Patch Changes

- Updated dependencies [4568dcc]
  - @checkstack/signal-common@0.3.0
  - @checkstack/common@0.22.0

## 0.15.0

### Minor Changes

- 5e704cd: fix(frontend): de-clutter the navbar and move Help into the user menu

  The navbar carried six tap targets (hamburger, logo, search, help, avatar +
  chevron, bell) in a bar barely wide enough for four on mobile, and the `?` icon
  sat in the right-hand rail as a peer of the notification bell and the avatar
  despite being neither a stateful indicator nor an identity control.

  - **Help moves into the user menu**, at both breakpoints, contributed by
    `tips-frontend` to `UserMenuItemsBottomSlot`. Its Documentation link is
    dropped rather than reproduced: the sidebar's Documentation group already
    renders a `Docs` external link on both the desktop rail and the mobile drawer.
    What remains ("Show tips again" plus the lightbulb/tooltip legend) are tips
    concepts that `tips-frontend` already owns, so the shell no longer needs a
    `HelpMenu` component at all - it is deleted, along with `core/frontend`'s now
    unused dependency on `@checkstack/tips-frontend`.
  - **The search trigger** is hidden below `md`; the mobile drawer already has a
    "Search..." entry that opens the same palette. It is hidden with CSS rather
    than unmounted, because `NavbarSearch` owns the palette's open state and the
    ⌘K listener that `openSearchPalette()` re-dispatches into.
  - **The user-menu chevron** and name label are dropped below `md`, and the
    trigger's horizontal padding tightens so the tap target is centred on the bare
    avatar rather than an off-centre pill.

  The mobile navbar is now hamburger, logo, avatar, bell.

  Two defects found on the way:

  - `UserMenu`'s trigger had **no accessible name**. The avatar is decorative and
    the name label is hidden on small screens, so the button was announced as just
    "button". It now carries an `aria-label`.
  - User-menu contributions were ordered by plugin load order, because the slot
    declared no metadata type and `ExtensionSlot` sorts on an optional `priority`.
    Every contributor now declares one, so the menu renders Help, appearance
    toggles, About, Logout deterministically, with Logout pinned last.

  The two user-menu slots are also collapsed into one. `UserMenuItemsSlot` had not
  been rendered by anything since navigation moved to the sidebar - its render site
  was removed and the definition left behind - so every real contribution went to
  `UserMenuItemsBottomSlot`, and a "bottom" section existed with no top section
  above it. The docs additionally described a `group`-based system for the top slot
  (canonical `Workspace` / `Reliability` / `Configuration` headers, alphabetized
  custom groups) that was never implemented: nothing read `metadata.group`. The
  surviving slot is `UserMenuItemsSlot`, ordering is expressed with `priority`, and
  the fictional grouping is gone from the docs.

  BREAKING CHANGE: `useIsMobile()` now matches `(max-width: 767px)` instead of
  `(max-width: 640px)`. It must agree with the app shell's layout breakpoint - the
  hamburger is `md:hidden` and the sidebar rail is `hidden md:flex`, so "the shell
  is in its mobile layout" means below `md`. Previously the 641-767px range
  rendered the mobile hamburger while `useIsMobile()` still reported `false`, so
  the user and notification menus opened as desktop popovers inside a mobile
  layout. Consumers outside the shell (`HealthCheckHistoryDetailPage`,
  `SloTrendChart`) now switch to their mobile presentation 128px earlier.

  BREAKING CHANGE: `UserMenuItemsBottomSlot` is removed. Contribute to
  `UserMenuItemsSlot` instead - it is now the menu's only item slot and is actually
  rendered. `UserMenuItemsMetadata` loses its never-implemented `group` key and
  gains `priority?: number`, which orders items ascending (lower first). A
  contribution registered through the type-strict `createSlotExtension` helper must
  now pass a `metadata` object; plain-object `extensions` entries may omit it and
  default to priority 0.

## 0.14.2

### Patch Changes

- b80160a: perf(frontend-api): share the wrapped plugin client across component instances

  `usePluginClient` memoized `wrapPluginUtils` per component instance only.
  `wrapPluginUtils` walks a plugin's ENTIRE contract and allocates a hook-wrapper
  closure per procedure (the AuthApi contract alone is ~80), so a page that gates
  many rows on auth - the catalog manager, where every system row mounts several
  auth-gated badges/actions (each calling `usePluginClient(AuthApi)` via
  `useResourceAccess`/`useAccess`/`useProcedureAccess`) - rebuilt the whole wrapper
  once PER ROW on navigation: hundreds of throwaway closures and a main-thread GC
  storm (visible in a profile as `updateMemo` hot under every gating hook, ~half
  its time in GC/CC).

  The wrappers are render-agnostic - their methods call React hooks at CALL time
  and close over only stable values - so the wrapped object is a pure function of
  `(pluginUtils, contract)` and safe to build ONCE and share. It is now cached in
  a module-level WeakMap keyed on the stable `pluginUtils` (with the contract as a
  second key), so it is built once per plugin and reused by every caller, and the
  whole cache falls away automatically when the provider re-creates its rpc client.
  This collapses navigation cost from O(instances x procedures) to
  O(plugins x procedures).

## 0.14.1

### Patch Changes

- 43e4484: Status page enhancements:

  - Group-status widget can collapse its member rows while every member is
    operational (auto-expanding on any issue or maintenance).
  - New "Announcements" status-page widget, contributed fully externally by the
    announcement plugin: it surfaces active `visibility: "all"` announcements
    through a public-safe DTO (title/message/severity/timestamps only) and never
    affects the page status rollup.
  - Incident and maintenance widgets can scope by catalog GROUPS with per-system
    exceptions. Scope is resolved at read time (`(systemIds ∪ members(groupIds)) −
excludedSystemIds`), so members added to a group later are reflected
    automatically. The builder gets a nested group/system picker.
  - Incident and maintenance items on a public page link to dedicated public
    detail pages, gated server-side to items the page's published widgets actually
    surface (no enumeration, no internal-field leak). The custom-domain public
    bundle gains a minimal in-memory router for the two detail pages.
  - Fix the custom-domain "Cannot connect to Checkstack backend" screen: a
    configured-but-not-servable custom domain now serves the lean public
    "not available" page instead of the admin shell; the public bundle skips the
    cross-origin `/api/config` probe; CORS admits resolved custom domains; the
    request origin is normalized for proxy scheme/port variance; and re-saving an
    unchanged custom domain no longer clears its verification.
  - Anonymous email subscriptions (double opt-in) for incident updates, opt-in per
    status page (`emailSubscriptionsEnabled`, default off): a new
    `status_page_subscribers` table, public subscribe/verify/unsubscribe
    procedures with constant-time responses that fail closed when the page has not
    enabled subscriptions, and team-scoped admin list/remove + an enable toggle in
    the builder. Emails are delivered through a new `sendRawEmail` primitive in
    notification-backend that sends to an arbitrary external address (no auth
    account) via every enabled email strategy (SMTP), with a mandatory unsubscribe
    link.
  - Incident/maintenance update fan-out to subscribers via a new
    `notificationAudienceExtensionPoint` in notification-backend. Every
    notification funnelled through `notifyForSubscription` (incident, maintenance,
    health - all unchanged) now also invokes each registered audience sink exactly
    once, enriched with the affected systems and their catalog groups (resolved
    from notification-backend's own resource-parent graph, never a domain import).
    status-page-backend contributes a sink that, AT SEND TIME, matches each
    notification's affected systems against the systems each published + public +
    email-enabled page currently surfaces in its incident/maintenance widgets
    (honoring group membership and per-system exclusions) and emails that page's
    verified subscribers. Send-time scoping against the live layout is the privacy
    boundary: a page only ever emails about systems its widgets surface right now.
    Because `notifyForSubscription` is a single-pod point RPC, each notification
    fans out exactly once cluster-wide.
  - Subscriber reconcile on page deletion: the subscriber FK is `ON DELETE
CASCADE` and page deletion also explicitly purges subscribers (invalidating
    pending verify/unsubscribe tokens) - no orphan rows, no post-deletion send.
    Removing all systems from a page or disabling email is intentionally NOT a
    prune: send-time scoping plus the email-enabled gate make those subscribers
    dormant with no data loss, and re-enabling restores the audience without a
    re-subscribe.
  - Send-time scoping is single-source: the fan-out asks each event-feed widget for
    its CURRENT effective system scope (the same live catalog group expansion the
    widget renders from) instead of a parallel copy of group membership, so it can
    never over- or under-deliver relative to what the page shows.
  - `sendRawEmail` in notification-backend is now `userType: "service"` (was an
    authenticated procedure gated on `notification.send`). Sending to an arbitrary
    address is an open-relay / email-bomb primitive, so it is callable only by a
    trusted backend-to-backend caller (the status-page subscriber mailer), never by
    an end user.
  - Incident/maintenance widgets gain an optional per-system PUBLIC label override
    (`systemLabels`), the same override path the system-health widget uses, so the
    public incident/maintenance detail pages present clean labels instead of raw
    catalog names.
  - The anonymous subscribe endpoint adds a coarse per-page quota (max new
    subscribers per rolling hour, counted over durable rows so it holds across
    pods) on top of the per-(page,email) cooldown, capping verification-email
    amplification. The quota is CONFIGURABLE per status page (new nullable
    `email_subscribers_hourly_quota` column; null uses the default of 50, so
    existing pages are unchanged), validated as a positive integer up to 5000,
    editable in the builder next to the email opt-in toggle and gated by the same
    page-manage capability.
  - Email verification is now per-page configurable and backed by a platform-global
    once-per-address registry:
    - New `email_verification_required` column (boolean, default true) on
      `status_pages`, exposed on the admin StatusPage DTO + `updateStatusPage`
      input (same page-manage gate) with a builder toggle. When OFF, a new
      subscriber is created active immediately - no verification email, and the
      address is NOT written to the global registry (the operator's trust choice
      for e.g. an internal page).
    - New `status_page_verified_emails` table: one row per normalized address that
      has completed verification on ANY page. When a verification-required page is
      subscribed by an already-globally-verified address, the row is created active
      immediately and a COURTESY email (with one-click unsubscribe) is sent instead
      of a verification email, so a malicious add is always caught. `verify` upserts
      the address into this registry and activates every other pending row for the
      same address in one update (confirm once, all pages).
    - Fan-out is unchanged: it still gates on the per-row `verified` flag; the
      registry only governs whether a NEW subscribe short-circuits to active.

  BREAKING CHANGE: `sendRawEmail` is now service-only. Any (non-existent in-tree)
  authenticated caller must invoke it through a trusted service client instead.

  Thanks to [@stuajnht](https://github.com/stuajnht) for the valuable feedback.

## 0.14.0

### Minor Changes

- f93ee7a: Derive frontend authorization gates from the RPC contract instead of hand-picking
  a hook per call site. The backend contract already declares, per procedure, both
  the access rule (`access`) and how it is instance-scoped (`instanceAccess`); the
  frontend gate was a hand re-encoding of that, which is how the "global-only
  team-grant" drift shipped (nothing enforced that the hook a page chose matched
  the mode the contract declared).

  New `resolveProcedureGate` (`@checkstack/common`) reads a contract procedure's
  metadata and returns the single gate the backend will enforce - classifying
  `global` / `idParam` / `create` / `typeScoped` / post-filtered `open`, deriving
  the object type from the rule and resolving the resource id from the input via
  the contract's declared path. `parentScope` is normalized into an `idParam`/`open`
  gate on a reconstructed parent rule + the parent type (the parent grant string the
  backend checks is exactly `${resourceType}.${action}`, so no contract change was
  needed). New `accessApi.useProcedureAccess(procedure, input)`
  (`@checkstack/frontend-api` / `@checkstack/auth-frontend`) dispatches on the
  derived gate; a call site can no longer gate on the wrong thing.

  Fix a latent `create.parent` gap: the create gate's global-RBAC path only checked
  the procedure's own manage rule, so a user with GLOBAL manage on the PARENT type
  (e.g. a global system manager creating an incident/maintenance/SLO "for" a system,
  which the backend authorizes via the parent gate) was not offered the create
  affordance. The derived create gate now also ORs global manage on the parent type.

  Migrate every `useCanCreate` create-button gate (catalog systems, health checks,
  incidents, maintenance, SLOs, automations, status pages) to `useProcedureAccess`
  on the owning create procedure, which also delivers the `create.parent` fix to
  each, then remove `useCanCreate` from the `AccessApi`.

  BREAKING CHANGES: `accessApi.useCanCreate(...)` is removed from
  `@checkstack/frontend-api`. Replace it with
  `accessApi.useProcedureAccess(SomeApi.contract.createX)` - the create procedure's
  `instanceAccess.create` supplies the object type and parent gate, so no more
  hand-passed `objectType` / `parentType`. The remaining hooks (`useAccess`,
  `useCanAccessType`, `useResourceAccess`, `useRouteAccess`, `useIsAuthenticated`)
  are unchanged: they gate surfaces/rows/routes that are not tied to a single
  procedure. No gate became more restrictive; the create fix makes global
  parent-managers correctly see create controls they were wrongly denied.

  Patch-level adaptations to the `AccessApi` interface change (no behavior change of
  their own): the host app's fallback `AccessApi` stubs (`@checkstack/frontend`) and
  Storybook's mock (`@checkstack/ui`) drop `useCanCreate` and add the new
  `useProcedureAccess` / `useSurfaceAccess` members so they match the interface, and
  a `@checkstack/catalog-common` doc comment now names `useProcedureAccess` instead
  of the removed hook.

- f93ee7a: Fuse authorization into the RPC call so a frontend gate can't drift from - or be
  forgotten alongside - the procedure it guards. This is the structural endpoint of
  the contract-derived gating work: instead of pairing `client.X.useMutation()` with
  a separate `useProcedureAccess(X)`, the gate is welded to the call.

  - `useGatedMutation` / `useGatedQuery` (`@checkstack/frontend-api`): the plugin
    client's mutation/query hooks now have gate-fused variants that derive the
    authorization verdict from the SAME contract procedure and input the call uses
    and return it as `{ allowed, accessLoading }` on the result. A control cannot
    obtain `mutate` without the verdict, and a gated query stays disabled until the
    caller is authorized (no guaranteed-403 fetch). The id a mutation gates on is
    passed as `gateInput` (e.g. `{ id }`), the same id `mutate` will send.
  - `accessApi.useSurfaceAccess(procedure)` (`@checkstack/auth-frontend`): the
    coarse "can the user reach this management surface" gate, DERIVED from a
    representative procedure of the page (its access rule + object/parent type from
    the contract) instead of hand-passed `objectType`/`parentType` that can drift.
    Generalizes the hand-authored `useCanAccessType` surface gate.
  - Runtime gating-drift detector (`@checkstack/backend-api`): the auth middleware
    logs, in dev/e2e only (no-op in production), when a real user is denied a
    global-only gate - a candidate for the "shown-but-denied" drift class. A
    belt-and-suspenders net for hand-rolled/dynamic call paths the fused hooks
    don't cover.

  The automation editor is the reference surface: its create/update gates are fused
  directly into the create/update mutations, so there is no separate gate hook to
  keep in sync, and its surface gate uses `useSurfaceAccess`. The run-detail page's
  "Cancel run" control is also fused onto
  `cancelRun` - a real drift fix: it previously gated on a bare
  `useAccess(automation.manage)` (the GLOBAL rule), so a team-scoped manager with a
  grant on the automation but no global rule saw no Cancel button even though the
  `parentScope`d backend would authorize them; the fused gate derives the verdict
  from the page's `automationId`, so they now see it. A
  `checkstack/prefer-gated-mutation` lint rule (dev tooling, scoped, `warn`) nudges
  raw `.useMutation()` toward the fused variant so fusion is the default and raw
  mutations become the deliberate, greppable exception (the remaining raw automation
  mutations - per-row toggle/delete gated via `useResourceAccess`, and the
  stateless `renderTemplate` utility - carry a documented suppression).

  No behavior change for existing call sites: `useMutation` / `useQuery` /
  `useCanAccessType` are unchanged and remain for per-row arrays, non-procedure
  gates, and compound controls.

### Patch Changes

- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
  - @checkstack/common@0.22.0
  - @checkstack/signal-common@0.2.17

## 0.13.2

### Patch Changes

- Updated dependencies [c55d7c6]
  - @checkstack/common@0.21.0
  - @checkstack/signal-common@0.2.16

## 0.13.1

### Patch Changes

- Updated dependencies [faf98f5]
  - @checkstack/common@0.20.0
  - @checkstack/signal-common@0.2.15

## 0.13.0

### Minor Changes

- d9f4654: Add `auditManageCapabilities`, a pure RLAC drift auditor. Given the plugins and
  the set of backend-team-scopable resource types, it returns every management
  route/nav entry that is gated on a team-scopable `manage` rule but is missing (or
  mis-declares) its `manageCapability` - the class of bug where a team-scoped user
  can act per the backend but never sees the surface. A new CI check
  (`bun run check:manage-capabilities`) derives the team-scopable types from the
  backend contracts' `instanceAccess` (mirroring the RPC middleware's grant keying)
  and runs the auditor over the real plugins, failing when frontend gating drifts
  from the backend authorization contract.
- eab80e3: Add an instance-namespace runtime mode so a secondary backend instance can run
  alongside the default one on shared external infrastructure without colliding.

  - `@checkstack/backend-api` now exposes `coreServices.instanceRuntime`
    (`InstanceRuntime { namespace, isDefault }`) plus `parseInstanceNamespace` /
    `createInstanceRuntime` / `instanceNamespaceSchema`. The core backend reads
    `CHECKSTACK_INSTANCE_NAMESPACE` at boot (validated, failing fast on a bad
    value), registers the service, and advertises a non-empty namespace on
    `/api/config`.
  - Plugin-author contract: a plugin that keeps state on infrastructure SHARED
    across instances (redis key space, shared cache prefix, consumer group, topic)
    MUST fold `instanceRuntime.namespace` into that key/name. Namespace rather than
    suppress: user-visible behaviour keeps running in a secondary instance, only
    the shared keys change. See the new "Parallel instances and namespacing"
    developer-guide page.
  - `@checkstack/queue-bullmq-backend` is the reference implementation: it folds
    the namespace into the effective redis key prefix (`checkstack:` becomes
    `checkstack:preview:` under the `preview` namespace), isolating queues, jobs,
    schedulers and consumer groups. The default instance's prefix is byte-for-byte
    unchanged.
  - The admin frontend shows a slim "preview instance" banner when the runtime
    config carries a non-empty `instanceNamespace`.

- 259b93c: Surface scheduled (upcoming) maintenances on the dashboard.

  The dashboard now shows a "Planned maintenances" section listing the soonest
  scheduled maintenance windows (not yet started), each deep-linking to its
  detail page. Previously scheduled windows were invisible on the dashboard until
  they went live - operators had no at-a-glance view of upcoming planned work.

  Only `scheduled` windows are listed. In-progress windows continue to surface as
  per-system signals via the existing signals filler; showing them here too would
  duplicate. The section renders nothing when there are no upcoming windows, so
  the dashboard stays calm.

  Dashboard sections are now registered as individual `DashboardSlot` extensions
  with a `priority` metadata field, rendered sorted ascending. This replaces the
  single monolithic `dashboard-main` extension and lets plugins position their
  dashboard contributions relative to the platform-owned sections without a fixed
  slot per position. Priority layout:

  - 0: Welcome banner + getting-started checklist + queue-lag alert
  - 5: Active announcements
  - 10: System health overview
  - 20: Planned maintenances (new)
  - 30: Recent activity feed

  `SectionHeader` now accepts an optional `actions` prop for right-aligned
  controls, and both "System health" and "Planned maintenances" use it for
  consistent header styling.

- 0d912a3: Make the frontend fully RLAC-aware so team-scoped users see and can use exactly
  what the backend already authorises - no more, no less. Previously every nav
  entry, route, management page, create button, per-row action, and resource
  picker gated purely on a user's GLOBAL access rule, so a user whose team manages
  a system saw none of the surfaces the backend would happily let them use, and
  (where a page did render) could select systems they don't manage and only fail
  after submit.

  Platform primitives (on `AccessApi`, from `@checkstack/frontend-api`, implemented
  in `@checkstack/auth-frontend`). Each ORs the global RBAC rule with team-derived
  (ReBAC) grants, so a global-rule holder always sees everything:

  - `useCanCreate({ accessRule, objectType, parentType? })` - may the user create
    this type (global rule, a team `creator` grant, or managing a parent resource).
  - `useCanAccessType({ accessRule, objectType, parentType? })` - may the user
    reach a management SURFACE for this type at all (create capability OR managing
    any existing object of the type / its parent). Powers route guards, sidebar
    entries, and a management page's top-level `allowed`.
  - `useResourceAccess({ accessRule, objectType, resourceIds })` - a `canAccess(id)`
    predicate for per-row controls and for filtering resource pickers.

  Backed by three authenticated `auth` RPC procedures - `canCreate`,
  `myManageableTypes`, and `listMyAccessibleResources` - the frontend-facing
  mirrors of the existing S2S authorization endpoints, resolved against the
  caller's own team grants.

  Route/nav gating is now capability-aware: a route may declare
  `manageCapability: { objectType, parentType? }`; the route guard and sidebar then
  show/allow it for team-scoped users via `myManageableTypes`. Applied to the
  catalog, incident, maintenance, SLO, healthcheck, automation, and status-page
  management routes. The route guard resolves this through a single
  `useRouteAccess` hook with a constant hook count, since the guard is reconciled
  in place as the URL changes (a conditional hook there would trip the rules of
  hooks).

  Resource types are now typed, plugin-qualified constants. A new
  `resourceType(pluginMetadata, localType)` factory in `@checkstack/common` mints a
  nominal `ResourceType`, and each `*-common` package exports its constants (e.g.
  `catalogResourceTypes.system`, `incidentResourceTypes.incident`). The capability
  APIs accept `ResourceType`, so a mistyped `"catalog.system"` string now fails
  typecheck instead of silently breaking a gate.

  Resource pickers now offer only what the backend will accept:

  - Incident and maintenance "Affected Systems" pickers show only systems the user
    manages (or all with the global rule), matching the backend's requirement of
    MANAGE on every referenced system.
  - SLO creation is now system-scoped end to end: `createObjective` gains a
    `catalog.system` parent gate (managing the target system authorises creating an
    SLO for it, like incident/maintenance), and the SLO editor's system picker is
    filtered to manageable systems.
  - Catalog group and environment membership (add-to-group / add-to-environment,
    per-row and bulk) is gated on managing the system being (re)assigned.
  - The health-check assignment surface (Assignment IDE + the system-detail
    "Health Checks" action) requires MANAGE on the target system.

  Catalog membership chips only render a removable "x" for systems the user
  manages (removing a group/environment membership requires managing the system),
  and the Dependency Map only lets a user originate an edge from a system they
  manage (the source is access-checked; the target is not).

  Owning-team correctness: a parent-gated creator (team member, no global rule)
  who left the owning team unset previously created an object with no team grant -
  which they then could not edit. The `authorizeCreate` parent-gate path now
  resolves an owning team instead of silently orphaning the object (auto-assigns
  when the caller belongs to exactly one team, requires an explicit choice when
  several), and the `TeamOwnershipPicker` marks the field required and
  auto-selects the sole eligible team.

  Dependency writes are fixed to authorize on the SOURCE system. `createDependency`
  / `updateDependency` / `deleteDependency` previously used `instanceAccess:
{ idParam: "systemId" }`, which made the middleware look for a `dependency` grant
  keyed by the system id - a grant that never exists - so every team-scoped source
  manager was denied ("Access denied to resource dependency:<systemId>"). They now
  `parentScope` on `catalog.system` manage, so managing the source system
  authorises editing its dependencies (the target is not access-checked), matching
  health-check assignment.

  The backend authorization changes are limited to: the new read-only capability
  procedures (`canCreate` / `myManageableTypes` / `listMyAccessibleResources`), the
  SLO create parent gate, the `authorizeCreate` owning-team resolution, and the
  dependency source-scope fix. Everything else only aligns the UI with
  authorization the backend already enforced.

### Patch Changes

- Updated dependencies [e430fbe]
- Updated dependencies [0d912a3]
  - @checkstack/common@0.19.0
  - @checkstack/signal-common@0.2.14

## 0.12.1

### Patch Changes

- Updated dependencies [defb97b]
  - @checkstack/common@0.18.0
  - @checkstack/signal-common@0.2.13

## 0.12.0

### Minor Changes

- 2e20792: Speed up app loading: inline boot config, load plugins non-blocking, stream the shell

  The SPA used to hold a full-page spinner through a serial boot waterfall before
  first paint: it fetched `/api/config` (twice) and `/api/plugins`, then awaited
  every plugin's registration before rendering anything.

  - **Inlined bootstrap (backend).** The backend now injects a small
    non-user-specific blob (`config` + `enabledPlugins`) into the served HTML, and
    the frontend reads it synchronously via `readBootstrap()`. This removes the
    boot-time `/api/config` and `/api/plugins` round-trips entirely. The per-user
    session is not inlined (it stays a better-auth fetch); the HTML is served
    `no-cache`. The Vite dev server has no blob, so it falls back to the original
    fetches.
  - **Non-blocking plugin load (frontend).** Local (bundled) plugins register
    synchronously and the shell renders immediately; remote (installed) plugins
    load in the background and register reactively, so first paint no longer waits
    on the plugin network phase.
  - **Skeleton-streamed first paint (frontend).** Route pages and the
    pre-providers window now show content/shell skeletons instead of full-page
    spinners, so the chrome stays put and only content streams in.

  `RuntimeConfigProvider` seeds from the inlined config and skips the reachability
  probe for a same-origin `baseUrl`; a misconfigured cross-origin `BASE_URL` still
  surfaces the same loud error.

### Patch Changes

- Updated dependencies [2e20792]
  - @checkstack/signal-common@0.2.12
  - @checkstack/common@0.17.0

## 0.11.1

### Patch Changes

- 8cad340: Give failed plugin pages and shell render errors a real, actionable fallback.

  A plugin page that throws or fails to code-split previously fell back to a bare
  line of text ("This page failed to load. Try reloading."), and
  `PluginErrorBoundary`'s default fallback was an invisible `null`, so a broken
  slot extension simply vanished.

  - The route-level error fallback in `@checkstack/frontend` is now a real
    `error`-variant card (icon + message + a "Reload page" button) that mirrors
    the look of `@checkstack/ui`'s `QueryErrorState`. It reloads the page rather
    than retrying a single query, since a failed module/render can't be retried in
    place.
  - Added a top-level `ShellErrorBoundary` around the app so a render error
    OUTSIDE a plugin contribution (in the chrome, a slot, or a provider) degrades
    to the same friendly, reloadable fallback instead of white-screening.
  - `LazyContribution`'s `PluginErrorBoundary` now renders a small, visible
    "this section failed to load" notice with a reload action as its default,
    instead of invisible `null`, so contributions without an explicit
    `errorFallback` degrade visibly. The default stays framework-agnostic so
    `frontend-api` keeps no dependency on `@checkstack/ui`.

- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
  - @checkstack/common@0.17.0
  - @checkstack/signal-common@0.2.11

## 0.11.0

### Minor Changes

- b1a5f3c: Status pages: first-class custom domains with a locked-down public surface.

  A published status page can now be served on its own host (e.g. `status.acme.com`),
  isolated from the admin UI at three layers:

  - **Data.** A new platform extension point (`publicHostResolverExtensionPoint` in
    `@checkstack/backend-api`) lets the owning plugin map an incoming `Host` to a
    published page. On a matched custom domain, a core host-routing middleware
    serves ONLY the single public read (`getPublishedStatusPage`), `/api/config`,
    the public bundle's assets, and the on-demand-TLS hook. Every other `/api/*`,
    all of `/rest/*`, the admin docs, and the platform endpoints
    (`/.checkstack/*`, `/.well-known/jwks.json`) return 404. `/api/config` returns
    the custom domain itself as `baseUrl`, so the bundle's RPC client can only
    call back into the same locked-down origin - never the admin origin.
  - **Code.** The custom-domain host loads a separate minimal public bundle that
    ships none of the admin app (no sidebar, auth, signals, command palette, or
    plugin loader). The frontend entry checks `/api/config` first and dynamically
    imports only the public bundle on a public host, so the admin chunk is never
    fetched there.
  - **Ownership.** Domains are added in the builder, verified via a DNS TXT record
    (`_checkstack-verify.<domain>`), and route only once verified AND published.
    An `/.well-known/checkstack/authorize-domain` hook lets an on-demand-TLS edge
    (Caddy, Cloudflare for SaaS, cert-manager automation) mint certificates only
    for verified domains. TLS is terminated at the edge, matching how the platform
    already serves its primary domain.

  Builder gains a Custom domain panel (set / verify / remove + DNS instructions).

  Widget renderers are now pluggable too. A plugin that contributes a backend
  widget type can ship its frontend renderer with `defineStatusWidgetRenderer`
  (in `@checkstack/status-page-common`) via its `extensions[]`; the status-page
  frontend resolves each block's renderer by id, merging built-ins (which win on a
  clash) with plugin-contributed ones. Previously only the built-in renderers
  existed, so a third-party widget type had no way to draw on a page.

  Third-party renderers work on custom domains too. A backend widget type can
  declare `rendererRemote` (its frontend npm package); the published-page response
  then lists exactly the renderer remotes that page needs, and the minimal
  custom-domain bundle loads only those on demand via Module Federation. The set
  is derived from the page's widget types (operator-controlled, never visitor
  input) and the loaded code is the operator's own trusted plugin, so it does not
  widen the data surface (the only reachable data endpoint on a public host is
  still the single public read).

  Hardening (from review): WebSocket upgrades are gated on custom-domain hosts
  (they bypass the HTTP middleware), so no socket endpoint is reachable there;
  custom domains route ONLY `public`-visibility published pages (an
  `authenticated` page never routes nor leaks its slug); `setCustomDomain` rejects
  the platform's own host, IP literals, and internal suffixes; and the host-lookup
  cache is size-bounded against unique-host floods. The host-routing decision is
  unit-tested.

  NOT breaking. New `status-page-common` contract procedures (`setCustomDomain`,
  `verifyCustomDomain`, `removeCustomDomain`) and `customDomain*` columns on the
  `status_pages` table (additive migration).

  (`@checkstack/ai-backend` is a patch only: its generated docs index now includes the custom-domain documentation.)

## 0.10.0

### Minor Changes

- 9ab73c5: Status pages: render the public page without the admin chrome, fix slug auto-fill, and polish the widgets.

  - **Standalone routes.** A plugin route may now set `standalone: true` to render
    WITHOUT the app chrome (no sidebar, header, ambient background, or command
    palette). The router renders standalone routes as siblings of a new shell
    LAYOUT route (`<Outlet/>`), so they show none of the authenticated UI while
    still living inside the API/session providers. The public status page
    (`/status/:slug`) uses it, so a published page no longer embeds the whole
    Checkstack admin UI.
  - **Slug auto-fill fix.** In the "new status page" dialog the slug now follows
    the title as you type, until you edit the slug yourself (previously it stopped
    after the first character).
  - **Widget polish.** The public renderers and page were redesigned to look like a
    real status page: a brand-accent top bar, a centered header, card sections with
    proper spacing, an icon-led status banner, clearer status pills, nicer uptime
    bars, an incident timeline, and severity-coloured incident badges.
  - **Uptime "no data" fix.** A system with no run history in the window showed a
    misleading "0.00%"; the uptime widget now shows "No uptime data for this period
    yet" (a healthy system with no history is not 0% uptime), with accurate
    start/end date labels under the bars.

### Patch Changes

- Updated dependencies [d2077bd]
  - @checkstack/common@0.16.0
  - @checkstack/signal-common@0.2.10

## 0.9.0

### Minor Changes

- 56e7c75: Hide navigation, actions and links that the current user cannot use, so anonymous
  and read-only users no longer see entries that lead to "Access Denied" or to
  actions the server would reject.

  - **Sidebar**: a nav entry can now declare a dynamic `nav.isVisible({ accessRules, isAuthenticated })` predicate (in addition to the static `accessRule`). A group whose every entry is filtered out is no longer rendered. The filtering/grouping logic is extracted to a pure, unit-tested helper.
  - **Infrastructure**: its sidebar entry is shown only when the user can READ at least one contributed tab (queue, cache, …), instead of always (it previously had no static rule because tabs are contributed at runtime).
  - **Notification Settings**: hidden from anonymous users - notifications are per-user, so an anonymous visitor can't have any.
  - **Anomaly Mute / Suppress**: the "Mute" / "Mute all" controls (a per-user preference) are hidden from anonymous visitors; the "Suppress" control is gated on `anomalyAccess.feed.manage`. Both were previously always visible.
  - **Dashboard**: the "Open Catalog" actions (which open the manage-only Catalog config page) are hidden from users without `catalogAccess.system.manage`, and the "View catalog" link is gated on `catalogAccess.system.read`.
  - **Dashboard status signals**: the per-system status rows contributed by plugins (`SystemSignalsSlot`) now render as a LINK only when the user can open the target, and as plain text otherwise. `SystemSignal` gains an optional `accessRule`; the healthcheck, anomaly, and dependency fillers set it for their gated targets (check-history / assignments / dependency-map). Signals pointing at ungated pages (incident / maintenance / SLO detail) stay links.
  - **Plugin Manager**: the "Install plugin" button (which opens the install-gated page) is hidden from users with only `plugin` view access.
  - **Satellites**: the page is entirely manage-gated, but its route/sidebar entry was gated on `read`, so read-only users saw the nav item and hit "Access Denied" on click. The route and nav entry now require `satellite.manage`.

  The `@checkstack/ai-backend` bump is only the regenerated bundled docs index
  (the frontend routing guide gained the `nav.isVisible` section); no code change.

  **BREAKING (`@checkstack/frontend-api`):** the `AccessApi` interface gains a
  required `useIsAuthenticated()` method. Custom `AccessApi` implementations must
  add it (it returns `{ loading, isAuthenticated }`). The built-in auth
  implementation and the no-auth fallback already do. `NavEntry` also gains an
  optional `isVisible` predicate (purely additive).

### Patch Changes

- 56e7c75: Fix frontend access checks to use FULLY-QUALIFIED access-rule ids, and resolve
  the anonymous role on the frontend.

  Granted access-rule ids are stored fully-qualified as `{pluginId}.{ruleId}` (e.g.
  `incident.incident.read`) so two plugins defining the same short rule id never
  collide. The frontend, however, was checking the UNqualified id (`incident.read`)
  via `isAccessRuleSatisfied`, so every check failed for any user without the `*`
  (admin) grant - masked in development because dev-auth grants `*`. This silently
  broke ALL non-admin frontend gating (route guards, sidebar entries, and
  `useAccess`-based button/link gating).

  - **`@checkstack/common`**: `AccessRule` now carries a REQUIRED owning `pluginId`;
    `access()` / `accessPair()` require and stamp it; `isAccessRuleSatisfied`
    qualifies the rule (`{pluginId}.{id}`, plus the manage->read escalation) and
    matches ONLY the qualified form. There is intentionally NO unqualified fallback
    - matching a bare id would let one plugin's grant satisfy another plugin's
      identically-named rule (a cross-plugin privilege-escalation flaw). Every plugin
      that defines access rules now passes its own `pluginId`.
  - **`@checkstack/backend`**: `pluginManager.getAllAccessRules()` no longer strips
    the `pluginId` field (the rule `id` is already fully-qualified for the DB sync).
  - **Route guard** (`@checkstack/frontend` / `@checkstack/frontend-api`) now
    checks the FULL rule object (so it qualifies and escalates), not a bare id.
  - **Anonymous role on the frontend**: the `accessRules` procedure is now
    `public`, returning the configurable anonymous role's grants to unauthenticated
    callers; `useAccessRules` fetches them for guests instead of returning an empty
    set. So anonymous UI now reflects exactly what the anonymous role is allowed -
    which an admin can change (`isPublic` is only the seeded default).
  - Incident / maintenance / SLO detail routes are now read-gated (their read rule
    is an `isPublic` default, so the anonymous role holds it unless an admin
    revokes it); their dashboard status signals carry that rule and render as a
    link only when the viewer may open it.

  **BREAKING (`@checkstack/common`):** `AccessRule.pluginId` is now REQUIRED, and
  `access()` / `accessPair()` require a `pluginId` option. `isAccessRuleSatisfied`
  matches ONLY the fully-qualified `{pluginId}.{ruleId}` form - the previous
  unqualified fallback is removed, because it was a cross-plugin
  privilege-escalation flaw. Any code constructing an `AccessRule` or calling
  `access()`/`accessPair()` must supply the owning `pluginId`.

  Verified live against an anonymous caller: read pages resolve (qualified match),
  manage actions are denied, manage->read escalation and `*` still work.

- Updated dependencies [56e7c75]
  - @checkstack/common@0.15.0
  - @checkstack/signal-common@0.2.9

## 0.8.0

### Minor Changes

- fb705df: Upgrade React 18 to React 19 across the platform.

  **BREAKING (runtime frontend plugins):** React is shared as a Module Federation
  singleton, so the host now provides **React 19** to every runtime plugin.
  Frontend plugins built against React 18 must be rebuilt against React 19
  (`react` / `react-dom` `^19`). The scaffold templates and the host/plugin MF
  `requiredVersion` are updated to `^19`. `react` (and now `react-dom`) are pinned
  to a single version across the workspace via syncpack so the singleton can never
  skew (react and react-dom must match exactly).

  The React 19 removed-API surface was audited - the codebase used only no-arg
  `useRef()` (now `useRef<T | undefined>(undefined)`); no `ReactDOM.render`,
  legacy context, string refs, or function-component `defaultProps`. This also
  clears the `IMPORT_IS_UNDEFINED` build warnings for `React.use` /
  `React.useOptimistic` (react-router 7 feature-detection), which React 19 exports.

  The downstream `*-frontend` packages (and `@checkstack/infrastructure-common`)
  receive only the mechanical `react` dependency bump (`patch`); the framework
  packages carrying the shared-singleton change are bumped `minor`.

### Patch Changes

- @checkstack/common@0.14.1
- @checkstack/signal-common@0.2.8

## 0.7.2

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1
  - @checkstack/signal-common@0.2.8

## 0.7.1

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0
  - @checkstack/signal-common@0.2.7

## 0.7.0

### Minor Changes

- 9dcc848: Cut initial-load JS: lazy plugin contributions, a hardened lazy-by-default contribution contract, on-demand Monaco, and a lighter icon/chart load.

  - Lazy plugin route pages: each plugin's route `element` references a `React.lazy`-wrapped page rendered inside a shared `<Suspense>` boundary. Plugins still register synchronously, so nav, slots, commands, API factories, and `foreignSignals` are available on first paint. This moves ~37 route-page chunks (~600 KB) out of the entry; the entry chunk drops from ~2.4 MB to ~190 KB. Auth flow pages stay eager. The `@checkstack/scripts` scaffold template generates lazy route pages too.
  - Hardened contribution contract (BREAKING, frontend plugin contract): plugins declare contributions lazily and let the framework own code-splitting, Suspense, and per-plugin error isolation. Routes use `load: () => import("./Page").then((m) => ({ default: m.Page }))` instead of `element: <Page />` (`element` is still accepted for the rare page that must paint without a chunk fetch; provide exactly one). Slot extensions accept either an eager `component` or a lazy `load`; new `getLazyContribution` + `ExtensionComponent` exports from `@checkstack/frontend-api` render either kind. This also fixes runtime-installed plugins: `ExtensionSlot` subscribes to the plugin registry, and the API registry rebuilds when the plugin set changes (`getPlugins()` returns an immutable snapshot via `useSyncExternalStore`). A per-plugin error boundary contains a bad contribution.
  - On-demand Monaco: the `@checkstack/ui` barrel no longer pulls the `@codingame/*` / `monaco-languageclient` stack into the initial load. `CodeEditor` lazy-loads its Monaco-backed editor behind `React.lazy` + Suspense, `validateTypeScriptSources` imports the editor API via in-body `await import(...)`, and the "vscode services ready" signal moved to a Monaco-free module. The ~10 MB editor body loads only when a `CodeEditor` mounts. A `react-vendor` `manualChunks` split was added for stable vendor caching.
  - lucide-react 1.x + lighter icons/charts (BREAKING for icon consumers): lucide-react unified from three drifting ranges to `^1.17.0`. lucide v1 removed brand icons, so the GitHub/GitLab marks are vendored in `@checkstack/ui` (`GithubIcon`, `GitlabIcon`, `brandIcons`); a new `IconName` type (`LucideIconName | BrandIconName`) in `@checkstack/common` is canonical, accepted by `AuthStrategy.icon` and the card components, so data-driven brand names keep working. `DynamicIcon` no longer eagerly imports lucide's ~1600-icon map (~1 MB) - it lives in a `React.lazy` `iconRegistry` chunk fetched on first data-driven render, while statically named-imported icons tree-shake normally. The recharts-backed health-check charts (~300 KB) and the `HealthCheckSystemOverview` drawer leave the initial load.

  BREAKING CHANGES:

  - Frontend plugin contract: routes/slot contributions are lazy-by-default (`load` instead of `element`/eager elements) as described above.
  - Any external consumer importing a brand icon from `lucide-react` (e.g. `import { Github } from "lucide-react"`) must switch to the vendored `@checkstack/ui` brand icons or a custom SVG.

  This is a beta minor.

- 9dcc848: Move primary navigation into a left sidebar, and serve the user guide in-app.

  Feature navigation (a ~20-item user-menu dropdown) now lives in a persistent left sidebar (a slide-over drawer on mobile), grouped by section with the active route highlighted; the user menu keeps only account actions. A route opts into the sidebar with new `nav` metadata (`{ group, icon, label?, order?, accessRule? }`) on its registration, co-located with path + access + title. The sidebar filters entries with the same access check as page guards. `@checkstack/common` gains `isAccessRuleSatisfied` and a centralized set of in-app doc slugs (`APP_DOC_SLUGS` + `docsPath`, with a test asserting each resolves to a real docs page); `@checkstack/auth-frontend` exports `useAccessRules`.

  The backend now serves the Astro Starlight docs build same-origin at `/checkstack/*` (the same artifact deployed to GitHub Pages), so the user guide is available inside the app including for self-hosted / air-gapped installs (served verbatim, no rebuild, no link rewriting; from `CHECKSTACK_DOCS_DIST`, before the SPA catch-all, degrading gracefully when absent; the Docker image builds and ships `docs/dist`; Vite proxies `/checkstack` in dev). The "Docs" link is a shell-owned external sidebar entry under the Documentation group (book icon), opening `/checkstack/user-guide/` in a new tab; the group renders even when no plugin route contributes to it.

  BREAKING (plugin authors): `UserMenuItemsSlot` is no longer the way to add navigation - registering a top user-menu item no longer surfaces it anywhere. Add `nav` to the page's route instead. `UserMenuItemsBottomSlot` (account items) is unchanged. All bundled plugins have been migrated.

  This is a beta minor.

- 9dcc848: Align workspace dependency versions and migrate React Router to v7.

  BREAKING CHANGES (React Router v7): All frontend packages now depend on `react-router-dom@^7.16.0`. Previously the workspace declared four divergent ranges (`^6.20.0`, `^6.22.0`, `^7.1.1`, `^7.14.2`), which resolved both `react-router@6` and `react-router@7` into a single bundle. Everything is now unified on v7. The public imports the app uses (`BrowserRouter`, `Routes`, `Route`, `Link`, `NavLink`, `MemoryRouter`, `useNavigate`, `useParams`, `useSearchParams`, `useLocation`) are unchanged between v6 and v7, so no source rewrites were required - but any out-of-tree plugin still on react-router v6 should upgrade to v7 (see the React Router v6 -> v7 upgrade guide) to share the host's single router instance via the import map.

  Other unified ranges (no API change): `react` -> `^18.3.1`, the `@orpc/*` family (`contract`, `server`, `client`, `tanstack-query`, `openapi`, `zod`) -> `^1.14.4`, and `better-auth` -> `^1.6.13`.

  Removed the pre-rename `@orpc/react-query` leftover from `@checkstack/frontend-api`; its `createRouterUtils` / `RouterUtils` / `ProcedureUtils` now come from `@orpc/tanstack-query` (the package already in use).

  Stale in-range runtime deps pulled up to current published versions: `hono` `^4.12.23`, `@tanstack/react-query` (+devtools) `^5.100.14`, `date-fns` `^4.4.0`, `jose` `^6.2.3`, `tar` `^7.5.16`, `semver` `^7.8.1`, `@xyflow/react` `^12.11.0`.

### Patch Changes

- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
  - @checkstack/common@0.13.0
  - @checkstack/signal-common@0.2.6

## 0.6.0

### Minor Changes

- e2d6f25: feat(automation): connection picker for integration actions + restore Integrations menu

  Connection-backed automation actions (Jira, Teams, Webex) now render a
  working connection picker plus cascading provider dropdowns in the
  visual editor, and the Integrations entry is back in the user menu.

  **Contract.** `ActionDefinition` gained an optional
  `connectionProviderId` (and it is surfaced on `ActionInfoSchema` and
  mapped in the `listActions` router). It carries the integration
  provider's fully-qualified id, derived from the provider plugin's own
  `pluginMetadata.pluginId` (never a hardcoded string), so the editor
  knows which provider backs an action's dropdowns and it matches the
  `qualifiedId` the integration provider registry assigns.

  **Providers.** Jira, Teams and Webex each export
  `*_PROVIDER_LOCAL_ID` / `*_PROVIDER_QUALIFIED_ID`, register their
  provider with the local id, and add a `CONNECTION_OPTIONS`
  (`"connectionOptions"`) resolver name. Their `post_message` /
  issue actions set `connectionProviderId` and expose `connectionId`
  as an `x-options-resolver` dropdown instead of a hidden field.

  **Frontend bridge.** A new `useConnectionOptionResolvers` hook
  (`@checkstack/automation-frontend`, which now depends on
  `@checkstack/integration-common`) turns an action's
  `x-options-resolver` schema fields into live data: the
  `connectionOptions` resolver lists the provider's connections via
  `listConnections`, and every other resolver name is forwarded to
  `getConnectionOptions` for the selected `connectionId`, passing the
  live form values as `context` for dependent fields. `ProviderActionBody`
  now passes this map to `DynamicForm` (it was previously missing
  entirely, so connection-backed actions had no working dropdowns).

  **frontend-api.** `usePluginClient` procedures now also expose a typed
  imperative `.call(input)` alongside `.useQuery` / `.useMutation`, for
  async callbacks that cannot host a hook (such as a `DynamicForm`
  options resolver). Additive, non-breaking.

  **Integrations menu.** Re-added `IntegrationMenuItem` and a new
  `IntegrationsLandingPage`, wired into `integration-frontend` as a list
  route and a `UserMenuItemsSlot` entry under the "Configuration" group.

  **Action card polish.** The action editor's secondary metadata (id,
  description, failure behaviour) is now grouped into one quiet settings
  panel with consistent small uppercase "eyebrow" labels, so the action's
  own configuration stays the focal point. The raw failure checkbox was
  replaced with the standard `Checkbox` control, and the provider action
  picker / configuration sections gained consistent section headers and a
  divider. The per-step "type" dropdown was removed: an action's kind is
  fixed at creation, so changing it now means adding a new step and
  deleting the old one (avoids the surprising full-config reset that
  switching kinds used to trigger).

  **Add-step picker.** Adding a step now opens a Home-Assistant-style
  dialog where the operator decides the step type up front: an "Actions"
  tab lists the registered provider actions grouped by category
  (searchable; picking one presets the step's `action`), and a "Blocks"
  tab lists the structural building blocks (choose / parallel / repeat /
  etc.). Because the concrete action is chosen here, the in-card action
  switcher was removed - a step's action is fixed once created. Composite
  blocks now start with an empty child list (filled via the nested
  add-step picker) instead of seeding an unconfigurable empty action.

### Patch Changes

- Updated dependencies [6d52276]
  - @checkstack/common@0.12.0
  - @checkstack/signal-common@0.2.5

## 0.5.2

### Patch Changes

- f23f3c9: Establish the canonical optimistic-UI pattern for oRPC mutations
  (`onMutate` snapshot / patch, `onError` rollback, `onSettled`
  invalidate) and apply it to the two highest-frequency toggles where
  perceived latency was most visible:

  - `markAsRead` on the Notifications page — clicking the check on a
    notification card now flips the read state immediately instead of
    waiting for the round-trip.
  - `pauseConfiguration` / `resumeConfiguration` on the Health Check
    Config page — pause/resume now flip the row's badge instantly,
    rolling back on server error.

  The wrapper type for `useMutation` on each plugin client gained an
  optional `TContext` generic so optimistic sites can return a snapshot
  from `onMutate` and consume it in `onError` without `unknown` casts.
  The runtime behaviour and the auto-invalidation on success are
  unchanged; the change is additive on the type surface only.

  Full pattern and "when NOT to use it" guidance live in
  `docs/frontend/optimistic-updates.md`.

- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
  - @checkstack/common@0.11.0
  - @checkstack/signal-common@0.2.4

## 0.5.1

### Patch Changes

- Updated dependencies [9016526]
  - @checkstack/common@0.10.0
  - @checkstack/signal-common@0.2.3

## 0.5.0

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

- 950d6ec: Fix mobile UserMenu items rendering at zero height, group menu items by
  section, and unstack cramped card headers on small viewports.

  - **UserMenu mobile bug**: On mobile, the user-menu Sheet rendered every
    menu item as a grid row, which combined with `flex-shrink: 1` on each
    item collapsed the buttons whose internal layout uses `display: flex`
    (the items registered with `useNavigate` rather than `<Link>`) to zero
    content height. Switched the mobile container to a flex column with
    `[&>*]:shrink-0` and added `min-h-0` so the sheet scrolls correctly
    when the list overflows.

  - **UserMenu grouping**: Slot extensions now accept an optional `group`
    field. The user menu buckets `UserMenuItemsSlot` extensions by `group`
    and renders each group under a labeled header (`Workspace`,
    `Reliability`, `Configuration`, `Documentation`, `Account`). Existing
    core plugins are tagged with the appropriate group; third-party plugins
    can pick any of these or supply their own label. Untagged extensions
    render last with no header. `UserMenuItemsBottomSlot` is unaffected.

  - **Card header responsiveness**: `CardHeaderRow` (the primitive shared by
    Incident, Maintenance, Auth, Catalog, GitOps and other config cards) now
    stacks vertically on narrow viewports and only switches to a single row
    at the `sm` breakpoint, so titles and adjacent filter controls (e.g.
    status `Select`, "Show resolved" checkbox) no longer cram together on
    mobile. Refactored the Incident and Maintenance config pages to use the
    primitive instead of a hand-rolled `flex items-center justify-between`
    row, and made their `Select` triggers full-width on mobile.

### Patch Changes

- Updated dependencies [42abfff]
  - @checkstack/common@0.9.0
  - @checkstack/signal-common@0.2.2

## 0.4.2

### Patch Changes

- Updated dependencies [50e5f5f]
  - @checkstack/common@0.8.0
  - @checkstack/signal-common@0.2.1

## 0.4.1

### Patch Changes

- 32d52c6: Add missing workspace/runtime deps that were only resolving locally via stale `node_modules` symlinks: `@checkstack/signal-common` in `anomaly-backend` and `@orpc/contract` in `frontend-api`. Both were imported as `import type` and went unflagged by the `no-extraneous-runtime-deps` rule, but failed `tsc` on clean CI installs.

## 0.4.0

### Minor Changes

- 208ad71: Centralize realtime cache invalidation: signals now carry their owning `pluginId` end-to-end, and a single `SignalAutoInvalidator` mounted near the React Query client invalidates `[[pluginId]]` for every incoming signal automatically.

  **Breaking change to `createSignal`** (`@checkstack/signal-common`): the factory now takes a single object argument with `pluginMetadata`, `event`, and `payloadSchema`. The signal id is constructed as `${pluginMetadata.pluginId}.${event}` and the resulting `Signal` carries a `pluginId` field. The `SignalMessage` wire envelope and `ServerToClientMessage` `signal` variant gained a `pluginId` field so the frontend can route invalidations without parsing the id.

  ```ts
  // Before
  export const ANOMALY_STATE_CHANGED = createSignal(
    "anomaly.state_changed",
    z.object({ ... }),
  );

  // After
  export const ANOMALY_STATE_CHANGED = createSignal({
    pluginMetadata,
    event: "state_changed",
    payloadSchema: z.object({ ... }),
  });
  ```

  **New plugin field**: `FrontendPlugin.foreignSignals?: Signal<unknown>[]` lets a plugin opt its `[[pluginId]]` cache into invalidation when another plugin's signal fires (e.g. `dependency-frontend` declares `[SYSTEM_STATUS_CHANGED]` because dependency payloads embed system status). Same-plugin signals must NOT be listed — they are always auto-invalidated.

  **Removed boilerplate**: per-component `useSignal(X, () => refetch())` and `useSignal(X, () => queryClient.invalidateQueries(...))` calls have been removed across `incident-frontend`, `maintenance-frontend`, `healthcheck-frontend`, `slo-frontend`, `dependency-frontend`, `satellite-frontend`, `announcement-frontend`, `notification-frontend`, and `dashboard-frontend`. The `NotificationBell` unread count is now derived directly from the `getUnreadCount` query (auto-invalidated) instead of a local state mirror.

  **User-visible bug fix**: the system detail page anomaly widget (`SystemAnomalyWidget`) now updates in real-time when anomalies change, with no per-widget signal subscription required. The dashboard status page also stays fresh on `ANOMALY_STATE_CHANGED`, `ANOMALY_BASELINE_UPDATED`, and `ANOMALY_TREND_DETECTED`.

  UI-state consumers that legitimately need a `useSignal` (the dashboard activity terminal, the queue lag alert, and the rolling-preset date refresh in `useHealthCheckData`) keep their handlers; the auto-invalidator runs alongside them.

### Patch Changes

- Updated dependencies [208ad71]
  - @checkstack/signal-common@0.2.0

## 0.3.11

### Patch Changes

- Updated dependencies [8d1ef12]
  - @checkstack/common@0.7.0

## 0.3.10

### Patch Changes

- c4e7560: Fix data integrity, cache invalidation, and mobile UI issues

  - **Centralized mutation cache invalidation**: Every mutation now automatically invalidates its plugin's query cache on success via the shared `createProcedureHook` in `orpc-query.tsx`. This ensures all views stay in sync without requiring individual components to remember manual `invalidateQueries` calls.
  - **Fixed oRPC query key matching**: Query keys use nested arrays (`[["pluginId"]]`) to correctly match oRPC's `[pathArray, options]` key structure. Fixed the broken flat-string pattern in `SystemBadgeDataProvider`.
  - **Fixed hourly aggregation duplication**: Added `NULLS NOT DISTINCT` to the `health_check_aggregates` unique constraint so local runs (`source_id = NULL`) correctly conflict-match instead of creating duplicate hourly buckets. Includes a migration to clean up existing duplicates.
  - **Fixed modal scrolling on mobile**: Added `max-height` + `overflow-y-auto` to `ConfirmationModal`, and refactored `Dialog` from translate-centering to flex-centering with `dvh` units for reliable mobile scroll containment.

## 0.3.9

### Patch Changes

- d1a2796: Enforce stricter code quality standards and eliminate AI slop anti-patterns.

  **New utility**

  - `extractErrorMessage(error, fallback?)` in `@checkstack/common` for consistent error extraction

  **ESLint rules**

  - `react-hooks/rules-of-hooks` and `exhaustive-deps` for hook correctness
  - `no-console` in frontend packages — forces `toast` over silent `console.error`
  - `no-restricted-syntax` banning `instanceof Error` — forces `extractErrorMessage`
  - Custom `no-eslint-disable-any` rule preventing `@typescript-eslint/no-explicit-any` circumvention

  **Refactoring**

  - Replace 141 `instanceof Error` boilerplate patterns across the codebase
  - Replace swallowed `console.error` with user-visible `toast.error()` feedback
  - Remove 15 redundant `as` type casts in IntegrationsPage and ProviderConnectionsPage
  - Consolidate 3 identical callback handlers into `handleDialogClose`
  - Fix conditional React hook call in `FormField.tsx`
  - Fix unstable useMemo deps in `Dashboard.tsx`
  - Replace `useEffect`→`setState` with derived `useMemo` in `RegisterPage.tsx`
  - Rewrite `keystore.test.ts` with typed `DrizzleMockChain` (eliminating 7 `any` suppressions)
  - Delete obvious comments in `encryption.ts` and Teams `provider.ts`

- Updated dependencies [d1a2796]
  - @checkstack/common@0.6.5

## 0.3.8

### Patch Changes

- 67158e2: Standardize package metadata, unify AJV versions to 8.18.0, and enforce monorepo architecture rules via updated ESLint configuration. This ensures consistent package discovery and runtime dependency safety across the platform.
- Updated dependencies [67158e2]
  - @checkstack/common@0.6.4

## 0.3.7

### Patch Changes

- 0603d39: Fix onboarding flow not appearing on fresh Docker deployments (issue #79)

  The `.env.example` had `BASE_URL` defaulting to `http://localhost:5173`
  (the Vite dev server port). Users copying this file verbatim for a Docker
  deployment would get a frontend that silently made all API calls to the
  wrong origin, causing empty state and extreme sluggishness.

  **Changes:**

  - `.env.example`: Adds clear comments explaining the value must match the
    container's exposed port.
  - `frontend-api` (`RuntimeConfigProvider`): Removes the silent fallback when
    `/api/config` returns an unreachable baseUrl — instead propagates the error
    so it can be surfaced.
  - `frontend` (`App.tsx`): Renders an actionable error screen when the backend
    config cannot be loaded, showing the exact `BASE_URL` fix and the
    `docker compose` command to recover.
  - `docs/getting-started/docker.md`: Adds a dedicated troubleshooting section
    for this exact misconfiguration.

## 0.3.6

### Patch Changes

- Updated dependencies [0ebbe56]
  - @checkstack/common@0.6.3

## 0.3.5

### Patch Changes

- Updated dependencies [f676e11]
  - @checkstack/common@0.6.2

## 0.3.4

### Patch Changes

- 0b9fc58: Fix workspace:\* protocol resolution in published packages

  Published packages now correctly have resolved dependency versions instead of `workspace:*` references. This is achieved by using `bun publish` which properly resolves workspace protocol references.

- Updated dependencies [0b9fc58]
  - @checkstack/common@0.6.1

## 0.3.3

### Patch Changes

- Updated dependencies [db1f56f]
  - @checkstack/common@0.6.0

## 0.3.2

### Patch Changes

- Updated dependencies [8a87cd4]
  - @checkstack/common@0.5.0

## 0.3.1

### Patch Changes

- Updated dependencies [83557c7]
  - @checkstack/common@0.4.0

## 0.3.0

### Minor Changes

- 4eed42d: Fix "No QueryClient set" error in containerized builds

  **Problem**: The containerized application was throwing "No QueryClient set, use QueryClientProvider to set one" errors during plugin registration. This didn't happen in dev mode.

  **Root Cause**: The `@tanstack/react-query` package was being bundled separately in different workspace packages, causing multiple React Query contexts. The `QueryClientProvider` from the main app wasn't visible to plugin code due to this module duplication.

  **Changes**:

  - `@checkstack/frontend-api`: Export `useQueryClient` from the centralized React Query import, ensuring all packages use the same context
  - `@checkstack/dashboard-frontend`: Import `useQueryClient` from `@checkstack/frontend-api` instead of directly from `@tanstack/react-query`, and remove the direct dependency
  - `@checkstack/frontend`: Add `@tanstack/react-query` to Vite's `resolve.dedupe` as a safety net

## 0.2.0

### Minor Changes

- 7a23261: ## TanStack Query Integration

  Migrated all frontend components to use `usePluginClient` hook with TanStack Query integration, replacing the legacy `forPlugin()` pattern.

  ### New Features

  - **`usePluginClient` hook**: Provides type-safe access to plugin APIs with `.useQuery()` and `.useMutation()` methods
  - **Automatic request deduplication**: Multiple components requesting the same data share a single network request
  - **Built-in caching**: Configurable stale time and cache duration per query
  - **Loading/error states**: TanStack Query provides `isLoading`, `error`, `isRefetching` states automatically
  - **Background refetching**: Stale data is automatically refreshed when components mount

  ### Contract Changes

  All RPC contracts now require `operationType: "query"` or `operationType: "mutation"` metadata:

  ```typescript
  const getItems = proc()
    .meta({ operationType: "query", access: [access.read] })
    .output(z.array(itemSchema))
    .query();

  const createItem = proc()
    .meta({ operationType: "mutation", access: [access.manage] })
    .input(createItemSchema)
    .output(itemSchema)
    .mutation();
  ```

  ### Migration

  ```typescript
  // Before (forPlugin pattern)
  const api = useApi(myPluginApiRef);
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    api.getItems().then(setItems);
  }, [api]);

  // After (usePluginClient pattern)
  const client = usePluginClient(MyPluginApi);
  const { data: items, isLoading } = client.getItems.useQuery({});
  ```

  ### Bug Fixes

  - Fixed `rpc.test.ts` test setup for middleware type inference
  - Fixed `SearchDialog` to use `setQuery` instead of deprecated `search` method
  - Fixed null→undefined warnings in notification and queue frontends

### Patch Changes

- Updated dependencies [7a23261]
  - @checkstack/common@0.3.0

## 0.1.0

### Minor Changes

- 9faec1f: # Unified AccessRule Terminology Refactoring

  This release completes a comprehensive terminology refactoring from "permission" to "accessRule" across the entire codebase, establishing a consistent and modern access control vocabulary.

  ## Changes

  ### Core Infrastructure (`@checkstack/common`)

  - Introduced `AccessRule` interface as the primary access control type
  - Added `accessPair()` helper for creating read/manage access rule pairs
  - Added `access()` builder for individual access rules
  - Replaced `Permission` type with `AccessRule` throughout

  ### API Changes

  - `env.registerPermissions()` → `env.registerAccessRules()`
  - `meta.permissions` → `meta.access` in RPC contracts
  - `usePermission()` → `useAccess()` in frontend hooks
  - Route `permission:` field → `accessRule:` field

  ### UI Changes

  - "Roles & Permissions" tab → "Roles & Access Rules"
  - "You don't have permission..." → "You don't have access..."
  - All permission-related UI text updated

  ### Documentation & Templates

  - Updated 18 documentation files with AccessRule terminology
  - Updated 7 scaffolding templates with `accessPair()` pattern
  - All code examples use new AccessRule API

  ## Migration Guide

  ### Backend Plugins

  ```diff
  - import { permissionList } from "./permissions";
  - env.registerPermissions(permissionList);
  + import { accessRules } from "./access";
  + env.registerAccessRules(accessRules);
  ```

  ### RPC Contracts

  ```diff
  - .meta({ userType: "user", permissions: [permissions.read.id] })
  + .meta({ userType: "user", access: [access.read] })
  ```

  ### Frontend Hooks

  ```diff
  - const canRead = accessApi.usePermission(permissions.read.id);
  + const canRead = accessApi.useAccess(access.read);
  ```

  ### Routes

  ```diff
  - permission: permissions.entityRead.id,
  + accessRule: access.read,
  ```

### Patch Changes

- Updated dependencies [9faec1f]
- Updated dependencies [f533141]
  - @checkstack/common@0.2.0

## 0.0.4

### Patch Changes

- Updated dependencies [8e43507]
  - @checkstack/common@0.1.0

## 0.0.3

### Patch Changes

- Updated dependencies [f5b1f49]
  - @checkstack/common@0.0.3

## 0.0.2

### Patch Changes

- d20d274: Initial release of all @checkstack packages. Rebranded from Checkmate to Checkstack with new npm organization @checkstack and domain checkstack.dev.
- Updated dependencies [d20d274]
  - @checkstack/common@0.0.2

## 0.1.0

### Minor Changes

- ae33df2: Move command palette from dashboard to centered navbar position

  - Converted `command-frontend` into a plugin with `NavbarCenterSlot` extension
  - Added compact `NavbarSearch` component with responsive search trigger
  - Moved `SearchDialog` from dashboard-frontend to command-frontend
  - Keyboard shortcut (⌘K / Ctrl+K) now works on every page
  - Renamed navbar slots for clarity:
    - `NavbarSlot` → `NavbarRightSlot`
    - `NavbarMainSlot` → `NavbarLeftSlot`
    - Added new `NavbarCenterSlot` for centered content

- 32ea706: ### User Menu Loading State Fix

  Fixed user menu items "popping in" one after another due to independent async permission checks.

  **Changes:**

  - Added `UserMenuItemsContext` interface with `permissions` and `hasCredentialAccount` to `@checkstack/frontend-api`
  - `LoginNavbarAction` now pre-fetches all permissions and credential account info before rendering the menu
  - All user menu item components now use the passed context for synchronous permission checks instead of async hooks
  - Uses `qualifyPermissionId` helper for fully-qualified permission IDs

  **Result:** All menu items appear simultaneously when the user menu opens.

### Patch Changes

- Updated dependencies [a65e002]
  - @checkstack/common@0.2.0

## 0.0.3

### Patch Changes

- 0f8cc7d: Add runtime configuration API for Docker deployments

  - Backend: Add `/api/config` endpoint serving `BASE_URL` at runtime
  - Backend: Update CORS to use `BASE_URL` and auto-allow Vite dev server
  - Backend: `INTERNAL_URL` now defaults to `localhost:3000` (no BASE_URL fallback)
  - Frontend API: Add `RuntimeConfigProvider` context for runtime config
  - Frontend: Use `RuntimeConfigProvider` from `frontend-api`
  - Auth Frontend: Add `useAuthClient()` hook using runtime config

## 0.0.2

### Patch Changes

- Updated dependencies [ffc28f6]
  - @checkstack/common@0.1.0
