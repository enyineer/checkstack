# @checkstack/frontend

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/ui@2.0.1
  - @checkstack/auth-frontend@1.0.1
  - @checkstack/command-frontend@1.0.1
  - @checkstack/frontend-api@1.0.1
  - @checkstack/signal-common@1.0.1
  - @checkstack/signal-frontend@1.0.1
  - @checkstack/status-page-common@1.0.1
  - @checkstack/status-page-frontend@1.0.1
  - @checkstack/triage-common@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: Porcelain redesign: Checkstack has a new look and a new navigation.

  BREAKING CHANGES:

  - The interface is redesigned in place: a flat, token-based visual language (`@checkstack/ui` 2.0.0), a new sidebar (Home, Systems, Monitors, Incidents, Explore, Automations, with Settings pinned at the bottom), a top bar with search, the environment picker, the Assistant and notifications, and breadcrumbs on every page. There is no switch back to the old interface.
  - Pages moved to flat-noun URLs (`/systems`, `/health-checks`, `/incidents`, `/settings/...`). Every old URL redirects to its new location, so bookmarks and links in notifications keep working, with one redirect hop.
  - All configuration lives under Settings, grouped as Personal, Organization and Platform.
  - Each system has its own page with tabs (Overview, Checks, SLOs, Incidents, Signals, Dependencies, Dashboards, Settings); the old system detail page and its editor dialogs are gone.

  Where things moved: see [Navigation changes](https://enyineer.github.io/checkstack/user-guide/reference/navigation-changes/) and the "Upgrading to the redesigned navigation" section of [Upgrading](https://enyineer.github.io/checkstack/user-guide/installation/upgrading/). Plugin authors: see [Information architecture](https://enyineer.github.io/checkstack/developer-guide/frontend/information-architecture/).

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

### Minor Changes

- fe5dedc: Single-package plugins: `checkstack.type: "plugin"` is ONE npm package whose `common`, `backend` and `frontend` parts live under `src/` and are exposed as the `./common`, `./backend` and `./frontend` entry points. The three-package form stays supported.

  - `@checkstack/common`: `installPackageMetadataSchema` accepts the `plugin` type (requires the three `exports`, rejects `checkstack.bundle`); new pure helpers (`PLUGIN_PARTS`, `backendEntryFile`, `frontendEntryFile`, `hasBackendPart`, `hasFrontendPart`).
  - `@checkstack/backend`: the loader imports a plugin's `./backend` entry point and the frontend asset route serves its built remote; one `plugins` row carries both, so no migration is needed and installed three-package plugins keep loading.
  - `@checkstack/frontend`: in-monorepo single-package plugins are discovered.
  - `@checkstack/scripts`: `doctor` audits the three parts of one package (new `layering` check), `plugin-pack` builds the frontend remote and writes one tarball to `.checkstack/pack/`, `bun run create --single`, and the single-package templates.
  - `@checkstack/dev-server`: `checkstack-dev` runs a single-package plugin with backend and frontend hot reload and co-loads its dependencies.
  - `@checkstack/drizzle-helper`: `checkstack-migrate-generate` reads `src/backend/schema.ts` of a single-package plugin.
  - `create-checkstack-plugin`: scaffolds one package by default; `--packages` scaffolds the three-package form.

- fe5dedc: Per-plugin API contract versions. Every plugin contract now carries its own version (default `1`, declared as `apiVersion` on the plugin metadata or `{ version }` on a second `createClientDefinition` / `rpc.registerRouter`) and is served at `/api/<pluginId>/v<N>/...` and `/rest/<pluginId>/v<N>/...`. The unversioned `/api/<pluginId>/...` and `/rest/<pluginId>/...` paths are a permanent alias of v1, so every existing client, 0.x URL and OAuth redirect URI keeps working. An unknown version returns a 404 that lists the versions the plugin serves.

  - OpenAPI (`/api/openapi.json`) is one document with versioned paths and `deprecated: true` flags.
  - The frontend client, backend `rpcClient.forPlugin`, the generated SDK and the AI/MCP tool calls address the versioned path of the contract they were built against.
  - New `meta.deprecated` on procedures, surfaced in OpenAPI, the SDK (JSDoc `@deprecated`), the API docs page and AI tool descriptions.
  - New `check:api-stability` / `generate:api-snapshots` guard (`api-snapshots/`) that fails when a procedure is removed or an incompatible schema change lands inside an existing contract version.
  - New policy page `developer-guide/architecture/api-versioning` and rule `.claude/rules/api-stability.md`; changesets are major-bump after 1.0.

- fe5dedc: A page you may not open offers a way back, like a page that does not exist: a button to the page above it (when you may open that one) and one to Home. `PageContextValue` has the new optional `parentPage` (`ParentPage`: label, address and gate) for it.
- fe5dedc: Problems moves out from under Incidents and becomes its own level-1 entry in the sidebar, between Monitors and Incidents (`IaNodes.problems`, `IA_LEVEL1`). URLs do not change (`/problems`, `/problems/:problemId`), so no redirect is needed. Plugins that listed a route under `IaNodes.incidents` are unaffected.
- fe5dedc: Home has two bands. The top band (the verdict, "Needs attention") is always shown; the lower band folds each section to one line while Home is red (any Down or Degraded system, or an active incident), hides the sections the user turned off, and ends with a "Customize home" menu. The shell reads the red state, the saved layout and the previous visit from small reporter hooks, so it imports no domain plugin.

  `@checkstack/frontend-api` adds `HomeAttentionInsertSlot`, `HomeVerdictWarningSlot`, `useHomeAttention` / `useReportHomeAttention` / `useReportHomeAttentionState`, `useHomeLastVisit` / `useReportHomeLastVisit`, `useHomeLayout` / `useReportHomeLayout`, and an environment name directory (`useReportEnvironmentDirectory`, `useEnvironmentDirectory`; the catalog's environment picker reports it). `HomeSectionMetadata` gains `band`, `title` and `hideable`. `@checkstack/ui` adds `CollapsedSectionRow`, the one-line form of a collapsed section. The catalog fills the new `TriageOwnerAssignSlot` with the "Assign" link of an ownerless row.

  BREAKING CHANGES:

  - The context of `HomeSectionSlot` changes from `undefined` to `HomeSectionContext` (`{ collapsed: boolean; expand: () => void }`). A filler that declared no props keeps working; a filler that type-checks its props against the slot must accept the new context. Migration: a lower-band section reads `collapsed` and renders ONE `CollapsedSectionRow` (its `title`, a short summary, `onExpand={expand}`) instead of its body, and still renders nothing when it has nothing to say.
  - Sections are in the top band by default. Declare `band: "lower"` (with a `title`) to be collapsible and hideable. Home's former top cards for announcements and the welcome tour are now lower-band sections; `HomeTopSlot` remains for cards that must sit under the title (the guest sign-in card).

- fe5dedc: Save the Home view (Triage | Dashboard) and the triage scope (Starred / My teams / All) per user on the server instead of per browser.

  - `triage.getHomePreferences` / `triage.setHomePreferences` (own row only, AI-exposed) backed by the new `triage_home_preferences` table (new migration, removed with the user).
  - A `?view=` / `?scope=` link still overrides for that visit but no longer overwrites the saved choice; only the switches save.
  - The first signed-in load imports the old localStorage choices once when nothing is saved, then stops reading localStorage.
  - The Home sidebar badge and the favicon follow the SAVED scope (not the URL), so they agree across devices. Home renders a skeleton until the saved preference resolves, so the scope switch no longer flashes every scope.
  - Not breaking relative to 0.x (new in 1.0): `checkstack.home.view` / `checkstack.home.scope` in localStorage are no longer read after the one-time import, `selectHomeView` takes `saved` instead of `stored`, and `@checkstack/frontend` now depends on `@checkstack/triage-common`.

- fe5dedc: Home is one page instead of two views. It stacks every `HomeSectionSlot` section the visitor may see, ordered by `order`: what needs attention first (triage, order 0), then the dashboards the user pinned (order 100). Announcements set to show on the dashboard now appear as cards at the top of Home, and stay available as a dashboard widget.

  BREAKING CHANGES:

  - `HomeViewSlot`, `HomeViewMetadata` and `HomeViewContext` are removed from `@checkstack/frontend-api`, and with them the "Triage | Dashboard" switch and `?view=`. Contribute a `HomeSectionSlot` section (`{ id, order?, accessRule? }`) instead.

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

- fe5dedc: A page that loads shows the outline of its content instead of a spinner. `PageLayout` takes `loadingKind` ("table", "cards", "detail" or "form"; "table" is the default). When access cannot be checked because the server does not answer, the page says so and offers "Try again now".
- fe5dedc: Switch the app shell to document (page) scrolling below the `lg` breakpoint (1024px) so mobile and tablet browsers collapse their toolbars, support tap-status-bar-to-top and pull-to-refresh, and restore scroll on back/forward. The shell is `min-h-dvh` there, `<main>` no longer scrolls, and the top bar is `position: sticky` (opaque, pinned under the top safe-area inset; `--shell-top-offset` is its bottom edge). From `lg` up the layout is unchanged (fixed sidebar, scrolling `<main>`). New `ShellScrollRestoration` remembers each history entry's position, restores it on back/forward once lazy content is tall enough and starts a new page at the top (BrowserRouter has no `<ScrollRestoration>`). Pages that fill the viewport (`PageLayout fillHeight`) get a definite height of the viewport minus the top bar below `lg`. The boot loader mirrors the new mobile layout so the hand-off does not jump. From `md` to `lg` the sidebar stays pinned beside the page (sticky, one screen tall, own scroll) and a docked right panel pins under the top bar. The top safe-area inset is applied once by the shell root (the pinned bar sticks at the inset over a fixed backdrop), so banners never double it. Kiosk mode keeps its fixed frame. Adds the `scripts/shell-scroll.guard.test.ts` guard and a Playwright spec for both contracts.
- fe5dedc: Plugin authoring gets typed registration helpers.

  New: `env.registerJob`, `env.registerWorker` (with a typed `enqueue`), `env.onUserDeleted`, `registerInit({ clients })` with `optional(...)`, `notFound` / `orThrow`, `meta.emits` with `emitsSignal`, and `createMockRpcClient` / `mockApi` / `mockClient` in `@checkstack/test-utils-backend`. Queue names, consumer groups, recurring-job keys, signal ids and hook ids are unchanged.

  BREAKING CHANGES:

  - `@checkstack/signal-common`: `createSignal` requires `scope` (`"plugin"` or `{ resourceKey }`). Add `scope: "plugin"` to keep today's behavior.
  - `@checkstack/frontend-api`: the `signals:` registry on `createFrontendPlugin` is removed. Invalidation derives from the `resourceKey` in the signal envelope; delete the registry.
  - `@checkstack/auth-backend`: `authHooks.userDeleted` is removed. Use `env.onUserDeleted(handler)`.
  - `@checkstack/automation-backend`: `ActionDefinition.requiredAccessRules` takes access rule objects instead of qualified id strings, and `connectionProviderId` is typed `<pluginId>.<providerId>`.

- fe5dedc: The host logs the plugin, package and both versions when a federated plugin was built against a shared dependency version the host does not provide. The host Vite config uses `defineFederationHost()`.
- fe5dedc: Installed plugins can be upgraded and downgraded in place, and a broken one never stops the platform.

  What operators notice, with nothing to do:

  - Installing a newer or older version over an installed plugin replaces it on every instance without a restart. The preview says "Upgrade ... from 1.0.0 to 1.1.0", the data is kept, and the old version keeps running when the new one does not start.
  - Events and jobs that arrive while a plugin is being replaced wait for the new version. An uninstall discards them and cancels the plugin's schedules. A version that renames the plugin takes the data along, and gives it back when it does not start.
  - An id an installed plugin had before stays reserved while that plugin is installed, so nobody else can take over data an administrator still has to decide about.
  - The Plugins page shows per plugin whether it runs on every instance, why not, and a link to the explanation. A success message appears only when the plugin really runs. The API says the same: `pluginmanager.install` answers `success: true` only when every running instance runs the new version, with `change`, `version`, `previousVersion`, `instances` and `pendingInstances` as the details.
  - A plugin that cannot be restored, loaded, migrated or initialized is left out together with the plugins that need it. Before, some of these kept Checkstack from starting.
  - A plugin can no longer take the id of a built-in or another installed plugin, and an uninstall never drops a schema that belongs to somebody else. When a release brings a built-in plugin with the id of an installed one, the installed plugin's tables are moved to a schema of their own, nothing is deleted, and the Plugins page says what to do.
  - A plugin made of several packages is restored correctly after a container restart, and uploading a package again no longer damages the installed one.

  BREAKING CHANGES:

  - `registerCleanup` and the `pluginDeregistering` hook receive a third `reason`, `"upgrade"`: another version of the plugin takes over. Stop what runs in the process and keep shared data.
  - `env.registerRouter` is removed. Use `rpc.registerRouter`. A second router for one API version is an error.
  - `os` and `baseContractBuilder` are no longer exported from `@checkstack/backend-api`. Build routers with `implementContract`; the host refuses any other router, because its procedures would run without authorization.
  - `registerExtensionPoint` must be called from `register()`.
  - A plugin whose contract team-scopes a resource it never registers with `env.registerResource` no longer starts.
  - `createTestPlugin` runs the same checks as the host, so a plugin that would not start fails its test.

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

- fe5dedc: Porcelain app mark and live worst-status favicon.

  - `@checkstack/frontend-api`: new `AppStatusSlot` (`core.layout.app-status`). Plugins render a filler that reports a `StatusKind` per source id; the host aggregates the reports into the favicon and title prefix.
  - `@checkstack/frontend`: the header uses the new `AppMark`; the static favicon is the ink mark with a dark-mode variant; the shell swaps the favicon for the worst reported status (down, degraded, maintenance) and prefixes the document title.
  - `@checkstack/healthcheck-frontend`: contributes the health-based `AppStatusSlot` filler (worst health across readable systems).
  - `@checkstack/status-page-frontend`: public status pages without a custom logo show the overall status in the favicon.
  - `@checkstack/about-frontend`: the About hero uses `AppMark`.

  Upgrade notes (not a breaking change to any package API):

  - the favicon and document title now change while the app is open when a system is degraded, down or in maintenance.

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

- fe5dedc: Porcelain: remove the aurora layer and glass effects.

  - The app shell renders on the plain `ground` colour with an opaque `surface` header (no ambient aurora blobs, glow grid, header shadow or backdrop blur).
  - Page headers no longer render the aurora-gradient icon or the gradient hairline; `PageHeader` / `PageLayout` `icon` is now optional and ignored (`leading` still renders before the title).
  - `TimeSeriesChart` draws a flat cobalt line over a 10% area tint and a muted p95 envelope; dashboard series use the categorical chart tokens only (no status hues), status colours use the Porcelain status tokens, and log levels map fatal/error to down, warn to degraded and the rest to muted.
  - Backdrop blur is gone from the command palette, the code editor's popout button, the search dialog footer and the dependency map (opaque `bg-card` panels instead). Violet / purple / teal literals are replaced with cobalt `link` or muted tokens (dependency handles and legend, API docs schema references, metric exemplar markers). The About hero is a flat bordered panel.

  BREAKING CHANGES:

  - `AmbientBackground` is removed from `@checkstack/ui` (no replacement: render on `bg-background`).
  - `PageHeader` no longer renders `icon`.

- fe5dedc: Porcelain foundation: new design tokens, Tailwind preset and self-hosted fonts.

  - Token values are defined once in `@checkstack/ui`'s `src/tokens/porcelain.ts` (light and dark) and rendered into `themes.css` (`bun run --filter '@checkstack/ui' generate:tokens`; a test fails on drift). A contrast test asserts every text token reaches 4.5:1 and every graphic / input token 3:1 on surface, ground and inset in both themes.
  - New token names: `ground`, `surface`, `inset`, `ink`, `ink-contrast`, `muted-ink`, `border`, `border-strong`, `input`, `link` (cobalt), `selection`, `hover`, `status-{up,degraded,down,maintenance,nodata,neutral}` with `-text` and `-foreground` variants, `chart-1..6`, `shadow-float`. Tailwind: `bg-ground`, `bg-inset`, `text-ink`, `text-ink-muted`, `text-link`, `bg-selection`, `border-border-strong`, `text-status-up-text`, `shadow-float`, `text-kpi`, `text-wall`, utilities `.numeric`, `.unit`, `.hatch`, `.focus-ring`.
  - New exports: `focusRing`, `porcelainTokens`, `porcelainCssVariables`, `contrastRatio`, and the `@checkstack/ui/tailwind-preset` theme (the frontend preset now re-exports it with its plugins).
  - Fonts: Atkinson Hyperlegible Next (UI) and Atkinson Hyperlegible Mono (identifiers, numbers, code - including the Monaco editor) are self-hosted from `@fontsource` (SIL OFL 1.1). The production build preloads only the latin 400 and 700 faces.

  BREAKING CHANGES:

  - Tokens change globally (there is no opt-in scope). Legacy names stay but are re-pointed: `--primary` is now ink (no longer violet), `--ring` is cobalt, `--accent` stays the neutral hover tint, `--info` / `--status-info` are neutral grey (never blue), `--success` / `--warning` / `--status-ok` / `--status-warn` use the AA text variants, `--surface-2` equals `--surface`.
  - The `aurora` colours (`--aurora-1..3`, Tailwind `aurora-*`) and the `.aurora-blob`, `.ambient-grid*`, `.aurora-icon-stroke` and `aurora-float-*` CSS are removed.
  - The preset overrides the type scale (`text-sm` 13/18, `text-base` 14/20, `text-2xl`/`text-3xl` 26/32), maps `font-semibold` to 700, clamps radius (`rounded` / `rounded-md` 4px, `rounded-lg` and larger 6px) and removes resting shadows (`shadow-sm`, `shadow`, `shadow-md` render nothing; `shadow-lg` and larger share one floating shadow). Every plugin built with `@checkstack/frontend/tailwind-preset` picks this up.
  - Density tokens are re-based on the 4px grid (`--d-row` 40/32px, `--d-card-r` fixed at 6px).

- fe5dedc: Adopts the required plugin titles, access rule labels, automation categories, collector instance nouns and required problem stories (see the BREAKING CHANGES changeset `problem-story-required-names`): every plugin declares a title, a resource label and (where it contributes problems) a story on each bad report, and health-check stories name their entries in the collector's own noun. Stream health checks link to their stream from the problem story.
- fe5dedc: Final pre-1.0 UI QA sweep. Dialog footers use the shared `DialogCancel`; the health check and satellite lists keep one visible action and move the rest into a row menu; percentage charts are capped at 100; detail pages that cannot find their record name what is missing; the system health status-page widget now publishes its public system labels (`defineWidgetType` accepts and forwards `publicSystemLabels`).

  Shared components: one clock convention everywhere (a 12-hour clock has no leading zero and a screen never mixes 12h and 24h; new `formatClockTime` and `formatWeekdayDateTime`), a date-only mode for `DateTimePicker`, `AccessDenied` with a clearer title and a way back to Home, a single-item breadcrumb trail is hidden, the save bar of a settings page built on the create kit reads "No changes" until something changes, the connector enable switch sits on the right, key-value rows stack on phones, sheet close buttons show a focus ring only on keyboard focus, and the Explore and Monitors hubs describe each card. `SettingsForm` no longer claims a never-saved secret is stored (new optional `storedSecretFields`).

  `SettingsForm` shows a secret as stored only when it is listed in the new `storedSecretFields` prop; callers that relied on every secret reading as stored must pass the stored keys.

- fe5dedc: Plugin-defined ids are shown by their display names everywhere. New display-name namespaces: `plugin` (pluginmanager-frontend, backed by the new `pluginmanager.getPluginTitles` procedure), `automationTrigger`, `automationAction` and `artifactType` (automation-frontend), `notificationStrategy` (notification-frontend), `resourceType`, `accessRule` and `authProvider` (auth-frontend).

  Raw ids no longer appear in automation run details, the trigger and template owner badges, the role editor, linked-account requests, team resource grants and coverage, resource pickers, delivery attempts, log pattern chips, storage backend labels, dashboard "not installed" messages, satellite readiness and the cache runtime panel. Home sections require a title. The `checkstack/no-raw-id-display` lint rule now flags `IdText` used as a definition label and names guessed from ids, `renderProblemEvidence` fails when a renderer prints a plugin-defined id, and the E2E id-leak scanner flags `<pluginId>.<slug>` text.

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

- fe5dedc: System hub follow-ups.

  - Automations tab on the system page: the automations that acted on the system and their latest runs, linking to the run page. It reads `automation.listRunsForSystem` (post-filtered per automation, so team-scoped readers only see automations they can read) and is only shown when there is something to see.
  - Shared "add the first X" empty state for configurable hub tabs: `SystemTabMetadata.emptyState` (title, description and an `actionId` naming a `SystemActionsSlot` entry as the call to action, gated by that action's own access check). Health checks and SLOs declare it, so a manager never sees a blank tab.
  - Breadcrumb names the system's group (Systems > group > system; the first group by browse order) through the new `useBreadcrumbInsert` hook. (Not breaking, new in 1.0: `PageContextController` gained a required `setInsertedCrumbs`.)
  - `?kind=maintenance` on the Incidents tab scrolls to and focuses the Maintenance section.
  - The hub's banner status now comes from triage on the backend too: `catalog.getSystemSituation` uses the system's triage group status when the caller may read it (contributors keep per-environment statuses and stay in charge when triage has no opinion or is denied). `SystemHubPlatformClients` gained `triage`; `SituationStatusSource.read` now receives `clients` and may return `null`.
  - The Assistant receives a one-line situation summary (status, open incident, breaching SLOs) with the page subject (`PageSubject.summary`, `ChatPageSubject.summary`).

- fe5dedc: The shell shows a right-hand panel that declares `mobilePresentation: "bottom-dock"` as an opaque, non-modal card at the bottom edge below `lg` (no backdrop, at most 45% of the viewport, safe-area aware, collapsible to one row, Escape closes), and pads the page by the dock's height so nothing hides behind it. It provides `useShellNavigation()`: revealing a sidebar entry opens the phone navigation drawer and unfolds the group that holds the entry (without touching the person's saved folds), and shows the full list instead of the 88px rail while the entry is revealed.
- fe5dedc: Frontend half of opt-in usage reporting. `@checkstack/frontend-api` gains two tiny generic buses so the shell never imports the plugin that measures it: a navigation-source marker (`markNavigationSource`, `markNavigationSourceFromClick`, `consumeNavigationSource`: the sidebar, breadcrumbs and command palette tag the navigation they cause) and a caught-errors bus (`reportCaughtError`, `subscribeCaughtErrors`: the shell and plugin error boundaries report the render errors they contain). `FindabilityEvent` gains `page.legacyRedirect`, emitted by the shell's legacy redirect route; the navigation plugin ignores it. All of it is a no-op without a subscriber.

  `@checkstack/ai-backend` contributes the "Usage reporting" guidance section (how an agent answers "what does Checkstack send?", always previews first and cannot change the level; consent is a human decision) with the other platform guidance, because `usage-reporting-backend` sits below it.

  The consent dialog is a required choice: it has no "Decide later" and cannot be dismissed until an administrator picks a level or "Don't share". Cross-origin "Script error." events with no error object are no longer fingerprinted.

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

- fe5dedc: The shell shows no breadcrumb row on routes outside the IA (`ia: { exempt }`: the sign-in flow and public pages), so the login page no longer shows the raw route id `auth.login`. A route without an `ia.label` never renders its route id as a crumb: the crumb is dropped and a dev-only console warning names the route.
- fe5dedc: The blocks of a public status page say each status once, with its own word and sign, keep numbers in line and wrap long names on a phone. Incidents and maintenances list the affected systems by the names the page shows, never by an id. The uptime block shows the current status and the days it covers, and a group is "Partial outage" when only some of its systems are down.

  The public page loads the parts it needs again when a first try failed, instead of staying without its blocks.

  A bar of the uptime block is one whole UTC day with today included, so it carries the right date. The block layout follows the width of the block, also in the narrow preview of the builder. The update category "Health & status changes" is called "Status changes".

- fe5dedc: System page polish. The "Depends on" rail rows show how long each upstream has been down ("down for 12 m"). `automation.listAutomations` takes an optional `systemId`, the Automations list filters on `?system=` (alias `?systemId=`) with a removable chip, and the Automations tab links to it. The Dependencies tab gets an empty-state call to action that opens the add form, gated on the dependency create capability. The group crumb links to the Systems list filtered with `?group=`, lists further groups in a "+N" popover (`PageCrumb.more`), and inserted crumbs sit right after "Systems" on deeper routes.
- fe5dedc: The platform frontends stop naming the plugins that contribute to them.

  BREAKING CHANGES:

  - `@checkstack/satellite-frontend`: `KNOWN_SATELLITE_CAPABILITIES` is removed and `toCapabilityBadges` takes `{ capabilities, described }`. Labels and explainers of advertised agent capabilities now come from the handlers that serve them.
  - `@checkstack/satellite-backend`: `SatelliteCapabilityRouter` gains `listAdvertisedCapabilities()`.
  - `@checkstack/status-page-frontend`: `PublicIncidentDetailView` and `PublicMaintenanceDetailView` are no longer exported; use `PublicEventDetailHost` (`kind` + `id`).

  Additive: `SatelliteCapabilityHandler.advertises` and the `satellite.listCapabilityDescriptions` procedure; the outcome `noun` (`defineOutcome`, `TriggerOutcomeInfo.noun`) replaces the editor's `entityKind.includes("incident")` branch (the incident outcomes declare `noun: "incident"`); `PublicEventDetailSlot` lets a plugin contribute a public detail page for its own item kind. api-snapshots (automation, satellite) were regenerated (additive).

### Patch Changes

- fe5dedc: Guest Home: the "Sign in to see your systems" card is hidden for anonymous visitors whose role holds "View issues", because they get the triage Home view instead. Guests without it keep the card. Adds unit tests for the selection logic.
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

- fe5dedc: Open pages refresh when the live connection comes back after an interruption, for example an update of the server or a proxy that closed it. Plugins installed or removed meanwhile appear or disappear without a reload.

  `@checkstack/signal-frontend` has a new hook `useSignalReconnected`.

- fe5dedc: Open pages keep refreshing on installations with very many health check runs. Before, a steady stream of runs could keep a health check or system page on its old state while it was marked as live. This also holds for a page whose data takes several seconds to load.
- fe5dedc: A default environment that is deleted is cleared for everyone who chose it. Pages ignore an environment that no longer exists or that you may not see, so Home does not report that all is well while it hides the problems of the other environments.

  `useReportEnvironmentDirectory` takes `undefined` while the list is not loaded.

- fe5dedc: Faster first load on slow links: inline small shared chunks (about 570 boot requests become about 190, with a build guard that fails if a singleton module is duplicated), `modulepreload` the App chunk and start the session request at HTML parse time (reused by the auth client, one request), load `rehype-raw` (parse5), Ajv and `fast-xml-parser` on first use, and align `lucide-react` to one version.
- fe5dedc: One seamless loader on page refresh. The static boot splash and the React `ShellSkeleton` used to be two unrelated loaders (a spinning ring, then a grey pulsing skeleton). Both now render the same markup and stylesheet from `src/boot/boot-shell.ts`: the real shell's frame (sidebar with the Checkstack brand row, top bar, page) with the Checkstack check drawing itself, over flat Porcelain placeholder bars. The handoff is pixel-identical, React continues the splash's animation phase, `prefers-reduced-motion` and the reduce-motion setting render it static, and `PageSkeleton` shares the same subtle pulse. `main.tsx` now flushes the first render synchronously before removing the splash.

  Public status pages paint the loader without the admin sidebar and top bar from the very first frame (an inline script reads the server-inlined bootstrap before paint), and the in-app "Reduce motion" choice stops the static splash's animation too, not only the OS setting.

- fe5dedc: Charts follow-up. `@checkstack/ui` gains `MultiSeriesChart` and `SeriesLegend` (any number of series, lines/areas/bars/stacked, threshold lines and bands, hover crosshair with a value-sorted tooltip, drag-to-zoom, one `<path>` per series with M4 decimation of huge series), a ten-hue categorical palette (`--chart-7..10`, `seriesStyle`, dashes past ten series) and `formatShare` (a non-zero share is never "0%"). The dashboard time series panel moves off Recharts onto it: round y ticks and round time ticks, a swatch per legend row and a keyboard-operable legend (buttons with `aria-pressed`, Show all). Health-check distribution tiles show the mini bar when collapsed, use thousands separators and `<0.1%`, and boolean tiles read "Yes · 98% of the time". The SLO trend gets a taller chart and a target label that stays readable over the line. Metrics signals charts format values with the metric unit. A display time zone (local, UTC or a named zone) applies to chart axes, tooltips and the shared date formatters (`useTimeZonePreference`, `TimeZoneBoundary`, `formatChartTimestamp`); the zone is named on every time axis.
- fe5dedc: Small buttons, chips, presets and switches keep their compact look on phones and tablets instead of growing into tall boxes, and text links that stand alone are now as easy to tap as buttons.

  For plugin authors, `@checkstack/ui` has three new classes: `touchTargetSmall` and `touchTargetTiny` for a small control with a border or fill, and `standaloneLinkClass` for a text link outside a sentence.

- fe5dedc: Slot metadata gates with one serializable `Gate`, the `?system=` filter has one helper set in `@checkstack/common`, and no frontend hard-codes an app path (every link goes through `resolveRoute`).

  BREAKING CHANGES:

  - `@checkstack/frontend-api`: slot metadata that used `accessRule` (`HomeSectionSlot`, `ShellRightPanelSlot` and the other gated slots) now takes `gate?: Gate`. `createSlot` rejects a metadata type carrying a bare `AccessRule`. Pass `gate: { anyRule: [rule] }` or `{ procedure }`.
  - `@checkstack/catalog-common`: system tab and `SystemSettingsSectionsSlot` metadata `readAccess` is renamed `readGate` and takes a `Gate`. `systemTabReadAccess` is removed; use the tab's `readGate`.
  - `@checkstack/telemetry-common`: `SignalsExplorerTabMetadata.access` is replaced by `gate: Gate` (the `{ procedure }` of the tab's multi-stream read).
  - `@checkstack/dashboards-common`: `EXPLORE_QUERY_PATH` is removed. Use `resolveRoute` with the dashboards explore route.
  - `@checkstack/automation-frontend`: `automationsForSystemHref` is removed. Use `systemFilterHref` from `@checkstack/common` with the automations route.

  `@checkstack/common` adds `SYSTEM_FILTER_PARAM`, `readSystemFilter`, `readSystemFilterName`, `writeSystemFilter`, `withoutSystemFilter` and `systemFilterHref`.

- fe5dedc: Remove dead frontend code and unused dependencies, and move the hand-rolled system pickers to `ResourcePicker`.

  - Helpers and components only tests or stories used are deleted, along with about 90 unused package dependencies.
  - `variant="outline"` buttons use `variant="secondary"`.
  - Stream system links, the status page environment filter, the wall-link system and team pickers and the automation state-entity picker are searchable `ResourcePicker`s. Stream links offer only the systems you may link, searched on the server.
  - Every global-only or type-scoped read goes through `useGatedQuery`, so a team-scoped user no longer triggers a request that always returns 403 (automation editor registries and templates, status page widget types, secrets, platform notification defaults, trace stream picker, dashboards, telemetry source types and bindable streams).

- fe5dedc: Runtime-installed plugins now load in the frontend dev server. Every plugin remote takes the code editor from the host, and the host only provided it in a production build, so in `vite serve` each remote failed with "Shared module '@checkstack/ui/code-editor' must be provided by host". In dev the host now registers its editor module at run time before the first remote loads. `FEDERATION_EDITOR_KEY` moves to the browser-safe `@checkstack/frontend-api/federation-shared` entry and is still re-exported from `./federation`.
- fe5dedc: Reads and writes of the plugin client have Checkstack's own types. The library that keeps the cache is an implementation detail now, so a new major of it does not break a plugin. Caching, retries and invalidation work as before.

  BREAKING CHANGES:

  - `useGatedQuery` and the other gated reads take `GatedReadOptions` instead of TanStack Query's options: `keepPrevious: true` replaces `placeholderData`, `signalScope: "plugin"` replaces `meta: signalScopeMeta`, a `refetchInterval` function gets the last answer instead of the query object, and `retry` only accepts `false`.
  - `useMutation` takes `MutationProcedureOptions` and returns `MutationResult`, without the fields only TanStack Query knows.
  - `@checkstack/frontend-api` no longer exports `useQueryClient`, `QueryClient`, `QueryClientProvider`, `AppQueryClient`, `retryRead` and `retryReadOnMount`. Refresh another plugin's reads with `usePluginQueryInvalidation()`, and change a cached answer with `client.<procedure>.useCachedRead(input)`.
  - `renderPlugin()` returns `refetchAll()` instead of `queryClient`.

- fe5dedc: Everything the plugin scaffolder produces works the first time: `bun install`, `bun run dev`, `test`, `lint`, `typecheck`, `generate`, `doctor` and `pack`, for the plain plugin and every family. CI proves it with the published packages in an environment that has nothing but Bun and git.

  - `bun run dev` runs the whole platform with its pages next to your plugin, so a health check type, a notification channel or a dashboard widget shows up where a user finds it. It needs no database, no encryption key and no `@checkstack/*-backend` of your own.
  - An error on save is shown with its file and line, in the terminal and in the browser, and the next save that compiles brings everything back. Requests wait while the backend restarts.
  - The scaffold asks for the author, the license and the repository (`--author`, `--license`, `--repository`) and no longer names Checkstack. It starts at version 0.1.0 and keeps its test files out of the package. Unknown options, an invalid scope and the id of a built-in plugin are refused with a clear message, and only Bun is needed (it used to call `npm`).
  - The published scaffolder contains `.gitignore` and the test setup again. npm leaves files with these names out of a package.
  - `doctor` also finds: Checkstack's author, license or repository on your plugin, the id of a built-in plugin, a second copy of React, zod or another shared package, an update schema that fills in defaults, every procedure that deletes a team-scoped resource without `deletes` (also `remove*`, bulk and global deletes), and contributions the host would refuse. A plugin in `devDependencies` is no finding any more.
  - `checkstack-scripts plugin-build` builds the frontend of a plugin. It needs no Node.js, never downloads a package during the build, and does not use the Vite config loader that Vite 9 removes.
  - `typeInto` in `@checkstack/test-utils-frontend` fills in a controlled field so React sees it, and test principals and personas accept access rule objects.
  - `@checkstack/tracestream-frontend` and `@checkstack/voice-frontend` ship their sources.

  This concerns plugin authors only; operators have nothing to do.

  BREAKING CHANGES:

  - `@checkstack/drizzle-helper` has no `drizzle.config.ts` any more. Use `"generate": "checkstack-migrate-generate"` as the script, as the scaffold does.
  - The `build` script of a frontend is `checkstack-scripts plugin-build`. Replace `vite build --configLoader runner` with it.
  - The dev server ignores `@checkstack/*-backend` packages your plugin lists to have a host. Remove them.
  - `scaffoldStandaloneWorkspace` and the standalone mode of the scaffolding functions take `ownership`.
  - Test principals and personas throw on an access rule id that is not qualified by its plugin.

- fe5dedc: A new plugin always gets one copy of what it shares with the platform.

  `react`, `react-dom`, `react-router` and `@tanstack/react-query` are peer dependencies with a caret range now, instead of dependencies pinned to one version. A plugin that installed a newer React 19 got a second copy, and its first test failed with "Invalid hook call". The `@orpc/*` and `better-auth` packages are pinned to the exact version the platform is tested with, so a new release of one of them cannot break new plugins.

  For plugin authors: scaffolded plugins need no change. A package that imported React without declaring it has to add it to its own dependencies.

- fe5dedc: Every link from the app to the docs is built by one helper, and a guard checks that its page and heading exist. The links behave the same for operators: the docs are served by every instance at `/checkstack/`, on the operator's own domain, and the "Which image do I need?" and "Learn more" links of the satellite dialog, the custom-domain link of the status page builder and the field-help "Learn more" links now open that same-origin copy (the docs of the running version) instead of the public site. Nothing needs to be done when upgrading.

  Plugin authors: `docsPath({ slug, anchor? })` takes an object and a slug from `APP_DOC_SLUGS` (it took the slug as a plain argument); `docsUrl({ slug, anchor? })` is the absolute address on the public docs site, for text read outside the app (also available as `@checkstack/common/docs-links`). A field help `docsPath` (`x-help`) now holds the value of `docsPath(...)` (a same-origin `/checkstack/...` path) instead of a path below the docs root, and the field-help link no longer opens the public site. `bun run check:docs-links` fails when a docs link is written by hand or points at a page or heading that does not exist.

- fe5dedc: Fix slow regular expressions on user- and config-supplied input (CodeQL js/polynomial-redos). `@checkstack/common` exports `trimTrailingSlashes`, a linear replacement for `value.replace(/\/+$/, "")`, now used everywhere that pattern was. `stripUnsafeMarkdownLinks` in notification-backend parses links with a linear scanner instead of a backtracking regex, with the same results.
- fe5dedc: Build hand-made forms from `Label`, `FormRow` and `FormGrid` so side-by-side fields line up (shared control height, subgrid tracks): raw `<label>` elements, hand-rolled two-column grids, per-control `h-*` classes and native `<datalist>` inputs are replaced. The oncall time zone field is now a searchable picker and the HTTP header name field a suggestion input.
- fe5dedc: A fresh install reaches onboarding again. Home rendered before the auth plugin registered and crashed the whole shell when the real access API replaced the startup placeholder; the app now remounts once below a placeholder boundary on that swap.
- fe5dedc: Fix every RPC call failing in the browser with `net::ERR_ALPN_NEGOTIATION_FAILED` on an HTTP/1.1 origin. The client re-addresses requests to the versioned API path; it now buffers the request body instead of carrying it over as a stream, which browsers only send over HTTP/2.
- fe5dedc: Register frontend plugins that contribute only settings pages or sections, or only legacy redirects. The plugin loader ignored them, so the Cache section was missing from Settings > Queue and cache (the page showed no section tabs and `/settings/queue-and-cache/cache` had no Cache content).
- fe5dedc: Fix problems found while testing the new health check editor in the browser.

  - Editor: a system shows the Unsaved dot while its sheet has unsaved plugin sections, such as an anomaly exception.
  - Editor: deep links to a tall section, such as `#hc-section-more`, scroll its heading into view.
  - Editor: Ctrl/Cmd+Enter in the Test drawer runs the test without also opening the focused system picker.
  - Editor: the section reveal and the edited name survive a draft reset, and the Test panel docks with a bounded height.
  - Anomaly exceptions: a system without its own exception now shows the check defaults instead of the platform defaults.
  - Draft summary: reads "runs an HTTP/HTTPS check", uses a lowercase quantifier in the middle of a sentence, and marks Optional rules.
  - Result viewer: the "Rules" header and the live announcement count an Any-of or None-of group once, by its outcome, so a passing run no longer reads "1 failing".
  - Result viewer: switching sections with 1-6 moves focus to the section tab, so later shortcuts keep working.
  - Result viewer: numbers in the value tree use the foreground color.
  - App shell: the main area is a positioning context, so absolutely positioned overlays stay inside it.

- fe5dedc: Nothing above the fold moves once the real app replaces the boot loader. The shell now mounts only after every bundled plugin has registered and the caller's access facts have arrived (the loader draws the same sidebar frame meanwhile, about 100 ms after the auth swap on a fast connection, about 0.5 to 1 s throttled), so the sidebar is complete in the first frame instead of showing "Home" and "Problems" and growing. Home shows its real header ("Home", the scope switch and facts line as frames) and the verdict and queue skeletons while the triage chunk loads, keeps the lower band ("Get started", ...) back until the top band is in, and the facts line no longer pushes the body down when the first answer lands. `HomeSectionMetadata` gains `fallback` and `ExtensionComponent` gains `fallback`, the frame a lazy contribution shows while its chunk loads.
- fe5dedc: Every Home section now looks like it belongs to the same page. `@checkstack/ui` gains the shared section frame, `SectionCard`, with one header (icon, title, badge, one-line meta and ONE right-aligned action), one list row (`SectionCardRow`), sub-headings, one-line empty and error messages, a skeleton with the exact row height, a footer action row and `SectionCardIconButton` for compact controls. `CollapsedSectionRow` takes the same footprint, and `TerminalFeed` gets a `bare` variant for use inside a frame.

  Verdict bar, Needs attention, For you, Platform problems, Reliability, Coverage gaps, Changed, Get started, the welcome tour, announcements, Your dashboards, System health and Recent activity all render through it, with one vertical rhythm between them and one footer row ("Add another dashboard", "Customize home"). "All clear" is now a calm one-line state of System health instead of a hero card; the Recent activity terminal keeps its monospace log inside the standard frame. Unpin on a pinned dashboard is now a compact icon button labelled "Unpin <dashboard>". `ProblemsList` accepts `embedded` to render as the body of a section.

- fe5dedc: Home no longer shows "Access denied" to anonymous visitors. A Home view can
  declare an `accessRule`; Home only offers the views the visitor may see, so a
  guest without the triage rule gets the dashboard. The dashboard's home menu
  ("Choose home dashboard…") is hidden from visitors who cannot read dashboards.
- fe5dedc: The navigation rail's submenus close when you click a link in them. They were pure CSS (hover / focus-within), so the pointer still hovering and the focused link kept them open over the page. The new `HoverFlyout` in `@checkstack/ui` closes the flyout after a link is followed or on Escape, and opens it again on the next hover. The rail's section menus and its Starred / Recent menu both use it.
- fe5dedc: Use the new prop names of `@checkstack/ui`. No change in look or behavior.
- fe5dedc: Control characters in the source are written as escapes, so text search and the text checks no longer skip these files. No change in behavior.
- fe5dedc: The last pages follow the shared patterns.

  - All settings pages use one card style and two widths.
  - Lists that scrolled sideways on a phone become cards: systems in the catalog, systems of a health check, results of an automation, wall links, search statistics and error codes. The details of a result open in a dialog.
  - Everything that could not be loaded says so in the same words and offers "Try again".
  - The settings page "Search and navigation statistics" is now called "Search statistics", so its name fits the sidebar.
  - A page opened by its address starts at the top.

- fe5dedc: Home's lower band no longer shifts when the queue's first answer lands: the shell holds it back until the top band reports its data settled (`useReportHomeTopSettled` / `useHomeTopSettled`, error and denial count as settled, with a 3 s timeout so a section that never reports cannot hide it forever), and the pinned-dashboards skeleton now matches its most common answer. Tip banners (the late-arriving "What an incident is" card that pushed `/incidents` and `/health-checks` down on a slow connection) reserve the height they took last time on this device, or a typical banner's height on a first visit, while their answers load. Markdown with embedded HTML leaves the raw HTML nodes out until the lazy parser is ready (never as literal text), and the incident, maintenance and status-page event pages preload the parser (`preloadMarkdownHtml`). The static-asset guard now also proves the immutable header and the hard 404 by behaviour.
- fe5dedc: Fix the bottom of every page sitting under the browser toolbar on phones. On Firefox for Android (and other mobile browsers) the last row of a page, such as Home's "Customize home", was hidden behind the browser's bottom toolbar and the system gesture bar and was hard to reach. The app, kiosk, sign-in and status-page screens now size to the visible viewport instead of the full-height one, the page reaches under the system bars and keeps its content and the bottom bars (save footer, toasts, drawers, the Test panel) clear of them, and the loading screen matches. Desktop layout is unchanged.
- fe5dedc: Following a link in the notification bell now closes it. On a phone the bell covers the whole screen, so the page changed behind it and you could not tell that you had moved.

  The same fix applies to every dialog, sheet, popover and menu: when the app goes to another page (a link, a button, the browser's Back), an open overlay closes. It also closes when you tap a link to the page you are already on. Filters and tabs inside it, links that open a new tab and external links leave it open. `Dialog`, `Sheet` and `Popover` take `closeOnNavigate={false}` for the rare overlay whose open state is part of the address.

  The developer docs describe the behavior, and the assistant's docs index reflects it.

- fe5dedc: Remove the deprecated `HomePageSlot`.

  BREAKING CHANGES:

  - `@checkstack/frontend-api` no longer exports `HomePageSlot`, and Home no longer offers a filler of it as an extra "Home page" view. Contribute a `HomeViewSlot` view instead.

- fe5dedc: Keep an open right-hand panel open while you navigate. Clicking the sidebar entry the tour highlights closed the tour, because the link's URL left out `?panel=`; the Assistant closed the same way. The shell now carries the open panel to the next page until you close it (Back and Forward still restore the page as it was), and closing it also removes the params it owns.

  `ShellRightPanelMetadata` gains `keepParams`: other URL params a panel owns (the tour's `chapter`), carried and cleared together with `?panel=`.

- fe5dedc: Consume the single `Gate` in the shell, palette and settings; regenerate the docs index for the updated plugin-authoring docs; scaffold templates use `gate` and `icon`.
- fe5dedc: Migrate frontend plugins to scoped, branded extensions, the `tour` and `mentions` fields and slot-based registration; per-row slots declare a `contextKey`. Extension ids are unchanged except the status page tour contribution (`statuspage.tour`, non-persisted).
- fe5dedc: Plugin UX hooks. `useMutation` / `useGatedMutation` take `toast: { ok?, fail }` and every in-repo mutation toast uses it. `@checkstack/ui` adds `useConfirm` with `ConfirmProvider` (mounted once by the host), `useEditorForm` and `QueryBoundary`; confirmation dialogs, editor pages and list ladders across the frontends are migrated to them, and redundant same-plugin `refetch()` calls after mutations are removed. `@checkstack/catalog-common` adds `defineSystemTab` and `defineSystemTabSection`, and every system hub declares its tab from one typed query procedure with the read access derived from the contract (the dependencies tab is now gated by its query's read rule). `@checkstack/frontend-api` exports `createRegisteredContext`, the mutation feedback context and the typed query procedure helpers. `@checkstack/ui` also adds `withToast`, `useUnsavedChangesGuard` and the `QueryBoundary` `queries` / `idle` / `isMissing` props; `toast.fail` is optional. Nothing public was removed or changed incompatibly (additive only), so the bumps are minor. `DashboardView` (not exported from the package) loses its unused `deleting` prop.
- fe5dedc: Team members see the pages and commands their team role allows.

  - A page, menu entry or settings section now opens for every team role that may use it: a Viewer sees pages that only read, a Responder pages that operate. Before, only Editors and Owners did, although the server already allowed the calls.
  - Someone who may edit one object is no longer offered to create new ones when their team may not; the server refused that already.
  - The command palette offers a command when its page opens for you, also through a team. Before, it looked at global access only.
  - When the access service does not answer, a check for "any team access" fails instead of passing.
  - The "You can call" filter of the API reference no longer lists create calls for a team that may only edit.

  For plugin authors: `signalService.sendToAuthorizedUsers` takes `resourceId`. With it the signal goes to exactly the people who may read that object, team roles and private objects included.

  BREAKING CHANGES:

  - `CommandDefinition` and search results take `gate` (a `Gate`, usually the one of the page the command opens) instead of `requiredAccessRules` and `manageCapability`. `filterByAccessRules` is removed, and a result no longer tells the browser which rules it needs.
  - `GatePrincipal.manageableTypes` is replaced by `teamGrants` (`{ read, operate, manage, create }`), built with `teamGrantTypes(...)`. `auth.myTeamGrantTypes` returns the caller's.
  - A `{ procedure }` gate on a `create` procedure passes only for a creator grant, the declared parent or a declared sibling type. Give a page that also edits `{ any: [{ procedure: create }, { procedure: update }] }`.
  - `sendToAuthorizedUsers` no longer takes `pluginMetadata`.
  - `teamPersona({ roles })` in the frontend test kit sets the role a team holds.

- fe5dedc: The platform imports its own names from the `/host` entries of the shared packages, and the code examples in the API documentation compile against the current API.
- fe5dedc: Pre-1.0 visual QA fixes to the shared UI kit and shell.

  Forms: the show/hide eye of a secret field is centered in the input (and uses the 16px icon like other in-input adornments); a stored secret's placeholder is just dots, the single helper line explains it; array rows are named by the singular noun ("Namespace 1", "Add namespace" instead of "Namespaces #1" / "Add item") with their Remove button inside the card; switch rows align label, description and toggle with the other fields; the required star sits next to the label everywhere; selects say "Select authentication protocol" instead of title-casing mid-sentence; "(stored in seconds)" is dropped from field descriptions; number hints never print the implicit 9,007,199,254,740,991 bound; acronyms in key-derived labels are cased right ("Local SIP port").

  Editor pages: a pristine form no longer shows red "N to fix" badges (section headers and the index wait for the first edit or save attempt); the save bar is exactly as wide as the cards, puts the summary on its own row on a phone and the section header keeps its actions on the title row (icon-only on a phone, "Collapse" / "Expand").

  Components: `SegmentedControl` keeps its natural width in a grid or column parent; `DialogHeader` is left-aligned on a phone and `DialogFooter` buttons have a gap; `ConfirmationModal` shows a check icon (not a warning triangle) for the `info` variant; `DurationInput` presets are 32px chips with full unit words and the echo is hidden when it only repeats the boxes; `Button` neutralizes a caller's `mr-2` icon margin so icon gaps are not doubled; `CountPill` shows one number when everything counted is a problem ("8", not "8/8"), explains itself on hover and accepts `problemNoun` / `totalNoun`; `TimeSeriesChart` reference lines and labels use `hsl(var(--x))` (they were invalid colors, so the SLO target line was invisible); `StatusUpdateTimeline` stacks the badge above the message on a phone and uses the shared date formatter; `DateTimePicker` orders its date fields by the viewer's locale; `LinksEditor` is titled "Links" and opens its add form on demand; `ResourcePicker` says "a user" / "an SLO" correctly; `NotFound` says "Page not found" and takes a `subject` ("System not found"); `.numeric` no longer turns zeros into slashed zeros in prose, and 12-hour times lose their leading zero.

  `EmptyState` is the one empty-state pattern: it always shows an icon, takes a `reason` (why it is empty) next to `description` (what it is) and one primary action, and has an `embedded` mode for use inside an existing card.

  Browser tab: pages built on `PageLayout` now name the tab ("Secrets · Checkstack") through the new `usePageTitle`, the base title is "Checkstack" (was "Checkstack Health Monitor"), and the live status prefix reads "Systems down · " instead of "(down) ".

  Follow button: the instance-wide follow reads "Following everything" instead of "Following via Everything", and the header button uses the default 32px height and an outlined (not filled) not-yet-followed state so the page's create action stays the one primary button.

  Follow-ups: `TimeSeriesChart` takes `maxValue` (100 for percentages) so an availability axis ends at 100% instead of 120%; the `DateTimePicker` clock follows the locale (12-hour with an AM/PM toggle in en-US) and its box, like `TimeOfDayInput`, uses the standard input surface; `Tabs` re-reveals the active tab once the overflow chevrons appear, with padding; the code editor's Expand button sits on its own row above the editor, and Monaco's overview-ruler bar and the touch keyboard glyph are gone; new `DialogCancel` (the one bordered Cancel), `RowActionMenu` ("..." menu; `RowAction` is a 40px target on a phone), `SchemaForm` `card` prop, `x-suggest` / key-inferred suggestions for time-zone and language fields; the run result header uses the shared status glyph + word and moves "Copy JSON" into a "..." menu; text-valued `KpiValue` / `StatTile` use the sans face; `MarkdownBlock` wraps long words and inline code.

- fe5dedc: A change made while a list is still loading shows up in that list. When you created a team, a system or anything else before the page had finished loading its list, or when a live update arrived in that moment, the list could stay without the change until you reloaded the page. The page now shows the first answer and refreshes it once more.

  Plugin authors: `@checkstack/frontend-api` exports `AppQueryClient`, the query client the app uses. Create it in tests that depend on this behavior.

- fe5dedc: Fix runtime frontend hot-load after a plugin install or uninstall. The backend used to forward `PLUGIN_INSTALLED` / `PLUGIN_DEREGISTERED` only for plugin ids ending in `-frontend`, but the install hook fires only for backend packages (never for a bundle's frontend sibling) and carries package names, so no browser ever loaded a runtime plugin without a reload, for a single-package plugin or a three-package bundle, and the uninstall signal carried a package name where the registry expects a plugin id.

  Now the decision comes from the shared `plugins` row (`checkstack.type` `frontend` or `plugin` on a runtime-installed package), not a name suffix, so every pod agrees. `pluginInstalled` is emitted by `hydrateAndLoadPlugin` for every package that is loaded or serves a frontend remote, and both hooks carry `hasFrontendRemote`. The signals carry the package name, the browser loads by package name and remembers which plugin id each remote registered so it can unload by package name.

  BREAKING CHANGES:

  - The `PLUGIN_INSTALLED` and `PLUGIN_DEREGISTERED` payload is `{ packageName }` instead of `{ pluginId }`.
  - The frontend loader's `unloadPlugin` takes `{ packageName }` instead of a plugin id.

- fe5dedc: Load the new code when a runtime plugin is reinstalled at another version, without a restart or a page reload.

  - Every runtime install unpacks into its own store directory under `runtime_plugins/.store/`, linked from `runtime_plugins/node_modules/<package>`. The backend imports a runtime plugin through the link's real path, so a reinstalled version (and its own dependencies) is a fresh module instead of the cached old one. Unreferenced store directories are pruned.
  - Frontend remotes are built and served under a versioned base, `/assets/plugins/<package>/@<version>/` (`pluginAssetBase` / `parsePluginAssetPath` in `@checkstack/common`). The unversioned path still serves remotes built before this change; a version that is no longer installed gets a 404.
  - `/api/plugins`, the inlined boot list, the `pluginInstalled` hook and the `PLUGIN_INSTALLED` signal carry the installed `version`. `remoteEntryFor` and `loadSinglePlugin` take it, and the loader replaces an already registered remote (`registerRemotes(..., { force: true })`).
  - Usage-report error fingerprints drop the version segment, so a release keeps the same fingerprint.
  - `defineFederationRemote` builds a remote with that versioned base (from the plugin's `package.json` version). The helper it uses imports no other workspace package, so a plugin's `vite.config.ts` still loads.
  - `getLazyContribution` caches a component per loader, not only per id, so a page of a reinstalled plugin renders the new version instead of the component cached for the old one.

- fe5dedc: Updates dependencies with known security problems: mysql2, sanitize-html, cron-parser, Module Federation and several build tools. Saved schedules keep their times.

  `@checkstack/queue-api` has a new `parseCron({ cronPattern, after, timezone })`, so plugins read cron patterns the same way as the platform.

- fe5dedc: Adopt the shared `@checkstack/ui` components in place of hand-rolled equivalents (IconButton, Button, BackLink, Subheading, Panel, FormError, Spinner, QueryErrorState, ListboxOption, FactList, Disclosure, SegmentedControl, OptionCardGroup, RadioGroup, CodeBlock, CopyableValue, Table, DateTimeText), so these screens match the rest of the app. Announcement "created" times now follow the configured time zone. The theme and density pickers are toggle button groups (`aria-pressed`) instead of radio groups.
- fe5dedc: Fix a crash on first load: the right-panel toggle, shortcut and panel now remount when the auth plugin replaces the default access API, so the shell no longer fails with "Rendered more hooks than during the previous render".
- fe5dedc: Home's page title comes first for every visitor. A guest saw the "Sign in to see your systems" card above the "Home" title, and a signed-in user saw the welcome tour card above "Needs attention". A Home section that renders the page title now declares `pageTitle: true` in its `HomeSectionSlot` metadata and renders the `HomeTopSlot` cards under its header; with no such section the shell renders a "Home" title with the cards under it.
- fe5dedc: Labels and descriptions on plugin definitions (routes and IA, settings pages and sections, slots, registry definitions, access resources, rules and capabilities, tour chapters, dashboard blocks, GitOps spec docs) are now `Text`: a plain string or a `MessageRef` made with the new plugin-scoped `defineMessages`. Adds `resolveText`, `resolveOptionalText` and `isMessageRef` to `@checkstack/common` and `useText` / `TextResolverProvider` to `@checkstack/frontend-api`. Consumers (sidebar, breadcrumbs, command palette, settings search, tour, API and AI output) resolve Text; persisted ids and API output stay unchanged. The incident, maintenance, catalog and navigation plugins declare their labels with `defineMessages`. The docs index is regenerated for the new Translatable labels sections.
- fe5dedc: A custom time range reads as words ("30 days ago to 20 days ago", or two dates) in the top bar and on dashboards instead of "now-30d → now-20d". On a phone the button says "Custom".

  BREAKING CHANGES:

  - `describeTimeRange` needs `formatInstant`, which writes a fixed date. Pass `formatDateTime` from `@checkstack/ui` in a frontend.

- fe5dedc: The top bar now fits a 320px screen with the environment picker and time range showing. The home mark hides below 360px (the navigation drawer links home) and the time-range button can shrink, truncating its label, instead of pushing the bar past the screen edge.
- fe5dedc: The top bar no longer runs past the screen edge on a phone. On pages with a time range (Signals, health checks, ...) and an instance that has environments, the environment picker, time range, assistant, bell and account button were 6px wider than a 375px viewport, so the whole page scrolled sideways. On narrow screens the environment and time-range pickers now drop their chevrons, the time-range label is bounded, and the control cluster can shrink (`min-w-0`) instead of overflowing.
- fe5dedc: Welcome tour: chapter levels are cumulative (higher levels add steps and keep the core purpose), the level badge is replaced by "You can view" only for read-only access, First steps detects an established instance (assigned check, connected channel) and leaves the Home card once done, the progress counter counts every step, "Open it" is dropped when the action goes to the same page, and the right-hand panel is full width on narrow screens.
- fe5dedc: The app shell now obeys the same Porcelain lint rules as the other frontends: the backend-unreachable screen uses shared Card/Panel/InlineCode instead of a tinted destructive box, the instance-namespace banner uses a flat inset surface, the skip link uses the float shadow, and console messages no longer carry emoji.
- fe5dedc: The sidebar shows a chevron on the active group too (group toggles use `useDisclosure`, so `aria-expanded` and `aria-controls` are real) and the active group can be folded for the current visit. Three settings pages no longer repeat their title in a section card (Announcements, Secrets, Wall links). A sortable dashboard table header is a real button with `aria-sort`, and the automation "Continue on error" toggle is a labelled checkbox. Every other clickable `div`/`tr`/`span` is either operable from the keyboard or carries a `clickable-ok:` justification, enforced by `bun run check:disclosure`.
- fe5dedc: After the live connection returns, the page refreshes its data after a short random delay, and the top bar says "Stale" until that data is loaded again.
- fe5dedc: Folding is one feature of `SectionCard`, and a section that folds can always be unfolded and folded again. `SectionCard` gains `collapsible` (with `collapsed`, `defaultCollapsed`, `onCollapsedChange` and `summary`): the title becomes the one toggle button, with a chevron, a real `aria-expanded` and `aria-controls`, and focus stays on it. A folded section is just its header (the summary replaces the meta line). Home keeps the user's fold choices in a map the data never rewrites, so a refetch or a new attention state no longer undoes them, and a section can be folded even while Home is green.

  `@checkstack/ui` also adds `useDisclosure` and `Disclosure` (controlled or uncontrolled, always a way back to closed), `ClickableCard` (a named, focusable group; Enter and Space open it; nested controls keep their meaning) and `isOwnControl`. `DataTable`'s `onRowClick` no longer fires from a click on a link, button or field inside the row (nor from a portal'd menu), so rows need no `stopPropagation` wrappers. `PageLayout` gains `createAction` and `EmptyState` / `ListEmptyState` gain `ownsCreateAction`: while an empty state that carries the create call to action is on screen the header copy is hidden, so "Create X" is offered once (`useCreateActionScope` does the same for a section with its own header). The "More options" toggle of forms folds even when a hidden field has an error (it then says "Has errors"). A searchable options field is a combobox (`role="combobox"`, listbox of options), the action card's toggle label and state come from one value, and the triage table reuses the shared `isOwnControl`. The triage queue freezes each row's default expansion at first sight, so a refetch that moves the group count across the limit no longer flips rows nobody touched.

  BREAKING CHANGES:

  - `@checkstack/ui` no longer exports `CollapsedSectionRow` or `CollapsedSectionRowProps`. Render a `SectionCard` with `collapsible`, `collapsed`, `onCollapsedChange` and `summary` instead; it keeps the same footprint and its title is the toggle.
  - `HomeSectionContext` (`@checkstack/frontend-api`) changes from `{ collapsed: boolean; expand: () => void }` to `{ collapsed: boolean; setCollapsed: (collapsed: boolean) => void }`. Pass `collapsed` and `onCollapsedChange={setCollapsed}` to a collapsible `SectionCard`; a section no longer renders a separate collapsed row.
  - `HomeGetStartedView` (`@checkstack/tips-frontend`) takes `onCollapsedChange` instead of `onExpand`, and `DashboardAnnouncements` (`@checkstack/announcement-frontend`) takes `onCollapsedChange` instead of `onExpand`.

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

- fe5dedc: The tour finds every menu entry it points at, also while you are in Settings, where the Settings list stands in the place of the main menu. A chapter opens at its first step, and the panel scrolls the active step into view. Each step has one button, and only the one to do next is highlighted. The list starts with the chapters that fit you best; the rest is under "All chapters". The steps use plain words. The checklist on Home stays away while it is not known what is done.

  New in `@checkstack/frontend-api`: `PANEL_SCROLL_ATTRIBUTE`, which marks the scroll area of the right panel.

- fe5dedc: A page load sends each read once. The runtime config is fetched once, plugin-client reads no longer take the abort signal (so the app's remount does not cancel and repeat them), and the account menu caches its account lookup.
- fe5dedc: A hard load of `/`, onboarding or any deep link no longer crashes the shell. Host defaults that a plugin replaces later are marked with `placeholderApi(...)`, and `PlaceholderApiBoundary` remounts the app once when the real implementation arrives, so no component renders across the swap.
- fe5dedc: App chrome, navigation and accessibility.

  - Skip to content link, and every page has exactly one h1 (including the sign-in and onboarding screens, and an Access denied screen that replaces a whole page).
  - Sign-in, sign-up and onboarding render with minimal chrome (brand only); the header button says "Sign in".
  - No hook-order error on a deep link (RouteGuard remounts when the access API is swapped).
  - Command palette: one row per page, commands grouped under Actions, unique shortcuts, settings breadcrumbs use ">".
  - Settings search doubles as the page picker; the separate mobile picker is gone.
  - Sentence case in buttons and headings; dates use the shared formatters.

- fe5dedc: Fix the command palette (and any other shell chrome) losing its state right after page load. The shell mounted before the auth plugin replaced the placeholder AccessApi, and that swap remounts everything below `PlaceholderApiBoundary`, so a palette opened in that window closed itself. The shell now mounts only behind `AccessApiReady`, once the swap has happened. This also removes the vite pin: vite is back on `^8.4.0` (the pin was a workaround; vite 8.4's chunk timing only made the race frequent). The SSH test helper now trims command output like the production SSH client, so collectors parse the same output in integration tests as in a real run.
- fe5dedc: Forms and editors say what they need and leave your data alone.

  - After a failed save every empty field says what to enter or choose, and the save bar names the first one and goes there. Before that nothing is red.
  - Opening a record no longer shows it as changed, and nothing is written until you save. This also covers records that were saved before a setting existed.
  - A field that may stay empty shows "Optional" after its label, once, in the same way everywhere.
  - Sign-in, registration, password and profile forms report a missing or wrong value in red text under the field, not in the browser's own message.

- fe5dedc: The page frame is one set of parts with one order: name, status, facts, main button, further buttons, star, "...". New: `NotFound` with `subject` and `backTo`, `PageNotFound`, `PageBleed` (a block that runs to both edges of the page without making it wider), `SettingsLink` (the name of a settings page as a link), `usePageCreateAction` (a tab puts its button into the page header), `moreActions` on `PageLayout`, and `status` with the object's own word. Pages no longer scroll sideways on a phone, long names wrap, and there is no empty row above the title. A phone shows one link back to the parent instead of a shortened breadcrumb.

  The freshness text looks only at the data the page uses now. When one part failed it says "Some data could not be loaded" and offers "Try again" instead of "Live". A page whose object is missing shows no star and no freshness.

  BREAKING CHANGES:

  - `NotFound` takes `subject` and a required `backTo` instead of a free title and text. It replaces the page: render it instead of `PageLayout`, not inside it. Use `PageNotFound` for an unknown address.
  - `PageLayout` takes `allowed` only together with `loading`.
  - `AccessDenied` takes `pageTitle`, `reason` and `ask`. `describeWhoCanOpen` from `@checkstack/common` gives the texts.
  - The slot `core.shell.breadcrumb.actions` is now `core.page.actions` (`PageActionsSlot`), drawn in the title row.
  - `SectionCard` and `SectionHeader` take no icon.
  - `SettingsPageLayout` has two widths, `form` (default) and `table`.

- fe5dedc: Links are blue and underlined without hovering. Status labels use `StatusBadge`, and long values wrap at a space where they can. On a phone, the incident and maintenance cards show Resolve and Complete as labeled buttons and keep Delete in the menu. Buttons that open a menu show a chevron. Run steps and test calls name their kind and status in words.
- fe5dedc: Times, durations, file sizes and names read the same on every page: "5 min ago", "1 min 30 s", "12.4 MB", the 12 or 24 hour clock of the viewer. Every background job of the platform has a readable name in the job table, and every kind of thing has a proper plural.
- fe5dedc: A control you tab or jump to no longer lands under a bar that is pinned to the bottom of the page.
- fe5dedc: The same sentence reads the same everywhere.

  - Questions: "Delete Payments?", what is lost, "This cannot be undone.", and a button that repeats the verb. Delete, Remove, Revoke and Disconnect are used for what they mean.
  - "Could not load the systems.", "Enter a name.", "Choose a system.", "Changes saved.", "Team created." and "Could not delete the team" have one form each.
  - "New" opens an editor, "Create" saves it, "Add" puts an existing thing on a list. An editor is titled with the name of the thing it edits.
  - A missing value is a dash everywhere, with "No value" for screen readers.
  - Error messages end with a full stop, and all text is American English.

- fe5dedc: A page that fills the screen (the assistant, the dependency map) now really ends at the bottom of a phone screen, however much it shows. Before, long content pushed the message box of the assistant below the fold.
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

- fe5dedc: The status-page domain widgets are now drawn by the plugin that owns each one, from that plugin's lean public Module Federation remote, instead of by `status-page-frontend`. status-page-frontend no longer contains any domain renderer, widget type id or DTO schema of a domain widget, and the lean public bundle (which loads no plugin up front, so also the custom-domain host) loads the owners' remotes on demand, exactly like a third-party widget.

  - `incident-frontend` draws the `incidents` widget and the public `incident` detail page.
  - `maintenance-frontend` draws the `maintenance` widget and the public `maintenance` detail page.
  - `healthcheck-frontend` draws the banner, system health, group status and uptime widgets.
  - Each of the three is now a public remote (`checkstack.publicRemote`, a `build` script, `vite.config.ts` and a lean `src/public-plugin.tsx`), and its backend widgets declare `rendererRemote`, so the published-page response lists the remote a page needs. The Dockerfile copies each remote's `dist/` and the CI build uploads it.
  - Persisted widget type ids are unchanged (`statuspage.incidents`, `statuspage.maintenance`, `statuspage.banner`, `statuspage.systemHealth`, `statuspage.groupStatus`, `statuspage.uptime`), so no data migration is needed.
  - A plugin that owns a `statuspage.*` widget passes the new `idNamespace` to `defineStatusWidgetRenderer`; it throws for a plugin that is not on `WIDGET_ID_NAMESPACE_ALIASES`, so a renderer can no longer shadow another plugin's widget.
  - The public detail host loads the page's renderer remotes before it looks for the filler, so a detail page on a custom domain renders the owner's page.
  - `@checkstack/status-page-frontend/public-kit` is the new entry plugin authors build renderers and public detail pages with (`Section`, `UpdatesTimeline`, `DetailShell`, `usePublicMentions`, ...).

  BREAKING CHANGES:

  - `StatusDetailLinkContext` and `StatusMentionContext` are removed from `@checkstack/status-page-frontend`. A renderer now receives the optional props `resolveMention` and `buildDetailHref` (`StatusWidgetRendererProps`), which `BlockRenderer` passes. A renderer from a plugin's remote cannot read the status-page bundle's React contexts, so a context-based renderer never saw a resolver.
  - `BuildDetailHref` moved from `@checkstack/status-page-frontend` to `@checkstack/status-page-common` (with the new `PublicMentionResolver`).
  - `PublicIncidentDetailView`, `PublicMaintenanceDetailView`, `severityStatus`, `incidentStatusKind`, `maintenanceStatusKind` and the built-in renderers of the six domain widgets are removed from `@checkstack/status-page-frontend`; they live in `incident-frontend`, `maintenance-frontend` and `healthcheck-frontend`.
  - `pickPublicEventDetail` no longer takes `builtins`: status-page ships no built-in detail kind, every kind (including `incident` and `maintenance`) is a contributed `PublicEventDetailSlot` filler, and the first contributor in slot order wins.
  - `statusPublicRoutes.routes.incident` and `.maintenance` are replaced by one generic `statusPublicRoutes.routes.event` (`/view/:slug/:kind/:id`); the public URLs are unchanged.
  - `LoadRendererRemotes` may now return a promise, and `useStatusWidgetRenderers` no longer returns the domain renderers (they appear once the owner's remote registered).
  - The extension id of a status-widget renderer is now `<pluginId>.widget-renderer.<id>` (was `<pluginId>.<id>.renderer`): a widget may share its plugin's name (`maintenance`), which the old form could not express.

- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/status-page-frontend@1.0.0
  - @checkstack/status-page-common@1.0.0
  - @checkstack/signal-common@1.0.0
  - @checkstack/command-frontend@1.0.0
  - @checkstack/signal-frontend@1.0.0

## 0.18.1

### Patch Changes

- Updated dependencies [664bcd2]
  - @checkstack/auth-frontend@0.20.0
  - @checkstack/announcement-frontend@0.12.1
  - @checkstack/catalog-frontend@0.24.1
  - @checkstack/status-page-frontend@0.10.6
  - @checkstack/dependency-frontend@0.10.3

## 0.18.0

### Minor Changes

- 4df3788: Dashboards get freely sized widgets and layout elements.

  - Widgets keep the size you give them. `WidgetPanelOptionsSchema` adds `height` (`auto` fits the content, `fixed` keeps the resized height and scrolls inside); resizing a widget's height in edit mode switches it to `fixed`, and a **Fit / Fixed** toggle in its edit header switches back. Widgets can be resized down to 4 of 24 columns.
  - New built-in **Section header** (`dashboards.section`) and **Divider** (`dashboards.divider`) panels, added from a single **Add** menu (Panel, Widget, Section header, Divider).
  - `DashboardVisualizationMetadata` adds optional `minSize` and `chrome: "card" | "none"`; chromeless visualizations render straight onto the dashboard. `VisualizationProps` adds optional `title` and `description`.
  - The shared Tailwind preset (`@checkstack/frontend`) now includes `@tailwindcss/container-queries`, so components can lay out for their container (`@container`, `@md:...`).
  - The start-page widgets (system health, recent activity, welcome tip, announcements, upcoming maintenance) adapt to their widget's width, from full page to a sixth. `SectionHeader` wraps its actions under the title instead of squeezing it, and `TerminalFeed` truncates its title and tightens its text in narrow containers.

- 4df3788: The start page can now be replaced by a plugin and its sections reused as dashboard widgets. `@checkstack/frontend-api` adds `HomePageSlot` (the first filler renders `/`; without one the `DashboardSlot` sections render as before) and extends `DashboardSlot` metadata to `DashboardSectionMetadata` with optional `title`, `description`, `icon` and `defaultSize`, which label a section in the dashboards widget picker. The welcome, system health, recent activity, announcements and upcoming maintenance sections now describe themselves this way.
- f47e471: Reorganize the sidebar by task and give each feature a single entry.

  - The sidebar sections are now **Monitoring** (Catalog, Health Checks, SLOs, Dependency Map), **Response** (Incidents, Maintenances, Status pages, Announcements), **Telemetry** (Log / Metric / Trace Streams, Sources), **Automation & AI**, **Settings**, **Platform** (now including Satellites) and **Developer** (now including API Documentation and the Kind Registry). The separate Documentation section is gone; the external **Docs** link sits at the bottom of the sidebar.
  - **Incidents** and **Maintenances** each have ONE entry instead of a "view" and a "Manage ..." entry. The page shows the management table to users who can manage (globally or via a team grant) and the read-only overview to everyone else. **SLOs** has one entry (the dashboard), whose "Manage SLOs" link is now shown only to users who can manage SLOs. The `/incident/config`, `/maintenance/config` and `/slo/config` URLs keep working.
  - Exactly one sidebar entry is highlighted: the longest nav path matching the URL, so a feature's entry stays active on its sub-pages.
  - **Platform** and **Developer** start collapsed; the section containing the current page expands automatically, and an explicit expand/collapse is remembered per browser (new storage key, so earlier collapse choices reset once).
  - `@checkstack/frontend-api` exports `NavGroups`, `NAV_GROUP_ORDER` and `NAV_GROUPS_COLLAPSED_BY_DEFAULT`. **BREAKING CHANGE (sidebar grouping):** the old section names "Workspace", "Reliability", "Automation" and "Documentation" are no longer canonical; a third-party plugin still using them renders in its own section after the built-in ones. Switch `nav.group` to a `NavGroups` constant.

### Patch Changes

- Updated dependencies [e70475a]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [f47e471]
  - @checkstack/catalog-frontend@0.24.0
  - @checkstack/ui@1.36.0
  - @checkstack/announcement-frontend@0.12.0
  - @checkstack/auth-frontend@0.19.0
  - @checkstack/frontend-api@0.20.0
  - @checkstack/dependency-frontend@0.10.2
  - @checkstack/status-page-frontend@0.10.5
  - @checkstack/about-frontend@0.6.7
  - @checkstack/command-frontend@0.6.7
  - @checkstack/status-page-common@0.7.4

## 0.17.7

### Patch Changes

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [114acf5]
- Updated dependencies [49cf0c7]
- Updated dependencies [9a881b7]
  - @checkstack/common@0.25.0
  - @checkstack/status-page-common@0.7.3
  - @checkstack/auth-frontend@0.18.0
  - @checkstack/ui@1.35.0
  - @checkstack/catalog-frontend@0.23.1
  - @checkstack/about-frontend@0.6.6
  - @checkstack/announcement-frontend@0.11.6
  - @checkstack/command-frontend@0.6.6
  - @checkstack/dependency-frontend@0.10.1
  - @checkstack/frontend-api@0.19.2
  - @checkstack/signal-common@0.3.4
  - @checkstack/status-page-frontend@0.10.4
  - @checkstack/signal-frontend@0.3.10

## 0.17.6

### Patch Changes

- b946952: Remediate fixable dependency vulnerabilities and two CodeQL findings.

  - Bump `better-auth` and `@better-auth/*` to the 1.7.x line containing the fix for GHSA-r4xp-prcw-77qf, plus `react-router`, `hono`, `fast-xml-parser`, `tar` (v8), `happy-dom` (v21) and `minimatch` (v11). New or raised security overrides: `cross-spawn`, `glob`, `ws`, `minimatch`.
  - Better Auth 1.7.3+ reverted the 1.7.0-1.7.2 account `issuer` schema. `auth-backend` migration `0013` follows the upstream upgrade guide: it drops the `(issuer, account_id)` unique index, makes `issuer` nullable (kept for rolling-deploy safety), and adds a `(provider_id, account_id)` unique index. No user action is needed; the migration runs automatically on startup.
  - The plugin tarball reader moved to the tar 8 `entries()` API, which also caps the decompression ratio of uploaded tarballs.
  - The OAuth `state` signing key is now derived from the deployment secret with HKDF. OAuth connect flows that are in flight during the upgrade (10 minute window) must be restarted.
  - Auth settings change detection compares the serialized settings directly instead of hashing them.

- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [e05cf0f]
  - @checkstack/ui@1.34.0
  - @checkstack/catalog-frontend@0.23.0
  - @checkstack/dependency-frontend@0.10.0
  - @checkstack/auth-frontend@0.17.0
  - @checkstack/about-frontend@0.6.5
  - @checkstack/announcement-frontend@0.11.5
  - @checkstack/command-frontend@0.6.5
  - @checkstack/status-page-frontend@0.10.3
  - @checkstack/common@0.24.1
  - @checkstack/frontend-api@0.19.1
  - @checkstack/signal-common@0.3.3
  - @checkstack/signal-frontend@0.3.9
  - @checkstack/status-page-common@0.7.2

## 0.17.5

### Patch Changes

- Updated dependencies [34f82c1]
  - @checkstack/ui@1.33.2
  - @checkstack/about-frontend@0.6.4
  - @checkstack/announcement-frontend@0.11.4
  - @checkstack/auth-frontend@0.16.4
  - @checkstack/catalog-frontend@0.22.4
  - @checkstack/command-frontend@0.6.4
  - @checkstack/dependency-frontend@0.9.4
  - @checkstack/status-page-frontend@0.10.2

## 0.17.4

### Patch Changes

- 94bba5d: Refresh `bun.lock` to the newest versions permitted by the existing semver
  ranges (Renovate lock-file maintenance). No `package.json` range changed, so
  this only affects the resolutions baked into the production image.

  Updated dependencies:

  - `@ai-sdk/gateway` 3.0.153 -> 3.0.179
  - `@ai-sdk/openai-compatible` 2.0.62 -> 2.0.70
  - `@ai-sdk/provider` 3.0.14 -> 3.0.15
  - `@ai-sdk/provider-utils` 4.0.40 -> 4.0.46
  - `@astrojs/check` 0.9.9 -> 0.9.10
  - `@astrojs/compiler-binding` 0.3.1 -> 0.3.2
  - `@astrojs/compiler-binding-darwin-arm64` 0.3.1 -> 0.3.2
  - `@astrojs/compiler-binding-darwin-x64` 0.3.1 -> 0.3.2
  - `@astrojs/compiler-binding-linux-arm64-gnu` 0.3.1 -> 0.3.2
  - `@astrojs/compiler-binding-linux-arm64-musl` 0.3.1 -> 0.3.2
  - `@astrojs/compiler-binding-linux-x64-gnu` 0.3.1 -> 0.3.2
  - `@astrojs/compiler-binding-linux-x64-musl` 0.3.1 -> 0.3.2
  - `@astrojs/compiler-binding-wasm32-wasi` 0.3.1 -> 0.3.2
  - `@astrojs/compiler-binding-win32-arm64-msvc` 0.3.1 -> 0.3.2
  - `@astrojs/compiler-binding-win32-x64-msvc` 0.3.1 -> 0.3.2
  - `@astrojs/compiler-rs` 0.3.1 -> 0.3.2
  - `@astrojs/internal-helpers` 0.10.1 -> 0.10.4
  - `@astrojs/language-server` 2.16.12 -> 2.16.14
  - `@astrojs/markdown-remark` 7.2.1 -> 7.2.4
  - `@astrojs/markdown-satteri` 0.3.4 -> 0.3.7
  - `@astrojs/mdx` 7.0.3 -> 7.0.7
  - `@astrojs/starlight` 0.41.3 -> 0.41.7
  - `@babel/generator` 7.29.7 -> 7.29.8
  - `@babel/parser` 7.29.7 -> 7.29.8
  - `@babel/traverse` 7.29.7 -> 7.29.8
  - `@babel/types` 7.29.7 -> 7.29.8
  - `@esbuild/aix-ppc64` 0.28.1 -> 0.28.2
  - `@esbuild/android-arm` 0.28.1 -> 0.28.2
  - `@esbuild/android-arm64` 0.28.1 -> 0.28.2
  - `@esbuild/android-x64` 0.28.1 -> 0.28.2
  - `@esbuild/darwin-arm64` 0.28.1 -> 0.28.2
  - `@esbuild/darwin-x64` 0.28.1 -> 0.28.2
  - `@esbuild/freebsd-arm64` 0.28.1 -> 0.28.2
  - `@esbuild/freebsd-x64` 0.28.1 -> 0.28.2
  - `@esbuild/linux-arm` 0.28.1 -> 0.28.2
  - `@esbuild/linux-arm64` 0.28.1 -> 0.28.2
  - `@esbuild/linux-ia32` 0.28.1 -> 0.28.2
  - `@esbuild/linux-loong64` 0.28.1 -> 0.28.2
  - `@esbuild/linux-mips64el` 0.28.1 -> 0.28.2
  - `@esbuild/linux-ppc64` 0.28.1 -> 0.28.2
  - `@esbuild/linux-riscv64` 0.28.1 -> 0.28.2
  - `@esbuild/linux-s390x` 0.28.1 -> 0.28.2
  - `@esbuild/linux-x64` 0.28.1 -> 0.28.2
  - `@esbuild/netbsd-arm64` 0.28.1 -> 0.28.2
  - `@esbuild/netbsd-x64` 0.28.1 -> 0.28.2
  - `@esbuild/openbsd-arm64` 0.28.1 -> 0.28.2
  - `@esbuild/openbsd-x64` 0.28.1 -> 0.28.2
  - `@esbuild/openharmony-arm64` 0.28.1 -> 0.28.2
  - `@esbuild/sunos-x64` 0.28.1 -> 0.28.2
  - `@esbuild/win32-arm64` 0.28.1 -> 0.28.2
  - `@esbuild/win32-ia32` 0.28.1 -> 0.28.2
  - `@esbuild/win32-x64` 0.28.1 -> 0.28.2
  - `@eslint-community/eslint-utils` 4.9.1 -> 4.10.1
  - `@happy-dom/global-registrator` 20.11.0 -> 20.11.6
  - `@inquirer/checkbox` 5.2.1 -> 5.2.2
  - `@inquirer/confirm` 6.1.1 -> 6.2.0
  - `@inquirer/editor` 5.2.2 -> 5.3.0
  - `@inquirer/expand` 5.1.1 -> 5.1.2
  - `@inquirer/figures` 2.0.7 -> 2.0.8
  - `@inquirer/input` 5.1.2 -> 5.1.3
  - `@inquirer/number` 4.1.1 -> 4.2.0
  - `@inquirer/password` 5.1.1 -> 5.1.2
  - `@inquirer/prompts` 8.5.2 -> 8.6.0
  - `@inquirer/rawlist` 5.3.1 -> 5.3.2
  - `@inquirer/search` 4.2.1 -> 4.3.0
  - `@inquirer/select` 5.2.1 -> 5.2.2
  - `@napi-rs/wasm-runtime` 1.1.6 -> 1.2.3
  - `@noble/ciphers` 2.2.0 -> 2.3.0
  - `@noble/hashes` 2.2.0 -> 2.3.0
  - `@opentelemetry/resources` 2.9.0 -> 2.10.0
  - `@opentelemetry/sdk-metrics` 2.9.0 -> 2.10.0
  - `@orpc/client` 1.14.8 -> 1.15.0
  - `@orpc/contract` 1.14.8 -> 1.15.0
  - `@orpc/interop` 1.14.8 -> 1.15.0
  - `@orpc/json-schema` 1.14.8 -> 1.15.0
  - `@orpc/openapi` 1.14.8 -> 1.15.0
  - `@orpc/openapi-client` 1.14.8 -> 1.15.0
  - `@orpc/server` 1.14.8 -> 1.15.0
  - `@orpc/shared` 1.14.8 -> 1.15.0
  - `@orpc/standard-server` 1.14.8 -> 1.15.0
  - `@orpc/standard-server-aws-lambda` 1.14.8 -> 1.15.0
  - `@orpc/standard-server-fastify` 1.14.8 -> 1.15.0
  - `@orpc/standard-server-fetch` 1.14.8 -> 1.15.0
  - `@orpc/standard-server-node` 1.14.8 -> 1.15.0
  - `@orpc/standard-server-peer` 1.14.8 -> 1.15.0
  - `@orpc/tanstack-query` 1.14.8 -> 1.15.0
  - `@orpc/zod` 1.14.8 -> 1.15.0
  - `@oxc-project/types` 0.139.0 -> 0.146.0
  - `@oxc-resolver/binding-android-arm-eabi` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-android-arm64` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-darwin-arm64` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-darwin-x64` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-freebsd-x64` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-linux-arm-gnueabihf` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-linux-arm-musleabihf` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-linux-arm64-gnu` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-linux-arm64-musl` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-linux-ppc64-gnu` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-linux-riscv64-gnu` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-linux-riscv64-musl` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-linux-s390x-gnu` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-linux-x64-gnu` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-linux-x64-musl` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-openharmony-arm64` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-wasm32-wasi` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-win32-arm64-msvc` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-win32-x64-msvc` 11.24.2 -> 11.21.2
  - `@playwright/test` 1.61.1 -> 1.62.1
  - `@radix-ui/number` 1.1.2 -> 1.1.3
  - `@radix-ui/primitive` 1.1.5 -> 1.1.7
  - `@radix-ui/react-accordion` 1.2.16 -> 1.2.20
  - `@radix-ui/react-arrow` 1.1.11 -> 1.1.15
  - `@radix-ui/react-collapsible` 1.1.16 -> 1.1.20
  - `@radix-ui/react-collection` 1.1.12 -> 1.1.15
  - `@radix-ui/react-compose-refs` 1.1.3 -> 1.1.5
  - `@radix-ui/react-context` 1.2.0 -> 1.2.2
  - `@radix-ui/react-dialog` 1.1.19 -> 1.1.23
  - `@radix-ui/react-direction` 1.1.2 -> 1.1.4
  - `@radix-ui/react-dismissable-layer` 1.1.15 -> 1.1.19
  - `@radix-ui/react-focus-guards` 1.1.4 -> 1.1.6
  - `@radix-ui/react-focus-scope` 1.1.12 -> 1.1.16
  - `@radix-ui/react-id` 1.1.2 -> 1.1.4
  - `@radix-ui/react-popover` 1.1.19 -> 1.1.23
  - `@radix-ui/react-popper` 1.3.3 -> 1.3.7
  - `@radix-ui/react-portal` 1.1.13 -> 1.1.17
  - `@radix-ui/react-presence` 1.1.7 -> 1.1.10
  - `@radix-ui/react-primitive` 2.1.7 -> 2.1.10
  - `@radix-ui/react-select` 2.3.3 -> 2.3.7
  - `@radix-ui/react-slider` 1.4.3 -> 1.4.7
  - `@radix-ui/react-slot` 1.3.0 -> 1.3.3
  - `@radix-ui/react-tooltip` 1.2.12 -> 1.2.16
  - `@radix-ui/react-use-callback-ref` 1.1.2 -> 1.1.4
  - `@radix-ui/react-use-controllable-state` 1.2.3 -> 1.2.6
  - `@radix-ui/react-use-effect-event` 0.0.3 -> 0.0.5
  - `@radix-ui/react-use-layout-effect` 1.1.2 -> 1.1.4
  - `@radix-ui/react-use-previous` 1.1.2 -> 1.1.4
  - `@radix-ui/react-use-rect` 1.1.2 -> 1.1.4
  - `@radix-ui/react-use-size` 1.1.2 -> 1.1.4
  - `@radix-ui/react-visually-hidden` 1.2.7 -> 1.2.11
  - `@radix-ui/rect` 1.1.2 -> 1.1.3
  - `@rolldown/binding-android-arm64` 1.1.5 -> 1.2.5
  - `@rolldown/binding-darwin-arm64` 1.1.5 -> 1.2.5
  - `@rolldown/binding-darwin-x64` 1.1.5 -> 1.2.5
  - `@rolldown/binding-freebsd-x64` 1.1.5 -> 1.2.5
  - `@rolldown/binding-linux-arm-gnueabihf` 1.1.5 -> 1.2.5
  - `@rolldown/binding-linux-arm64-gnu` 1.1.5 -> 1.2.5
  - `@rolldown/binding-linux-arm64-musl` 1.1.5 -> 1.2.5
  - `@rolldown/binding-linux-ppc64-gnu` 1.1.5 -> 1.2.5
  - `@rolldown/binding-linux-s390x-gnu` 1.1.5 -> 1.2.5
  - `@rolldown/binding-linux-x64-gnu` 1.1.5 -> 1.2.5
  - `@rolldown/binding-linux-x64-musl` 1.1.5 -> 1.2.5
  - `@rolldown/binding-openharmony-arm64` 1.1.5 -> 1.2.5
  - `@rolldown/binding-win32-arm64-msvc` 1.1.5 -> 1.2.5
  - `@rolldown/binding-win32-x64-msvc` 1.1.5 -> 1.2.5
  - `@shikijs/core` 4.3.1 -> 4.4.3
  - `@shikijs/engine-javascript` 4.3.1 -> 4.4.3
  - `@shikijs/engine-oniguruma` 4.3.1 -> 4.4.3
  - `@shikijs/langs` 4.3.1 -> 4.4.3
  - `@shikijs/primitive` 4.3.1 -> 4.4.3
  - `@shikijs/themes` 4.3.1 -> 4.4.3
  - `@shikijs/types` 4.3.1 -> 4.4.3
  - `@storybook/addon-a11y` 10.5.9 -> 10.5.10
  - `@storybook/addon-docs` 10.5.9 -> 10.5.10
  - `@storybook/addon-themes` 10.5.9 -> 10.5.10
  - `@storybook/builder-vite` 10.5.9 -> 10.5.10
  - `@storybook/csf-plugin` 10.5.9 -> 10.5.10
  - `@storybook/react` 10.5.9 -> 10.5.10
  - `@storybook/react-dom-shim` 10.5.9 -> 10.5.10
  - `@storybook/react-vite` 10.5.9 -> 10.5.10
  - `@tanstack/query-core` 5.101.2 -> 5.102.0
  - `@tanstack/query-devtools` 5.101.2 -> 5.102.0
  - `@tanstack/react-query` 5.101.2 -> 5.102.0
  - `@tanstack/react-query-devtools` 5.101.2 -> 5.102.0
  - `@tanstack/react-virtual` 3.14.6 -> 3.14.10
  - `@tanstack/virtual-core` 3.17.4 -> 3.17.8
  - `@testcontainers/postgresql` 12.0.4 -> 12.1.0
  - `@testing-library/jest-dom` 6.9.1 -> 6.10.0
  - `@testing-library/user-event` 14.6.1 -> 14.6.6
  - `@types/d3-geo` 3.1.0 -> 3.1.1
  - `@types/d3-shape` 3.1.8 -> 3.2.0
  - `@types/node` 20.19.43 -> 26.2.0
  - `@types/pg` 8.20.0 -> 8.23.1
  - `@types/react` 19.2.17 -> 19.2.18
  - `@types/react-dom` 19.2.3 -> 19.2.4
  - `@types/semver` 7.7.1 -> 7.8.0
  - `@typescript-eslint/eslint-plugin` 8.64.0 -> 8.67.0
  - `@typescript-eslint/parser` 8.64.0 -> 8.67.0
  - `@typescript-eslint/project-service` 8.64.0 -> 8.67.0
  - `@typescript-eslint/scope-manager` 8.64.0 -> 8.67.0
  - `@typescript-eslint/tsconfig-utils` 8.64.0 -> 8.67.0
  - `@typescript-eslint/type-utils` 8.64.0 -> 8.67.0
  - `@typescript-eslint/types` 8.64.0 -> 8.67.0
  - `@typescript-eslint/typescript-estree` 8.64.0 -> 8.67.0
  - `@typescript-eslint/utils` 8.64.0 -> 8.67.0
  - `@typescript-eslint/visitor-keys` 8.64.0 -> 8.67.0
  - `@vitejs/plugin-react` 6.0.3 -> 6.1.0
  - `@xmldom/xmldom` 0.8.13 -> 0.8.15
  - `@xyflow/react` 12.11.2 -> 12.11.3
  - `@xyflow/system` 0.0.79 -> 0.0.80
  - `acorn` 8.17.0 -> 8.18.0
  - `ai` 6.0.230 -> 6.0.264
  - `ansi-regex` 6.2.2 -> 6.3.0
  - `astro` 7.1.3 -> 7.2.4
  - `axe-core` 4.12.1 -> 4.13.0
  - `bare-fs` 4.7.4 -> 4.8.0
  - `bare-url` 2.4.5 -> 2.5.2
  - `baseline-browser-mapping` 2.10.43 -> 2.11.15
  - `browserslist` 4.28.6 -> 4.28.8
  - `bullmq` 5.80.9 -> 5.81.3
  - `caniuse-lite` 1.0.30001806 -> 1.0.30001809
  - `cliui` 8.0.1 -> 9.0.1
  - `commander` 11.1.0 -> 14.0.3
  - `core-js-compat` 3.49.0 -> 3.50.0
  - `cytoscape` 3.34.0 -> 3.34.1
  - `dayjs` 1.11.21 -> 1.11.23
  - `default-browser` 5.5.0 -> 5.5.1
  - `devalue` 5.8.1 -> 5.9.1
  - `electron-to-chromium` 1.5.393 -> 1.5.412
  - `es-module-lexer` 2.3.1 -> 2.3.2
  - `es-toolkit` 1.49.0 -> 1.51.0
  - `esbuild` 0.28.1 -> 0.28.2
  - `eventsource-parser` 3.1.0 -> 3.1.1
  - `fast-uri` 3.1.5 -> 3.1.6
  - `fast-xml-builder` 1.3.0 -> 1.3.1
  - `fast-xml-parser` 5.10.1 -> 5.11.0
  - `flatted` 3.4.2 -> 3.4.4
  - `happy-dom` 20.11.0 -> 20.11.6
  - `human-id` 4.2.0 -> 4.2.1
  - `i18next` 26.3.6 -> 26.4.0
  - `immer` 11.1.15 -> 11.1.18
  - `is-plain-object` 5.0.0 -> 5.1.0
  - `is-unsafe` 2.0.0 -> 2.0.2
  - `jose` 6.2.3 -> 6.2.10
  - `lightningcss` 1.32.0 -> 1.33.0
  - `lightningcss-android-arm64` 1.32.0 -> 1.33.0
  - `lightningcss-darwin-arm64` 1.32.0 -> 1.33.0
  - `lightningcss-darwin-x64` 1.32.0 -> 1.33.0
  - `lightningcss-freebsd-x64` 1.32.0 -> 1.33.0
  - `lightningcss-linux-arm-gnueabihf` 1.32.0 -> 1.33.0
  - `lightningcss-linux-arm64-gnu` 1.32.0 -> 1.33.0
  - `lightningcss-linux-arm64-musl` 1.32.0 -> 1.33.0
  - `lightningcss-linux-x64-gnu` 1.32.0 -> 1.33.0
  - `lightningcss-linux-x64-musl` 1.32.0 -> 1.33.0
  - `lightningcss-win32-arm64-msvc` 1.32.0 -> 1.33.0
  - `lightningcss-win32-x64-msvc` 1.32.0 -> 1.33.0
  - `lucide-react` 1.25.0 -> 1.33.0
  - `magicast` 0.5.3 -> 0.5.4
  - `minimatch` 10.2.5 -> 10.2.6
  - `msgpackr` 2.0.4 -> 2.0.5
  - `mysql2` 3.23.0 -> 3.23.4
  - `nanostores` 1.4.0 -> 1.5.2
  - `node-mock-http` 1.0.4 -> 1.0.5
  - `node-releases` 2.0.51 -> 2.0.53
  - `nodemailer` 9.0.3 -> 9.0.5
  - `ohash` 2.0.11 -> 2.0.12
  - `open` 11.0.0 -> 11.0.1
  - `oxc-resolver` 11.24.2 -> 11.21.2
  - `p-limit` 7.3.0 -> 7.3.1
  - `p-queue` 9.3.1 -> 9.3.3
  - `pg` 8.22.0 -> 8.23.0
  - `pg-protocol` 1.15.0 -> 1.16.0
  - `playwright` 1.61.1 -> 1.62.1
  - `playwright-core` 1.61.1 -> 1.62.1
  - `postcss-selector-parser` 7.1.4 -> 7.1.5
  - `powershell-utils` 0.1.0 -> 0.2.0
  - `read-cache` 1.0.0 -> 1.0.2
  - `recast` 0.23.12 -> 0.23.21
  - `recharts` 3.9.2 -> 3.10.1
  - `remark-smartypants` 3.0.2 -> 3.0.3
  - `rolldown` 1.1.5 -> 1.2.5
  - `rollup-plugin-visualizer` 7.0.1 -> 7.1.1
  - `sanitize-html` 2.17.6 -> 2.17.7
  - `sax` 1.6.0 -> 1.6.1
  - `shiki` 4.3.1 -> 4.4.3
  - `smol-toml` 1.7.0 -> 1.8.0
  - `source-map` 0.7.6 -> 0.8.0
  - `storybook` 10.5.9 -> 10.5.10
  - `strnum` 2.4.1 -> 2.4.2
  - `syncpack` 15.3.2 -> 15.3.3
  - `syncpack-darwin-arm64` 15.3.2 -> 15.3.3
  - `syncpack-darwin-x64` 15.3.2 -> 15.3.3
  - `syncpack-linux-arm64` 15.3.2 -> 15.3.3
  - `syncpack-linux-arm64-musl` 15.3.2 -> 15.3.3
  - `syncpack-linux-x64` 15.3.2 -> 15.3.3
  - `syncpack-linux-x64-musl` 15.3.2 -> 15.3.3
  - `syncpack-windows-arm64` 15.3.2 -> 15.3.3
  - `syncpack-windows-x64` 15.3.2 -> 15.3.3
  - `testcontainers` 12.0.4 -> 12.1.0
  - `tinyexec` 1.2.4 -> 1.3.0
  - `tsx` 4.23.1 -> 4.23.12
  - `typescript-eslint` 8.64.0 -> 8.67.0
  - `unifont` 0.7.4 -> 0.7.5
  - `update-browserslist-db` 1.2.3 -> 1.3.1
  - `uuid` 14.0.1 -> 14.0.2
  - `vite` 8.1.5 -> 8.2.2
  - `wrap-ansi` 7.0.0 -> 9.0.2
  - `ws` 8.21.1 -> 8.21.3
  - `wsl-utils` 0.3.1 -> 1.0.0
  - `yargs` 17.7.3 -> 18.1.0

## 0.17.3

### Patch Changes

- 68ef4b2: Security: auto-remediated fixable vulnerabilities flagged by the daily scan.

  - `hono` 4.12.31 → 4.12.34 (CVE-2026-69207, CVE-2026-71848, CVE-2026-71850)
  - `js-yaml` 4.3.0 → 4.3.1 (GHSA-5p4m-2wfm-xmqj)
  - `postcss` 8.5.19 → 8.5.23 (CVE-2026-69153)
  - `brace-expansion` 5.0.8 → 5.0.9 (CVE-2026-69152)
  - `dompurify` 3.4.12 → 3.4.13 (GHSA-55q2-fjhq-7xh7)
  - `fast-uri` 3.1.4 → 3.1.5 (CVE-2026-18446)
  - `mermaid` 11.16.0 → 11.16.1 (CVE-2026-50159, CVE-2026-71436, CVE-2026-71437, CVE-2026-71439)
  - `nanoid` 3.3.16 → 3.3.18 (CVE-2026-67213)
  - `undici` 7.28.0 → 7.29.0 (CVE-2026-13697, CVE-2026-14643, CVE-2026-15157, CVE-2026-16728, CVE-2026-16729)

- c972254: Upgrade Better Auth to 1.7.1, adopt the OAuth Provider MCP plugin, and enforce
  shared PostgreSQL rate limits atomically. Preserve legacy OAuth tables during
  the schema migration so existing clients can be re-registered safely.
- Updated dependencies [68ef4b2]
- Updated dependencies [c972254]
  - @checkstack/ui@1.33.1
  - @checkstack/auth-frontend@0.16.3
  - @checkstack/about-frontend@0.6.3
  - @checkstack/announcement-frontend@0.11.3
  - @checkstack/catalog-frontend@0.22.3
  - @checkstack/command-frontend@0.6.3
  - @checkstack/dependency-frontend@0.9.3
  - @checkstack/status-page-frontend@0.10.1

## 0.17.2

### Patch Changes

- Updated dependencies [c83d0d1]
  - @checkstack/status-page-frontend@0.10.0
  - @checkstack/ui@1.33.0
  - @checkstack/about-frontend@0.6.2
  - @checkstack/announcement-frontend@0.11.2
  - @checkstack/auth-frontend@0.16.2
  - @checkstack/catalog-frontend@0.22.2
  - @checkstack/command-frontend@0.6.2
  - @checkstack/dependency-frontend@0.9.2

## 0.17.1

### Patch Changes

- Updated dependencies [c38551f]
  - @checkstack/ui@1.32.0
  - @checkstack/frontend-api@0.19.0
  - @checkstack/about-frontend@0.6.1
  - @checkstack/announcement-frontend@0.11.1
  - @checkstack/auth-frontend@0.16.1
  - @checkstack/catalog-frontend@0.22.1
  - @checkstack/command-frontend@0.6.1
  - @checkstack/dependency-frontend@0.9.1
  - @checkstack/status-page-frontend@0.9.1
  - @checkstack/status-page-common@0.7.1

## 0.17.0

### Minor Changes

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

- 56e5375: Migrate the frontend from react-router-dom v7 to react-router v8

  Resolves GHSA-qwww-vcr4-c8h2 (HIGH): React Router before 8.3.0 has an RSC-mode
  CSRF bypass that lets an action execute before the 400 response. Checkstack runs
  a client-side SPA (`<BrowserRouter>`) and does not use RSC mode, so the platform
  was not exploitable through it - but the advisory kept the dependency-graph
  security gate red on every pull request, and the fix is only available in the 8.x
  line, which the auto-remediation deliberately will not reach (it refuses major
  bumps).

  `react-router-dom` has no v8: it was folded into `react-router` in v7 and v8
  ships as `react-router` only. So this is a package swap rather than a range bump:

  - 31 packages now depend on `react-router@^8.3.0` instead of
    `react-router-dom@^7.16.0`, and 97 source files import from `react-router`.
  - The Module Federation host share, `optimizeDeps` and `dedupe` entries move to
    `react-router` (shared singleton `requiredVersion` `^8.0.0`). Remotes never
    shared the router, so the remote contract is unchanged.
  - The syncpack unified-range group tracks `react-router`, keeping the enforced
    single-range guarantee that a past four-range regression motivated.

  The API surface Checkstack uses is unchanged between v7 and v8 - `BrowserRouter`,
  `MemoryRouter`, `Routes`, `Route`, `Link`, `NavLink`, `useLocation`,
  `useNavigate`, `useParams` and `useSearchParams` are all exported by v8 with the
  same signatures - so no routing code changed beyond the import specifier. v8
  requires React >= 19.2.7, which the workspace already pins.

### Patch Changes

- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [56e5375]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
  - @checkstack/about-frontend@0.6.0
  - @checkstack/auth-frontend@0.16.0
  - @checkstack/common@0.24.0
  - @checkstack/status-page-common@0.7.0
  - @checkstack/ui@1.31.0
  - @checkstack/catalog-frontend@0.22.0
  - @checkstack/command-frontend@0.6.0
  - @checkstack/frontend-api@0.18.0
  - @checkstack/announcement-frontend@0.11.0
  - @checkstack/status-page-frontend@0.9.0
  - @checkstack/dependency-frontend@0.9.0
  - @checkstack/signal-common@0.3.2
  - @checkstack/signal-frontend@0.3.8

## 0.16.0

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

### Patch Changes

- ca6c4c7: Refresh `bun.lock` to the newest versions permitted by the existing semver
  ranges (Renovate lock-file maintenance). No `package.json` range changed, so
  this only affects the resolutions baked into the production image.

  Updated dependencies:

  - `@ai-sdk/gateway` 3.0.148 -> 3.0.153
  - `@ai-sdk/openai-compatible` 2.0.59 -> 2.0.62
  - `@ai-sdk/provider-utils` 4.0.38 -> 4.0.40
  - `@changesets/cli` 2.31.0 -> 2.31.1
  - `@grammyjs/types` 3.28.0 -> 4.0.0
  - `@happy-dom/global-registrator` 20.10.6 -> 20.11.0
  - `@nodable/entities` 2.2.0 -> 3.0.0
  - `@storybook/addon-a11y` 10.5.0 -> 10.5.2
  - `@storybook/addon-docs` 10.5.0 -> 10.5.2
  - `@storybook/addon-themes` 10.5.0 -> 10.5.2
  - `@storybook/builder-vite` 10.5.0 -> 10.5.2
  - `@storybook/csf-plugin` 10.5.0 -> 10.5.2
  - `@storybook/react` 10.5.0 -> 10.5.2
  - `@storybook/react-dom-shim` 10.5.0 -> 10.5.2
  - `@storybook/react-vite` 10.5.0 -> 10.5.2
  - `@typescript-eslint/eslint-plugin` 8.63.0 -> 8.64.0
  - `@typescript-eslint/parser` 8.63.0 -> 8.64.0
  - `@typescript-eslint/project-service` 8.63.0 -> 8.64.0
  - `@typescript-eslint/scope-manager` 8.63.0 -> 8.64.0
  - `@typescript-eslint/tsconfig-utils` 8.63.0 -> 8.64.0
  - `@typescript-eslint/type-utils` 8.63.0 -> 8.64.0
  - `@typescript-eslint/types` 8.63.0 -> 8.64.0
  - `@typescript-eslint/typescript-estree` 8.63.0 -> 8.64.0
  - `@typescript-eslint/utils` 8.63.0 -> 8.64.0
  - `@typescript-eslint/visitor-keys` 8.63.0 -> 8.64.0
  - `ai` 6.0.224 -> 6.0.230
  - `autoprefixer` 10.5.2 -> 10.5.4
  - `bullmq` 5.80.2 -> 5.80.9
  - `caniuse-lite` 1.0.30001805 -> 1.0.30001806
  - `electron-to-chromium` 1.5.389 -> 1.5.393
  - `fast-xml-parser` 5.10.0 -> 5.10.1
  - `grammy` 1.44.0 -> 1.45.1
  - `happy-dom` 20.10.6 -> 20.11.0
  - `hono` 4.12.30 -> 4.12.31
  - `immer` 11.1.11 -> 11.1.15
  - `lucide-react` 1.24.0 -> 1.25.0
  - `mysql2` 3.22.6 -> 3.23.0
  - `obug` 2.1.3 -> 2.1.4
  - `storybook` 10.5.0 -> 10.5.2
  - `typescript-eslint` 8.63.0 -> 8.64.0
  - `vite` 8.1.4 -> 8.1.5
  - `ws` 8.21.0 -> 8.21.1

- be74b01: Fix custom-domain status pages serving the admin app (or 404) instead of the status page

  Thanks to @stuajnht for reporting: a verified, published custom domain loaded the
  admin SPA rather than its status page when the deployment sat behind a reverse
  proxy or ingress that rewrites the `Host` header to an internal service name and
  forwards the original public host as `X-Forwarded-Host`.

  The public-host routing match and the `/api/config` origin read the raw `Host`
  header, so behind such a proxy they saw the internal service name, never matched
  a configured page, and fell through to the admin bundle. The request-origin
  derivation already honored `X-Forwarded-Host`, so routing and origin disagreed.

  Both now resolve the request host through a single `resolveRequestHost` helper
  that reads `X-Forwarded-Host` (first hop) and falls back to `Host`, matching the
  request-origin precedence. The routing e2e test previously mirrored the bug (it
  read the raw `Host` header too), so it passed while the real path was broken; it
  now exercises the `X-Forwarded-Host` case and locks the behaviour in.

  Second, the frontend build never emitted the `public.html` the backend serves to
  a custom-domain host - so even once routing resolved the host correctly, the SPA
  fallback 404'd (`public.html` missing => fail-safe 404). The custom-domain public
  bundle has therefore never actually served since it was introduced in #341; it
  was only ever exercised via the same-origin `/statuspage/view/:slug` path, which
  serves `index.html`. Because `main.tsx` is a single entry that branches to the
  lean `PublicApp` at runtime from the `publicHost` the backend inlines, the build
  now emits `public.html` as a copy of the built `index.html`, so the custom-domain
  navigational route serves the public bundle instead of 404ing. Verified end to
  end over real HTTP: a request with `Host: <internal>` + `X-Forwarded-Host:
<custom-domain>` returns 200 with the lean public bootstrap (`publicHost` set,
  `enabledPlugins: []`), while the primary host still serves the admin bundle.

- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be5c907]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
  - @checkstack/announcement-frontend@0.10.0
  - @checkstack/ui@1.30.0
  - @checkstack/dependency-frontend@0.8.10
  - @checkstack/catalog-frontend@0.21.2
  - @checkstack/auth-frontend@0.15.0
  - @checkstack/status-page-frontend@0.8.0
  - @checkstack/status-page-common@0.6.5
  - @checkstack/frontend-api@0.17.0
  - @checkstack/about-frontend@0.5.9
  - @checkstack/command-frontend@0.5.15

## 0.15.4

### Patch Changes

- d18adf2: Refresh `bun.lock` to the newest versions permitted by the existing semver
  ranges (Renovate lock-file maintenance). No `package.json` range changed, so
  this only affects the resolutions baked into the production image.

  Updated dependencies:

  - `@orpc/client` 1.14.7 -> 1.14.8
  - `@orpc/contract` 1.14.7 -> 1.14.8
  - `@orpc/interop` 1.14.7 -> 1.14.8
  - `@orpc/json-schema` 1.14.7 -> 1.14.8
  - `@orpc/openapi` 1.14.7 -> 1.14.8
  - `@orpc/openapi-client` 1.14.7 -> 1.14.8
  - `@orpc/server` 1.14.7 -> 1.14.8
  - `@orpc/shared` 1.14.7 -> 1.14.8
  - `@orpc/standard-server` 1.14.7 -> 1.14.8
  - `@orpc/standard-server-aws-lambda` 1.14.7 -> 1.14.8
  - `@orpc/standard-server-fastify` 1.14.7 -> 1.14.8
  - `@orpc/standard-server-fetch` 1.14.7 -> 1.14.8
  - `@orpc/standard-server-node` 1.14.7 -> 1.14.8
  - `@orpc/standard-server-peer` 1.14.7 -> 1.14.8
  - `@orpc/tanstack-query` 1.14.7 -> 1.14.8
  - `@orpc/zod` 1.14.7 -> 1.14.8
  - `hono` 4.12.28 -> 4.12.30
  - `postcss` 8.5.18 -> 8.5.19
  - `tsx` 4.23.0 -> 4.23.1

- Updated dependencies [53081bd]
  - @checkstack/catalog-frontend@0.21.1
  - @checkstack/dependency-frontend@0.8.9

## 0.15.3

### Patch Changes

- 1219242: Refresh `bun.lock` to the newest versions permitted by the existing semver
  ranges (Renovate lock-file maintenance). No `package.json` range changed, so
  this only affects the resolutions baked into the production image.

  Updated dependencies:

  - `@floating-ui/core` 1.7.5 -> 1.8.0
  - `@floating-ui/dom` 1.7.6 -> 1.8.0
  - `@floating-ui/react-dom` 2.1.8 -> 2.1.9
  - `@floating-ui/utils` 0.2.11 -> 0.2.12
  - `@oxc-resolver/binding-android-arm-eabi` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-android-arm64` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-darwin-arm64` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-darwin-x64` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-freebsd-x64` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-linux-arm-gnueabihf` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-linux-arm-musleabihf` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-linux-arm64-gnu` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-linux-arm64-musl` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-linux-ppc64-gnu` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-linux-riscv64-gnu` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-linux-riscv64-musl` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-linux-s390x-gnu` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-linux-x64-gnu` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-linux-x64-musl` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-openharmony-arm64` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-wasm32-wasi` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-win32-arm64-msvc` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-win32-x64-msvc` 11.23.0 -> 11.24.2
  - `@tanstack/react-virtual` 3.14.5 -> 3.14.6
  - `@tanstack/virtual-core` 3.17.3 -> 3.17.4
  - `baseline-browser-mapping` 2.10.42 -> 2.10.43
  - `browserslist` 4.28.5 -> 4.28.6
  - `bullmq` 5.80.1 -> 5.80.2
  - `caniuse-lite` 1.0.30001803 -> 1.0.30001805
  - `dompurify` 3.4.11 -> 3.4.12
  - `es-module-lexer` 2.3.0 -> 2.3.1
  - `fast-xml-builder` 1.2.1 -> 1.3.0
  - `fast-xml-parser` 5.9.3 -> 5.10.0
  - `is-unsafe` 1.0.1 -> 2.0.0
  - `ldapts` 8.1.8 -> 8.2.0
  - `nanoid` 3.3.15 -> 3.3.16
  - `oxc-resolver` 11.23.0 -> 11.24.2
  - `postcss` 8.5.16 -> 8.5.18
  - `sql-escaper` 1.4.0 -> 1.5.1
  - `svgo` 4.0.1 -> 4.0.2
  - `tar` 7.5.19 -> 7.5.20
  - `xml-naming` 0.1.0 -> 0.3.0

- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
  - @checkstack/ui@1.29.0
  - @checkstack/auth-frontend@0.14.0
  - @checkstack/catalog-frontend@0.21.0
  - @checkstack/dependency-frontend@0.8.8
  - @checkstack/frontend-api@0.16.1
  - @checkstack/announcement-frontend@0.9.6
  - @checkstack/status-page-frontend@0.7.6
  - @checkstack/common@0.23.0
  - @checkstack/about-frontend@0.5.8
  - @checkstack/command-frontend@0.5.14
  - @checkstack/status-page-common@0.6.4
  - @checkstack/signal-common@0.3.1
  - @checkstack/signal-frontend@0.3.7

## 0.15.2

### Patch Changes

- 56af572: Pin `@module-federation/vite` (1.16.15) and `@module-federation/runtime`
  (2.7.0) exactly in the host, matching the already-pinned plugin frontend
  template. This repo's Renovate policy only runs automerged lock-file
  maintenance within the hand-curated `package.json` ranges - a caret range on
  the Module Federation packages meant a broken upstream release (like 1.17.1)
  could ride into the single maintenance PR once past the release-age cooldown,
  fail CI there, and block every other security update until untangled. MF is
  the host<->remote ABI surface, so host and scaffold template must move
  together: a new lockstep guard test fails whenever one pin is bumped without
  the other. Resolved versions are unchanged (the lockfile already held these);
  future MF bumps are now deliberate edits gated by the full CI, including the
  external-plugin lifecycle test.
- 229bdad: Refresh `bun.lock` to the newest versions permitted by the existing semver
  ranges (Renovate lock-file maintenance). No `package.json` range changed, so
  this only affects the resolutions baked into the production image.

  Updated dependencies:

  - `@ai-sdk/gateway` 3.0.146 -> 3.0.148
  - `@eslint/eslintrc` 3.3.5 -> 3.3.6
  - `@eslint/js` 9.39.4 -> 9.39.5
  - `ai` 6.0.222 -> 6.0.224
  - `bullmq` 5.80.0 -> 5.80.1
  - `eslint` 9.39.4 -> 9.39.5
  - `sanitize-html` 2.17.5 -> 2.17.6
  - `shell-quote` 1.9.0 -> 1.10.0

- Updated dependencies [56af572]
- Updated dependencies [56af572]
  - @checkstack/ui@1.28.2
  - @checkstack/about-frontend@0.5.7
  - @checkstack/announcement-frontend@0.9.5
  - @checkstack/auth-frontend@0.13.6
  - @checkstack/catalog-frontend@0.20.2
  - @checkstack/command-frontend@0.5.13
  - @checkstack/dependency-frontend@0.8.7
  - @checkstack/status-page-frontend@0.7.5
  - @checkstack/common@0.22.0
  - @checkstack/frontend-api@0.16.0
  - @checkstack/signal-common@0.3.0
  - @checkstack/signal-frontend@0.3.6
  - @checkstack/status-page-common@0.6.3

## 0.15.1

### Patch Changes

- fa873e3: Refresh `bun.lock` to the newest versions permitted by the existing semver
  ranges (Renovate lock-file maintenance). No `package.json` range changed, so
  this only affects the resolutions baked into the production image.

  Updated dependencies:

  - `@module-federation/vite` 1.16.14 -> 1.16.15
  - `@ungap/structured-clone` 1.3.2 -> 1.3.3
  - `ignore` 7.0.5 -> 7.0.6

- Updated dependencies [6540703]
  - @checkstack/ui@1.28.1
  - @checkstack/about-frontend@0.5.6
  - @checkstack/announcement-frontend@0.9.4
  - @checkstack/auth-frontend@0.13.5
  - @checkstack/catalog-frontend@0.20.1
  - @checkstack/command-frontend@0.5.12
  - @checkstack/dependency-frontend@0.8.6
  - @checkstack/status-page-frontend@0.7.4

## 0.15.0

### Minor Changes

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

- 6d8bf23: Refresh `bun.lock` to the newest versions permitted by the existing semver
  ranges (Renovate lock-file maintenance). No `package.json` range changed, so
  this only affects the resolutions baked into the production image.

  Updated dependencies:

  - `@adobe/css-tools` 4.4.4 -> 4.5.0
  - `@ai-sdk/gateway` 3.0.122 -> 3.0.146
  - `@ai-sdk/openai-compatible` 2.0.48 -> 2.0.59
  - `@ai-sdk/provider` 3.0.10 -> 3.0.14
  - `@ai-sdk/provider-utils` 4.0.27 -> 4.0.38
  - `@astrojs/language-server` 2.16.7 -> 2.16.11
  - `@astrojs/markdown-remark` 7.2.0 -> 7.2.1
  - `@astrojs/mdx` 5.0.4 -> 5.0.6
  - `@astrojs/sitemap` 3.7.2 -> 3.7.3
  - `@astrojs/starlight` 0.38.4 -> 0.38.5
  - `@astrojs/yaml2ts` 0.2.3 -> 0.2.4
  - `@babel/code-frame` 7.29.0 -> 7.29.7
  - `@babel/compat-data` 7.29.0 -> 7.29.7
  - `@babel/core` 7.29.0 -> 7.29.7
  - `@babel/generator` 7.29.1 -> 7.29.7
  - `@babel/helper-compilation-targets` 7.28.6 -> 7.29.7
  - `@babel/helper-globals` 7.28.0 -> 7.29.7
  - `@babel/helper-module-imports` 7.28.6 -> 7.29.7
  - `@babel/helper-module-transforms` 7.28.6 -> 7.29.7
  - `@babel/helper-string-parser` 7.27.1 -> 7.29.7
  - `@babel/helper-validator-identifier` 7.28.5 -> 7.29.7
  - `@babel/helper-validator-option` 7.27.1 -> 7.29.7
  - `@babel/helpers` 7.29.2 -> 7.29.7
  - `@babel/parser` 7.29.2 -> 7.29.7
  - `@babel/runtime` 7.29.2 -> 7.29.7
  - `@babel/template` 7.28.6 -> 7.29.7
  - `@babel/traverse` 7.29.0 -> 7.29.7
  - `@babel/types` 7.29.0 -> 7.29.7
  - `@better-auth/core` 1.6.13 -> 1.6.23
  - `@better-auth/drizzle-adapter` 1.6.13 -> 1.6.23
  - `@better-auth/kysely-adapter` 1.6.13 -> 1.6.23
  - `@better-auth/memory-adapter` 1.6.13 -> 1.6.23
  - `@better-auth/mongo-adapter` 1.6.13 -> 1.6.23
  - `@better-auth/prisma-adapter` 1.6.13 -> 1.6.23
  - `@better-auth/telemetry` 1.6.13 -> 1.6.23
  - `@better-auth/utils` 0.4.1 -> 0.4.2
  - `@better-fetch/fetch` 1.1.21 -> 1.3.1
  - `@capsizecss/unpack` 4.0.0 -> 4.0.1
  - `@clack/core` 1.3.0 -> 1.4.3
  - `@clack/prompts` 1.3.0 -> 1.7.0
  - `@date-fns/tz` 1.4.1 -> 1.5.0
  - `@emnapi/core` 1.10.0 -> 1.11.1
  - `@emnapi/runtime` 1.9.2 -> 1.11.2
  - `@emnapi/wasi-threads` 1.2.1 -> 1.2.2
  - `@expressive-code/core` 0.41.7 -> 0.42.0
  - `@expressive-code/plugin-frames` 0.41.7 -> 0.42.0
  - `@expressive-code/plugin-shiki` 0.41.7 -> 0.42.0
  - `@expressive-code/plugin-text-markers` 0.41.7 -> 0.42.0
  - `@grammyjs/types` 3.26.0 -> 3.28.0
  - `@grpc/proto-loader` 0.8.0 -> 0.8.1
  - `@happy-dom/global-registrator` 20.9.0 -> 20.10.6
  - `@humanfs/core` 0.19.1 -> 0.19.2
  - `@humanfs/node` 0.16.7 -> 0.16.8
  - `@iconify/utils` 3.1.3 -> 3.1.4
  - `@inquirer/ansi` 2.0.5 -> 2.0.7
  - `@inquirer/checkbox` 5.1.3 -> 5.2.1
  - `@inquirer/confirm` 6.0.11 -> 6.1.1
  - `@inquirer/core` 11.1.8 -> 11.2.1
  - `@inquirer/editor` 5.1.0 -> 5.2.2
  - `@inquirer/expand` 5.0.12 -> 5.1.1
  - `@inquirer/figures` 2.0.5 -> 2.0.7
  - `@inquirer/input` 5.0.11 -> 5.1.2
  - `@inquirer/number` 4.0.11 -> 4.1.1
  - `@inquirer/password` 5.0.11 -> 5.1.1
  - `@inquirer/prompts` 8.4.1 -> 8.5.2
  - `@inquirer/rawlist` 5.2.7 -> 5.3.1
  - `@inquirer/search` 4.1.7 -> 4.2.1
  - `@inquirer/select` 5.1.3 -> 5.2.1
  - `@inquirer/type` 4.0.5 -> 4.0.7
  - `@ioredis/commands` 1.5.1 -> 1.10.0
  - `@module-federation/dts-plugin` 2.5.1 -> 2.7.0
  - `@module-federation/error-codes` 2.5.1 -> 2.7.0
  - `@module-federation/managers` 2.5.1 -> 2.7.0
  - `@module-federation/runtime` 2.5.1 -> 2.7.0
  - `@module-federation/runtime-core` 2.5.1 -> 2.7.0
  - `@module-federation/sdk` 2.5.1 -> 2.7.0
  - `@module-federation/third-party-dts-extractor` 2.5.1 -> 2.7.0
  - `@module-federation/vite` 1.16.4 -> 1.16.14
  - `@msgpackr-extract/msgpackr-extract-darwin-arm64` 3.0.3 -> 3.0.4
  - `@msgpackr-extract/msgpackr-extract-darwin-x64` 3.0.3 -> 3.0.4
  - `@msgpackr-extract/msgpackr-extract-linux-arm` 3.0.3 -> 3.0.4
  - `@msgpackr-extract/msgpackr-extract-linux-arm64` 3.0.3 -> 3.0.4
  - `@msgpackr-extract/msgpackr-extract-linux-x64` 3.0.3 -> 3.0.4
  - `@msgpackr-extract/msgpackr-extract-win32-x64` 3.0.3 -> 3.0.4
  - `@napi-rs/wasm-runtime` 1.1.4 -> 1.1.6
  - `@nodable/entities` 2.1.1 -> 2.2.0
  - `@opentelemetry/semantic-conventions` 1.40.0 -> 1.43.0
  - `@orpc/client` 1.14.4 -> 1.14.7
  - `@orpc/contract` 1.14.4 -> 1.14.7
  - `@orpc/interop` 1.14.4 -> 1.14.7
  - `@orpc/json-schema` 1.14.4 -> 1.14.7
  - `@orpc/openapi` 1.14.4 -> 1.14.7
  - `@orpc/openapi-client` 1.14.4 -> 1.14.7
  - `@orpc/server` 1.14.4 -> 1.14.7
  - `@orpc/shared` 1.14.4 -> 1.14.7
  - `@orpc/standard-server` 1.14.4 -> 1.14.7
  - `@orpc/standard-server-aws-lambda` 1.14.4 -> 1.14.7
  - `@orpc/standard-server-fastify` 1.14.4 -> 1.14.7
  - `@orpc/standard-server-fetch` 1.14.4 -> 1.14.7
  - `@orpc/standard-server-node` 1.14.4 -> 1.14.7
  - `@orpc/standard-server-peer` 1.14.4 -> 1.14.7
  - `@orpc/tanstack-query` 1.14.4 -> 1.14.7
  - `@orpc/zod` 1.14.4 -> 1.14.7
  - `@oxc-project/types` 0.133.0 -> 0.139.0
  - `@oxc-resolver/binding-android-arm-eabi` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-android-arm64` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-darwin-arm64` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-darwin-x64` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-freebsd-x64` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-linux-arm-gnueabihf` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-linux-arm-musleabihf` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-linux-arm64-gnu` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-linux-arm64-musl` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-linux-ppc64-gnu` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-linux-riscv64-gnu` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-linux-riscv64-musl` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-linux-s390x-gnu` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-linux-x64-gnu` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-linux-x64-musl` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-openharmony-arm64` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-wasm32-wasi` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-win32-arm64-msvc` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-win32-x64-msvc` 11.20.0 -> 11.23.0
  - `@playwright/test` 1.60.0 -> 1.61.1
  - `@protobufjs/utf8` 1.1.1 -> 1.1.2
  - `@radix-ui/number` 1.1.1 -> 1.1.2
  - `@radix-ui/primitive` 1.1.3 -> 1.1.5
  - `@radix-ui/react-accordion` 1.2.12 -> 1.2.16
  - `@radix-ui/react-arrow` 1.1.7 -> 1.1.11
  - `@radix-ui/react-collapsible` 1.1.12 -> 1.1.16
  - `@radix-ui/react-collection` 1.1.7 -> 1.1.12
  - `@radix-ui/react-compose-refs` 1.1.2 -> 1.1.3
  - `@radix-ui/react-context` 1.1.2 -> 1.2.0
  - `@radix-ui/react-dialog` 1.1.15 -> 1.1.19
  - `@radix-ui/react-direction` 1.1.1 -> 1.1.2
  - `@radix-ui/react-dismissable-layer` 1.1.11 -> 1.1.15
  - `@radix-ui/react-focus-guards` 1.1.3 -> 1.1.4
  - `@radix-ui/react-focus-scope` 1.1.7 -> 1.1.12
  - `@radix-ui/react-id` 1.1.1 -> 1.1.2
  - `@radix-ui/react-popover` 1.1.15 -> 1.1.19
  - `@radix-ui/react-popper` 1.2.8 -> 1.3.3
  - `@radix-ui/react-portal` 1.1.9 -> 1.1.13
  - `@radix-ui/react-presence` 1.1.5 -> 1.1.7
  - `@radix-ui/react-primitive` 2.1.3 -> 2.1.7
  - `@radix-ui/react-select` 2.2.6 -> 2.3.3
  - `@radix-ui/react-slider` 1.3.6 -> 1.4.3
  - `@radix-ui/react-tooltip` 1.2.10 -> 1.2.12
  - `@radix-ui/react-use-callback-ref` 1.1.1 -> 1.1.2
  - `@radix-ui/react-use-controllable-state` 1.2.2 -> 1.2.3
  - `@radix-ui/react-use-effect-event` 0.0.2 -> 0.0.3
  - `@radix-ui/react-use-layout-effect` 1.1.1 -> 1.1.2
  - `@radix-ui/react-use-previous` 1.1.1 -> 1.1.2
  - `@radix-ui/react-use-rect` 1.1.1 -> 1.1.2
  - `@radix-ui/react-use-size` 1.1.1 -> 1.1.2
  - `@radix-ui/react-visually-hidden` 1.2.3 -> 1.2.7
  - `@radix-ui/rect` 1.1.1 -> 1.1.2
  - `@reduxjs/toolkit` 2.11.2 -> 2.12.0
  - `@rolldown/binding-android-arm64` 1.0.3 -> 1.1.5
  - `@rolldown/binding-darwin-arm64` 1.0.3 -> 1.1.5
  - `@rolldown/binding-darwin-x64` 1.0.3 -> 1.1.5
  - `@rolldown/binding-freebsd-x64` 1.0.3 -> 1.1.5
  - `@rolldown/binding-linux-arm-gnueabihf` 1.0.3 -> 1.1.5
  - `@rolldown/binding-linux-arm64-gnu` 1.0.3 -> 1.1.5
  - `@rolldown/binding-linux-arm64-musl` 1.0.3 -> 1.1.5
  - `@rolldown/binding-linux-ppc64-gnu` 1.0.3 -> 1.1.5
  - `@rolldown/binding-linux-s390x-gnu` 1.0.3 -> 1.1.5
  - `@rolldown/binding-linux-x64-gnu` 1.0.3 -> 1.1.5
  - `@rolldown/binding-linux-x64-musl` 1.0.3 -> 1.1.5
  - `@rolldown/binding-openharmony-arm64` 1.0.3 -> 1.1.5
  - `@rolldown/binding-wasm32-wasi` 1.0.3 -> 1.1.5
  - `@rolldown/binding-win32-arm64-msvc` 1.0.3 -> 1.1.5
  - `@rolldown/binding-win32-x64-msvc` 1.0.3 -> 1.1.5
  - `@rolldown/pluginutils` 1.0.0 -> 1.0.1
  - `@rollup/pluginutils` 5.3.0 -> 5.4.0
  - `@rollup/rollup-android-arm-eabi` 4.60.2 -> 4.62.2
  - `@rollup/rollup-android-arm64` 4.60.2 -> 4.62.2
  - `@rollup/rollup-darwin-arm64` 4.60.2 -> 4.62.2
  - `@rollup/rollup-darwin-x64` 4.60.2 -> 4.62.2
  - `@rollup/rollup-freebsd-arm64` 4.60.2 -> 4.62.2
  - `@rollup/rollup-freebsd-x64` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-arm-gnueabihf` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-arm-musleabihf` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-arm64-gnu` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-arm64-musl` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-loong64-gnu` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-loong64-musl` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-ppc64-gnu` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-ppc64-musl` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-riscv64-gnu` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-riscv64-musl` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-s390x-gnu` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-x64-gnu` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-x64-musl` 4.60.2 -> 4.62.2
  - `@rollup/rollup-openbsd-x64` 4.60.2 -> 4.62.2
  - `@rollup/rollup-openharmony-arm64` 4.60.2 -> 4.62.2
  - `@rollup/rollup-win32-arm64-msvc` 4.60.2 -> 4.62.2
  - `@rollup/rollup-win32-ia32-msvc` 4.60.2 -> 4.62.2
  - `@rollup/rollup-win32-x64-gnu` 4.60.2 -> 4.62.2
  - `@rollup/rollup-win32-x64-msvc` 4.60.2 -> 4.62.2
  - `@shikijs/core` 4.0.2 -> 4.3.1
  - `@shikijs/engine-javascript` 4.0.2 -> 4.3.1
  - `@shikijs/engine-oniguruma` 4.0.2 -> 4.3.1
  - `@shikijs/langs` 4.0.2 -> 4.3.1
  - `@shikijs/primitive` 4.0.2 -> 4.3.1
  - `@shikijs/themes` 4.0.2 -> 4.3.1
  - `@shikijs/types` 4.0.2 -> 4.3.1
  - `@storybook/addon-a11y` 10.4.1 -> 10.5.0
  - `@storybook/addon-docs` 10.4.1 -> 10.5.0
  - `@storybook/addon-themes` 10.4.1 -> 10.5.0
  - `@storybook/builder-vite` 10.4.1 -> 10.5.0
  - `@storybook/csf-plugin` 10.4.1 -> 10.5.0
  - `@storybook/icons` 2.0.2 -> 2.1.0
  - `@storybook/react` 10.4.1 -> 10.5.0
  - `@storybook/react-dom-shim` 10.4.1 -> 10.5.0
  - `@storybook/react-vite` 10.4.1 -> 10.5.0
  - `@tanstack/query-core` 5.100.14 -> 5.101.2
  - `@tanstack/query-devtools` 5.100.14 -> 5.101.2
  - `@tanstack/react-query` 5.100.14 -> 5.101.2
  - `@tanstack/react-query-devtools` 5.100.14 -> 5.101.2
  - `@testcontainers/postgresql` 12.0.3 -> 12.0.4
  - `@tybys/wasm-util` 0.10.1 -> 0.10.3
  - `@types/d3-random` 3.0.3 -> 3.0.4
  - `@types/estree` 1.0.8 -> 1.0.9
  - `@types/hast` 3.0.4 -> 3.0.5
  - `@types/inquirer` 8.2.12 -> 8.2.13
  - `@types/mdx` 2.0.13 -> 2.0.14
  - `@types/node` 20.19.39 -> 20.19.43
  - `@types/nodemailer` 8.0.0 -> 8.0.1
  - `@types/react` 19.2.16 -> 19.2.17
  - `@typescript-eslint/eslint-plugin` 8.59.3 -> 8.63.0
  - `@typescript-eslint/parser` 8.59.3 -> 8.63.0
  - `@typescript-eslint/project-service` 8.59.3 -> 8.63.0
  - `@typescript-eslint/scope-manager` 8.59.3 -> 8.63.0
  - `@typescript-eslint/tsconfig-utils` 8.59.3 -> 8.63.0
  - `@typescript-eslint/type-utils` 8.59.3 -> 8.63.0
  - `@typescript-eslint/types` 8.59.3 -> 8.63.0
  - `@typescript-eslint/typescript-estree` 8.59.3 -> 8.63.0
  - `@typescript-eslint/utils` 8.59.3 -> 8.63.0
  - `@typescript-eslint/visitor-keys` 8.59.3 -> 8.63.0
  - `@typescript/native-preview` 7.0.0-dev.20260513.1 -> 7.0.0-dev.20260707.2
  - `@typescript/native-preview-darwin-arm64` 7.0.0-dev.20260513.1 -> 7.0.0-dev.20260707.2
  - `@typescript/native-preview-darwin-x64` 7.0.0-dev.20260513.1 -> 7.0.0-dev.20260707.2
  - `@typescript/native-preview-linux-arm` 7.0.0-dev.20260513.1 -> 7.0.0-dev.20260707.2
  - `@typescript/native-preview-linux-arm64` 7.0.0-dev.20260513.1 -> 7.0.0-dev.20260707.2
  - `@typescript/native-preview-linux-x64` 7.0.0-dev.20260513.1 -> 7.0.0-dev.20260707.2
  - `@typescript/native-preview-win32-arm64` 7.0.0-dev.20260513.1 -> 7.0.0-dev.20260707.2
  - `@typescript/native-preview-win32-x64` 7.0.0-dev.20260513.1 -> 7.0.0-dev.20260707.2
  - `@ungap/structured-clone` 1.3.0 -> 1.3.2
  - `@vitejs/plugin-react` 6.0.2 -> 6.0.3
  - `@xyflow/react` 12.11.0 -> 12.11.2
  - `@xyflow/system` 0.0.77 -> 0.0.79
  - `acorn` 8.16.0 -> 8.17.0
  - `ai` 6.0.194 -> 6.0.222
  - `ajv` 8.18.0 -> 8.20.0
  - `astro-expressive-code` 0.41.7 -> 0.42.0
  - `autoprefixer` 10.5.0 -> 10.5.2
  - `axe-core` 4.11.4 -> 4.12.1
  - `bare-fs` 4.7.2 -> 4.7.4
  - `bare-path` 3.0.1 -> 3.1.1
  - `baseline-browser-mapping` 2.10.19 -> 2.10.42
  - `bcp-47` 2.1.0 -> 2.1.1
  - `better-auth` 1.6.13 -> 1.6.23
  - `better-call` 1.3.5 -> 1.3.7
  - `brace-expansion` 5.0.6 -> 5.0.7
  - `browserslist` 4.28.2 -> 4.28.5
  - `builtin-modules` 5.1.0 -> 5.3.0
  - `bullmq` 5.74.1 -> 5.80.0
  - `caniuse-lite` 1.0.30001788 -> 1.0.30001803
  - `chardet` 2.1.1 -> 2.2.0
  - `cluster-key-slot` 1.1.2 -> 1.1.1
  - `dockerode` 5.0.0 -> 5.0.1
  - `electron-to-chromium` 1.5.336 -> 1.5.389
  - `empathic` 2.0.0 -> 2.0.1
  - `es-module-lexer` 2.1.0 -> 2.3.0
  - `es-toolkit` 1.45.1 -> 1.49.0
  - `estree-walker` 3.0.3 -> 2.0.2
  - `expressive-code` 0.41.7 -> 0.42.0
  - `fast-uri` 3.1.2 -> 3.1.3
  - `fast-wrap-ansi` 0.2.0 -> 0.2.2
  - `fast-xml-builder` 1.2.0 -> 1.2.1
  - `fast-xml-parser` 5.8.0 -> 5.9.3
  - `get-port` 7.2.0 -> 5.1.1
  - `grammy` 1.42.0 -> 1.44.0
  - `happy-dom` 20.9.0 -> 20.10.6
  - `hasown` 2.0.2 -> 2.0.4
  - `hono` 4.12.26 -> 4.12.28
  - `human-id` 4.1.3 -> 4.2.0
  - `iconv-lite` 0.7.2 -> 0.7.3
  - `immer` 10.2.0 -> 11.1.11
  - `inquirer` 13.4.1 -> 13.4.3
  - `ioredis` 5.10.1 -> 5.11.1
  - `is-core-module` 2.16.1 -> 2.16.2
  - `js-yaml` 4.2.0 -> 4.3.0
  - `ldapts` 8.1.7 -> 8.1.8
  - `lru-cache` 11.3.6 -> 11.5.2
  - `lucide-react` 1.17.0 -> 1.24.0
  - `magicast` 0.5.2 -> 0.5.3
  - `micromark-extension-directive` 3.0.2 -> 4.0.0
  - `msgpackr` 1.11.5 -> 2.0.4
  - `msgpackr-extract` 3.0.3 -> 3.0.4
  - `mysql2` 3.22.0 -> 3.22.6
  - `nan` 2.26.2 -> 2.28.0
  - `nanoid` 3.3.12 -> 3.3.15
  - `nanostores` 1.2.0 -> 1.4.0
  - `node-releases` 2.0.37 -> 2.0.51
  - `nodemailer` 9.0.1 -> 9.0.3
  - `obug` 2.1.1 -> 2.1.3
  - `oxc-resolver` 11.20.0 -> 11.23.0
  - `p-queue` 9.2.0 -> 9.3.1
  - `path-expression-matcher` 1.5.0 -> 1.6.2
  - `pg` 8.21.0 -> 8.22.0
  - `pg-connection-string` 2.13.0 -> 2.14.0
  - `pg-protocol` 1.13.0 -> 1.15.0
  - `picomatch` 4.0.4 -> 4.0.5
  - `playwright` 1.60.0 -> 1.61.1
  - `playwright-core` 1.60.0 -> 1.61.1
  - `postcss` 8.5.15 -> 8.5.16
  - `property-information` 7.1.0 -> 7.2.0
  - `protobufjs` 7.6.4 -> 7.6.5
  - `react-redux` 9.2.0 -> 9.3.0
  - `react-router` 7.16.0 -> 7.18.1
  - `react-router-dom` 7.16.0 -> 7.18.1
  - `recast` 0.23.11 -> 0.23.12
  - `recharts` 3.8.1 -> 3.9.2
  - `regjsparser` 0.13.1 -> 0.13.2
  - `rehype-expressive-code` 0.41.7 -> 0.42.0
  - `remark-directive` 3.0.1 -> 4.0.0
  - `reselect` 5.1.1 -> 5.2.0
  - `rolldown` 1.0.3 -> 1.1.5
  - `rollup` 4.60.2 -> 4.62.2
  - `semver` 7.8.1 -> 7.8.5
  - `shiki` 4.0.2 -> 4.3.1
  - `smol-toml` 1.6.1 -> 1.7.0
  - `sql-escaper` 1.3.3 -> 1.4.0
  - `storybook` 10.4.1 -> 10.5.0
  - `strnum` 2.3.0 -> 2.4.1
  - `syncpack` 15.3.1 -> 15.3.2
  - `syncpack-darwin-arm64` 15.3.1 -> 15.3.2
  - `syncpack-darwin-x64` 15.3.1 -> 15.3.2
  - `syncpack-linux-arm64` 15.3.1 -> 15.3.2
  - `syncpack-linux-arm64-musl` 15.3.1 -> 15.3.2
  - `syncpack-linux-x64` 15.3.1 -> 15.3.2
  - `syncpack-linux-x64-musl` 15.3.1 -> 15.3.2
  - `syncpack-windows-arm64` 15.3.1 -> 15.3.2
  - `syncpack-windows-x64` 15.3.1 -> 15.3.2
  - `tar` 7.5.16 -> 7.5.19
  - `tar-fs` 3.1.2 -> 3.1.3
  - `testcontainers` 12.0.3 -> 12.0.4
  - `tinyclip` 0.1.12 -> 0.1.15
  - `tinyexec` 1.1.2 -> 1.2.4
  - `ts-dedent` 2.2.0 -> 2.3.0
  - `tsx` 4.21.0 -> 4.23.0
  - `type-fest` 5.5.0 -> 5.8.0
  - `typescript-eslint` 8.59.3 -> 8.63.0
  - `ultrahtml` 1.6.0 -> 1.7.0
  - `uuid` 14.0.0 -> 14.0.1
  - `vite` 8.0.16 -> 8.1.4
  - `volar-service-css` 0.0.70 -> 0.0.71
  - `volar-service-emmet` 0.0.70 -> 0.0.71
  - `volar-service-html` 0.0.70 -> 0.0.71
  - `volar-service-prettier` 0.0.70 -> 0.0.71
  - `volar-service-typescript` 0.0.70 -> 0.0.71
  - `volar-service-typescript-twoslash-queries` 0.0.70 -> 0.0.71
  - `volar-service-yaml` 0.0.70 -> 0.0.71
  - `yaml-language-server` 1.20.0 -> 1.23.0
  - `yargs` 17.7.2 -> 17.7.3

- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [a74fa01]
- Updated dependencies [a74fa01]
- Updated dependencies [4568dcc]
- Updated dependencies [a74fa01]
- Updated dependencies [d00e099]
  - @checkstack/ui@1.28.0
  - @checkstack/auth-frontend@0.13.4
  - @checkstack/frontend-api@0.16.0
  - @checkstack/signal-common@0.3.0
  - @checkstack/catalog-frontend@0.20.0
  - @checkstack/about-frontend@0.5.5
  - @checkstack/announcement-frontend@0.9.3
  - @checkstack/command-frontend@0.5.11
  - @checkstack/dependency-frontend@0.8.5
  - @checkstack/status-page-frontend@0.7.3
  - @checkstack/common@0.22.0
  - @checkstack/signal-frontend@0.3.6
  - @checkstack/status-page-common@0.6.3

## 0.14.8

### Patch Changes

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

- Updated dependencies [5e704cd]
  - @checkstack/ui@1.27.0
  - @checkstack/frontend-api@0.15.0
  - @checkstack/command-frontend@0.5.10
  - @checkstack/auth-frontend@0.13.3
  - @checkstack/about-frontend@0.5.4
  - @checkstack/announcement-frontend@0.9.2
  - @checkstack/catalog-frontend@0.19.1
  - @checkstack/dependency-frontend@0.8.4
  - @checkstack/status-page-frontend@0.7.2
  - @checkstack/status-page-common@0.6.2

## 0.14.7

### Patch Changes

- Updated dependencies [bd41130]
- Updated dependencies [bd41130]
- Updated dependencies [b80160a]
  - @checkstack/ui@1.26.1
  - @checkstack/catalog-frontend@0.19.0
  - @checkstack/frontend-api@0.14.2
  - @checkstack/about-frontend@0.5.3
  - @checkstack/announcement-frontend@0.9.1
  - @checkstack/auth-frontend@0.13.2
  - @checkstack/command-frontend@0.5.9
  - @checkstack/dependency-frontend@0.8.3
  - @checkstack/status-page-frontend@0.7.1
  - @checkstack/tips-frontend@0.4.12
  - @checkstack/status-page-common@0.6.1

## 0.14.6

### Patch Changes

- 43e4484: Coalesce realtime signal cache invalidations so signal-heavy pages stop
  storming the backend with redundant refetches. During active health checking
  the catalog previously issued one `getBulkSystemHealthStatus` refetch per
  incoming `healthcheck` signal — with rapid successive invalidations cancelling
  the in-flight request (503s) and immediately refetching again.

  `SignalAutoInvalidator` now routes both invalidation passes (the owning plugin
  and any `foreignSignals` subscribers) through a per-target trailing-debounce
  coalescer (300ms window), so a burst of signals for the same plugin triggers a
  single `invalidateQueries`. Because `invalidateQueries` is idempotent, the
  single trailing refetch returns the latest server state — this is purely a
  reduction of redundant, mutually-cancelling in-flight fetches, with no change to
  query behavior, `staleTime`, or `enabled`. An isolated lone signal still
  refreshes within the window (well under human-perceptible latency). The
  coalescing logic is extracted into a unit-tested `createInvalidationCoalescer`
  module.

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

- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
  - @checkstack/catalog-frontend@0.18.0
  - @checkstack/dependency-frontend@0.8.2
  - @checkstack/ui@1.26.0
  - @checkstack/status-page-frontend@0.7.0
  - @checkstack/status-page-common@0.6.0
  - @checkstack/announcement-frontend@0.9.0
  - @checkstack/frontend-api@0.14.1
  - @checkstack/auth-frontend@0.13.1
  - @checkstack/about-frontend@0.5.2
  - @checkstack/command-frontend@0.5.8
  - @checkstack/tips-frontend@0.4.11

## 0.14.5

### Patch Changes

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

- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
  - @checkstack/common@0.22.0
  - @checkstack/frontend-api@0.14.0
  - @checkstack/auth-frontend@0.13.0
  - @checkstack/catalog-frontend@0.17.0
  - @checkstack/status-page-frontend@0.6.0
  - @checkstack/ui@1.25.1
  - @checkstack/dependency-frontend@0.8.1
  - @checkstack/about-frontend@0.5.1
  - @checkstack/announcement-frontend@0.8.1
  - @checkstack/command-frontend@0.5.7
  - @checkstack/signal-common@0.2.17
  - @checkstack/status-page-common@0.5.3
  - @checkstack/tips-frontend@0.4.10
  - @checkstack/signal-frontend@0.3.5

## 0.14.4

### Patch Changes

- Updated dependencies [fc64fad]
- Updated dependencies [fc64fad]
- Updated dependencies [b218e3e]
- Updated dependencies [b218e3e]
  - @checkstack/dependency-frontend@0.8.0
  - @checkstack/catalog-frontend@0.16.0
  - @checkstack/auth-frontend@0.12.0
  - @checkstack/about-frontend@0.5.0
  - @checkstack/announcement-frontend@0.8.0
  - @checkstack/ui@1.25.0
  - @checkstack/status-page-frontend@0.5.4
  - @checkstack/tips-frontend@0.4.9
  - @checkstack/command-frontend@0.5.6

## 0.14.3

### Patch Changes

- Updated dependencies [a83bcc2]
- Updated dependencies [c55d7c6]
- Updated dependencies [c55d7c6]
  - @checkstack/about-frontend@0.4.2
  - @checkstack/ui@1.24.0
  - @checkstack/common@0.21.0
  - @checkstack/auth-frontend@0.11.3
  - @checkstack/dependency-frontend@0.7.3
  - @checkstack/announcement-frontend@0.7.3
  - @checkstack/catalog-frontend@0.15.3
  - @checkstack/command-frontend@0.5.5
  - @checkstack/status-page-frontend@0.5.3
  - @checkstack/tips-frontend@0.4.8
  - @checkstack/frontend-api@0.13.2
  - @checkstack/signal-common@0.2.16
  - @checkstack/status-page-common@0.5.2
  - @checkstack/signal-frontend@0.3.4

## 0.14.2

### Patch Changes

- Updated dependencies [faf98f5]
  - @checkstack/common@0.20.0
  - @checkstack/ui@1.23.0
  - @checkstack/about-frontend@0.4.1
  - @checkstack/announcement-frontend@0.7.2
  - @checkstack/auth-frontend@0.11.2
  - @checkstack/catalog-frontend@0.15.2
  - @checkstack/command-frontend@0.5.4
  - @checkstack/dependency-frontend@0.7.2
  - @checkstack/frontend-api@0.13.1
  - @checkstack/signal-common@0.2.15
  - @checkstack/status-page-common@0.5.1
  - @checkstack/status-page-frontend@0.5.2
  - @checkstack/tips-frontend@0.4.7
  - @checkstack/signal-frontend@0.3.3

## 0.14.1

### Patch Changes

- Updated dependencies [0cac684]
- Updated dependencies [0cac684]
- Updated dependencies [0cac684]
  - @checkstack/auth-frontend@0.11.1
  - @checkstack/dependency-frontend@0.7.1
  - @checkstack/announcement-frontend@0.7.1
  - @checkstack/catalog-frontend@0.15.1
  - @checkstack/status-page-frontend@0.5.1
  - @checkstack/tips-frontend@0.4.6

## 0.14.0

### Minor Changes

- 0d912a3: Load bundled and remote plugins exactly once per page load. The plugin load
  ran inside App's mount effect, which React.StrictMode invokes twice in dev, so
  `loadLocalPlugins()` fired twice and the registry logged a noisy
  "⚠️ Plugin <id> already registered" for every bundled plugin on the second
  pass. The load promise is now memoized at module scope: the actual
  registration runs once while each effect invocation still awaits the same
  promise, so the loading state resolves correctly and the duplicate-registration
  warnings are gone.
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

### Patch Changes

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

- Updated dependencies [0d912a3]
- Updated dependencies [07546ed]
- Updated dependencies [a7f7e98]
- Updated dependencies [3047ed2]
- Updated dependencies [0d912a3]
- Updated dependencies [d9f4654]
- Updated dependencies [d1b71b6]
- Updated dependencies [0d912a3]
- Updated dependencies [19d7afd]
- Updated dependencies [a07b375]
- Updated dependencies [d9f4654]
- Updated dependencies [d9f4654]
- Updated dependencies [e430fbe]
- Updated dependencies [eab80e3]
- Updated dependencies [259b93c]
- Updated dependencies [0d912a3]
- Updated dependencies [692fa18]
  - @checkstack/auth-frontend@0.11.0
  - @checkstack/announcement-frontend@0.7.0
  - @checkstack/about-frontend@0.4.0
  - @checkstack/catalog-frontend@0.15.0
  - @checkstack/ui@1.22.0
  - @checkstack/dependency-frontend@0.7.0
  - @checkstack/frontend-api@0.13.0
  - @checkstack/common@0.19.0
  - @checkstack/status-page-common@0.5.0
  - @checkstack/status-page-frontend@0.5.0
  - @checkstack/tips-frontend@0.4.5
  - @checkstack/command-frontend@0.5.3
  - @checkstack/signal-common@0.2.14
  - @checkstack/signal-frontend@0.3.2

## 0.13.1

### Patch Changes

- Updated dependencies [baf9b6e]
  - @checkstack/ui@1.21.0
  - @checkstack/about-frontend@0.3.13
  - @checkstack/announcement-frontend@0.6.2
  - @checkstack/auth-frontend@0.10.2
  - @checkstack/catalog-frontend@0.14.1
  - @checkstack/command-frontend@0.5.2
  - @checkstack/dependency-frontend@0.6.4
  - @checkstack/status-page-frontend@0.4.2
  - @checkstack/tips-frontend@0.4.4

## 0.13.0

### Minor Changes

- defb97b: fix(mobile): make the nav drawer fully scrollable and de-clutter the navbar

  The mobile navigation drawer (`Sheet`) spanned the layout viewport
  (`inset-y-0 ... h-full`), so on a phone its bottom - and the last menu items -
  sat behind the browser URL bar and could not be reached. The sheet is now bound
  to the dynamic viewport (`h-[100dvh]`, top-anchored), so it ends at the visible
  bottom and scrolls to the last item.

  The "Checkstack" wordmark in the navbar is now hidden below the `sm` breakpoint
  (the logo still anchors the home link), freeing space on the cramped mobile
  navbar.

### Patch Changes

- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
  - @checkstack/common@0.18.0
  - @checkstack/catalog-frontend@0.14.0
  - @checkstack/ui@1.20.0
  - @checkstack/auth-frontend@0.10.1
  - @checkstack/dependency-frontend@0.6.3
  - @checkstack/status-page-frontend@0.4.1
  - @checkstack/about-frontend@0.3.12
  - @checkstack/announcement-frontend@0.6.1
  - @checkstack/command-frontend@0.5.1
  - @checkstack/frontend-api@0.12.1
  - @checkstack/signal-common@0.2.13
  - @checkstack/status-page-common@0.4.1
  - @checkstack/tips-frontend@0.4.3
  - @checkstack/signal-frontend@0.3.1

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

- 2e20792: Serve public status pages from the lean bundle, and stop the SPA entry pulling the whole UI kit

  Public status pages used to render inside the full admin app on same-origin
  paths, so opening one booted every plugin (and its eager slot components) and the
  entire `@checkstack/ui` barrel.

  - **Lean public bundle for public paths.** New platform extension point
    `publicPathExtensionPoint` lets a plugin declare same-origin public path
    prefixes; the backend advertises them via `/api/config` and the inlined boot
    blob. The SPA entry now loads the minimal public bundle (no admin app, no
    plugin loader, no eager plugin components) for those paths, driving the slug
    from the URL. A status page no longer loads any admin frontend code.
  - **Entry no longer imports the `@checkstack/ui` barrel.** `ThemeProvider` /
    `DensityProvider` moved from `main.tsx` into each bundle's root (`App` and
    `public-app`), cutting the critical-path preload from ~280 KB to ~0.5 KB gz on
    both bundles (the barrel now loads only inside the bundle that needs it).
  - **public-app provider fix.** Added the missing `ToastProvider` (required by
    `PerformanceProvider`) so the public bundle renders standalone.
  - **Local plugins load as parallel chunks.** The bundled plugins moved from one
    eager `import.meta.glob` chunk to per-plugin lazy chunks downloaded in
    parallel. They are still registered before first render (the shell chrome
    depends on plugin-contributed APIs such as the auth plugin's `auth.api`), and
    remote plugins continue to load after first paint and register reactively.
  - **Tree-shakeable barrels.** `@checkstack/ui`, `auth-frontend`,
    `command-frontend`, `signal-frontend`, and `announcement-frontend` now declare
    `sideEffects` (CSS only), so importing one provider/hook no longer drags a
    whole package's components into the shell. `AnnouncementBanner` also lazy-loads
    its Markdown renderer, keeping ~98 KB of react-markdown out of first paint.

  BREAKING CHANGE: status-page route ids now match the `statuspage` plugin id (the
  frontend route registry requires this). URLs change: the admin builder moves from
  `/status-pages` to `/statuspage` (and `/status-pages/:id` to `/statuspage/:id`),
  and the public page moves from `/status/:slug` to `/statuspage/view/:slug`. Update
  any bookmarks or external links to published status pages.

### Patch Changes

- Updated dependencies [2e20792]
- Updated dependencies [2e20792]
- Updated dependencies [2e20792]
  - @checkstack/frontend-api@0.12.0
  - @checkstack/ui@1.19.0
  - @checkstack/auth-frontend@0.10.0
  - @checkstack/command-frontend@0.5.0
  - @checkstack/signal-frontend@0.3.0
  - @checkstack/announcement-frontend@0.6.0
  - @checkstack/status-page-common@0.4.0
  - @checkstack/status-page-frontend@0.4.0
  - @checkstack/about-frontend@0.3.11
  - @checkstack/catalog-frontend@0.13.2
  - @checkstack/dependency-frontend@0.6.2
  - @checkstack/signal-common@0.2.12
  - @checkstack/tips-frontend@0.4.2
  - @checkstack/common@0.17.0

## 0.11.1

### Patch Changes

- Updated dependencies [748dc50]
  - @checkstack/ui@1.18.0
  - @checkstack/about-frontend@0.3.10
  - @checkstack/announcement-frontend@0.5.1
  - @checkstack/auth-frontend@0.9.1
  - @checkstack/catalog-frontend@0.13.1
  - @checkstack/command-frontend@0.4.1
  - @checkstack/dependency-frontend@0.6.1
  - @checkstack/status-page-frontend@0.3.1
  - @checkstack/tips-frontend@0.4.1

## 0.11.0

### Minor Changes

- 8cad340: Design-system rework: a premium, consistent UI language across the platform.

  Foundation (`@checkstack/ui` + the shared Tailwind preset):

  - A token system wired into the shared preset so it generates app-wide: a
    surface elevation ramp (`surface` / `surface-2` / `surface-inset`), the
    aurora gradient stops, a colorblind-safe `status` triad, and `grid-line`.
  - A density model (`comfortable` / `compact`) via `--d-*` vars + `DensityProvider`
    / `useDensity`, with a user-menu density toggle, plus the polished
    skeleton / empty / error state set.
  - Honest, token-driven chart primitives (`TimeSeriesChart`, `Sparkline`,
    `RadialGauge` / aurora hero, `RequestWaterfall`, `UptimeRibbon`).
  - A signature aurora moment per page: `PageHeader` paints its icon strokes with
    the aurora gradient and adds a hairline; `Card` gains soft layered depth.

  Shell + surfaces:

  - The app shell adopts the elevation ramp (header `surface-2`, sidebar
    `surface`, content on the ambient base).
  - The system-health dashboard, health-check latency / single-run views, and the
    SLO dashboard are reskinned onto the primitives (aurora confidence gauge,
    honest p50/p95 latency, request waterfall, number-led status cards).

  App-wide adoption + premium rework:

  - Every plugin frontend adopts the tokens, status triad, density, and elevation.
  - The highest-impact surfaces in each plugin are then redesigned to a premium
    bar: real depth, number-led hierarchy, multi-encoded status (pill + dot +
    accent stripe), and refined list/table density. Several plugins extract pure
    tone/label/format logic into unit-tested modules.

  Alerts:

  - Every alert/callout is unified onto a single premium `Alert` (depth surface +
    status-accent stripe + toned icon chip, variant-driven).

  BREAKING CHANGE: the duplicate `InfoBanner` component (and its sub-components)
  is removed; use `Alert` instead - it is a drop-in replacement with the same
  variants and composable parts.

- 8cad340: Add persistent in-app help and a fresh-install getting-started checklist.

  - A persistent help affordance now lives in the navbar: a "?" icon button
    (accessible name "Help and documentation") opens a popover (sheet on mobile)
    containing a Documentation link to the user guide, a "Show tips again" action,
    and a one-line legend explaining the lightbulb (concept tip) vs tooltip
    (affordance hint) convention. Help is now reachable from every page rather
    than only via the sidebar's Docs link.
  - The documented "replay onboarding" capability is now wired: a new
    `useResetAllTips` hook in `@checkstack/tips-frontend` calls `TipsApi.reset`
    with no ids (clearing every dismissed tip for the user, server + localStorage),
    surfaced as the help menu's "Show tips again" action with a confirmation toast.
  - The dashboard now shows a dismissable "Getting started" checklist on fresh
    installs (zero catalog systems, derived from the existing entities query - no
    new queries). It links the next three steps: add a system, attach a health
    check, connect a notification channel. Dismissal persists per-user via the
    tips dismissal mechanism and is restorable from the help menu. The existing
    "Nothing to show on the dashboard yet" empty state is unchanged.

- 8cad340: Improve sidebar navigation and information architecture:

  - Split the overloaded "Configuration" group into focused sections: "Settings"
    (Auth Settings, Teams, Secrets, Notification Settings), "Platform" (Plugins,
    GitOps, Integrations, Infrastructure), and "Developer" (Script Packages,
    Script Sandbox).
  - Unify nav active-state on a single shared `isNavRouteActive` helper so the
    sidebar rail and the shared `NavItem` both prefix-match section roots
    (child/detail routes now highlight the parent entry consistently).
  - Mark the external Docs entry with an external-link icon so it is clear which
    entries leave the app.
  - Add an "Expand all" affordance to recover from a fully-collapsed sidebar.
  - Flatten single-entry groups (e.g. Automation) into top-level items, skipping
    the redundant group header.
  - Add an in-drawer search entry to the mobile navigation (opens the Cmd+K
    palette) and auto-expand the group containing the active route when the
    drawer opens.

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
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
  - @checkstack/status-page-frontend@0.3.0
  - @checkstack/auth-frontend@0.9.0
  - @checkstack/ui@1.17.0
  - @checkstack/command-frontend@0.4.0
  - @checkstack/dependency-frontend@0.6.0
  - @checkstack/about-frontend@0.3.9
  - @checkstack/announcement-frontend@0.5.0
  - @checkstack/catalog-frontend@0.13.0
  - @checkstack/tips-frontend@0.4.0
  - @checkstack/common@0.17.0
  - @checkstack/frontend-api@0.11.1
  - @checkstack/status-page-common@0.3.0
  - @checkstack/signal-common@0.2.11
  - @checkstack/signal-frontend@0.2.6

## 0.10.0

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

### Patch Changes

- Updated dependencies [b1a5f3c]
- Updated dependencies [b1a5f3c]
  - @checkstack/status-page-frontend@0.2.0
  - @checkstack/frontend-api@0.11.0
  - @checkstack/status-page-common@0.2.0
  - @checkstack/about-frontend@0.3.8
  - @checkstack/announcement-frontend@0.4.9
  - @checkstack/auth-frontend@0.8.1
  - @checkstack/catalog-frontend@0.12.1
  - @checkstack/command-frontend@0.3.8
  - @checkstack/dependency-frontend@0.5.12
  - @checkstack/ui@1.16.2

## 0.9.7

### Patch Changes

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

- Updated dependencies [d2077bd]
- Updated dependencies [551eaa9]
- Updated dependencies [9ab73c5]
  - @checkstack/auth-frontend@0.8.0
  - @checkstack/common@0.16.0
  - @checkstack/catalog-frontend@0.12.0
  - @checkstack/ui@1.16.1
  - @checkstack/frontend-api@0.10.0
  - @checkstack/dependency-frontend@0.5.11
  - @checkstack/announcement-frontend@0.4.8
  - @checkstack/about-frontend@0.3.7
  - @checkstack/command-frontend@0.3.7
  - @checkstack/signal-common@0.2.10
  - @checkstack/signal-frontend@0.2.5

## 0.9.6

### Patch Changes

- @checkstack/dependency-frontend@0.5.10

## 0.9.5

### Patch Changes

- Updated dependencies [6005271]
  - @checkstack/ui@1.16.0
  - @checkstack/about-frontend@0.3.6
  - @checkstack/announcement-frontend@0.4.7
  - @checkstack/auth-frontend@0.7.7
  - @checkstack/catalog-frontend@0.11.7
  - @checkstack/command-frontend@0.3.6
  - @checkstack/dependency-frontend@0.5.9

## 0.9.4

### Patch Changes

- @checkstack/auth-frontend@0.7.6
- @checkstack/catalog-frontend@0.11.6
- @checkstack/announcement-frontend@0.4.6
- @checkstack/dependency-frontend@0.5.8

## 0.9.3

### Patch Changes

- Updated dependencies [0b6f01b]
  - @checkstack/dependency-frontend@0.5.7

## 0.9.2

### Patch Changes

- Updated dependencies [f9cfdae]
  - @checkstack/dependency-frontend@0.5.6

## 0.9.1

### Patch Changes

- 16f89bd: Disable production source maps by default in the frontend build. Source maps over
  the bundled Monaco / VS Code (`@codingame/*`) editor stack roughly doubled the
  build's time and peak memory and shipped several MB of `.js.map` into the image -
  enough to OOM-thrash a CI runner (the Docker image build hung on the frontend
  build step). They are now off by default; opt in locally with
  `VITE_SOURCEMAP=true bun run --filter '@checkstack/frontend' build` when you need
  to debug the production bundle.

  Also fixes the `@module-federation/vite` `shared` typing (its published type omits
  `eager` and types `requiredVersion` as `string`, narrower than the MF runtime),
  so `vite.config.ts` no longer reports type errors.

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

- Updated dependencies [0626782]
- Updated dependencies [56e7c75]
- Updated dependencies [56e7c75]
  - @checkstack/auth-frontend@0.7.5
  - @checkstack/frontend-api@0.9.0
  - @checkstack/dependency-frontend@0.5.5
  - @checkstack/ui@1.15.1
  - @checkstack/common@0.15.0
  - @checkstack/catalog-frontend@0.11.5
  - @checkstack/announcement-frontend@0.4.5
  - @checkstack/about-frontend@0.3.5
  - @checkstack/command-frontend@0.3.5
  - @checkstack/signal-common@0.2.9
  - @checkstack/signal-frontend@0.2.4

## 0.9.0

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

- 9d8961c: Fix the double-scrolling on the AI chat page (`/ai/chat`). The page sized its
  layout with a fixed `calc(100vh - 220px)` height, which overshot the available
  space when the page subtitle wrapped to two lines - so the whole page scrolled
  on top of the message list's own scroll.

  `PageLayout` gains an opt-in `fillHeight` prop that fills the viewport via a
  bounded flex height chain (established in the app shell) instead of viewport
  math; the chat page uses it so only the message list scrolls and the page itself
  never does. Normal document-flow pages are unaffected (they still scroll the
  main area as before).

- Updated dependencies [9d8961c]
- Updated dependencies [50123c7]
- Updated dependencies [fb705df]
  - @checkstack/ui@1.15.0
  - @checkstack/dependency-frontend@0.5.4
  - @checkstack/frontend-api@0.8.0
  - @checkstack/about-frontend@0.3.4
  - @checkstack/announcement-frontend@0.4.4
  - @checkstack/auth-frontend@0.7.4
  - @checkstack/catalog-frontend@0.11.4
  - @checkstack/command-frontend@0.3.4
  - @checkstack/signal-frontend@0.2.3
  - @checkstack/common@0.14.1
  - @checkstack/signal-common@0.2.8

## 0.8.0

### Minor Changes

- 968c12f: Show a loading spinner on initial app load instead of a blank screen. The host
  boots by awaiting plugin registration + Module Federation init before React
  mounts, which left `#root` empty for a few seconds. `index.html` now renders an
  inline, theme-aware boot splash (visible before the JS/CSS bundles load, with a
  no-flash light/dark head start mirroring the saved theme, and reduced-motion
  safe) that `main.tsx` removes once the app has rendered.
- 968c12f: Make installed (runtime) frontend plugins actually load, via Module Federation 2.0. Previously a packed external plugin's frontend could not run: the host only shared React/router with runtime plugins, and there was no working way to share the framework/UI singletons (hand-rolled import-map externalisation hit an unsolvable rolldown CJS-interop wall).

  - **Host (`@checkstack/frontend`)** now uses `@module-federation/vite` as an MF host and loads runtime plugins through the MF runtime (`registerRemotes` + `loadRemote`) instead of a raw `import()`. The shared set (react, react-dom, react-router-dom, @tanstack/react-query, @checkstack/frontend-api) is owned by the host; plugins reuse those exact instances via the share scope. The old hand-rolled vendor build + import map are removed.
  - **`@checkstack/ui`** is bundled per consumer (tree-shaken); its Theme / Toast / Performance React contexts are unified across the host and bundled-in-plugin copies via a registered (globalThis-keyed) context, so a plugin's `useTheme`/`useToast`/`usePerformance` resolve to the host's providers. The ONE exception is the Monaco / VS Code **CodeEditor**, now exposed as the `@checkstack/ui/code-editor` subpath and shared as an MF singleton: the host owns the single editor instance (and builds its `?worker&url` workers), and plugins reuse it. A plugin can now render `<CodeEditor>` (directly or via `ScriptTestPanel` / template/JSON fields) without bundling Monaco.
  - **Scaffold + pack (`@checkstack/scripts`)** build frontend plugins as MF remotes (`vite build` with the federation plugin, exposing `./plugin`, manifest enabled, DTS disabled). The CodeEditor is shared with `import: false` so the plugin is a consume-only participant - it never bundles a local fallback of the editor, keeping the heavy `@codingame/*` / `monaco-languageclient` / `vscode` subtree out of the plugin entirely (so no `vscode` alias or ES-worker config is needed in the plugin build). `plugin-pack` builds frontend packages with `NODE_ENV=production` (the MF plugin skips the remote under `NODE_ENV=test`) and ships only `dist/`. The scaffolded route now declares a `nav` entry so it appears in the sidebar.
  - **Backend (`@checkstack/backend`)** serves a plugin's MF assets under its (possibly scoped) package name (`/assets/plugins/@scope/name/*`), with correct content types, and the SPA catch-all defers those paths so the federation manifest/remoteEntry are not shadowed by `index.html`.

  Verified end-to-end by the external-plugin install E2E (scaffold → pack → install via the Plugin Manager UI → frontend + backend + co-loaded core plugins all work).

### Patch Changes

- ed251b6: Make `@checkstack/ui`'s Monaco `CodeEditor` render in standalone `bun run dev`, and consolidate the Monaco editor Vite settings into one shared helper so they can't drift.

  - **Shared config (now in `@checkstack/ui`).** `@checkstack/ui` exports a `monacoViteConfig` helper (`@checkstack/ui/src/vite-monaco`) with the editor's Vite settings - `worker.format: "es"` and the `vscode` resolve alias (so `require("vscode")` doesn't leak into the browser). `@checkstack/ui` owns `CodeEditor` and the editor dependencies, so all three consumers now share one source: the app's `vite.config.ts`, `@checkstack/dev-server`, and `@checkstack/ui`'s own Storybook config (each previously hand-rolled its own copy).
  - **Pre-built workers (dev server).** In a standalone plugin, `@checkstack/ui` is a _pre-bundled npm dependency_, and Vite's dependency optimizer can't process the Monaco language workers it imports via `?worker&url` - the dev server used to crash (and serving `@checkstack/ui` as source instead broke the CJS/ESM interop of its other deps). The dev server now pre-builds the three Monaco workers (editor / TypeScript / JSON) into static ES-module bundles, serves them, and redirects the `?worker&url` imports to them via `resolve.alias` (which applies during pre-bundling). `@checkstack/ui` stays pre-bundled and the workers resolve, so the editor renders. Builds are content-addressed and cached under `node_modules/.cache/checkstack-dev-monaco` (concurrency-safe atomic promotion), so only the first run after a dependency change pays the build cost. React is deduped so the editor's hooks share the dev shell's React instance.

- Updated dependencies [ed251b6]
- Updated dependencies [968c12f]
  - @checkstack/ui@1.14.0
  - @checkstack/about-frontend@0.3.3
  - @checkstack/announcement-frontend@0.4.3
  - @checkstack/auth-frontend@0.7.3
  - @checkstack/catalog-frontend@0.11.3
  - @checkstack/command-frontend@0.3.3
  - @checkstack/dependency-frontend@0.5.3
  - @checkstack/common@0.14.1
  - @checkstack/frontend-api@0.7.2
  - @checkstack/signal-common@0.2.8
  - @checkstack/signal-frontend@0.2.2

## 0.7.2

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1
  - @checkstack/about-frontend@0.3.2
  - @checkstack/announcement-frontend@0.4.2
  - @checkstack/auth-frontend@0.7.2
  - @checkstack/catalog-frontend@0.11.2
  - @checkstack/command-frontend@0.3.2
  - @checkstack/dependency-frontend@0.5.2
  - @checkstack/frontend-api@0.7.2
  - @checkstack/signal-common@0.2.8
  - @checkstack/ui@1.13.2
  - @checkstack/signal-frontend@0.2.2

## 0.7.1

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0
  - @checkstack/about-frontend@0.3.1
  - @checkstack/announcement-frontend@0.4.1
  - @checkstack/auth-frontend@0.7.1
  - @checkstack/catalog-frontend@0.11.1
  - @checkstack/command-frontend@0.3.1
  - @checkstack/dependency-frontend@0.5.1
  - @checkstack/frontend-api@0.7.1
  - @checkstack/signal-common@0.2.7
  - @checkstack/ui@1.13.1
  - @checkstack/signal-frontend@0.2.1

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
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
  - @checkstack/ui@1.13.0
  - @checkstack/auth-frontend@0.7.0
  - @checkstack/catalog-frontend@0.11.0
  - @checkstack/common@0.13.0
  - @checkstack/dependency-frontend@0.5.0
  - @checkstack/frontend-api@0.7.0
  - @checkstack/about-frontend@0.3.0
  - @checkstack/announcement-frontend@0.4.0
  - @checkstack/command-frontend@0.3.0
  - @checkstack/signal-frontend@0.2.0
  - @checkstack/signal-common@0.2.6

## 0.6.7

### Patch Changes

- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
  - @checkstack/ui@1.12.0
  - @checkstack/auth-frontend@0.6.7
  - @checkstack/about-frontend@0.2.23
  - @checkstack/announcement-frontend@0.3.7
  - @checkstack/catalog-frontend@0.10.7
  - @checkstack/command-frontend@0.2.42
  - @checkstack/dependency-frontend@0.4.8

## 0.6.6

### Patch Changes

- Updated dependencies [e2d6f25]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [4832e33]
- Updated dependencies [6d52276]
- Updated dependencies [35bc682]
- Updated dependencies [c39ee69]
  - @checkstack/frontend-api@0.6.0
  - @checkstack/ui@1.11.0
  - @checkstack/common@0.12.0
  - @checkstack/about-frontend@0.2.22
  - @checkstack/announcement-frontend@0.3.6
  - @checkstack/auth-frontend@0.6.6
  - @checkstack/catalog-frontend@0.10.6
  - @checkstack/command-frontend@0.2.41
  - @checkstack/dependency-frontend@0.4.7
  - @checkstack/signal-common@0.2.5
  - @checkstack/signal-frontend@0.1.5

## 0.6.5

### Patch Changes

- @checkstack/dependency-frontend@0.4.6

## 0.6.4

### Patch Changes

- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
  - @checkstack/common@0.11.0
  - @checkstack/auth-frontend@0.6.5
  - @checkstack/frontend-api@0.5.2
  - @checkstack/announcement-frontend@0.3.5
  - @checkstack/catalog-frontend@0.10.5
  - @checkstack/dependency-frontend@0.4.5
  - @checkstack/ui@1.10.0
  - @checkstack/about-frontend@0.2.21
  - @checkstack/command-frontend@0.2.40
  - @checkstack/signal-common@0.2.4
  - @checkstack/signal-frontend@0.1.4

## 0.6.3

### Patch Changes

- Updated dependencies [a06b899]
  - @checkstack/ui@1.9.0
  - @checkstack/catalog-frontend@0.10.4
  - @checkstack/about-frontend@0.2.20
  - @checkstack/announcement-frontend@0.3.4
  - @checkstack/auth-frontend@0.6.4
  - @checkstack/command-frontend@0.2.39
  - @checkstack/dependency-frontend@0.4.4

## 0.6.2

### Patch Changes

- Updated dependencies [1909a61]
  - @checkstack/ui@1.8.3
  - @checkstack/about-frontend@0.2.19
  - @checkstack/announcement-frontend@0.3.3
  - @checkstack/auth-frontend@0.6.3
  - @checkstack/catalog-frontend@0.10.3
  - @checkstack/command-frontend@0.2.38
  - @checkstack/dependency-frontend@0.4.3

## 0.6.1

### Patch Changes

- Updated dependencies [b627562]
  - @checkstack/ui@1.8.2
  - @checkstack/about-frontend@0.2.18
  - @checkstack/announcement-frontend@0.3.2
  - @checkstack/auth-frontend@0.6.2
  - @checkstack/catalog-frontend@0.10.2
  - @checkstack/command-frontend@0.2.37
  - @checkstack/dependency-frontend@0.4.2

## 0.6.0

### Minor Changes

- 7c97b43: Backfill missing package bumps for the `/rest` mount PR — these packages were
  modified in that change but were not declared in its changeset:

  - `@checkstack/api-docs-frontend`: schema renderer rewrite (`additionalProperties`,
    `$ref` resolution, `oneOf`/`anyOf`/`allOf`, nullable unions, `format`
    qualifiers) and the new path/query/header/cookie parameters table for GET
    endpoints.
  - `@checkstack/frontend`: Vite dev-server proxy for `/rest/*` so external REST
    clients pointing at the Vite port resolve to the backend.
  - `@checkstack/healthcheck-backend`: router handler now unpacks `input.systemId`
    after `getSystemConfigurations` was refactored from `.input(z.string())` to
    `.input(z.object({ systemId: z.string() }))`.

  No behavior change beyond what the original PR already shipped.

### Patch Changes

- Updated dependencies [9016526]
  - @checkstack/common@0.10.0
  - @checkstack/about-frontend@0.2.17
  - @checkstack/announcement-frontend@0.3.1
  - @checkstack/auth-frontend@0.6.1
  - @checkstack/catalog-frontend@0.10.1
  - @checkstack/command-frontend@0.2.36
  - @checkstack/dependency-frontend@0.4.1
  - @checkstack/frontend-api@0.5.1
  - @checkstack/signal-common@0.2.3
  - @checkstack/ui@1.8.1
  - @checkstack/signal-frontend@0.1.3

## 0.5.1

### Patch Changes

- Updated dependencies [42abfff]
- Updated dependencies [3547670]
- Updated dependencies [f6f9a5c]
- Updated dependencies [f6f9a5c]
- Updated dependencies [1ef2e79]
- Updated dependencies [aa89bc5]
- Updated dependencies [950d6ec]
- Updated dependencies [3547670]
- Updated dependencies [3547670]
  - @checkstack/common@0.9.0
  - @checkstack/ui@1.8.0
  - @checkstack/catalog-frontend@0.10.0
  - @checkstack/dependency-frontend@0.4.0
  - @checkstack/frontend-api@0.5.0
  - @checkstack/auth-frontend@0.6.0
  - @checkstack/announcement-frontend@0.3.0
  - @checkstack/about-frontend@0.2.16
  - @checkstack/command-frontend@0.2.35
  - @checkstack/signal-common@0.2.2
  - @checkstack/signal-frontend@0.1.2

## 0.5.0

### Minor Changes

- 50e5f5f: Add `bunx @checkstack/scripts dev` — a local Checkstack dev server for
  plugin authors that runs from the plugin's own repo without a monorepo
  checkout.

  Mechanics:

  - The dev command spawns `core/backend`'s production entry as a child
    process with three env vars wired in:
    - `CHECKSTACK_DEV_PLUGIN_PATH=<cwd>` — backend skips filesystem
      discovery and imports the plugin at this path as a manual plugin.
    - `CHECKSTACK_DEV_EXTRA_PLUGIN_PATHS=<JSON array>` — additional
      backend plugins co-loaded as manual plugins. The dev command walks
      the plugin under dev's `package.json#dependencies` recursively to
      discover every `@checkstack/*-backend` package and pass their
      module paths through. Auto-includes
      `@checkstack/queue-memory-backend` +
      `@checkstack/cache-memory-backend` when no other queue/cache
      provider is in the dep graph, so `coreServices.queueManager` /
      `coreServices.cacheManager` always have a registered strategy on
      boot. Without this co-loading, plugins that depend on
      `healthcheck-backend`, `notification-backend`, etc. would hit
      unregistered services and the boot would deadlock.
    - `CHECKSTACK_DEV_AUTH=true` — backend registers a synthetic
      `AuthService` that auto-grants every registered access rule.
      Refused when `NODE_ENV=production` so accidental misuse is loud.
  - A file watcher under the plugin's `./src` triggers a full backend
    restart (debounced) on save. Bun's startup is sub-second for a single
    plugin, so the loop stays tight.
  - For frontend plugins (or bundle primaries with a `-frontend`
    sibling), the dev command additionally spawns a Vite dev server on
    port 5173 (configurable via `--frontend-port`). Vite serves
    `core/frontend`'s new `dev-main.tsx` shell — the same App.tsx,
    loadPlugins(), ThemeProvider, etc. that ship in production. The
    plugin module is mounted via a `virtual:checkstack-dev-plugin` alias
    Vite resolves at config time. React Fast Refresh works for component
    edits.
  - On boot, the dev command validates the plugin's `package.json`
    against the same `installPackageMetadataSchema` the runtime install
    pipeline uses, so missing required fields fail fast.

  Reuses 100% of the production boot code path — no parallel dev backend
  to drift from. New code surfaces:

  - `core/backend/src/services/dev-auth.ts` — the synthetic auth service.
    Inert unless `CHECKSTACK_DEV_AUTH=true`.
  - `core/scripts/src/commands/dev-server.ts` — the CLI command.
  - `core/scripts/src/commands/dev-deps-resolver.ts` — pure function that
    walks the plugin's deps and resolves the co-load set; covered by 8
    unit tests.
  - `core/scripts/src/commands/dev-frontend.ts` — Vite spawn helper.
  - `core/frontend/src/dev-main.tsx` — frontend dev-shell entry.

  `@checkstack/scripts` now depends on `@checkstack/backend`,
  `@checkstack/frontend`, `@checkstack/frontend-api`, `@checkstack/ui`,
  `vite`, and `@vitejs/plugin-react` so a `bunx` invocation pulls in
  everything needed for the dev server in one shot.

  Replaces the previous "three patterns" plugin-development guide with a
  single `bun run dev` workflow.

  A new ESLint rule branch in `no-extraneous-runtime-deps` ignores
  `virtual:` module specifiers (resolved by bundler aliases at runtime,
  not installed from npm).

  Scaffold templates updated for one-click compatibility — `bun run create`
  now produces plugin packages that pass the dev-server's
  `installPackageMetadataSchema` gate and ship `dev` / `pack` scripts plus
  `@checkstack/scripts` in devDependencies, so a freshly scaffolded plugin
  runs `bun run dev` without any further file edits. Required metadata
  (`description`, `author`, `license: "Elastic-2.0"`, `checkstack.pluginId`)
  is filled in by the scaffold; `@checkstack/scripts plugin-pack
--validate-only` accepts the rendered package.json directly. Templates
  also reformatted from one-line JSON-in-handlebars to readable
  multi-line.

  New scaffold tests in `core/scripts/src/templates.test.ts` render each
  template type and assert: dev-server validation passes, `dev` script
  present (backend/frontend), `pack` script present, `@checkstack/scripts`
  in devDependencies.

  In addition, the new `dev-internals.ts`, `dev-lifecycle.ts`,
  `dev-deps-resolver.ts`, and refactored `dev-frontend.ts` ship 58
  unit tests covering arg parsing, package.json validation, backend
  entry resolution, frontend-spawn decision, child env construction,
  the debounce watcher, the spawn → restart → shutdown lifecycle (with
  hard-kill SIGKILL fallback), the dev-auth service, and the bundle
  sibling resolver — all driven through injectable seams so no real
  process / Postgres / Vite is needed at test time.

- 50e5f5f: Runtime plugin system: install + uninstall plugins from npm, GitHub releases
  (including private GitHub Enterprise instances), or tarball uploads at
  runtime, with multi-package bundles, dependency-derived compatibility checks,
  multi-instance coordination via a Postgres artifact store, and
  single-coordinator destructive cleanup.

  Highlights:

  - New `PluginSource` discriminated union and `PluginInstaller` /
    `PluginInstallerRegistry` interfaces in `@checkstack/backend-api`. The
    GitHub variant accepts an optional `apiBaseUrl` so deployments backed by
    GitHub Enterprise can install from `https://ghe.example.com/api/v3`
    instead of `api.github.com`.
  - New `installPackageMetadataSchema` (Zod) in `@checkstack/common` validates
    every plugin's `package.json` at install time. Required fields: `name`,
    `version`, `description`, `author`, `license`, `checkstack.type`,
    `checkstack.pluginId`. Optional: `checkstack.bundle`,
    `checkstack.usageInstructions`, `checkstack.allowInstallScripts`.
  - New `pluginManagerContract` in `@checkstack/pluginmanager-common` with
    `list`, `previewInstall`, `install`, `previewUninstall`, `uninstall`, and
    `events` procedures.
  - New `@checkstack/pluginmanager-frontend` admin UI: installed-plugins list
    with per-row uninstall (typed-confirmation modal, schema/configs/cascade
    toggles), install page with NPM / Tarball Upload / GitHub Release tabs
    (Catalog tab disabled — coming soon), and an events page surfacing the
    install/uninstall audit log.
  - New `bunx @checkstack/scripts plugin-pack` CLI for plugin authors —
    per-package mode produces an npm-shaped tarball; `--bundle` mode produces
    an outer tarball containing every sibling declared in
    `package.json#checkstack.bundle`. Published to npm so external authors
    can `bunx` it directly without a workspace checkout.
  - Compatibility derived from `package.json#dependencies` ranges
    (`semver.satisfies` against the platform's loaded `@checkstack/*`
    versions) — no separate `compatibility` field.
  - Multi-instance: originator persists artifacts + `plugins` rows + broadcasts
    install/uninstall; receiving instances do in-process register/unregister
    only. Destructive ops (drop schema, delete plugin_configs, delete
    artifacts, delete `plugins` rows) run exactly once on the originator.
  - Fresh-instance bootstrap: `loadPlugins()` hydrates any
    `is_uninstallable=true` plugin missing from `node_modules` from the
    artifact store before normal Phase 1 register.
  - New schema: `plugin_artifacts` (tarball storage), `plugin_install_events`
    (audit/error log). `plugins` extended with `version`, `metadata`,
    `source`, `bundle_id`, `is_primary`. Local plugin sync now writes
    `version` from each plugin's `package.json` so the admin UI shows real
    versions instead of `—`.
  - Tarball-upload endpoint (`POST /api/pluginmanager/upload-tarball`) for
    the install UI; access-gated by `pluginmanager.plugin.manage`.
  - Plugin Manager menu link added to the user menu (main grid, alongside
    Profile / Notification Settings / etc.).

  Cross-cutting changes:

  - Backend request/response logging now flows through `rootLogger` (winston)
    instead of `hono/logger`. 5xx responses include the response body inline
    so swallowed early-return errors are visible in the log.
  - The `/api/:pluginId/*` dispatcher now logs which core service is missing
    or which `pluginId` had no metadata when it 500s.
  - New `registerCorePluginMetadata` on `PluginManager` for core routers
    (like the plugin manager itself) that need their metadata visible to the
    RPC dispatcher without going through the full plugin lifecycle.
  - ESLint: `unicorn/no-null` is now disabled globally. Drizzle distinguishes
    between `null` (writes a real SQL NULL) and `undefined` (skip the column
    on insert), so treating them as interchangeable produced latent bugs at
    the persistence boundary. The bulk of the patch-bumped packages above
    reflect lint-fix touches that landed when this rule was relaxed.
  - Workspace-wide license normalization to `Elastic-2.0` (matches
    `LICENSE.md`). Every `package.json` in the workspace now declares the
    same SPDX identifier; the patch bumps capture this.

  Plugin packages (every `plugins/*`): added a `pack` npm script
  (`bunx @checkstack/scripts plugin-pack`), mirrored each plugin's
  `pluginId` from `plugin-metadata.ts` into `package.json#checkstack.pluginId`
  so install-time validation passes, stubbed any missing required metadata
  fields (`description`, `author`, `license`), and added
  `checkstack.bundle` to multi-package plugin primaries (telegram, rcon, ssh,
  jira, queue-bullmq, queue-memory, cache-memory).

  Breaking changes:

  - The legacy single-method `PluginInstaller` interface (`install(packageName)`)
    is removed. Callers must use `coreServices.pluginInstallerRegistry`.
  - The old `pluginAdminContract` and `createPluginAdminRouter` are removed.
    Replaced by `pluginManagerContract` in `@checkstack/pluginmanager-common`
    and `createPluginManagerRouter` in `core/backend`.
  - `@checkstack/test-utils-backend` no longer exports
    `createMockPluginInstaller` / `MockPluginInstaller` (the legacy interface
    it shimmed is gone).

  Note: bumps are limited to `minor` (for packages with new public API
  surface) and `patch` (for downstream consumers, license normalization,
  and lint fixes). No `major` bumps despite the `PluginInstaller` removal —
  the legacy interface had no third-party consumers in the wild before this
  runtime plugin system landed, and the contract surface is the same shape
  modulo the rename.

### Patch Changes

- Updated dependencies [50e5f5f]
  - @checkstack/about-frontend@0.2.15
  - @checkstack/catalog-frontend@0.9.1
  - @checkstack/common@0.8.0
  - @checkstack/signal-frontend@0.1.1
  - @checkstack/ui@1.7.1
  - @checkstack/announcement-frontend@0.2.16
  - @checkstack/auth-frontend@0.5.33
  - @checkstack/command-frontend@0.2.34
  - @checkstack/dependency-frontend@0.3.5
  - @checkstack/frontend-api@0.4.2
  - @checkstack/signal-common@0.2.1

## 0.4.2

### Patch Changes

- e7f346c: fix: suggest a `BASE_URL` value derived from the URL the user actually opened on the misconfiguration error screen, instead of always recommending `http://localhost:3000`. Makes the diagnostic actionable when the app is reached over a LAN IP, custom port, or proxied domain.
  - @checkstack/about-frontend@0.2.14
  - @checkstack/announcement-frontend@0.2.15
  - @checkstack/auth-frontend@0.5.32
  - @checkstack/catalog-frontend@0.9.0
  - @checkstack/command-frontend@0.2.33
  - @checkstack/common@0.7.0
  - @checkstack/dependency-frontend@0.3.4
  - @checkstack/frontend-api@0.4.1
  - @checkstack/signal-common@0.2.0
  - @checkstack/signal-frontend@0.1.0
  - @checkstack/ui@1.7.0

## 0.4.1

### Patch Changes

- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
  - @checkstack/catalog-frontend@0.9.0
  - @checkstack/frontend-api@0.4.1
  - @checkstack/auth-frontend@0.5.32
  - @checkstack/ui@1.7.0
  - @checkstack/command-frontend@0.2.33
  - @checkstack/dependency-frontend@0.3.4
  - @checkstack/about-frontend@0.2.14
  - @checkstack/announcement-frontend@0.2.15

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
  - @checkstack/signal-frontend@0.1.0
  - @checkstack/frontend-api@0.4.0
  - @checkstack/announcement-frontend@0.2.14
  - @checkstack/dependency-frontend@0.3.3
  - @checkstack/about-frontend@0.2.13
  - @checkstack/auth-frontend@0.5.31
  - @checkstack/catalog-frontend@0.8.7
  - @checkstack/command-frontend@0.2.32
  - @checkstack/ui@1.6.1

## 0.3.24

### Patch Changes

- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
  - @checkstack/common@0.7.0
  - @checkstack/ui@1.6.0
  - @checkstack/dependency-frontend@0.3.2
  - @checkstack/about-frontend@0.2.12
  - @checkstack/announcement-frontend@0.2.13
  - @checkstack/auth-frontend@0.5.30
  - @checkstack/catalog-frontend@0.8.6
  - @checkstack/command-frontend@0.2.31
  - @checkstack/frontend-api@0.3.11
  - @checkstack/signal-common@0.1.10
  - @checkstack/signal-frontend@0.0.16

## 0.3.23

### Patch Changes

- Updated dependencies [c4e7560]
  - @checkstack/frontend-api@0.3.10
  - @checkstack/ui@1.5.1
  - @checkstack/about-frontend@0.2.11
  - @checkstack/announcement-frontend@0.2.12
  - @checkstack/auth-frontend@0.5.29
  - @checkstack/catalog-frontend@0.8.5
  - @checkstack/command-frontend@0.2.30
  - @checkstack/dependency-frontend@0.3.1

## 0.3.22

### Patch Changes

- Updated dependencies [35463ef]
  - @checkstack/dependency-frontend@0.3.0

## 0.3.21

### Patch Changes

- @checkstack/catalog-frontend@0.8.4
- @checkstack/dependency-frontend@0.2.18

## 0.3.20

### Patch Changes

- @checkstack/catalog-frontend@0.8.3
- @checkstack/dependency-frontend@0.2.17

## 0.3.19

### Patch Changes

- Updated dependencies [a7b7081]
  - @checkstack/dependency-frontend@0.2.16
  - @checkstack/auth-frontend@0.5.28
  - @checkstack/catalog-frontend@0.8.2
  - @checkstack/announcement-frontend@0.2.11

## 0.3.18

### Patch Changes

- fdc9b2d: Fix vendor build output conflicting with Vite's publicDir

  The vendor build was outputting to `public/vendor/` which is inside Vite's `publicDir` (`public/`). This caused Vite to skip copying public directory contents (including `favicon.svg`) to the `dist/` folder during production builds, resulting in missing static assets in the Docker container.

  - Move vendor build output from `public/vendor/` to `dist/vendor/`
  - Set `emptyOutDir: false` on the main build to preserve the pre-built vendor bundles

## 0.3.17

### Patch Changes

- 3da7582: Fix favicon not loading in production container and add NotFound page

  - **Backend**: Fix static file serving so root-level files like `/favicon.svg` are served from the dist directory before the SPA fallback catches them
  - **UI**: Add `NotFound` component with stacked-checkmark logo, physics-inspired falling "4" animation, and low-power device fallback
  - **Frontend**: Add catch-all `*` route to display the NotFound page for unmatched routes, and add the Checkstack logo to the navbar
  - **Favicon**: Redesign with stacked checkmarks in the brand purple/indigo palette

- Updated dependencies [3da7582]
  - @checkstack/ui@1.5.0
  - @checkstack/about-frontend@0.2.10
  - @checkstack/announcement-frontend@0.2.10
  - @checkstack/auth-frontend@0.5.27
  - @checkstack/catalog-frontend@0.8.1
  - @checkstack/command-frontend@0.2.29
  - @checkstack/dependency-frontend@0.2.15

## 0.3.16

### Patch Changes

- f8c8625: Added SVG favicon to frontend application

## 0.3.15

### Patch Changes

- Updated dependencies [80cbc51]
  - @checkstack/catalog-frontend@0.8.0
  - @checkstack/dependency-frontend@0.2.14

## 0.3.14

### Patch Changes

- Updated dependencies [bb1fea0]
- Updated dependencies [bb1fea0]
  - @checkstack/ui@1.4.0
  - @checkstack/catalog-frontend@0.7.0
  - @checkstack/dependency-frontend@0.2.13
  - @checkstack/about-frontend@0.2.9
  - @checkstack/announcement-frontend@0.2.9
  - @checkstack/auth-frontend@0.5.26
  - @checkstack/command-frontend@0.2.28

## 0.3.13

### Patch Changes

- @checkstack/catalog-frontend@0.6.2
- @checkstack/dependency-frontend@0.2.12

## 0.3.12

### Patch Changes

- @checkstack/catalog-frontend@0.6.1
- @checkstack/dependency-frontend@0.2.11

## 0.3.11

### Patch Changes

- Updated dependencies [6c40b5b]
- Updated dependencies [4b0934d]
  - @checkstack/catalog-frontend@0.6.0
  - @checkstack/ui@1.3.6
  - @checkstack/about-frontend@0.2.8
  - @checkstack/announcement-frontend@0.2.8
  - @checkstack/auth-frontend@0.5.25
  - @checkstack/command-frontend@0.2.27
  - @checkstack/dependency-frontend@0.2.10

## 0.3.10

### Patch Changes

- Updated dependencies [286491a]
  - @checkstack/ui@1.3.5
  - @checkstack/about-frontend@0.2.7
  - @checkstack/announcement-frontend@0.2.7
  - @checkstack/auth-frontend@0.5.24
  - @checkstack/catalog-frontend@0.5.14
  - @checkstack/command-frontend@0.2.26
  - @checkstack/dependency-frontend@0.2.9

## 0.3.9

### Patch Changes

- Updated dependencies [692c717]
  - @checkstack/ui@1.3.4
  - @checkstack/about-frontend@0.2.6
  - @checkstack/announcement-frontend@0.2.6
  - @checkstack/auth-frontend@0.5.23
  - @checkstack/catalog-frontend@0.5.13
  - @checkstack/command-frontend@0.2.25
  - @checkstack/dependency-frontend@0.2.8

## 0.3.8

### Patch Changes

- Updated dependencies [594eecc]
  - @checkstack/ui@1.3.3
  - @checkstack/about-frontend@0.2.5
  - @checkstack/announcement-frontend@0.2.5
  - @checkstack/auth-frontend@0.5.22
  - @checkstack/catalog-frontend@0.5.12
  - @checkstack/command-frontend@0.2.24
  - @checkstack/dependency-frontend@0.2.7

## 0.3.7

### Patch Changes

- 0388000: Implemented a global performance-aware UI infrastructure that detects hardware capabilities (using heuristics and frame-budget benchmarks) to automatically disable expensive CSS animations, backdrop-blurs, and glassmorphism effects on low-power or non-hardware-accelerated devices.
- Updated dependencies [0388000]
  - @checkstack/ui@1.3.2
  - @checkstack/command-frontend@0.2.23
  - @checkstack/about-frontend@0.2.4
  - @checkstack/announcement-frontend@0.2.4
  - @checkstack/auth-frontend@0.5.21
  - @checkstack/catalog-frontend@0.5.11
  - @checkstack/dependency-frontend@0.2.6

## 0.3.6

### Patch Changes

- Updated dependencies [765b764]
  - @checkstack/ui@1.3.1
  - @checkstack/about-frontend@0.2.3
  - @checkstack/announcement-frontend@0.2.3
  - @checkstack/auth-frontend@0.5.20
  - @checkstack/catalog-frontend@0.5.10
  - @checkstack/command-frontend@0.2.22
  - @checkstack/dependency-frontend@0.2.5

## 0.3.5

### Patch Changes

- Updated dependencies [26d8bae]
  - @checkstack/ui@1.3.0
  - @checkstack/about-frontend@0.2.2
  - @checkstack/announcement-frontend@0.2.2
  - @checkstack/auth-frontend@0.5.19
  - @checkstack/catalog-frontend@0.5.9
  - @checkstack/command-frontend@0.2.21
  - @checkstack/dependency-frontend@0.2.4

## 0.3.4

### Patch Changes

- Updated dependencies [d1a2796]
  - @checkstack/common@0.6.5
  - @checkstack/ui@1.2.1
  - @checkstack/auth-frontend@0.5.18
  - @checkstack/about-frontend@0.2.1
  - @checkstack/announcement-frontend@0.2.1
  - @checkstack/catalog-frontend@0.5.8
  - @checkstack/dependency-frontend@0.2.3
  - @checkstack/frontend-api@0.3.9
  - @checkstack/command-frontend@0.2.20
  - @checkstack/signal-common@0.1.9
  - @checkstack/signal-frontend@0.0.15

## 0.3.3

### Patch Changes

- Updated dependencies [c0935d8]
  - @checkstack/dependency-frontend@0.2.2
  - @checkstack/about-frontend@0.2.0
  - @checkstack/announcement-frontend@0.2.0
  - @checkstack/auth-frontend@0.5.17
  - @checkstack/catalog-frontend@0.5.7
  - @checkstack/command-frontend@0.2.19
  - @checkstack/common@0.6.4
  - @checkstack/frontend-api@0.3.8
  - @checkstack/signal-common@0.1.8
  - @checkstack/signal-frontend@0.0.14
  - @checkstack/ui@1.2.0

## 0.3.2

### Patch Changes

- @checkstack/dependency-frontend@0.2.1

## 0.3.1

### Patch Changes

- 3f36a64: Add System Dependencies plugin

  Introduces the system dependencies feature with three new core plugins and
  extends the catalog with a new SystemEditorSlot extension point.

  **New plugins:**

  - **dependency-common**: Shared Zod schemas, RPC contract with resource-level access control, signal definitions, and routes
  - **dependency-backend**: Drizzle schema, DependencyService with cycle detection, WarningEvaluationService with transitive impact matrix, RPC router with signal broadcasting, and per-user canvas node position persistence
  - **dependency-frontend**: DependencyBadge (dashboard), DependencyAlert (system details), DependencyEditor (system editor dialog), and interactive DependencyMapPage (React Flow canvas)

  **Catalog extensions:**

  - **catalog-common**: New `SystemEditorSlot` for plugin-injected sections in the system editor dialog
  - **catalog-frontend**: `SystemEditor` renders the slot after TeamAccessEditor for existing systems

  **Key capabilities:**

  - Directional dependency edges between systems (source depends on target)
  - Three impact types: informational, degraded, critical
  - Transitive multi-hop warning propagation with toggle switch
  - Cycle detection at creation time with graphical chain visualization
  - Health check-level dependency rules
  - Interactive dependency map with drag-to-connect, edge click editor, and auto-saving node positions
  - Inline editing of dependencies in both the system editor and the map canvas
  - Team-based resource-level access control on all mutation endpoints
  - Realtime signal-driven UI updates

- Updated dependencies [3f36a64]
  - @checkstack/dependency-frontend@0.2.0
  - @checkstack/catalog-frontend@0.5.7

## 0.3.0

### Minor Changes

- 3589199: Add About page with platform information, license, contact details, and version information

  - New `about-common` package with plugin metadata
  - New `about-frontend` package with the About page and user menu item
  - New `/api/about` backend endpoint exposing core version and loaded plugin versions
  - Accessible via "About Checkstack" in the user menu dropdown

### Patch Changes

- dee86ec: feat: add portal announcement system

  Introduces a complete announcement system for communicating with portal users:

  - **announcement-common**: Zod schemas for announcements (severity, visibility, display mode), oRPC contract with 6 procedures (public retrieval, user dismissal, admin CRUD), access rules, and `ANNOUNCEMENT_UPDATED` signal definition
  - **announcement-backend**: Drizzle schema with `announcements` and `announcement_dismissals` tables, router with temporal filtering, visibility control, per-user dismissal persistence, user cleanup hook, real-time signal broadcasting on create/update/delete, and command palette registration ("Create Announcement", "Manage Announcements" with `⇧⌘A` shortcut)
  - **announcement-frontend**: Admin management page with create/edit dialog, global banner component above the navbar (severity-colored, expandable markdown), dashboard cards with compact expand/collapse, admin menu link, and real-time WebSocket signal subscription for instant UI updates
  - **frontend**: Integrates AnnouncementBanner into App.tsx for global visibility

- Updated dependencies [3589199]
- Updated dependencies [dee86ec]
  - @checkstack/about-frontend@0.2.0
  - @checkstack/announcement-frontend@0.2.0

## 0.2.22

### Patch Changes

- Updated dependencies [23c80bc]
  - @checkstack/ui@1.2.0
  - @checkstack/auth-frontend@0.5.17
  - @checkstack/catalog-frontend@0.5.6
  - @checkstack/command-frontend@0.2.19

## 0.2.21

### Patch Changes

- e01945b: Reduce excessive /api/auth/get-session requests

  - Enable better-auth's `cookieCache` on the server (5-minute TTL) so repeated session
    checks verify a signed cookie instead of querying the database. Compatible with
    horizontal scaling since validation uses the shared `BETTER_AUTH_SECRET`.

  - Introduce a `SessionProvider` React context that fetches the session exactly once
    at the top of the component tree. All 7+ components that previously called
    `useSession()` independently now read from this shared context — eliminating
    duplicate HTTP requests on every page load.

  - Remove the `useAuthClient()` hook which created per-component better-auth client
    instances via `useMemo`, causing separate nanostore atoms and independent fetches.
    All imperative usages (signIn, signUp, resetPassword, etc.) now use the singleton
    `getAuthClientLazy()` instead.

- Updated dependencies [e01945b]
  - @checkstack/auth-frontend@0.5.16
  - @checkstack/catalog-frontend@0.5.5

## 0.2.20

### Patch Changes

- Updated dependencies [95aa716]
  - @checkstack/ui@1.1.5
  - @checkstack/auth-frontend@0.5.15
  - @checkstack/catalog-frontend@0.5.4
  - @checkstack/command-frontend@0.2.18

## 0.2.19

### Patch Changes

- Updated dependencies [c0c0ed2]
- Updated dependencies [c0c0ed2]
  - @checkstack/auth-frontend@0.5.14
  - @checkstack/ui@1.1.4
  - @checkstack/catalog-frontend@0.5.3
  - @checkstack/command-frontend@0.2.17

## 0.2.18

### Patch Changes

- 67158e2: Standardize package metadata, unify AJV versions to 8.18.0, and enforce monorepo architecture rules via updated ESLint configuration. This ensures consistent package discovery and runtime dependency safety across the platform.
- Updated dependencies [67158e2]
- Updated dependencies [6c743d4]
  - @checkstack/auth-frontend@0.5.13
  - @checkstack/catalog-frontend@0.5.2
  - @checkstack/command-frontend@0.2.16
  - @checkstack/common@0.6.4
  - @checkstack/frontend-api@0.3.8
  - @checkstack/signal-common@0.1.8
  - @checkstack/signal-frontend@0.0.14
  - @checkstack/ui@1.1.3

## 0.2.17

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

- Updated dependencies [0603d39]
  - @checkstack/frontend-api@0.3.7
  - @checkstack/auth-frontend@0.5.12
  - @checkstack/catalog-frontend@0.5.1
  - @checkstack/command-frontend@0.2.15
  - @checkstack/ui@1.1.2

## 0.2.16

### Patch Changes

- Updated dependencies [0ebbe56]
- Updated dependencies [0ebbe56]
- Updated dependencies [a340781]
- Updated dependencies [8d2660d]
  - @checkstack/catalog-frontend@0.5.0
  - @checkstack/common@0.6.3
  - @checkstack/ui@1.1.1
  - @checkstack/auth-frontend@0.5.11
  - @checkstack/command-frontend@0.2.14
  - @checkstack/frontend-api@0.3.6
  - @checkstack/signal-common@0.1.7
  - @checkstack/signal-frontend@0.0.13

## 0.2.15

### Patch Changes

- Updated dependencies [c842373]
  - @checkstack/ui@1.1.0
  - @checkstack/auth-frontend@0.5.10
  - @checkstack/catalog-frontend@0.4.2
  - @checkstack/command-frontend@0.2.13

## 0.2.14

### Patch Changes

- Updated dependencies [f676e11]
  - @checkstack/ui@1.0.0
  - @checkstack/common@0.6.2
  - @checkstack/auth-frontend@0.5.9
  - @checkstack/catalog-frontend@0.4.1
  - @checkstack/command-frontend@0.2.12
  - @checkstack/frontend-api@0.3.5
  - @checkstack/signal-common@0.1.6
  - @checkstack/signal-frontend@0.0.12

## 0.2.13

### Patch Changes

- Updated dependencies [e5079e1]
- Updated dependencies [9551fd7]
  - @checkstack/catalog-frontend@0.4.0
  - @checkstack/ui@0.5.3
  - @checkstack/auth-frontend@0.5.8
  - @checkstack/command-frontend@0.2.11

## 0.2.12

### Patch Changes

- 0b9fc58: Fix workspace:\* protocol resolution in published packages

  Published packages now correctly have resolved dependency versions instead of `workspace:*` references. This is achieved by using `bun publish` which properly resolves workspace protocol references.

- Updated dependencies [0b9fc58]
  - @checkstack/auth-frontend@0.5.7
  - @checkstack/catalog-frontend@0.3.11
  - @checkstack/command-frontend@0.2.10
  - @checkstack/common@0.6.1
  - @checkstack/frontend-api@0.3.4
  - @checkstack/signal-common@0.1.5
  - @checkstack/signal-frontend@0.0.11
  - @checkstack/ui@0.5.2

## 0.2.11

### Patch Changes

- deec10c: Fix production crash when opening health check accordion and enable sourcemaps

  - Fixed TypeError in `HealthCheckLatencyChart` where recharts Tooltip content function was returning `undefined` instead of `null`, causing "can't access property 'value', o is undefined" error
  - Enabled production sourcemaps in Vite config for better debugging of production errors

## 0.2.10

### Patch Changes

- Updated dependencies [090143b]
  - @checkstack/ui@0.5.1
  - @checkstack/auth-frontend@0.5.6
  - @checkstack/catalog-frontend@0.3.10
  - @checkstack/command-frontend@0.2.9

## 0.2.9

### Patch Changes

- 223081d: Add icon support to PageLayout and improve mobile responsiveness

  **PageLayout Icons:**

  - Added required `icon` prop to `PageLayout` and `PageHeader` components that accepts a Lucide icon component reference
  - Icons are rendered with consistent `h-6 w-6 text-primary` styling
  - Updated all page components to include appropriate icons in their headers

  **Mobile Layout Improvements:**

  - Standardized responsive padding in main app shell (`p-3` on mobile, `p-6` on desktop)
  - Added `CardHeaderRow` component for mobile-safe card headers with proper wrapping
  - Improved `DateRangeFilter` responsive behavior with vertical stacking on mobile
  - Migrated pages to use `PageLayout` for consistent responsive behavior

- Updated dependencies [223081d]
  - @checkstack/ui@0.5.0
  - @checkstack/auth-frontend@0.5.5
  - @checkstack/catalog-frontend@0.3.9
  - @checkstack/command-frontend@0.2.8

## 0.2.8

### Patch Changes

- Updated dependencies [db1f56f]
- Updated dependencies [538e45d]
  - @checkstack/common@0.6.0
  - @checkstack/ui@0.4.1
  - @checkstack/auth-frontend@0.5.4
  - @checkstack/catalog-frontend@0.3.8
  - @checkstack/command-frontend@0.2.7
  - @checkstack/frontend-api@0.3.3
  - @checkstack/signal-common@0.1.4
  - @checkstack/signal-frontend@0.0.10

## 0.2.7

### Patch Changes

- Updated dependencies [d1324e6]
- Updated dependencies [2c0822d]
  - @checkstack/ui@0.4.0
  - @checkstack/auth-frontend@0.5.3
  - @checkstack/catalog-frontend@0.3.7
  - @checkstack/command-frontend@0.2.6

## 0.2.6

### Patch Changes

- 8a87cd4: Fixed query retry behavior for 401/403 errors

  API calls that return 401 (Unauthorized) or 403 (Forbidden) errors are no longer retried, as these are definitive auth responses that won't succeed on retry. This prevents unnecessary loading states and network requests.

- Updated dependencies [8a87cd4]
  - @checkstack/common@0.5.0
  - @checkstack/auth-frontend@0.5.2
  - @checkstack/catalog-frontend@0.3.6
  - @checkstack/command-frontend@0.2.5
  - @checkstack/frontend-api@0.3.2
  - @checkstack/signal-common@0.1.3
  - @checkstack/ui@0.3.1
  - @checkstack/signal-frontend@0.0.9

## 0.2.5

### Patch Changes

- Updated dependencies [83557c7]
- Updated dependencies [83557c7]
- Updated dependencies [d316128]
- Updated dependencies [6dbfab8]
  - @checkstack/ui@0.3.0
  - @checkstack/common@0.4.0
  - @checkstack/auth-frontend@0.5.1
  - @checkstack/catalog-frontend@0.3.5
  - @checkstack/command-frontend@0.2.4
  - @checkstack/frontend-api@0.3.1
  - @checkstack/signal-common@0.1.2
  - @checkstack/signal-frontend@0.0.8

## 0.2.4

### Patch Changes

- Updated dependencies [10aa9fb]
- Updated dependencies [d94121b]
  - @checkstack/auth-frontend@0.5.0
  - @checkstack/ui@0.2.4
  - @checkstack/catalog-frontend@0.3.4
  - @checkstack/command-frontend@0.2.3

## 0.2.3

### Patch Changes

- f6464a2: Fix theme toggle showing incorrect state when system theme is used

  - Added `resolvedTheme` property to `ThemeProvider` that returns the actual computed theme ("light" or "dark"), resolving "system" to the user's OS preference
  - Updated `NavbarThemeToggle` and `ThemeToggleMenuItem` to use `resolvedTheme` instead of `theme` for determining toggle state
  - Changed default theme from "light" to "system" so non-logged-in users respect their OS color scheme preference

- Updated dependencies [f6464a2]
  - @checkstack/ui@0.2.3
  - @checkstack/auth-frontend@0.4.1
  - @checkstack/catalog-frontend@0.3.3
  - @checkstack/command-frontend@0.2.2

## 0.2.2

### Patch Changes

- Updated dependencies [df6ac7b]
  - @checkstack/auth-frontend@0.4.0
  - @checkstack/catalog-frontend@0.3.2

## 0.2.1

### Patch Changes

- 4eed42d: Fix "No QueryClient set" error in containerized builds

  **Problem**: The containerized application was throwing "No QueryClient set, use QueryClientProvider to set one" errors during plugin registration. This didn't happen in dev mode.

  **Root Cause**: The `@tanstack/react-query` package was being bundled separately in different workspace packages, causing multiple React Query contexts. The `QueryClientProvider` from the main app wasn't visible to plugin code due to this module duplication.

  **Changes**:

  - `@checkstack/frontend-api`: Export `useQueryClient` from the centralized React Query import, ensuring all packages use the same context
  - `@checkstack/dashboard-frontend`: Import `useQueryClient` from `@checkstack/frontend-api` instead of directly from `@tanstack/react-query`, and remove the direct dependency
  - `@checkstack/frontend`: Add `@tanstack/react-query` to Vite's `resolve.dedupe` as a safety net

- Updated dependencies [4eed42d]
  - @checkstack/frontend-api@0.3.0
  - @checkstack/auth-frontend@0.3.1
  - @checkstack/catalog-frontend@0.3.1
  - @checkstack/command-frontend@0.2.1
  - @checkstack/ui@0.2.2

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
  - @checkstack/frontend-api@0.2.0
  - @checkstack/common@0.3.0
  - @checkstack/auth-frontend@0.3.0
  - @checkstack/catalog-frontend@0.3.0
  - @checkstack/command-frontend@0.2.0
  - @checkstack/ui@0.2.1
  - @checkstack/signal-common@0.1.1
  - @checkstack/signal-frontend@0.0.7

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
- Updated dependencies [95eeec7]
- Updated dependencies [f533141]
  - @checkstack/auth-frontend@0.2.0
  - @checkstack/catalog-frontend@0.2.0
  - @checkstack/command-frontend@0.1.0
  - @checkstack/common@0.2.0
  - @checkstack/frontend-api@0.1.0
  - @checkstack/signal-common@0.1.0
  - @checkstack/ui@0.2.0
  - @checkstack/signal-frontend@0.0.6

## 0.0.5

### Patch Changes

- Updated dependencies [8e43507]
- Updated dependencies [97c5a6b]
- Updated dependencies [97c5a6b]
- Updated dependencies [8e43507]
  - @checkstack/ui@0.1.0
  - @checkstack/catalog-frontend@0.1.0
  - @checkstack/auth-frontend@0.1.0
  - @checkstack/command-frontend@0.0.5
  - @checkstack/common@0.1.0
  - @checkstack/frontend-api@0.0.4
  - @checkstack/signal-common@0.0.4
  - @checkstack/signal-frontend@0.0.5

## 0.0.4

### Patch Changes

- Updated dependencies [f5b1f49]
- Updated dependencies [f5b1f49]
- Updated dependencies [f5b1f49]
  - @checkstack/auth-frontend@0.0.4
  - @checkstack/common@0.0.3
  - @checkstack/ui@0.0.4
  - @checkstack/catalog-frontend@0.0.4
  - @checkstack/command-frontend@0.0.4
  - @checkstack/frontend-api@0.0.3
  - @checkstack/signal-common@0.0.3
  - @checkstack/signal-frontend@0.0.4

## 0.0.3

### Patch Changes

- Updated dependencies [cb82e4d]
  - @checkstack/signal-frontend@0.0.3
  - @checkstack/ui@0.0.3
  - @checkstack/auth-frontend@0.0.3
  - @checkstack/catalog-frontend@0.0.3
  - @checkstack/command-frontend@0.0.3

## 0.0.2

### Patch Changes

- d20d274: Initial release of all @checkstack packages. Rebranded from Checkmate to Checkstack with new npm organization @checkstack and domain checkstack.dev.
- Updated dependencies [d20d274]
  - @checkstack/auth-frontend@0.0.2
  - @checkstack/catalog-frontend@0.0.2
  - @checkstack/command-frontend@0.0.2
  - @checkstack/common@0.0.2
  - @checkstack/frontend-api@0.0.2
  - @checkstack/signal-common@0.0.2
  - @checkstack/signal-frontend@0.0.2
  - @checkstack/ui@0.0.2

## 0.1.4

### Patch Changes

- ae33df2: Move command palette from dashboard to centered navbar position

  - Converted `command-frontend` into a plugin with `NavbarCenterSlot` extension
  - Added compact `NavbarSearch` component with responsive search trigger
  - Moved `SearchDialog` from dashboard-frontend to command-frontend
  - Keyboard shortcut (⌘K / Ctrl+K) now works on every page
  - Renamed navbar slots for clarity:
    - `NavbarSlot` → `NavbarRightSlot`
    - `NavbarMainSlot` → `NavbarLeftSlot`
    - Added new `NavbarCenterSlot` for centered content

- Updated dependencies [52231ef]
- Updated dependencies [b0124ef]
- Updated dependencies [54cc787]
- Updated dependencies [a65e002]
- Updated dependencies [ae33df2]
- Updated dependencies [a65e002]
- Updated dependencies [32ea706]
  - @checkstack/auth-frontend@0.3.0
  - @checkstack/ui@0.1.2
  - @checkstack/catalog-frontend@0.1.0
  - @checkstack/common@0.2.0
  - @checkstack/command-frontend@0.1.0
  - @checkstack/frontend-api@0.1.0
  - @checkstack/signal-common@0.1.1
  - @checkstack/signal-frontend@0.1.1

## 0.1.3

### Patch Changes

- Updated dependencies [1bf71bb]
  - @checkstack/auth-frontend@0.2.1
  - @checkstack/catalog-frontend@0.0.5

## 0.1.2

### Patch Changes

- Updated dependencies [e26c08e]
  - @checkstack/auth-frontend@0.2.0
  - @checkstack/catalog-frontend@0.0.4

## 0.1.1

### Patch Changes

- 0f8cc7d: Add runtime configuration API for Docker deployments

  - Backend: Add `/api/config` endpoint serving `BASE_URL` at runtime
  - Backend: Update CORS to use `BASE_URL` and auto-allow Vite dev server
  - Backend: `INTERNAL_URL` now defaults to `localhost:3000` (no BASE_URL fallback)
  - Frontend API: Add `RuntimeConfigProvider` context for runtime config
  - Frontend: Use `RuntimeConfigProvider` from `frontend-api`
  - Auth Frontend: Add `useAuthClient()` hook using runtime config

- Updated dependencies [0f8cc7d]
  - @checkstack/frontend-api@0.0.3
  - @checkstack/auth-frontend@0.1.1
  - @checkstack/catalog-frontend@0.0.3
  - @checkstack/command-frontend@0.0.3
  - @checkstack/ui@0.1.1

## 0.1.0

### Minor Changes

- b55fae6: Added realtime Signal Service for backend-to-frontend push notifications via WebSockets.

  ## New Packages

  - **@checkstack/signal-common**: Shared types including `Signal`, `SignalService`, `createSignal()`, and WebSocket protocol messages
  - **@checkstack/signal-backend**: `SignalServiceImpl` with EventBus integration and Bun WebSocket handler using native pub/sub
  - **@checkstack/signal-frontend**: React `SignalProvider` and `useSignal()` hook for consuming typed signals

  ## Changes

  - **@checkstack/backend-api**: Added `coreServices.signalService` reference for plugins to emit signals
  - **@checkstack/backend**: Integrated WebSocket server at `/api/signals/ws` with session-based authentication

  ## Usage

  Backend plugins can emit signals:

  ```typescript
  import { coreServices } from "@checkstack/backend-api";
  import { NOTIFICATION_RECEIVED } from "@checkstack/notification-common";

  const signalService = context.signalService;
  await signalService.sendToUser(NOTIFICATION_RECEIVED, userId, { ... });
  ```

  Frontend components subscribe to signals:

  ```tsx
  import { useSignal } from "@checkstack/signal-frontend";
  import { NOTIFICATION_RECEIVED } from "@checkstack/notification-common";

  useSignal(NOTIFICATION_RECEIVED, (payload) => {
    // Handle realtime notification
  });
  ```

### Patch Changes

- Updated dependencies [eff5b4e]
- Updated dependencies [ffc28f6]
- Updated dependencies [32f2535]
- Updated dependencies [b55fae6]
- Updated dependencies [b354ab3]
  - @checkstack/ui@0.1.0
  - @checkstack/common@0.1.0
  - @checkstack/auth-frontend@0.1.0
  - @checkstack/signal-common@0.1.0
  - @checkstack/signal-frontend@0.1.0
  - @checkstack/catalog-frontend@0.0.2
  - @checkstack/command-frontend@0.0.2
  - @checkstack/frontend-api@0.0.2
