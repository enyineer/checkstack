# @checkstack/dashboards-frontend

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/ui@2.0.1
  - @checkstack/auth-common@1.0.1
  - @checkstack/auth-frontend@1.0.1
  - @checkstack/catalog-common@3.0.1
  - @checkstack/dashboards-common@1.0.1
  - @checkstack/frontend-api@1.0.1
  - @checkstack/tips-common@1.0.1
  - @checkstack/triage-common@1.0.1
  - @checkstack/triage-frontend@1.0.1

## 1.0.0

### Major Changes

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

- fe5dedc: Slot contracts are frozen for 1.0: slots live in the owning `*-common` package, ordering has one vocabulary, authoring helpers mint ids one way, and options resolvers return pages.

  BREAKING CHANGES:

  - `HealthCheckDiagramSlot`, `HealthCheckDiagramSlotContext`, `TypedAggregatedBucket`, `createDiagramExtensionFactory` and `diagramMatchesStrategy` moved from `@checkstack/healthcheck-frontend` to `@checkstack/healthcheck-common` (no re-export).
  - `SubjectKindSlot`, `SubjectKindMetadata`, `SubjectKindRenderer`, `FollowDetailsSlot`, `followDetails`, `FollowDetailsMetadata` and `FollowDetailsComponent` moved from `@checkstack/notification-frontend` to `@checkstack/notification-common`. `SubjectKindRenderer.label` is `Text`, its `icon` is a component taking `className`.
  - `TeamDetailSectionsSlot`, `TeamDetailSectionContext`, `SignInMethodSlot` and `SignInMethodContext` moved from `@checkstack/auth-frontend` to `@checkstack/auth-common`.
  - Ordering: `priority` is `order` (lower first) in every slot metadata type (`SlotOrdering`); `rank` is `precedence` (higher wins) in `ResultViewerSlot` metadata; `SystemActionMetadata.priority` is split into `order` (menu position) and `precedence` (primary candidate, higher wins). Every metadata type now extends `SlotOrdering`.
  - `defineStatusWidgetRenderer`, `defineStatusWidgetEditorPart`, `defineDashboardDataSource`, `defineDashboardVisualization`, `defineProblemEvidenceRenderer` and `defineFlowNodeEditor` take `scope: extensionScope(pluginMetadata)` (a local id; the scope prefixes it with the plugin id) instead of `pluginMetadata` / a full id / positional arguments. `defineProblemEvidenceRenderer({ scope, kind, component })` mints `<pluginId>.problem-evidence.<kindId>` (it was `problems.evidence.<kindId>`).
  - `StatusWidgetManageLink.label` and `DashboardVisualizationMetadata.newPanelTitle` are `Text`.
  - Options resolvers return `OptionsPage` (`{ items, nextCursor?, truncated? }`) and receive `query`, `cursor`, `limit` and `signal`; the `@checkstack/ui` `OptionsResolver` takes an optional request and may return an array or a page. Pickers search on the server for a partial list and offer "Load more".

### Minor Changes

- fe5dedc: Register capabilities for status pages, dashboards, announcements,
  notifications and navigation. Publishing a status page, custom domains and
  subscribers move to a new global `statuspage.publication.manage` rule.
  Dashboards list/get/home accept team-grant-only users, the organization home
  needs the new `dashboards.home.manage`, and personal home choices need only
  sign-in. New `dashboards.getPublicAccessGaps` and a public-dashboard warning in
  the editor and propose dry run. `notification.notification.send.manage` becomes
  `notification.notification.operate`.
- fe5dedc: Charts follow-up. `@checkstack/ui` gains `MultiSeriesChart` and `SeriesLegend` (any number of series, lines/areas/bars/stacked, threshold lines and bands, hover crosshair with a value-sorted tooltip, drag-to-zoom, one `<path>` per series with M4 decimation of huge series), a ten-hue categorical palette (`--chart-7..10`, `seriesStyle`, dashes past ten series) and `formatShare` (a non-zero share is never "0%"). The dashboard time series panel moves off Recharts onto it: round y ticks and round time ticks, a swatch per legend row and a keyboard-operable legend (buttons with `aria-pressed`, Show all). Health-check distribution tiles show the mini bar when collapsed, use thousands separators and `<0.1%`, and boolean tiles read "Yes · 98% of the time". The SLO trend gets a taller chart and a target label that stays readable over the line. Metrics signals charts format values with the metric unit. A display time zone (local, UTC or a named zone) applies to chart axes, tooltips and the shared date formatters (`useTimeZonePreference`, `TimeZoneBoundary`, `formatChartTimestamp`); the zone is named on every time axis.
- fe5dedc: Dashboard wall links and the wall-link environment picker.

  - Triage: wall links gain a `view` (`home` or `dashboard`) with a `dashboard` scope. `triageWallViewExtensionPoint` lets a plugin contribute a view (`authorizeCreate`, `read`); the anonymous endpoint answers `{ state: "view" }` for it. The create dialog chooses Home or a dashboard (`WallLinkViewSlot`) and offers an environment picker for Home links (`WallLinkEnvironmentPickerSlot`). The same token, expiry, rate-limit and per-client-limit rules apply to every view.
  - Dashboards: `dashboardSnapshotExtensionPoint` lets a data source contribute a server-side snapshot reader. The `dashboard` wall view resolves every panel as the link's creator, re-validated on each read (narrowed to what the creator can still read, revoked when the dashboard is gone or no longer viewable), bounded in size and cached 30 s on the shared cache. Widgets and data sources without a reader render a "Not available on wall screens" tile. `?kiosk`-style dark wall rendering with no chrome.
  - Not breaking relative to 0.x (new in 1.0): `WallLinkScope` gains a `dashboard` variant, so exhaustive switches over it need a new case; `getWallLinkSnapshot` can return `{ state: "view" }`.

- fe5dedc: Dashboard wall links now show log panels, trace panels and the data widgets.

  - Logs and traces: `logstream.logs` and `tracestream.traces` contribute snapshot readers that serve SUMMARY data only (severity volume, ranked pattern volume without pattern text, throughput, errors, error rate, latency, and a trace list grouped by service and operation). A wall never receives a log line, an attribute, a span attribute, a trace id or pattern text. A summary tile carries a visible label, and a log-lines panel is drawn as a time series. The reader gates the stream with the link creator's `read` rule or team grant first.
  - Widgets: `dashboardWidgetSnapshotExtensionPoint` lets a plugin serve a widget panel as frames drawn by a built-in visualization. `dashboard.system-health` (dashboards), `maintenance.dashboard.upcoming` and `announcement.dashboard.cards` have readers; `dashboard.welcome` and `dashboard.recent-activity` stay "Not available on wall screens" with a specific reason.
  - Layout: the wall follows the stored grid (30 px rows), sizes auto-height widgets to the rows they were served, scales a tall dashboard to fit the screen and hides scrollbars.
  - The pure frame mapping of both data sources moved into `logstream-common` / `tracestream-common` (`dashboard-frames.ts`) so the signed-in panel and the wall share it.
  - Not breaking relative to 0.x (new in 1.0): `WallPanelSnapshot.widget` is now a union (`ok`, `unsupported`, `restricted`, `error`) instead of `{ status: "unsupported" }`, and an `ok` query state may carry `summary`. `DashboardWallViewDeps` gains `widgetSnapshotReader` and `widgetUnsupportedMessage`.

- fe5dedc: Home's existing sections move to the new bands. Queue lag is now a warning chip in the verdict bar ("Queue lag · 1,204 pending", filled by the queue plugin) instead of a banner; the dashboards plugin no longer renders it. Announcements, the welcome tour and the pinned dashboards are lower-band sections that fold to one line while Home is red and can be hidden from Customize home. The docs index reflects the rewritten Home pages.
- fe5dedc: Pin dashboards below the triage list on Home instead of switching Home to one home dashboard. Each signed-in user pins any number of dashboards they can open, in their own order (Home section "Your dashboards"); Home shows no dashboard by default. Holders of `dashboards.home.manage` set the default pins for everyone who has not pinned their own ("Pin for everyone"), and a user can reset to them. Pin from Home, from a dashboard's **Pin** menu, or from the pin on a dashboard tile.

  Data: the new tables `home_dashboard_pins` and `home_pin_lists` replace `home_dashboards`. The migration turns every saved home choice into the first pin of its scope (a user's choice also becomes that user's own list; the organization choice becomes the first default pin) and then drops `home_dashboards`. A deleted user's pins are removed. State lives in shared Postgres tables, so every pod reads the same pins.

  BREAKING CHANGES:

  - `getHomeDashboard`, `setMyHomeDashboard`, `resetMyHomeDashboard` and `setGlobalHomeDashboard` are removed from `dashboardsContract` (and their AI tools). Use `getHomePins`, `setMyHomePins({ dashboardIds })` (the complete ordered list), `resetMyHomePins` and `setGlobalHomePins({ dashboardIds })`.
  - `HomeDashboardSchema`, `HomeDashboard`, `HomeDashboardSourceSchema` and `HomeDashboardSource` are removed from `@checkstack/dashboards-common`. Use `HomePinsSchema` / `HomePins` and `HomePinsSourceSchema` / `HomePinsSource` (`"user" | "global" | "none"`).
  - Home's Dashboard view (`HomeViewSlot` extension `dashboards.home-view`, `/?view=dashboard`) and the built-in default home dashboard are removed; the dashboards plugin contributes the `pinned-dashboards` `HomeSectionSlot` section instead. The core widgets (Welcome, System health, Recent activity) stay placeable on any dashboard.
  - `DashboardView`'s `home` variant and `titleBadge` prop are replaced by the read-only `pinned` variant.

- fe5dedc: Home (`/`) is now the triage queue: current problems grouped by system, worst first, with a Starred / My teams / All scope switch (kept in `?scope=` and per browser), the top bar's environment, folded counts ("3 checks · 18 alerts", "downstream of X"), maintenance-demoted issues dimmed, Open incident / Open system, Acknowledge (only for users who can manage the system, gated from the contract), a personal Snooze (1 h, 4 h, 24 h, until tomorrow 9:00), "Your tasks", a healthy-systems footer and a calm "All systems healthy" empty state. It updates live on `TRIAGE_ISSUES_CHANGED`.

  - New `@checkstack/triage-frontend`: the Home triage view, the Home sidebar badge (unacknowledged systems via `triage.getIssueCount`) and the live favicon source (`getIssueCount().worstStatus`).
  - `@checkstack/frontend-api`: new `HomeViewSlot` (metadata `{ id, title, order? }`, context `{ viewSwitch }`). The shell renders one view, chosen by `?view=<id>`, the user's last choice (per browser) or the lowest order, and hands it a "Triage | Dashboard" switch.
  - `@checkstack/dashboards-frontend`: the configurable home dashboard is now Home's `dashboard` view (`/?view=dashboard`).
  - `@checkstack/healthcheck-frontend`: removed the health-only favicon source; triage reports the favicon status across every issue source in one read.

  Upgrade notes (not a breaking change to any package API):

  - `HomePageSlot` is deprecated in favour of `HomeViewSlot`. A remaining filler still renders, as an extra Home view titled "Home page" listed after every `HomeViewSlot` view; it is removed in a later minor.
  - `/` no longer opens the home dashboard by default; use `/?view=dashboard` (or the view switch, which is remembered).

- fe5dedc: Add the ad-hoc query page at Explore > Dashboards > Query (`/dashboards/explore`): one data-source query with a live preview and a visualization picker, seeded from the URL (`buildExploreQueryHref` / `readExploreQueryParams` in dashboards-common), and "Save to dashboard", which creates a new dashboard holding the panel. The Signals explorer opens it through "Open as query".

  Also:

  - `DashboardView` gains a `kiosk` variant, used when a dashboard is opened with `?kiosk`: read-only, title only, no toolbar or edit actions.
  - The Dashboards card on the Explore landing page shows how many dashboards you can open.
  - `PanelEditor` exports `QueryRow` (its remove button is now optional) and `CreateDashboardDialog` accepts `seedPanels` and `initialSystemId`.

  Upgrade notes (not a breaking change to any package API):

  - `DashboardViewProps.variant` now includes `"kiosk"`; code that switches exhaustively over the variant must handle it.

- fe5dedc: Migrate to the single `Gate`, synthesized settings routes and typed route placement (route ids, paths and legacy redirects are unchanged; some settings pages gain a `:section` deep-link route).
- fe5dedc: Dashboards use the app shell's global time range.

  - Inside the app, `useDashboardTime` is an adapter over `useGlobalScope()`: the top bar's time range and auto-refresh drive every panel, and a dashboard's saved settings register as page defaults. The dashboard page no longer renders its own time controls (Home and public dashboards still do); public dashboards keep a standalone URL clock.
  - The dashboard view route declares `scope.time`, `kiosk` (`?kiosk` wall mode) and `recent` (starrable), and sets its title as the breadcrumb label instead of rendering its own breadcrumbs.

  Upgrade notes (not a breaking change to any package API):

  - the time-range grammar now lives in `@checkstack/common`; `dashboards-common`'s `time-range` module and the `TimeExpressionSchema` / `TimeRangeSchema` / `RefreshIntervalSchema` exports are deprecated re-exports of it.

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

- fe5dedc: QA fixes for the core surfaces.

  - A system whose status is unknown or whose issue verdict is Down no longer shows as Up: the dependency map, its minimap and the sidebar health decorator resolve status through the one shared status model, and unmeasured reads "No data". Impact badges are neutral text ("Impact: Minor"), not health glyphs.
  - Closed problems read as history ("Was failing", "Nobody took it", no "Assign to me" or responder picker). The Open/Closed/All filter of the problems list is kept in the URL.
  - A system's team line no longer says "No team looks after this system" when the caller is not allowed to read teams.
  - Grouped Systems view, problem rows and Home incident lines keep their names readable on a phone; the Home table falls back to cards when its container is narrow.
  - A resolved incident's duration is fixed at its resolve time.
  - The query explorer asks to pick a system (neutral state) instead of opening in an error.
  - Status page widgets resolve a public label per system through the new optional `WidgetResolveContext.publicSystemLabels` and widget `publicSystemLabels` hook, so the public incident and maintenance widgets stop showing internal names where a label is set.
  - A deleted system in an automation step now reports a plain message instead of its id.
  - Copy: "Report incident", "Canceled", "color", "Address", "Pin to home", shorter wall link and shortcut texts.

- fe5dedc: Final pre-1.0 polish of checks and signals. The metric explorer picks a metric with one search-and-select field instead of a search box plus a select. A deep link to an older health check run now finds the run: it widens the time range if needed and pages to the run so the list scrolls to and highlights it. The run detail sheet on phones no longer opens with a focus ring on the close button. The query editor header wraps on narrow screens, the explore page and legend copy lose template syntax, and the SLO status table uses a shorter "Budget left" column so it fits a phone.
- fe5dedc: Final pre-1.0 UI QA sweep. Dialog footers use the shared `DialogCancel`; the health check and satellite lists keep one visible action and move the rest into a row menu; percentage charts are capped at 100; detail pages that cannot find their record name what is missing; the system health status-page widget now publishes its public system labels (`defineWidgetType` accepts and forwards `publicSystemLabels`).

  Shared components: one clock convention everywhere (a 12-hour clock has no leading zero and a screen never mixes 12h and 24h; new `formatClockTime` and `formatWeekdayDateTime`), a date-only mode for `DateTimePicker`, `AccessDenied` with a clearer title and a way back to Home, a single-item breadcrumb trail is hidden, the save bar of a settings page built on the create kit reads "No changes" until something changes, the connector enable switch sits on the right, key-value rows stack on phones, sheet close buttons show a focus ring only on keyboard focus, and the Explore and Monitors hubs describe each card. `SettingsForm` no longer claims a never-saved secret is stored (new optional `storedSecretFields`).

  `SettingsForm` shows a secret as stored only when it is listed in the new `storedSecretFields` prop; callers that relied on every secret reading as stored must pass the stored keys.

- fe5dedc: Tables on a dashboard stack each row into a card when the panel is too narrow for the columns (a 7-column SLO table on a phone), and queue job cards wrap a long name instead of cutting it off.
- fe5dedc: Plugin-defined ids are shown by their display names everywhere. New display-name namespaces: `plugin` (pluginmanager-frontend, backed by the new `pluginmanager.getPluginTitles` procedure), `automationTrigger`, `automationAction` and `artifactType` (automation-frontend), `notificationStrategy` (notification-frontend), `resourceType`, `accessRule` and `authProvider` (auth-frontend).

  Raw ids no longer appear in automation run details, the trigger and template owner badges, the role editor, linked-account requests, team resource grants and coverage, resource pickers, delivery attempts, log pattern chips, storage backend labels, dashboard "not installed" messages, satellite readiness and the cache runtime panel. Home sections require a title. The `checkstack/no-raw-id-display` lint rule now flags `IdText` used as a definition label and names guessed from ids, `renderProblemEvidence` fails when a renderer prints a plugin-defined id, and the E2E id-leak scanner flags `<pluginId>.<slug>` text.

- fe5dedc: Contribute to the system hub page instead of the old system detail slots.

  - Health checks: Checks tab, Overview card, "Add health check" menu action.
  - SLOs: SLOs tab, Overview card, "Add SLO".
  - Incidents: Incidents tab (replaces the per-system history page), open-incidents Overview card, "Open INC-n" / "Declare incident" banner actions and a "Declare incident" menu action.
  - Maintenance: Maintenance section of the Incidents tab, "Open maintenance" banner action, "Schedule maintenance".
  - Anomalies, Dashboards: their own tabs. Logs, metrics and traces: sections of the Signals tab.
  - Dependencies: Dependencies tab with the inline editor for managers and a "Depends on" rail section; the dependency alert above the old detail page is gone.

  BREAKING CHANGES:

  - `incidentRoutes.routes.systemHistory` (`/systems/:systemId/incidents`) and `maintenanceRoutes.routes.systemHistory` (`/systems/:systemId/maintenance`) are removed; the hub's Incidents tab replaces both. Link to `resolveRoute(catalogRoutes.routes.systemTab, { systemId, tab: SystemTabIds.incidents })`. Old URLs redirect.

- fe5dedc: Add an Access section to the system page, show inherited Managed by lines on incidents, maintenances, health checks, SLOs, streams and dashboards, and explain missing access (what you can do, which role is needed, who to ask) instead of silently hiding controls.
- fe5dedc: Dashboard panels say what they leave out. Every data frame can carry a `notice`, and a series can stand for many (`otherCount`): panels show "9 of 14 shown, the rest is in Other.", "Newest 100 lines shown, there are older ones." or "10 of 23 patterns shown.". The time series legend grows with the panel and drops a label key that all series share, bar gauges scroll from the first row, and stat and gauge panels count what had no room. The trace view speaks of steps, fits its height to the rows and shows start times with milliseconds.

  BREAKING CHANGES:

  - `tracesToWallSummaryFrame` in `@checkstack/tracestream-common` needs `hasMore`.

- fe5dedc: Better tabs on the page of a system:

  - The closed Logs, Metrics and Traces cards say whether anything was unusual in the last 24 hours.
  - The Checks tab shows the recent runs on a phone too.
  - "New dashboard" is one click away on the Dashboards tab.
  - Team access is explained in plain words, and the button to add a team has a label.

- fe5dedc: A status column of a dashboard table can say a word of its own: `labelKey` names the row field with the word, and the sign and color stay those of the status. The SLO panel uses it, so a missed SLO has a color and says "SLO missed". The menu button of a panel is also visible on touch screens now.
- fe5dedc: Dashboards on phones and wall screens show their data without waste and without wrong totals.

  - On a phone, text, status, table, log, number and gauge panels are as tall as their content. Charts keep their height.
  - Editing on a phone says that moving and resizing needs a wider screen, and the panel editor scrolls as one column.
  - A panel that draws only some of its queries names the missing ones in a line below. "No data", "No access" and a failure read differently, and a failure offers "Try again". Visitors of a public dashboard never see the text of a server error.
  - Wall screens merge the points of long series instead of skipping them, so totals, averages and maximums stay exact, and a panel says when series, rows or lines were left out.
  - Values in gauges, bar gauges and number columns are no longer cut.
  - Editing a dashboard uses the same save bar at the bottom as every other editor, with Ctrl or Cmd + S.
  - Leaving a dashboard with unsaved changes asks first, also inside the app, and a failed save keeps the draft.
  - "New dashboard" marks every field it needs, a search without a match offers to clear it, and ready-made panels, pins and queries have clearer names.

  BREAKING CHANGES:

  - `reduceSeries` takes `{ series, reducer }` instead of `{ points, reducer }`. Pass the series itself: `reduceSeries({ series, reducer: "sum" })`. A `TimeSeries` can now carry `merged`. New: `mergePoints` and the optional `contentHeight` of a visualization.

- fe5dedc: 1.0 API sweep of the catalog, dependency, triage, dashboards, navigation, command, theme and tips plugins: list reads are named `list*` everywhere, every id, list and free-text input is bounded and described, and the leftover compatibility re-exports are gone. Callers in other plugins were updated to the new names.

  BREAKING CHANGES:

  - @checkstack/catalog-common: renamed procedure `getSystems` -> `listSystems` (same input and output; AI tool `catalog.listSystems` is unchanged).
  - @checkstack/catalog-common: renamed procedure `getGroups` -> `listGroups` (same input and output; AI tool `catalog.listGroups` is unchanged).
  - @checkstack/catalog-common: renamed procedure `getViews` -> `listViews`.
  - @checkstack/catalog-common: renamed procedure `getSystemContacts` -> `listSystemContacts` (AI tool `catalog.getSystemContacts` -> `catalog.listSystemContacts`).
  - @checkstack/catalog-common: renamed procedure `getSystemLinks` -> `listSystemLinks` (AI tool `catalog.getSystemLinks` -> `catalog.listSystemLinks`).
  - @checkstack/catalog-common: renamed procedure `getSystemGroups` -> `listSystemGroups` (AI tool `catalog.getSystemGroups` -> `catalog.listSystemGroups`).
  - @checkstack/catalog-common: renamed procedure `getSystemEnvironments` -> `listSystemEnvironments` (AI tool `catalog.getSystemEnvironments` -> `catalog.listSystemEnvironments`). REST paths and oRPC envelope keys follow the procedure names, for example `/api/catalog/getSystems` is now `/api/catalog/listSystems`.
  - @checkstack/catalog-common: inputs are now bounded. Ids are 1-200 characters; `description` on `createSystem`, `updateSystem` and `createEnvironment` is at most 10000 characters; `teamId` is at most 200; `addSystemContact.label` is at most 120 and `email` at most 320; `reorderGroups.orderedIds` has at most 1000 entries; `setSystemEnvironments.environmentIds` and `resolveEnvironments.environmentIds` have at most 500; `createView.name` follows the same 1-200 name rule as systems.
  - @checkstack/dependency-common: renamed procedure `getDependencies` -> `listSystemDependencies` (input `{ systemId, direction }` unchanged).
  - @checkstack/dependency-common: renamed procedure `getAllDependencies` -> `listDependencies` (AI tool `dependency.list` is unchanged).
  - @checkstack/dependency-common: renamed procedure `getWarnings` -> `getBulkWarnings`; `systemIds` has at most 500 entries.
  - @checkstack/dependency-common: inputs are bounded: ids 1-200 characters, `label` at most 500, `healthCheckRules` at most 100 cells, `saveNodePositions.positions` at most 5000 with finite `x` and `y`.
  - @checkstack/dashboards-common: removed the deprecated re-exports of the time grammar (`resolveTimeExpression`, `resolveTimeRange`, `isRelativeTimeRange`, `TIME_RANGE_PRESETS`, `REFRESH_INTERVALS`, `describeTimeRange`, `pickGrain`, `zoomOutTimeRange`, `ResolvedTimeRange`, `TimeRangePreset`, `TimeExpressionSchema`, `TimeRangeSchema`, `RefreshIntervalSchema`, `TimeRange`). Import them from `@checkstack/common`.
  - @checkstack/dashboards-common: dashboard, system and team ids in inputs are limited to 200 characters.
  - @checkstack/triage-common: `searchWallLinkSystems` now defaults `limit` to 25 and `offset` to 0, and caps `offset` at 100000. System, environment, team and link ids in inputs are limited to 200 characters.
  - @checkstack/triage-backend: renamed exported type `LegacySystemSignal` -> `SystemSignalInput` (`signalToDraft` is unchanged).
  - @checkstack/command-common: `filterByAccessRules` takes an object (`{ items, userAccessRules, manageableTypes? }`) instead of positional arguments.
  - @checkstack/command-common: removed the unused `CommandSchema` and `Command` exports.
  - @checkstack/command-common: `search.query` is limited to 200 characters.
  - @checkstack/tips-common: `reset.tipIds` has at most 500 entries.
  - @checkstack/navigation-common: `clearFindabilityData` now returns `deletedRows` as an integer >= 0 (shape unchanged); `star`, `unstar`, `reorderStarred` and `setPreferences` inputs gained descriptions only.

- fe5dedc: Wall screen contributors.

  - Maintenance contributes hatched maintenance windows and the next maintenance start within 24 hours to triage's wall screen (`triageTimelineExtensionPoint`), gated by `maintenance.read`.
  - Catalog's triage system directory implements `listReadableSystemIds` (all systems for a service; the caller's accessible systems otherwise) and `listSystemIdsForTeams` (owner/editor grants of the given teams), used by the wall and wall links.
  - The home dashboard view uses the read-only kiosk layout when Home runs in wall mode (`/?kiosk&view=dashboard`).

- fe5dedc: Add the welcome tour: a per-person side panel of short chapters that say what the signed-in user can do, with a Home welcome card, a "new for you" prompt for features that became usable for them, a Help menu entry and assistant support (`tour.listMyChapters`). Every verdict (chapters, steps, actions) is derived from the contract and includes team-scoped access (team grants, creator grants, system inheritance), not just global rules. Each plugin contributes its own chapter; `check:tour` fails CI when a listed route has none. Replaces the Getting started checklist on Home with a First steps chapter.
- fe5dedc: Freeze the triage contract for 1.0. The contract moves to the new `@checkstack/triage-backend-api` package (every extension point, definition type and contributor helper); `@checkstack/triage-backend` is the plugin only and exports nothing to import.

  Every id a plugin contributes is now qualified `<pluginId>.<id>` and verified against the contributing plugin: issue sources (`healthcheck.issues`), issue kinds (`healthcheck.check`, including the ids in `demotes` / `absorbs`), task kinds, scopes (`navigation.starred`, `catalog.teams`), wall views (`dashboards.dashboard`), timeline providers and coverage gaps (`catalog.no-owner`). A migration rewrites the persisted values (acknowledgement and snooze fingerprints, saved Home scopes, wall-link views); it is idempotent and existing acknowledgements, snoozes, preferences and wall links keep working.

  Also new: a source declares several kinds and an optional `readForSystems`; `subscribe` returns an unsubscribe that triage calls on uninstall; a scope is an open id with a label, summary, empty text, order, aliases and a default flag, and resolves to `{ kind: "systems" | "all" | "unavailable" }`; the system directory is a single-owner extension point; several responder providers merge by priority; timeline buckets are objects (`explains` replaces the literal maintenance win); task kinds declare their label, action, rank and due noun; wall views are open ids and own their scope shape; labels are `Text`; deleted systems arrive through `catalogHooks.systemDeleted`; `triageAcknowledgeExtensionPoint` lets a plugin acknowledge as a user (the on-call plugin no longer uses a host impersonation service).

  BREAKING CHANGES:

  - Import triage extension points, definition types and helpers from `@checkstack/triage-backend-api`; `@checkstack/triage-backend` no longer exports them.
  - `TriageIssueSource.kind` is `kinds` (non-empty tuple); `sourceId`, kind ids, task source ids, timeline `sourceId`, scope ids, wall `view` ids and coverage gap ids must be qualified by your plugin or the plugin fails its boot.
  - `TriageIssueSource.subscribe` returns an unsubscribe function.
  - `homeCoverageGapExtensionPoint.registerCoverageGap` is `triageCoverageGapExtensionPoint.register`; `triageScopeExtensionPoint.provideDirectory` is `triageSystemDirectoryExtensionPoint.register` (single owner); `TriageSystemDirectory.onSystemDeleted` is removed (subscribe to `catalogHooks.systemDeleted`).
  - `TriageScope` is an open string; `TriageScopeProvider.resolveSystemIds` returns a `TriageScopeResolution`; `getIssues` returns `availableScopes` as `{ id, label, order }[]` and a new `scopeInfo`.
  - `TriageResponderProvider.respondersOf` returns `Map<systemId, TriageResponder[]>`.
  - `TriageTimeline.buckets` are `{ status, label?, explains? }` objects.
  - `TriageTaskSource` declares `kinds`; `TriageTask` carries `kindLabel`, `rank`, `actionLabel?`, `dueNoun?`.
  - `WallLinkView` is an open string; `WallLinkScope` accepts a contributed view's own `{ kind, ... }` object; `TriageWallViewProvider.authorizeCreate` receives `environmentId`; the wall-link view slot metadata needs `scopeOf` and `targetIdOf`; `DASHBOARD_WALL_VIEW` is `dashboards.dashboard`.
  - Triage contract snapshots in `api-snapshots/triage.v1.json` were regenerated with `--accept-breaking`.

### Patch Changes

- fe5dedc: System dashboards follow a team role on their system (configuration edge). A dashboard of a private system is hidden from callers without a team role, the per-plugin system filter is replaced by the platform decision (global system read is no longer required on top of the dashboard permissions), and the owning team is optional when creating a system dashboard.
- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: An open editor stays on the page when a background refresh fails, for example while the server restarts. It was replaced by an error before, and what you had typed was lost. The same holds for the settings of a system and of a log, metric or trace stream, for a half-written update of an incident or maintenance, for a secret you are replacing, and for a dependency you are editing. The page says that what it shows could not be refreshed and offers to try again.

  What you type in the settings of a system or in your profile while a save is running stays an unsaved edit. It was thrown away or shown as saved before.

  Plugins: set `keepOnError: true` next to `gcTime: 0` on a read that seeds a form. `useEditorForm` does it for you. The failure of the last refresh stands in `refreshError` of the ready read. `QueryBoundary` shows it; elsewhere use the new `RefreshFailedNotice` of `@checkstack/ui`.

- fe5dedc: Holding or double-pressing Ctrl/Cmd+S on a "New ..." page creates one record, not several.

  `useSaveShortcut` needs a `pending` value: whether a save is running, the same value the save bar gets.

- fe5dedc: Dashboard panels show the right numbers and keep your edits.

  - Bars average a success rate or a latency instead of adding it up, also when every value is a whole number. Counts and sums are still added up. For plugin authors: a data source marks other series that add up with `additive`.
  - Stat, gauge and bar gauge panels show the right name when two queries return the same kind of series.
  - The query page keeps the query you edit when you change the time range or the environment.

- fe5dedc: Dashboard table panels go compact in a narrow panel and widget panels scroll sideways instead of cutting content at the panel edge.
- fe5dedc: Reads of global-only procedures are gated on their own contract (`useGatedQuery`), so a caller without the global rule, such as a team member whose access comes from team grants, no longer fires a guaranteed 403 (the anomaly feed on the Systems page was one). The Systems list is gated on `listSystems`, so a team member with a grant on a system opens the list of the systems they can read, and the system badges (health, incidents, maintenance) read their bulk data through each procedure's own gate, so team-owned systems show their health instead of "No data".
- fe5dedc: Chart review. `TimeSeriesChart` now draws round y ticks and a local-time x axis, shows a legend when it has a second series, draws a lone sample as a dot, and takes `integerTicks` and `formatTooltipY`; it no longer clips negative data. New `formatMetricUnitValue` scales ms/s/bytes and compacts counts, and the health-check tiles, metric, log-pattern and latency charts use it (125000ms reads 2.1min). `Sparkline` strokes are true screen pixels and a single sample renders. `StackedTimeline` gains a legend and date-only tooltips for day buckets. The SLO availability trend moves from Recharts (spline + gradient) to the shared honest chart and drops the `recharts` dependency; the dashboard time-series panel uses straight segments instead of monotone splines. Storybook gains edge-case stories for every chart and the automatic health-check tiles.
- fe5dedc: Empty-state and search-result secondary text no longer uses a faded muted colour (`text-muted-foreground/80`), which fell below the 4.5:1 contrast the accessibility check requires once the feature packages' classes are part of the generated stylesheet.
- fe5dedc: Small buttons, chips, presets and switches keep their compact look on phones and tablets instead of growing into tall boxes, and text links that stand alone are now as easy to tap as buttons.

  For plugin authors, `@checkstack/ui` has three new classes: `touchTargetSmall` and `touchTargetTiny` for a small control with a border or fill, and `standaloneLinkClass` for a text link outside a sentence.

- fe5dedc: Count nouns are now pluralised through `countLabel` instead of a hard-coded
  plural, so the UI never prints "1 runs", "Delete 1 systems", "1 spans" or
  "1 records".

  `@checkstack/common` exports `countLabel({ count, singular, plural? })`, which
  returns "1 run" / "3 runs" (the plural defaults to the singular plus "s";
  irregular nouns such as "series" pass `plural` explicitly). Every frontend,
  common and backend surface that interpolated a count before a plural noun now
  uses it, and the delete-confirm dialogs read "Delete this system?" instead of
  "these 1 systems". A new `scripts/count-plurals.test.ts` guard fails on any
  count interpolation followed by a plural noun in a frontend or common source.

- fe5dedc: One duration formatter for the whole platform: `formatDuration({ ms, style, smallest, maxParts, fractional })` in `@checkstack/common`. The per-plugin copies delegate to it.

  BREAKING CHANGES:

  - `@checkstack/ui`: `formatDuration` is removed. Import `formatDuration` from `@checkstack/common`.
  - `@checkstack/automation-frontend`: `formatDuration` is removed. Use `runElapsed({ startedAt, finishedAt })` for a run's elapsed time, or `formatDuration` from `@checkstack/common`.

- fe5dedc: Slot metadata gates with one serializable `Gate`, the `?system=` filter has one helper set in `@checkstack/common`, and no frontend hard-codes an app path (every link goes through `resolveRoute`).

  BREAKING CHANGES:

  - `@checkstack/frontend-api`: slot metadata that used `accessRule` (`HomeSectionSlot`, `ShellRightPanelSlot` and the other gated slots) now takes `gate?: Gate`. `createSlot` rejects a metadata type carrying a bare `AccessRule`. Pass `gate: { anyRule: [rule] }` or `{ procedure }`.
  - `@checkstack/catalog-common`: system tab and `SystemSettingsSectionsSlot` metadata `readAccess` is renamed `readGate` and takes a `Gate`. `systemTabReadAccess` is removed; use the tab's `readGate`.
  - `@checkstack/telemetry-common`: `SignalsExplorerTabMetadata.access` is replaced by `gate: Gate` (the `{ procedure }` of the tab's multi-stream read).
  - `@checkstack/dashboards-common`: `EXPLORE_QUERY_PATH` is removed. Use `resolveRoute` with the dashboards explore route.
  - `@checkstack/automation-frontend`: `automationsForSystemHref` is removed. Use `systemFilterHref` from `@checkstack/common` with the automations route.

  `@checkstack/common` adds `SYSTEM_FILTER_PARAM`, `readSystemFilter`, `readSystemFilterName`, `writeSystemFilter`, `withoutSystemFilter` and `systemFilterHref`.

- fe5dedc: Client-side ids (chat messages, dashboard panels, toasts, in-memory queue job ids) come from the CSPRNG instead of `Math.random`.
- fe5dedc: Fix a scrollbar on dashboards and Home when a widget renders nothing (for example a section a guest may not see): react-grid-layout kept those cells at their stored height below the content. Collapsed widgets are now hidden at zero height and still reappear once they have content.
- fe5dedc: Remove dead frontend code and unused dependencies, and move the hand-rolled system pickers to `ResourcePicker`.

  - Helpers and components only tests or stories used are deleted, along with about 90 unused package dependencies.
  - `variant="outline"` buttons use `variant="secondary"`.
  - Stream system links, the status page environment filter, the wall-link system and team pickers and the automation state-entity picker are searchable `ResourcePicker`s. Stream links offer only the systems you may link, searched on the server.
  - Every global-only or type-scoped read goes through `useGatedQuery`, so a team-scoped user no longer triggers a request that always returns 403 (automation editor registries and templates, status page widget types, secrets, platform notification defaults, trace stream picker, dashboards, telemetry source types and bindable streams).

- fe5dedc: `DialogContent` gains `flush` for edge-to-edge dialogs. It drops the padding and the body's focus-ring gutter, which previously hung outside a `p-0` dialog. The automation Add trigger / Add step dialog no longer resizes when a long event description is highlighted (the list and the detail pane each scroll inside a fixed-height row) and no longer scrolls sideways. The command palette and the dashboard panel editor no longer clip 8px off each side of their content.
- fe5dedc: Leaving unsaved edits asks the same question everywhere: "Discard changes?", with "Keep editing" as the main button.
- fe5dedc: Every picker uses `null` for "nothing selected", so the state of one picker fits the next.

  BREAKING CHANGES:

  - `ResourcePicker`, `DateTimePicker` and `ConnectorTypePicker` in `@checkstack/ui` take `null` instead of `undefined` while nothing is selected, and `ResourcePicker` and `DateTimePicker` report it the same way in `onChange`.
  - `ScopedResourcePicker` in `@checkstack/auth-frontend` does the same when it picks one resource.
  - The wall-link environment and target pickers (`WallLinkEnvironmentPickerProps`, `WallLinkTargetPickerProps`) take and report `null`.

- fe5dedc: A new plugin always gets one copy of what it shares with the platform.

  `react`, `react-dom`, `react-router` and `@tanstack/react-query` are peer dependencies with a caret range now, instead of dependencies pinned to one version. A plugin that installed a newer React 19 got a second copy, and its first test failed with "Invalid hook call". The `@orpc/*` and `better-auth` packages are pinned to the exact version the platform is tested with, so a new release of one of them cannot break new plugins.

  For plugin authors: scaffolded plugins need no change. A package that imported React without declaring it has to add it to its own dependencies.

- fe5dedc: Edit dialogs offer "Save changes" only once something changed: teams, groups, satellites, roles of a person, pronunciations, replacement schedules, dashboards on Home, updates and links of incidents and maintenances, and dependencies. Changing a storage place asks with the same words as its button. A role that starts from scratch no longer says that nothing is ticked when it has permissions.
- fe5dedc: Dashboards: "View" opens a panel without a second border inside the dialog, and a status, number or text panel gets a dialog as tall as its content. The query explorer says why "New dashboard" cannot be used yet. Panels are measured before the first picture, so a wall screen is no longer blank for a moment.
- fe5dedc: System links in run lists and the column headers of dashboard tables are large enough for a finger.
- fe5dedc: Wall-link dialog fixes. The create dialog keeps the name and expiry when you switch between Home and Dashboard, and shows the "Pick a dashboard" / "Pick at least one system" error only after a submit attempt (leaving the name field no longer triggers it). With no visible dashboards the picker shows a link to create one (`WallLinkTargetPickerProps.onAvailabilityChange`) and Create link is disabled. The Wall links settings descriptor, subtitle and empty state now mention dashboards. The screenshot pipeline seeds a "Production overview" dashboard and wall link and captures the create dialog and the public dashboard wall.
- fe5dedc: Visualizations may declare `newPanelTitle`: adding such a panel starts it with that title and opens its editor. The section header uses it instead of a branch on its built-in id.
- fe5dedc: Add shared form primitives to `@checkstack/ui`: `NumberInput` (a text input with numeric keyboard that commits on blur or Enter, with bounds, integer mode and a unit suffix) and `FormRow` / `FieldGroup` (a labelled row with hint and inline error, and a titled group).

  The dashboards panel editor and the built-in visualization option editors use these primitives instead of their private `Field`, `NumberField` and `OptionGroup` helpers; number options no longer accept a time-like value through a raw number input.

- fe5dedc: Build hand-made forms from `Label`, `FormRow` and `FormGrid` so side-by-side fields line up (shared control height, subgrid tracks): raw `<label>` elements, hand-rolled two-column grids, per-control `h-*` classes and native `<datalist>` inputs are replaced. The oncall time zone field is now a searchable picker and the HTTP header name field a suggestion input.
- fe5dedc: No false all-clear anywhere: every list, card, Home section, system hub tab, dashboard panel and picker now tells "no items" apart from "failed to load" (an error with retry) and from "not allowed" (nothing is shown, and no call is made). An empty result that is filtered to your teams says "No X you can see" instead of claiming nothing exists, and every slot contribution declares the procedures it reads so it never shows up for a caller who cannot read its content.
- fe5dedc: Every Home section now looks like it belongs to the same page. `@checkstack/ui` gains the shared section frame, `SectionCard`, with one header (icon, title, badge, one-line meta and ONE right-aligned action), one list row (`SectionCardRow`), sub-headings, one-line empty and error messages, a skeleton with the exact row height, a footer action row and `SectionCardIconButton` for compact controls. `CollapsedSectionRow` takes the same footprint, and `TerminalFeed` gets a `bare` variant for use inside a frame.

  Verdict bar, Needs attention, For you, Platform problems, Reliability, Coverage gaps, Changed, Get started, the welcome tour, announcements, Your dashboards, System health and Recent activity all render through it, with one vertical rhythm between them and one footer row ("Add another dashboard", "Customize home"). "All clear" is now a calm one-line state of System health instead of a hero card; the Recent activity terminal keeps its monospace log inside the standard frame. Unpin on a pinned dashboard is now a compact icon button labelled "Unpin <dashboard>". `ProblemsList` accepts `embedded` to render as the body of a section.

- fe5dedc: Home no longer shows "Access denied" to anonymous visitors. A Home view can
  declare an `accessRule`; Home only offers the views the visitor may see, so a
  guest without the triage rule gets the dashboard. The dashboard's home menu
  ("Choose home dashboard…") is hidden from visitors who cannot read dashboards.
- fe5dedc: Use the new prop names of `@checkstack/ui`. No change in look or behavior.
- fe5dedc: The dashboard wall says "Could not load some panels." and the triage wall "Some problems may be missing.", instead of both speaking of sources. The story of a problem shows a fact once when one request broke two rules.

  BREAKING CHANGES:

  - `WallFreshness` of `@checkstack/triage-frontend` takes `missing` (the sentence to show, or undefined) instead of the boolean `incomplete`.

- fe5dedc: The last pages follow the shared patterns.

  - All settings pages use one card style and two widths.
  - Lists that scrolled sideways on a phone become cards: systems in the catalog, systems of a health check, results of an automation, wall links, search statistics and error codes. The details of a result open in a dialog.
  - Everything that could not be loaded says so in the same words and offers "Try again".
  - The settings page "Search and navigation statistics" is now called "Search statistics", so its name fits the sidebar.
  - A page opened by its address starts at the top.

- fe5dedc: Home's lower band no longer shifts when the queue's first answer lands: the shell holds it back until the top band reports its data settled (`useReportHomeTopSettled` / `useHomeTopSettled`, error and denial count as settled, with a 3 s timeout so a section that never reports cannot hide it forever), and the pinned-dashboards skeleton now matches its most common answer. Tip banners (the late-arriving "What an incident is" card that pushed `/incidents` and `/health-checks` down on a slow connection) reserve the height they took last time on this device, or a typical banner's height on a first visit, while their answers load. Markdown with embedded HTML leaves the raw HTML nodes out until the lazy parser is ready (never as literal text), and the incident, maintenance and status-page event pages preload the parser (`preloadMarkdownHtml`). The static-asset guard now also proves the immutable header and the hard 404 by behaviour.
- fe5dedc: The "Pin dashboards" dialog picks dashboards with the shared `ResourcePicker` (search, keyboard selection, the pin limit) instead of a hand-rolled checkbox list.
- fe5dedc: Fix the bottom of every page sitting under the browser toolbar on phones. On Firefox for Android (and other mobile browsers) the last row of a page, such as Home's "Customize home", was hidden behind the browser's bottom toolbar and the system gesture bar and was hard to reach. The app, kiosk, sign-in and status-page screens now size to the visible viewport instead of the full-height one, the page reaches under the system bars and keeps its content and the bottom bars (save footer, toasts, drawers, the Test panel) clear of them, and the loading screen matches. Desktop layout is unchanged.
- fe5dedc: Stop showing a record's raw id where its name belongs. Fallbacks such as `name ?? id` now show "Unknown person", "Unknown system", "Unknown stream" and similar wording, job and trace ids that must stay visible render through `IdText`, and a few labels that quoted an id (for example "Run 1a2b3c4d" and "Clean up <namespace>") now use plain words.
- fe5dedc: Remove the pre-hub system page slots.

  BREAKING CHANGES:

  - `@checkstack/catalog-common` no longer exports `SystemDetailsSlot`, `SystemDetailsTopSlot`, `SystemEditorSlot` or `SystemMetaSlot`, and the system hub no longer renders a legacy block for them on its Overview and Settings tabs. Move a full panel to `SystemTabsSlot` (or `SystemTabSectionsSlot` inside a container tab), a summary to `SystemOverviewCardsSlot`, and an editor or read-only fact to `SystemSettingsSectionsSlot`.

  The old `/dependency/system/:systemId` URL now opens the system's Dependencies tab (`/systems/:systemId/dependencies`) instead of its Overview. The core tab bodies that were still typed against the old slot context now use the hub slot contexts, and the unused `HealthCheckHistory` component is gone.

- fe5dedc: Migrate frontend plugins to scoped, branded extensions, the `tour` and `mentions` fields and slot-based registration; per-row slots declare a `contextKey`. Extension ids are unchanged except the status page tour contribution (`statuspage.tour`, non-persisted).
- fe5dedc: Plugin UX hooks. `useMutation` / `useGatedMutation` take `toast: { ok?, fail }` and every in-repo mutation toast uses it. `@checkstack/ui` adds `useConfirm` with `ConfirmProvider` (mounted once by the host), `useEditorForm` and `QueryBoundary`; confirmation dialogs, editor pages and list ladders across the frontends are migrated to them, and redundant same-plugin `refetch()` calls after mutations are removed. `@checkstack/catalog-common` adds `defineSystemTab` and `defineSystemTabSection`, and every system hub declares its tab from one typed query procedure with the read access derived from the contract (the dependencies tab is now gated by its query's read rule). `@checkstack/frontend-api` exports `createRegisteredContext`, the mutation feedback context and the typed query procedure helpers. `@checkstack/ui` also adds `withToast`, `useUnsavedChangesGuard` and the `QueryBoundary` `queries` / `idle` / `isMissing` props; `toast.fail` is optional. Nothing public was removed or changed incompatibly (additive only), so the bumps are minor. `DashboardView` (not exported from the package) loses its unused `deleting` prop.
- fe5dedc: Polish the small form dialogs so they read and behave alike: Add user, New application, Add secret (plus rotate and rotation policy), Add / Edit satellite and Rotate satellite token, the New log / metric / trace stream dialogs, New pattern, New dashboard and Dashboard settings, Add / Edit group, the AI skill editor, New wall link and Check an event.

  - Every dialog has a one-line description, labels tied to their inputs, helper text on non-obvious fields and focus on the first field.
  - The primary button names the action ("Create stream", "Add secret", "Create wall link", "Apply settings") and is disabled only while the request runs. Pressing it with something missing shows the reason inline next to the field instead of a dead button.
  - Enter submits (Ctrl or Cmd + Enter in the event checker's JSON box). Cancel is a ghost button left of the primary.
  - Server errors (a duplicate name, a refused create) show inside the dialog instead of only as a toast.
  - Dialogs whose height changes while open are pinned to the top (`anchor="top"`), and widths use the `size` prop.
  - The AI skill editor moved from an inline card at the top of the page into a dialog, so editing a skill from its details opens in place.
  - The three create-stream dialogs are now one shared dialog, so they look the same.

  The `@checkstack/ai-backend` docs index reflects the updated wall-link guide (the submit is now "Create wall link").

  BREAKING CHANGES:

  - `@checkstack/telemetry-frontend` no longer exports `CreateStreamForm` / `CreateStreamFormProps`. Use the new `CreateStreamDialog` (`CreateStreamDialogProps`), which renders the whole create dialog (title, owner team, details form, inline server error and footer) for a stream kind.

- fe5dedc: Porcelain: remove the aurora layer and glass effects.

  - The app shell renders on the plain `ground` colour with an opaque `surface` header (no ambient aurora blobs, glow grid, header shadow or backdrop blur).
  - Page headers no longer render the aurora-gradient icon or the gradient hairline; `PageHeader` / `PageLayout` `icon` is now optional and ignored (`leading` still renders before the title).
  - `TimeSeriesChart` draws a flat cobalt line over a 10% area tint and a muted p95 envelope; dashboard series use the categorical chart tokens only (no status hues), status colours use the Porcelain status tokens, and log levels map fatal/error to down, warn to degraded and the rest to muted.
  - Backdrop blur is gone from the command palette, the code editor's popout button, the search dialog footer and the dependency map (opaque `bg-card` panels instead). Violet / purple / teal literals are replaced with cobalt `link` or muted tokens (dependency handles and legend, API docs schema references, metric exemplar markers). The About hero is a flat bordered panel.

  BREAKING CHANGES:

  - `AmbientBackground` is removed from `@checkstack/ui` (no replacement: render on `bg-background`).
  - `PageHeader` no longer renders `icon`.

- fe5dedc: Porcelain visual sweep for dashboards.

  - Threshold colours render on the status scale: `ok` = up, `warn` = degraded, `down` = down, `info` = neutral, `primary` = ink, `muted` = muted ink. The editor labels them Up / Degraded / Down / Neutral / Ink / Muted. Stored values are unchanged.
  - Bar gauge display mode `gradient` (stored value kept) now renders **Segmented**: one flat segment per threshold band the value crosses, no blended gradient.
  - Values written in a threshold colour use the AA-safe `-text` status tokens; Stat background mode uses the matching on-fill foreground token instead of white.
  - Status and table status cells render with `StatusBadge` (glyph + word, via `dashboardStatusToKind`); the status tile's left stripe is gone. Log rows show a status glyph for error / warn levels instead of a coloured bar.
  - Dashboard cards and panels are flat (no shadow); the chart tooltip uses the floating-layer shadow, and the drag-to-zoom selection uses the selection (link) colour.
  - AI parity: the `building-dashboards` guidance, `dashboards.getBuildingBlocks` (new `thresholds` entry) and the threshold / bar gauge option schema descriptions describe thresholds as up / degraded / down / neutral and the bar gauge as segmented.
  - Docs: the system dashboards page describes the status threshold colours and segmented bar gauges; the AI docs index is regenerated.

- fe5dedc: Porcelain visual-rule cleanup (new eslint checks): Class-only Porcelain cleanup: tinted primary fills on the slider track, dynamic option selection and user menu become neutral tokens; terminal warning symbol is plain text; documented the colour-input default. Eyebrow labels on AI cards are sentence case at normal tracking. Field override editor labels are sentence case at normal tracking. HTTP method tokens are marked monospace. Editor eyebrow labels are sentence case at normal tracking. Incident detail section heading is sentence case at normal tracking. Metric detail section labels are sentence case at normal tracking. Footer text no longer uses an emoji. Execution panel warning no longer uses an emoji glyph. OAuth shared-target warning no longer uses an emoji. Achievement badges and the milestone feed use lucide icons instead of emoji, labels are sentence case, and streak flames use status tokens. Getting started card uses a neutral surface instead of a tinted primary fill. Selected states use neutral hover fills instead of tinted primary fills. Lock banner uses a neutral surface instead of a tinted primary fill. Pattern chips and selected rows use neutral fills instead of tinted primary fills. Upcoming maintenance panels drop the hand-rolled shadow. Banner uses rounded-lg and the legend dot uses a neutral token.
- fe5dedc: An update changes only the fields it receives.

  Changing one setting of a log, metric or trace stream, an SLO, an anomaly rule, a health-check assignment, a status page theme, the script sandbox policy and several other settings through the API, the assistant or a form could reset fields the caller had not sent to their defaults. Every update now leaves an omitted field as it is, at every depth. Stored data is unchanged.

  For plugin authors: `partialUpdate(schema)`, `mergePartialUpdate({ schema, current, update })` and `wholeValue(schema)` in `@checkstack/common` build and apply an update input.

  BREAKING CHANGES:

  - `defineSettings` has no `update` mode any more: the update procedure always merges the fields it receives. Remove `update: "merge"` or `update: "replace"`.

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

- fe5dedc: QA fixes for the system hub, status pages, dashboards and embeds. The system Overview of an unmonitored system offers "Set up monitoring" steps, an empty Signals tab explains how to link a stream, and the Dependencies editor shows each system's real status next to its name. Save summaries no longer quote an "untitled" placeholder, and the preview drawer reads in plain words. Imported systems show a readable source instead of host and entity reference in Recent changes. Status pages use "address" and "blocks" everywhere, list full addresses with a copy action, and public times show their time zone. A fresh query explorer opens on a system. The embeds settings and Backstage pages use plain names ("Backstage entity tab", "LDAP distinguished name").
- fe5dedc: Harden regular expressions against polynomial ReDoS (CodeQL js/polynomial-redos). Every regex that could backtrack super-linearly on long user or external input (chat titles, template spans, filter expressions, markdown links and tags, email checks, GitHub `Link` headers, YAML comment lines, syslog and log-number parsing, update messages, stack frames, RCON status lines, Telegram markdown, base64 padding and slugs) is rewritten as an equivalent linear regex or a small scanner. Results are unchanged for the input each call site receives; each rewrite is pinned against the original regex by differential tests and guarded by a timing test on a long adversarial input.

  `@checkstack/common` adds `trimChars`, `trimCharsStart`, `trimCharsEnd` (linear trimming of a character set) and `replaceMarkdownLinks` (a linear `[label](target)` replacer). `@checkstack/usage-reporting-common` adds linear stack-frame helpers (`lineColumnTailStart`, `lastLineTerminatorBefore`, `isRegexWhitespace`, `isLineTerminator`).

- fe5dedc: Adopt the shared `@checkstack/ui` components in the triage, dashboard, dashboards, status page and Backstage screens: option cards, radio groups, segmented filters, icon buttons, copy buttons, panels, fact lists, tables and relative times replace hand-rolled markup, and the public status page `Section` and back link now draw with the kit. Counts in the Home verdict and coverage lines use the shared locale-aware number formatter instead of a hard-coded `en-US`. The Home verdict and fleet health severity filters are now a segmented control: the accessible names read "Down 1" instead of "Show only down systems".
- fe5dedc: Shared UI kit gaps closed and their workarounds removed. `@checkstack/ui`: `SegmentedControl` (plain single choice) is a real radio group (`role="radiogroup"`/`radio`, one tab stop, arrow keys) with a per-option `ariaLabel`; `ListboxOption` is keyboard reachable and operable (click, Enter, Space), takes `trailing`, `onHover`, `multiline` and `managedFocus`; `FormError` gets `live={false}` for error values in table cells; `OptionCardGroup` gets an `action` mode, `descriptionAs` and keeps a group whose value matches none of its cards tabbable; `Chip` gets `tone`, a non-toggle `onClick` (popover trigger) and forwards its ref and props; `Subheading` takes `id` and `tabIndex`; `Panel` can render as `article`; `RadioGroupItem` takes `id`; `Disclosure` takes `disabled`; `DropdownMenuItem` takes `ariaLabel`; `Button variant="link" size="inline"` is inline-flex when it holds an icon; new `RowButton` for list rows that are one button. Call sites in the command palette, automation, secrets, health checks, catalog, dashboards, logs, voice, tips, triage, the maintenance and announcement editors now use them. Maintenance window labels and the announcement schedule summary render in the display time zone, and the UI-kit guard now also scans plain `.ts` logic modules for date-fns formatting and hard-coded locales.
- fe5dedc: Labels and descriptions on plugin definitions (routes and IA, settings pages and sections, slots, registry definitions, access resources, rules and capabilities, tour chapters, dashboard blocks, GitOps spec docs) are now `Text`: a plain string or a `MessageRef` made with the new plugin-scoped `defineMessages`. Adds `resolveText`, `resolveOptionalText` and `isMessageRef` to `@checkstack/common` and `useText` / `TextResolverProvider` to `@checkstack/frontend-api`. Consumers (sidebar, breadcrumbs, command palette, settings search, tour, API and AI output) resolve Text; persisted ids and API output stay unchanged. The incident, maintenance, catalog and navigation plugins declare their labels with `defineMessages`. The docs index is regenerated for the new Translatable labels sections.
- fe5dedc: A custom time range reads as words ("30 days ago to 20 days ago", or two dates) in the top bar and on dashboards instead of "now-30d → now-20d". On a phone the button says "Custom".

  BREAKING CHANGES:

  - `describeTimeRange` needs `formatInstant`, which writes a fixed date. Pass `formatDateTime` from `@checkstack/ui` in a frontend.

- fe5dedc: Dashboard building blocks are checked against their schemas.

  - `ai.exampleQuery` of a data source spec is typed as the spec's query type (`DataSourceAiGuide<Q>`).
  - Visualization specs declare `defaultOptions`, typed as the input of `optionsSchema` (`defineVisualizationSpec`); the built-in defaults live in the shared spec and the frontend reads them from there.
  - The backend registers data source blocks through `eraseDataSourceBlock`: the wall-screen snapshot reader gets the stored query parsed with the data source's `querySchema` (defaults applied) instead of an unchecked cast.

  BREAKING CHANGES:

  - `defineDashboardVisualization` requires `optionsSchema`, and `defaultOptions` must match its input type.
  - `DashboardVisualizationSpec` requires `defaultOptions`.

- fe5dedc: Wall screens show the custom series names of a panel. Choosing auto refresh "Off" works on a dashboard with a default refresh interval. A status panel limited to problems says "All clear" only when there is status data, and "No status data" otherwise.
- fe5dedc: The sidebar shows a chevron on the active group too (group toggles use `useDisclosure`, so `aria-expanded` and `aria-controls` are real) and the active group can be folded for the current visit. Three settings pages no longer repeat their title in a section card (Announcements, Secrets, Wall links). A sortable dashboard table header is a real button with `aria-sort`, and the automation "Continue on error" toggle is a labelled checkbox. Every other clickable `div`/`tr`/`span` is either operable from the keyboard or carries a `clickable-ok:` justification, enforced by `bun run check:disclosure`.
- fe5dedc: Folding is one feature of `SectionCard`, and a section that folds can always be unfolded and folded again. `SectionCard` gains `collapsible` (with `collapsed`, `defaultCollapsed`, `onCollapsedChange` and `summary`): the title becomes the one toggle button, with a chevron, a real `aria-expanded` and `aria-controls`, and focus stays on it. A folded section is just its header (the summary replaces the meta line). Home keeps the user's fold choices in a map the data never rewrites, so a refetch or a new attention state no longer undoes them, and a section can be folded even while Home is green.

  `@checkstack/ui` also adds `useDisclosure` and `Disclosure` (controlled or uncontrolled, always a way back to closed), `ClickableCard` (a named, focusable group; Enter and Space open it; nested controls keep their meaning) and `isOwnControl`. `DataTable`'s `onRowClick` no longer fires from a click on a link, button or field inside the row (nor from a portal'd menu), so rows need no `stopPropagation` wrappers. `PageLayout` gains `createAction` and `EmptyState` / `ListEmptyState` gain `ownsCreateAction`: while an empty state that carries the create call to action is on screen the header copy is hidden, so "Create X" is offered once (`useCreateActionScope` does the same for a section with its own header). The "More options" toggle of forms folds even when a hidden field has an error (it then says "Has errors"). A searchable options field is a combobox (`role="combobox"`, listbox of options), the action card's toggle label and state come from one value, and the triage table reuses the shared `isOwnControl`. The triage queue freezes each row's default expansion at first sight, so a refetch that moves the group count across the limit no longer flips rows nobody touched.

  BREAKING CHANGES:

  - `@checkstack/ui` no longer exports `CollapsedSectionRow` or `CollapsedSectionRowProps`. Render a `SectionCard` with `collapsible`, `collapsed`, `onCollapsedChange` and `summary` instead; it keeps the same footprint and its title is the toggle.
  - `HomeSectionContext` (`@checkstack/frontend-api`) changes from `{ collapsed: boolean; expand: () => void }` to `{ collapsed: boolean; setCollapsed: (collapsed: boolean) => void }`. Pass `collapsed` and `onCollapsedChange={setCollapsed}` to a collapsible `SectionCard`; a section no longer renders a separate collapsed row.
  - `HomeGetStartedView` (`@checkstack/tips-frontend`) takes `onCollapsedChange` instead of `onExpand`, and `DashboardAnnouncements` (`@checkstack/announcement-frontend`) takes `onCollapsedChange` instead of `onExpand`.

- fe5dedc: UI sweep fixes. Incidents, Maintenance, Systems, Systems > Groups and Environments, Automations, Dashboards, SLOs and Installed plugins offer their "create" action once: the empty state carries it and the page header no longer repeats it (and the empty state's copy now matches the header's: "Report incident", "Schedule maintenance", "Add system", "Add group", "Add environment"). The system "System status" banner keeps one link when its incident reference and its "Open INC-1" button went to the same place. The metric browser no longer says "N series series". Automation groups the user folded stay folded across refetches and filters (the accordion is controlled, no data key). An open trace is read from `?trace=`, so browser Back and Forward open and close it. Disclosure toggles of notification threads, channel settings, query editors and log rows report `aria-expanded`; the mobile cards of a system's incidents and maintenance and of automations are keyboard-operable `ClickableCard`s; the automation records section no longer puts a link inside `<summary>`.

  `@checkstack/test-utils-frontend` adds `disclosureContract` (the behavioural contract of every fold: real `aria-expanded`, one click is one toggle, a way back, focus stays, the state survives a re-render with new data), `expectNoDuplicateActions` / `findDuplicateActions` (no two controls in one landmark share an accessible name or an href; also exported from the Playwright entry) and re-exports `fireEvent`. `bun run check:disclosure` fails on a literal `aria-expanded`, a single Accordion without `collapsible` and an Accordion with a `key`.

- fe5dedc: Lists, links, buttons and settings pages look and read the same everywhere:

  - Lists have the same columns in the same order, one pencil and one red bin, "Any status" in filters, "Search incidents" in search boxes and a count above the list. A list that is all a page shows has no card around it.
  - Links are blue and underlined. No text is smaller than 12px.
  - Settings pages end with one "Save changes" button, off until something changed.
  - The environment switch in the top bar shows only on pages where it changes something.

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

- fe5dedc: A table filter can be a searchable list (`kind: "search"`), and a disabled filter shows its reason next to it. A `FactList` with a wide label column puts the label above its value on a phone. The result diff compares two runs in one sentence. While a tip banner is visible, the light bulbs of single tips stay away. Links inside the app no longer carry the "opens in a new tab" icon.

  BREAKING CHANGES:

  - `Pagination` requires `noun`, so a total never reads "3 items".
  - `TimingChange` is no longer exported, and `diffResultEnvelopes` returns no `timings`.

- fe5dedc: Nothing about access changes any more without "Save changes" or a question that says who loses what.

  - Users and applications: roles are chosen in one dialog, "Edit roles". Making somebody an administrator asks first.
  - Teams: removing a member, a system or a role asks first and names the people who lose access, and whether you lose it yourself. The team page says "Other things this team can change" and "What members may create".
  - Roles: the editor shows permissions by area with the levels See, Edit, Manage and Administer. A role that allows nothing says so.
  - "Guest access" is now "Visitors": a list of choices and one "Save changes".
  - "MCP server" moved out of Sign-in to its own page "AI tools" (`/settings/ai-tools`). The old address redirects.
  - "Who can manage this" and "Owning team" are the names everywhere, and teams with access through a system are listed first.
  - API tokens and link requests use the shared list, with cards on a phone. Sessions say "Sign out", connected apps "Disconnect".

  BREAKING CHANGES:

  - `TeamAccessEditor` needs `subject`, the words for the thing its questions name. `inheritedFrom` replaces `inheritsAccessFrom`.
  - `ScopeToTeamAction`, `BulkScopeToTeamAction` and `ScopeToTeamDialog` need `noun`.
  - `ResourcePickerCombobox` takes `value` and `onValueChange`.

- fe5dedc: One create verb per flow: the button that opens a create and the dialog it opens say "New <thing>" or "Add <thing>"; "Create" is only the submit. A list's empty state carries the one create button.
- fe5dedc: One status per system and one status vocabulary.

  - An incident never improves a down system: checks fold into an incident only when it is at least as bad, and the system hub combines the triage verdict with the measured check health, so Home, the Systems list and the system page agree.
  - Triage counts a source as checked for a team user holding a grant on any object of its type, so Home no longer says their own team's checks are not visible.
  - Status words come from `STATUS_WORD` everywhere (Up, Degraded, Down, ...), including the Home summary strip ("21 up") and the catalog, incident and automation labels.
  - A fresh install's Home says there are no systems yet and links to Systems instead of "All systems healthy"; `ProblemsList` gains `emptyVariant` ("state" or "line").
  - Home's task strip uses as many columns as it has tasks and each linked task names its action ("Open the failed run").

- fe5dedc: Pages and connection tests say in plain words what went wrong. Public status pages and public dashboards say that they are not available right now, without the reason. The SLO list and the delivery attempts load with the outline of a table instead of a spinner. The storage, telemetry and download tests no longer answer with system codes. The environment switch stays when the list of environments cannot be loaded, so you can still go back to all environments.

  `renderPlugin` lets only a signed-in persona read the raw text of an error, as the app does.

- fe5dedc: Forms and editors say what they need and leave your data alone.

  - After a failed save every empty field says what to enter or choose, and the save bar names the first one and goes there. Before that nothing is red.
  - Opening a record no longer shows it as changed, and nothing is written until you save. This also covers records that were saved before a setting existed.
  - A field that may stay empty shows "Optional" after its label, once, in the same way everywhere.
  - Sign-in, registration, password and profile forms report a missing or wrong value in red text under the field, not in the browser's own message.

- fe5dedc: Detail pages show the status next to the name and the main button at the right: "Resolve" for an incident and "Complete" for a maintenance moved into the header. Pages of missing objects say what is missing and lead back to its list. The "New" button of the log, metric and trace streams, the assistant skills and the health checks is in the page header, and only in the empty state while the list is empty. Texts that send you to a settings page are links. `ResourceOwnerBadge` takes `empty`, the text to show when no team owns the object; the page of a secret says "No owning team" instead of nothing.

  BREAKING CHANGES:

  - `AccessRequestHint` was removed from `@checkstack/auth-frontend`. A closed page says itself which right opens it and whom to ask.

- fe5dedc: Links are blue and underlined without hovering. Status labels use `StatusBadge`, and long values wrap at a space where they can. On a phone, the incident and maintenance cards show Resolve and Complete as labeled buttons and keep Delete in the menu. Buttons that open a menu show a chevron. Run steps and test calls name their kind and status in words.
- fe5dedc: Menus in a popover are announced as a menu with a name, and the arrow keys move between their items.
- fe5dedc: The same sentence reads the same everywhere.

  - Questions: "Delete Payments?", what is lost, "This cannot be undone.", and a button that repeats the verb. Delete, Remove, Revoke and Disconnect are used for what they mean.
  - "Could not load the systems.", "Enter a name.", "Choose a system.", "Changes saved.", "Team created." and "Could not delete the team" have one form each.
  - "New" opens an editor, "Create" saves it, "Add" puts an existing thing on a list. An editor is titled with the name of the thing it edits.
  - A missing value is a dash everywhere, with "No value" for screen readers.
  - Error messages end with a full stop, and all text is American English.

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

- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [b70153d]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
  - @checkstack/ui@2.0.0
  - @checkstack/frontend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/triage-common@1.0.0
  - @checkstack/auth-frontend@1.0.0
  - @checkstack/catalog-common@3.0.0
  - @checkstack/triage-frontend@1.0.0
  - @checkstack/auth-common@1.0.0
  - @checkstack/dashboards-common@1.0.0
  - @checkstack/tips-common@1.0.0

## 0.1.1

### Patch Changes

- Updated dependencies [664bcd2]
  - @checkstack/auth-frontend@0.20.0
  - @checkstack/auth-common@0.21.0
  - @checkstack/catalog-common@2.10.2
  - @checkstack/dashboards-common@0.1.1

## 0.1.0

### Minor Changes

- 4df3788: Dashboards get freely sized widgets and layout elements.

  - Widgets keep the size you give them. `WidgetPanelOptionsSchema` adds `height` (`auto` fits the content, `fixed` keeps the resized height and scrolls inside); resizing a widget's height in edit mode switches it to `fixed`, and a **Fit / Fixed** toggle in its edit header switches back. Widgets can be resized down to 4 of 24 columns.
  - New built-in **Section header** (`dashboards.section`) and **Divider** (`dashboards.divider`) panels, added from a single **Add** menu (Panel, Widget, Section header, Divider).
  - `DashboardVisualizationMetadata` adds optional `minSize` and `chrome: "card" | "none"`; chromeless visualizations render straight onto the dashboard. `VisualizationProps` adds optional `title` and `description`.
  - The shared Tailwind preset (`@checkstack/frontend`) now includes `@tailwindcss/container-queries`, so components can lay out for their container (`@container`, `@md:...`).
  - The start-page widgets (system health, recent activity, welcome tip, announcements, upcoming maintenance) adapt to their widget's width, from full page to a sixth. `SectionHeader` wraps its actions under the title instead of squeezing it, and `TerminalFeed` truncates its title and tightens its text in narrow containers.

- 4df3788: Add system dashboards: Grafana-style dashboards built per catalog system. A 24-column drag-and-resize grid of panels, each fed by one or more queries against pluggable data sources and drawn by a pluggable visualization (time series with drag-to-zoom and legend stats, stat, gauge, bar gauge, table, logs, status and markdown text). Dashboards share a URL-driven time range (`?from=now-6h&to=now&refresh=30`) with quick ranges, custom ranges, zoom out and auto refresh, open panels full screen via `?viewPanel`, and export to and import from portable JSON. A "Service overview" starter template and a Dashboards card on the system page help you get started.

  Extensibility: `@checkstack/dashboards-common` defines the `DashboardDataSourceSlot` / `defineDashboardDataSource` and `DashboardVisualizationSlot` / `defineDashboardVisualization` contracts plus the time-series, table and logs data-frame model. Panel data is fetched in the browser by each contributing plugin's own client, so it is always authorized as the viewing user. The backend stores only layouts (`plugin_dashboards.dashboards`), filters every read to dashboards the caller may read on systems the caller may read, gates creation on managing the parent system (with team ownership), and deletes a system's dashboards when the system is deleted.

  Dashboards can also be **global** (no system): each query then picks its own system (`PanelQuery.systemId`). The start page becomes a configurable **home dashboard**: every start-page section is a **widget** (`dashboards.widget` panels, sized to their content) you can place on any dashboard, users pick their own home and admins set the organization-wide one (`getHomeDashboard`, `setMyHomeDashboard`, `resetMyHomeDashboard`, `setGlobalHomeDashboard`; stored in `plugin_dashboards.home_dashboards`), and customizing the built-in layout saves it as a global dashboard. Each dashboard has a **who can view** setting (`team`, `authenticated`, `roles` with `visibleRoleIds`, or `public`), enforced by the tested `canViewDashboard` on every read, with team ownership and grants managed from its settings. Public dashboards open at `/dashboards/public/<id>` without signing in via `getPublishedDashboard`, gated platform-wide by the new default-anonymous `dashboards.published.read` rule.

  In view mode, widgets size to their content row by row: panels side by side keep one shared height, empty widgets collapse, and nothing is re-packed out of the stored layout.

### Patch Changes

- 4df3788: AI agents (the chat assistant and MCP clients) can now build and edit dashboards. `dashboards.getBuildingBlocks` describes the grid, every visualization with its options schema, every registered data source with its query schema, an example query and the tools that find its ids, and the widgets. `dashboards.propose` validates a whole draft (panel types, options, queries, widget ids, grid bounds and overlaps), shows a layout picture and a per-panel diff for review, and creates or updates the dashboard through the contract on approval. A "Building dashboards" guidance section teaches the discover, draft, propose flow and layout conventions.

  Each dashboard data source's query schema now lives in its plugin's `*-common` package as a `DashboardDataSourceSpec` (`defineDashboardDataSourceSpec`), shared by the frontend and registered by the backend through the new `dashboardBuildingBlocksExtensionPoint`. Built-in visualization option schemas moved to `@checkstack/dashboards-common`.

  BREAKING CHANGES: `defineDashboardDataSource` now takes `{ spec, icon, defaultQuery, describeQuery, useQueryData, editor | loadEditor }`; move `pluginMetadata`, `id`, `label`, `description`, `produces` and `querySchema` into a spec in your `*-common` package. `createDashboard` and `updateDashboard` are no longer projected as AI tools; agents use `dashboards.propose`.

- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [f47e471]
- Updated dependencies [4df3788]
  - @checkstack/dashboards-common@0.1.0
  - @checkstack/ui@1.36.0
  - @checkstack/auth-common@0.20.0
  - @checkstack/auth-frontend@0.19.0
  - @checkstack/frontend-api@0.20.0
  - @checkstack/catalog-common@2.10.1
