> [!NOTE]
> Section of the Porcelain redesign plan. Where it disagrees with [PLAN.md](../PLAN.md) section 2 (binding decisions and maintainer answers), PLAN.md wins. Notably: no user-facing toggle, flat URLs, no tree test.

# 02 - App shell, navigation and routing

Scope: the authenticated app shell (top bar, sidebar, mobile drawer, kiosk variant), the route-registration contract, the IA tree, breadcrumbs and active state, the command palette's page index, Starred and Recent, the global Environment and Time range scope, the freshness marker, the assistant panel mount, the notification bell, the account menu, the CI guard, and the old-to-new redirect map.

Out of scope (owned by sibling plans, referenced here only for the routing contract): the content of Home triage, the system page tabs and their content, the Signals explorer content, the Settings page bodies, visual tokens.

---

## 1. Current state

### 1.1 Shell composition

| Fact | Citation |
|---|---|
| `App` wraps everything in `ThemeProvider` (localStorage key `checkstack-ui-theme`) and `DensityProvider`; `PerformanceProvider` sits inside the API providers. | `core/frontend/src/App.tsx:615-627`, `:601` |
| One `BrowserRouter` with a flat `<Routes>`: standalone routes render outside the shell, all others inside `AppShellLayout` as children; `/` is shell-owned (`HomeRoute`); `*` is `NotFound` (skeleton while plugins load). | `core/frontend/src/App.tsx:403-452` |
| Every plugin route is wrapped in `RouteGuard` which calls `accessApi.useRouteAccess({ accessRule, manageCapability })`. | `core/frontend/src/App.tsx:245-270`, `:412-417`, `:432-439` |
| `AppShellLayout` renders `AmbientBackground` (aurora), `InstanceNamespaceBanner`, `AnnouncementBanner`, a header with `backdrop-blur-sm` (disabled on `isLowPower`), hamburger (md:hidden), logo + "Checkstack" `<h1>`, `NavbarLeftSlot`, `NavbarCenterSlot` (max-w-md), `NavbarRightSlot`; then `Sidebar` + `<main>` with `max-w-7xl` content. | `core/frontend/src/App.tsx:305-375` |
| `GlobalShortcuts` (in App) binds command shortcuts with react-router `navigate`. A second exported `GlobalShortcuts` in command-frontend navigates with `globalThis.location.href` (full reload). | `core/frontend/src/App.tsx:234-243`; `core/command-frontend/src/index.tsx:305-314` |
| Home: the first `HomePageSlot` filler (dashboards plugin's configurable home dashboard) owns `/`; otherwise `DashboardSlot` sections stack. | `core/frontend/src/App.tsx:462-471`; `core/frontend-api/src/slots.ts:85`; `core/dashboards-frontend/src/index.tsx:51` |
| Plugins load after first paint (`ensurePluginsLoaded`), nav entries and routes stream in. | `core/frontend/src/App.tsx:134-144`, `:386-397` |

### 1.2 Route registration contract

| Fact | Citation |
|---|---|
| `createRoutes(pluginId, { name: "/path" })` produces `RouteDefinition { id: "<pluginId>.<name>", pluginId, path, params }`; paths are relative and prefixed with `/<pluginId>` at runtime. `resolveRoute` (used by backends too) builds `/<pluginId><path>`. | `core/common/src/routes.ts:4-13`, `:65-95`, `:113-130` |
| `PluginRoute` = `{ route, title?, accessRule?, manageCapability?, nav?, standalone? }` + exactly one of `load` / `element`. | `core/frontend-api/src/plugin.ts:184-225` |
| `NavEntry` = `{ group: string, icon, label?, order?, accessRule?, manageCapability?, isVisible?(ctx) }`; routes without `nav` are not in the sidebar. | `core/frontend-api/src/plugin.ts:135-181` |
| `ManageCapability { objectType, parentType? }` ORs a team capability onto the global rule for route guard and sidebar. | `core/frontend-api/src/plugin.ts:115-128` |
| `NavGroups` = Monitoring, Response, Telemetry, "Automation & AI", Settings, Platform, Developer; `NAV_GROUP_ORDER`; Platform and Developer collapsed by default. `group` is a free string, unknown groups sort alphabetically after the canonical ones. | `core/frontend-api/src/nav-groups.ts:8-46` |
| The registry enforces `route.route.pluginId === plugin.metadata.pluginId` and always computes `/${pluginId}${path}`; `getAllRoutes()` returns `{ path, pluginId, load, element, title, accessRule, manageCapability, standalone, nav }` (no route id). | `core/frontend-api/src/plugin-registry.ts:54-90`, `:185-227` |
| `usePluginRoute()` resolves a `RouteDefinition` or a route-id string. | `core/frontend-api/src/use-plugin-route.ts:1-40` |

### 1.3 Sidebar

| Fact | Citation |
|---|---|
| `selectNavGroups` filters routes with `nav` by `accessRule` OR `manageCapability` (team types from `useManageableTypes`) AND `isVisible`, groups by `nav.group`, orders by `NAV_GROUP_ORDER`, single-entry groups render flat. | `core/frontend/src/components/Sidebar.logic.ts:54-125`; `core/frontend/src/components/Sidebar.tsx:57-82` |
| Active state: `selectActiveNavPath` picks the longest nav path that equals the URL or is a segment prefix of it. | `core/frontend/src/components/Sidebar.logic.ts:140-161`; `Sidebar.tsx:153-160` |
| Collapse state per group in localStorage `checkstack.sidebar.groupState.v2`; "Expand all" recovery button. | `Sidebar.tsx:40`, `:84-100`, `:196-246` |
| Shell-owned entries: "Dashboard" (`/`, `NavLink end`) at the top and an external "Docs" link at the bottom. | `Sidebar.tsx:231-235`, `:303-318` |
| Desktop: fixed `w-60` aside at `md`+; mobile: `Sheet` drawer titled "Navigation" with an in-drawer "Search..." entry that re-dispatches the ⌘K keydown. No collapsed/rail mode exists. | `Sidebar.tsx:335-357`, `:217-229`; `core/command-frontend/src/index.tsx:43-58` |
| Group headings are `uppercase tracking-wide` (conflicts with the Porcelain "no uppercase eyebrows" rule). | `Sidebar.tsx:272` |

**The highlighting bug, precisely.** Because active state is URL-prefix based and only nav-entry paths are candidates, any page whose URL does not start with its section entry's path highlights nothing, and pages that do share a prefix highlight the wrong section. Concrete cases from the inventory below:

- `/healthcheck/history`, `/healthcheck/history/:systemId/:configurationId[/:runId]` - the Health checks entry is `/healthcheck/config`, so nothing is highlighted (and the notification deep link `health-notification-content.ts:136` lands here).
- `/notification/` (inbox), `/notification/delivery-attempts`, `/auth/profile`, `/auth/change-password`, `/about/` - no matching entry.
- `/maintenance/system/:systemId/history` and `/incident/system/:systemId/incidents` highlight Maintenances / Incidents although they are system-context views.
- A team-scoped user whose section entry is hidden (e.g. no global rule and no capability for the list) gets no highlight on detail pages they can open.
- The shell's "Dashboard" link uses a separate `NavLink end` check, outside `selectActiveNavPath`.

### 1.4 Header slots and their fillers

| Slot | Filler (id, priority) | Kind | Citation |
|---|---|---|---|
| `NavbarLeftSlot` | `auth.onboarding-guard` (`OnboardingCheck`, redirects to `/auth/onboarding`) | headless guard | `core/auth-frontend/src/index.tsx:296-298`; `core/auth-frontend/src/components/OnboardingCheck.tsx:23-28` |
| `NavbarCenterSlot` | `command.navbar.search` (`NavbarSearch`, owns palette open state) | visible | `core/command-frontend/src/index.tsx:21-27` |
| `NavbarRightSlot` | `notification` bell | visible | `core/notification-frontend/src/index.tsx:100-101` |
| `NavbarRightSlot` | auth `LoginNavbarAction` (avatar `UserMenu` or "Login") | visible | `core/auth-frontend/src/index.tsx:287-288`; `core/auth-frontend/src/components/LoginPage.tsx:497-525` |
| `NavbarRightSlot` | `theme.navbar.synchronizer`, `tips.navbar.synchronizer` | headless | `core/theme-frontend/src/index.tsx:44`; `core/tips-frontend/src/index.tsx:28` |
| `NavbarRightSlot` | `theme.navbar.toggle`, `theme.navbar.performance.toggle` (anonymous users only) | visible | `core/theme-frontend/src/index.tsx:49-57` |
| `NavbarRightSlot` | `incident.mention-registrar`, `maintenance.mention-registrar` | headless | `core/incident-frontend/src/index.tsx:105-107`; `core/maintenance-frontend/src/index.tsx:100-102` |
| `UserMenuItemsSlot` (ctx `{accessRules, hasCredentialAccount}`, meta `priority`) | tips Help (-10), theme toggle (10), performance (20), density (30), About (40), Logout (100) | menu items | `core/frontend-api/src/slots.ts:96-122`; `core/tips-frontend/src/index.tsx:35-37`; `core/theme-frontend/src/index.tsx:23-39`; `core/about-frontend/src/index.tsx:24-27`; `core/auth-frontend/src/index.tsx:290-294` |

Headless components ride in visible slots today; a redesigned top bar must give them their own slot.

### 1.5 Command palette

- Backend-only index: `command.search` / `command.getCommands` (public procs) aggregate `registerSearchProvider` results; results carry a pre-resolved `route` string, `category`, `requiredAccessRules`, `manageCapability`. `core/command-common/src/index.ts:23-110`; `core/command-backend/src/registry.ts:17-299`.
- 20 backends register providers or commands (catalog, status-page, incident, maintenance, gitops, auth, integration, notification, announcement, dependency, dashboards, satellite, automation, healthcheck, script-packages, secrets, slo, ...). Commands embed routes via `resolveRoute`, e.g. `core/incident-backend/src/index.ts:272` (`/incident/config?action=create`), `core/auth-backend/src/index.ts:997-1023` (`/auth/settings?tab=users|roles|mcp`), `core/slo-backend/src/index.ts:338`.
- No page or settings index exists: a page without a backend command is not findable. No recents in the palette.

### 1.6 Global scope (environment / time) today

- **No global environment or time context exists.** Each surface owns its own.
- Dashboards: Grafana-style URL state `?from=now-6h&to=now&refresh=30&viewPanel=` (`core/dashboards-frontend/src/lib/url-state.ts:7-57`; `core/dashboards-frontend/src/hooks/useDashboardTime.ts:31-60`). Time grammar `TimeExpressionSchema`, `resolveTimeRange`, `TIME_RANGE_PRESETS` live in a DOMAIN package: `core/dashboards-common/src/schemas.ts:25`, `core/dashboards-common/src/time-range.ts:39`, `:63`.
- `DateRangeFilter` (`core/ui/src/components/DateRangeFilter.tsx:7-74`) is used with LOCAL state in `HealthCheckDrawer.tsx`, `HealthCheckHistoryDetailPage.tsx`, logstream `ExploreTab.tsx:246` / `OverviewTab.tsx`, metricstream `MetricQuickChart.tsx:59` (`useState(last6h)`), tracestream `TracesTab.tsx:211`.
- Environment: catalog owns environments (`EnvironmentSchema` has `id`, `name`, no slug and no default flag: `core/catalog-common/src/types.ts:78-92`). Contracts that accept `environmentId`: healthcheck (20 occurrences in `rpc-contract.ts`), catalog (7), anomaly (5); slo, incident, maintenance, dashboards, log/metric/trace streams: 0.
- **URL param collision to resolve:** incident and maintenance detail pages already use `?from=<systemId>` as a back-navigation origin (`core/incident-frontend/src/pages/IncidentDetailPage.tsx:199-200`; `MaintenanceDetailPage.tsx`), which clashes with the dashboards' `from` time param.

### 1.7 Freshness, assistant, notifications, preferences

- Freshness: `SignalProvider` exposes only `isConnected` (`core/signal-frontend/src/SignalProvider.tsx:31`, `:72`; `useSignalConnection` `core/signal-frontend/src/useSignal.ts:64-66`); `SignalAutoInvalidator` invalidates react-query on signals (`core/frontend/src/components/SignalAutoInvalidator.tsx`). No "last updated" or pause concept.
- Assistant: a full page only, `/ai/chat` (`core/ai-frontend/src/index.tsx:12-24`, `ChatPage.tsx` 922 lines, conversation id in local state `:259`). No panel, no page context, no "Ask about this system" action anywhere (only `ChatPage.tsx:688`). The only system-page AI contribution is the memories button in `SystemMetaSlot` (`core/ai-frontend/src/index.tsx:59-66`).
- Notification bell: popover over `getUnreadCount` / `getNotifications` (per-user inbox), "view all" to `/notification/` (`core/notification-frontend/src/components/NotificationBell.tsx:61-67`, `:238`). Stored notifications persist `action.url` in jsonb (`core/notification-backend/src/schema.ts:28`), so old URLs live in the DB indefinitely.
- Per-user server-side prefs that exist: theme (`user_theme_preference`, `core/theme-backend/src/schema.ts`), tip dismissals (`user_tip_dismissal`, `core/tips-backend/src/schema.ts`), personal home dashboard (`dashboards.setMyHomeDashboard`). Density and low-power are localStorage only (`core/theme-frontend/src/components/DensityToggleMenuItem.tsx`; `core/ui/src/components/PerformanceProvider.tsx:5`). No starred/recent/favorites storage anywhere.
- Resource name resolution with access filtering already exists: `auth.resolveResourceNames` / `auth.searchResources` (`core/auth-common/src/rpc-contract.ts:391`, `:418`) backed by `resourceResolverRegistry` entries in auth, automation, catalog, dashboards, healthcheck, incident, logstream, maintenance, metricstream, slo, status-page, tracestream backends.
- Kiosk: none. Only the public renderer has a `FullScreen` wrapper (`core/frontend/src/public-app.tsx:55`). Public path prefixes come from bootstrap (`core/backend/src/bootstrap-html.ts`, `core/frontend/src/public-path.ts:11-35`).

### 1.8 Breadcrumbs

`PageLayout` accepts an opt-in `breadcrumbs` prop (`core/ui/src/components/PageLayout.tsx:24-29`; `Breadcrumb.tsx:6-16`). Exactly one page uses it: `core/dashboards-frontend/src/components/DashboardView.tsx`. All others rely on ad-hoc `BackLink`s, some hardcoded (`core/logstream-frontend/src/pages/LogStreamDetailPage.tsx:130`, `MetricStreamDetailPage.tsx:74`, `TraceStreamDetailPage.tsx:101`). `@checkstack/ui` already depends on `@checkstack/frontend-api` (`core/ui/package.json:20`), so `PageLayout` may read an IA hook.

### 1.9 RLAC CI guard

`scripts/check-manage-capabilities.ts` imports every `core/*-frontend/src/index.tsx` / `plugins/*-frontend/src/index.tsx`, derives team-scopable types from contracts, and runs pure `auditManageCapabilities` (`core/frontend-api/src/manage-capability-audit.ts`), which audits `route` and `route.nav` gates (`manage-capability-audit.ts:147-160`). `plugins/` has no `*-frontend` packages today, so all 26 route-bearing frontends are in `core/`.

### 1.10 Complete route inventory

76 plugin routes + 2 shell routes. "Nav" = current `nav.group / label / order`. "Gate" = route `accessRule` (+ `cap` when `manageCapability` is set). Target paths are the canonical URLs proposed in section 2.3. "Kind" codes: **L** listed (level-2 sidebar / settings entry), **C** child page (breadcrumb parent is another route), **T** tab on the system page, **M** merged into another route (old path redirects), **X** exempt (standalone / auth flow).

| # | Route id | Current path | Title | Nav (group / label / order) | Gate | Target IA node | Target path | Kind | Flags |
|---|---|---|---|---|---|---|---|---|---|
| S1 | shell | `/` | (none) | shell "Dashboard" | none | Home | `/` (triage), `/?view=dashboard` | L | label "Dashboard" vs plugin "Dashboards"; App.tsx:423 |
| S2 | shell | `*` | Not found | - | - | - | `*` | X | |
| 1 | about.page | `/about/` | (none) | - | none | Settings (root, unlisted) "About Checkstack" | `/settings/about` | C | orphan (only user menu, `AboutMenuItem`); no title; about-frontend:17 |
| 2 | ai.chat | `/ai/chat` | AI assistant | Automation & AI / - / 1 | chatUse | Automations > Assistant (full view) + right panel | `/assistant` | C | becomes a panel; ai-frontend:14 |
| 3 | ai.memories | `/ai/memories` | Assistant memory | Automation & AI / - / 2 | memoryRead | Automations > Assistant memory | `/automations/assistant/memory` | L | ai-frontend:26 |
| 4 | ai.skills | `/ai/skills` | AI skills | Automation & AI / - / 3 | skillRead | Automations > Assistant skills | `/automations/assistant/skills` | L | "AI" vs "Assistant" naming; ai-frontend:40 |
| 5 | announcement.manage | `/announcement/manage` | Manage Announcements | Response / Announcements / 3 | manage | Settings > Organization > Announcements | `/settings/announcements` | L | title case; title != label; announcement-frontend:21 (see open question 4) |
| 6 | api-docs.docs | `/api-docs/` | (none) | Developer / API Documentation / 2 | view | Settings > Platform > API and developer tools | `/settings/developer` | L | no title; api-docs-frontend:14 |
| 7 | auth.login | `/auth/login` | (none) | - | none | exempt `auth-flow` | `/auth/login` (unchanged) | X | rendered INSIDE the shell today; auth-frontend:214 |
| 8 | auth.register | `/auth/register` | (none) | - | none | exempt `auth-flow` | unchanged | X | auth-frontend:218 |
| 9 | auth.error | `/auth/error` | (none) | - | none | exempt `auth-flow` | unchanged | X | auth-frontend:222 |
| 10 | auth.settings | `/auth/settings?tab=users\|roles\|strategies\|mcp\|applications` | (none) | Settings / Auth Settings / 3 (nav gate `authAccess.strategies`) | **none on route** | split: Organization > Teams and access (users, roles, applications) + Organization > Authentication (strategies, mcp) | `/settings/access/:section?`, `/settings/authentication/:section?` | M | route ungated (page gates internally); mixes people and sign-in config; auth-frontend:226 |
| 11 | auth.teams | `/auth/teams?team=` | (none) | Settings / Teams / 2 (isVisible: in a team OR teams.read) | none | Organization > Teams and access (Teams section) | `/settings/access/teams` | M | auth-frontend:242 |
| 12 | auth.forgotPassword | `/auth/forgot-password` | (none) | - | none | exempt `auth-flow` | unchanged | X | auth-frontend:255 |
| 13 | auth.resetPassword | `/auth/reset-password?token=` | (none) | - | none | exempt `auth-flow` | unchanged (emailed link, `ForgotPasswordPage.tsx:32`) | X | must never move |
| 14 | auth.changePassword | `/auth/change-password` | (none) | - | none | Personal > Profile > Password | `/settings/profile/password` | C | orphan; auth-frontend:263 |
| 15 | auth.profile | `/auth/profile` | (none) | - | none | Personal > Profile | `/settings/profile` | L | orphan (user menu header only); auth-frontend:267 |
| 16 | auth.onboarding | `/auth/onboarding` | (none) | - | none | exempt `auth-flow` | unchanged (`OnboardingCheck.tsx:23-28`) | X | |
| 17 | auth.oauthConsent | `/auth/oauth-consent` | (none) | - | none | exempt `auth-flow` | unchanged (configured `consentPage`) | X | must never move |
| 18 | automation.list | `/automation/` | Automations | Automation & AI / - / 0 | read + cap | Automations > Automations | `/automations` | L | automation-frontend:47 |
| 19 | automation.create | `/automation/new` | New automation | - | manage + cap | child of automation.list | `/automations/new` | C | duplicate title with #20 |
| 20 | automation.createBlank | `/automation/new/blank?template=` | New automation | - | manage + cap | child of automation.create | `/automations/new/blank` | C | |
| 21 | automation.edit | `/automation/:automationId` | Edit automation | - | read + cap | child of automation.list | `/automations/:automationId` | C | title says Edit for read users |
| 22 | automation.runs | `/automation/:automationId/runs` | Run history | - | read | child of automation.edit | `/automations/:automationId/runs` | C | no global runs index exists |
| 23 | automation.runDetail | `/automation/:automationId/runs/:runId` | Run details | - | read | child of automation.runs | `/automations/:automationId/runs/:runId` | C | |
| 24 | automation.playground | `/automation/playground` | Template playground | - | read | Automations > Template playground | `/automations/playground` | L | orphan today (link from list page) |
| 25 | catalog.home | `/catalog/` | Catalog | Monitoring / - / 0 (nav gate system.read) | **none on route** | Systems (landing) | `/systems` | L | name "Catalog" vs "Systems"; catalog-frontend:32 |
| 26 | catalog.config | `/catalog/config?tab=systems\|groups\|environments&action=create` | (none) | - | system.manage + cap | merged: Systems (manage inline), Systems > Groups, Systems > Environments | `/systems`, `/systems/groups`, `/systems/environments` | M | orphan /x/config; no title ("Catalog Management" in page) |
| 27 | catalog.systemDetail | `/catalog/system/:systemId` | (none) | - | **none** | child of Systems (system hub) | `/systems/:systemId/:tab?` | C | no title, no gate |
| 28 | dashboards.list | `/dashboards/` | Dashboards | Monitoring / - / 4 | dashboard.read | Explore > Dashboards | `/dashboards` | L | dashboards-frontend:20 |
| 29 | dashboards.view | `/dashboards/:dashboardId?from&to&refresh&viewPanel&edit` | Dashboard | - | dashboard.read | child of dashboards.list | `/dashboards/:dashboardId` (+ `?kiosk`) | C | only page with breadcrumbs today |
| 30 | dashboards.publicView | `/dashboards/public/:dashboardId` | Dashboard | - | none, standalone | exempt `public` | unchanged | X | public URL, must never move |
| 31 | dependency.map | `/dependency/map` | Dependency Map | Monitoring / - / 3 | map | Systems > Dependency map | `/systems/map` | L | title case; dependency-frontend:35 |
| - | dependency.systemDependencies | `/dependency/system/:systemId` | - | - | - | system tab | `/systems/:systemId/dependencies` | T | DEFINED, NEVER REGISTERED (`core/dependency-common/src/routes.ts`) |
| 32 | gitops.home | `/gitops/` (tabs providers / secrets / status in local state) | (none) | Platform / GitOps / 2 | provider.read | Settings > Organization > GitOps | `/settings/gitops/:section?` | L | tabs not in URL (`GitOpsPage.tsx:22`); no title |
| - | gitops.providers / secrets / status | `/gitops/providers`, `/secrets`, `/status` | - | - | - | GitOps sections | `/settings/gitops/providers` etc. | M | DEFINED, NEVER REGISTERED; "GitOps secrets" collides with the Secrets page name |
| 33 | gitops.kinds | `/gitops/kinds` | (none) | Developer / Kind Registry / 3 | kinds.read | Settings > Platform > Kind registry | `/settings/kind-registry` | L | gitops-frontend:25 |
| 34 | healthcheck.config | `/healthcheck/config?action=` | Health Checks | Monitoring / - / 1 (nav gate configuration.read) | configuration.**manage** + cap | Monitors > Health checks | `/health-checks` | L | nav shows on READ but route needs MANAGE: read-only users click into Access denied; orphan /x/config; healthcheck-frontend:65 |
| 35 | healthcheck.create | `/healthcheck/config/create?strategy=&systemId=` | Create Health Check | - | manage + cap | child of health-checks | `/health-checks/new` | C | |
| 36 | healthcheck.edit | `/healthcheck/config/:configId/edit` | Edit Health Check | - | manage + cap | child of health-checks | `/health-checks/:configId` | C | |
| 37 | healthcheck.history | `/healthcheck/history` | Health Check History | - | manage + cap | Monitors > Health checks > Runs | `/health-checks/runs` | C | orphan (link from config page); highlights nothing; read users cannot see run history |
| 38 | healthcheck.historyDetail | `/healthcheck/history/:systemId/:configurationId` | Health Check Detail | - | manage + cap | system tab Health checks > check | `/systems/:systemId/health-checks/:configurationId` | T | notification deep link (`health-notification-content.ts:136`) |
| 39 | healthcheck.historyRun | `/healthcheck/history/:systemId/:configurationId/:runId` | Health Check Run | - | manage + cap | child of #38 | `/systems/:systemId/health-checks/:configurationId/runs/:runId` | T | |
| 40 | incident.overview | `/incident/` | Incidents | Response / - / 0 | incident.read + cap | Incidents > Incidents | `/incidents` | L | incident-frontend:41 |
| 41 | incident.config | `/incident/config?action=create&systemId=` | Incidents | - | incident.manage + cap | merged into Incidents | `/incidents?action=create&system=` | M | duplicate title; orphan /x/config; command route `incident-backend/src/index.ts:272` |
| 42 | incident.detail | `/incident/:incidentId?from=<systemId>` | Incident Details | - | incident.read | child of incidents | `/incidents/:incidentId` | C | `from` param clash (1.6) |
| 43 | incident.systemHistory | `/incident/system/:systemId/incidents` | System Incident History | - | **none** | system tab Incidents | `/systems/:systemId/incidents` | T | wrong highlight (Incidents) |
| 44 | infrastructure.config | `/infrastructure/config?tab=<extension id>` | Infrastructure | Platform / - / 0 (isVisible: any readable tab) | none (tabs gate) | Settings > Platform > Queue and cache | `/settings/queue-and-cache/:section?` | L | orphan /x/config; tabs from `InfrastructureTabsSlot` (queue, cache) |
| 45 | integration.list | `/integration/` | (none) | Platform / Integrations / 1 | manage | Settings > Organization > Integrations | `/settings/integrations` | L | no title |
| 46 | integration.connections | `/integration/connections/:providerId` | (none) | - | manage | child of integrations | `/settings/integrations/:providerId` | C | |
| 47 | logstream.home | `/logstream/` | Log Streams | Telemetry / - / 0 | read + cap | Explore > Signals (Logs) > Streams | `/signals/logs/streams` | C | 3 separate stream lists today; hardcoded paths in 4 files |
| 48 | logstream.detail | `/logstream/:streamId?tab=` | Log Stream | - | read + cap | child of #47 | `/signals/logs/streams/:streamId` | C | hardcoded back link `LogStreamDetailPage.tsx:130` |
| 49 | maintenance.overview | `/maintenance/` | Maintenances | Response / - / 1 | maintenance.read + cap | Incidents > Maintenance | `/maintenance` | L | "Maintenances" plural |
| 50 | maintenance.config | `/maintenance/config?action=&systemId=` | Maintenances | - | manage + cap | merged into Maintenance | `/maintenance?action=create&system=` | M | duplicate title; orphan /x/config |
| 51 | maintenance.systemHistory | `/maintenance/system/:systemId/history` | System Maintenance History | - | **none** | system tab Incidents (maintenance filter) | `/systems/:systemId/incidents?kind=maintenance` | T | suffix `/history` vs incident's `/incidents` |
| 52 | maintenance.detail | `/maintenance/:maintenanceId?from=` | Maintenance Details | - | maintenance.read | child of maintenance | `/maintenance/:maintenanceId` (unchanged) | C | `from` param clash |
| 53 | metricstream.home | `/metricstream/` | Metric Streams | Telemetry / - / 1 | read + cap | Explore > Signals (Metrics) > Streams | `/signals/metrics/streams` | C | hardcoded paths in 4 files |
| 54 | metricstream.detail | `/metricstream/:streamId?tab=` | Metric Stream | - | read + cap | child of #53 | `/signals/metrics/streams/:streamId` | C | |
| 55 | notification.home | `/notification/` | (none) | - | none | Personal > Notifications > Inbox | `/notifications` | C | orphan (bell "view all"); no title |
| 56 | notification.settings | `/notification/settings` | (none) | Settings / Notification Settings / 1 (isVisible: authenticated) | none | split: Personal > Notifications (your channels) + Organization > Notification routing (Delivery Channels, Delivery Attempts, Retention; `isAdmin` blocks `NotificationSettingsPage.tsx:300`, `:336`, `:364`) | `/settings/notifications`, `/settings/notification-routing` | M | personal and org mixed on one page |
| 57 | notification.subscriptions | `/notification/subscriptions` | (none) | Settings / Your Subscriptions / 0 | none | Personal > Notifications > Subscriptions | `/settings/notifications/subscriptions` | C | two Bell icons in one group |
| 58 | notification.deliveryAttempts | `/notification/delivery-attempts` | (none) | - | none on route | Organization > Notification routing > Delivery attempts | `/settings/notification-routing/attempts` | C | orphan (link `NotificationSettingsPage.tsx:352`); ungated route |
| 59 | pluginmanager.installed | `/pluginmanager/` | Plugin Manager | Platform / - / 3 | view | Settings > Platform > Plugins | `/settings/plugins` | L | |
| 60 | pluginmanager.install | `/pluginmanager/install` | Install plugin | - | manage | child of plugins | `/settings/plugins/install` | C | |
| 61 | pluginmanager.events | `/pluginmanager/events` | Plugin events | - | view | child of plugins | `/settings/plugins/events` | C | orphan (link from list) |
| 62 | satellite.list | `/satellite/` | Satellites | Platform / - / 4 | satellite.manage | Settings > Platform > Satellites | `/settings/satellites` | L | |
| 63 | script-packages.settings | `/script-packages/` | Script packages | Developer / Script Packages / 0 | manage | Settings > Platform > Script packages | `/settings/script-packages` | L | title/label case mismatch |
| 64 | script-packages.sandbox | `/script-packages/sandbox` | Script sandbox | Developer / Script Sandbox / 1 | sandbox.manage | Script packages > Sandbox | `/settings/script-packages/sandbox` | C | |
| 65 | secrets.home | `/secrets/` | Secrets | Settings / - / 4 | secret.manage | Settings > Organization > Secrets | `/settings/secrets` | L | |
| 66 | slo.overview | `/slo/` | SLO Dashboard | Monitoring / SLOs / 2 | **none** | Monitors > SLOs | `/slos` | L | title "SLO Dashboard" vs label "SLOs" vs Dashboards plugin |
| 67 | slo.config | `/slo/config?action=create` | SLO Management | - | slo.manage + cap | merged into SLOs | `/slos?action=create` | M | orphan /x/config; command `slo-backend/src/index.ts:338` |
| - | slo.configDetail | `/slo/config/:sloId` | - | - | - | - | `/slos/:sloId` | M | DEFINED, NEVER REGISTERED |
| 68 | slo.detail | `/slo/:sloId` | SLO Detail | - | slo.read | child of SLOs | `/slos/:sloId` | C | "Detail" vs "Details" |
| 69 | statuspage.list | `/statuspage/` (path `""`) | Status pages | Response / Status pages / 2 | page.read | Incidents > Status pages | `/status-pages` | L | empty relative path; status-page-frontend:32 |
| 70 | statuspage.builder | `/statuspage/:id` | Status page builder | - | page.manage + cap | child of status pages | `/status-pages/:id` | C | |
| 71 | statuspage.page | `/statuspage/view/:slug` | Status | - | standalone | exempt `public` | unchanged | X | public, custom domains; must never move |
| 72 | statuspage.incident | `/statuspage/view/:slug/incident/:id` | Incident | - | standalone | exempt `public` | unchanged | X | |
| 73 | statuspage.maintenance | `/statuspage/view/:slug/maintenance/:id` | Maintenance | - | standalone | exempt `public` | unchanged | X | |
| 74 | telemetry.sources | `/telemetry/sources` | Sources | Telemetry / - / 3 | read + cap | Settings > Organization > Telemetry sources | `/settings/telemetry-sources` | L | "Sources" too generic |
| 75 | tracestream.home | `/tracestream/` | Trace Streams | Telemetry / - / 2 | read + cap | Explore > Signals (Traces) > Streams | `/signals/traces/streams` | C | hardcoded paths in 4 files |
| 76 | tracestream.detail | `/tracestream/:streamId?tab=&trace=&service=` | Trace Stream | - | read + cap | child of #75 | `/signals/traces/streams/:streamId` | C | |

**New routes** required by the target IA (owners in brackets): `/settings` landing with search [shell, core/frontend], `/monitors` and `/explore` landings [shell, see open question 2], `/anomalies` list + `/anomalies/rules` [anomaly-frontend, has no routes today], `/signals/:type?` explorer [telemetry-frontend], `/settings/appearance` [theme-frontend], `/settings/api-tokens` [auth-frontend; no personal tokens exist today, see open question 5], `/assistant/:conversationId?` [ai-frontend].

**Frontends with no routes** (slot-only): anomaly, cache, queue, command, theme, tips, dashboard (singular), signal-frontend (not a plugin). Cache and queue render as tabs of `/infrastructure/config`.

### 1.11 Summary of inventory findings

- **Orphans** (registered, no nav, reached only via an in-page link or menu): about.page, auth.profile, auth.changePassword, notification.home, notification.deliveryAttempts, healthcheck.history, automation.playground, pluginmanager.events, catalog.config, incident.config, maintenance.config, slo.config, incident.systemHistory, maintenance.systemHistory.
- **Dead definitions** (in `*-common` routes, never registered): dependency.systemDependencies, gitops.providers / secrets / status, slo.configDetail, queue.config (`core/queue-common/src/routes.ts`; queue-frontend has no routes, `core/queue-frontend/src/index.tsx:12`).
- **Orphan `/x/config` routes** (rule: none allowed): catalog, healthcheck, incident, maintenance, slo, infrastructure.
- **Duplicated surfaces**: overview + config pairs for incidents, maintenance, SLOs, catalog; three stream lists (log / metric / trace); two "secrets" pages (GitOps secrets tab vs Secrets).
- **Duplicate titles**: "Incidents" x2, "Maintenances" x2, "New automation" x2. **Duplicate icons**: GitBranch (dependency map, GitOps), Bell x2 (notification settings, subscriptions), Server x2 (catalog, infrastructure).
- **Naming**: Title Case labels and titles (Health Checks, Log Streams, Dependency Map, Plugin Manager, API Documentation, Kind Registry, Script Packages, Auth Settings, Notification Settings, Your Subscriptions, Manage Announcements, Health Check History, Incident Details, SLO Detail, System Incident History); one object with several names (Catalog / Systems; SLO Dashboard / SLOs; AI assistant / Assistant memory / AI skills; Sources / Telemetry sources; Maintenances / Maintenance; Dashboard / Dashboards); URL nouns that are package ids (`statuspage`, `pluginmanager`, `healthcheck`) and inconsistent system sub-paths (`/system/:id/incidents` vs `/system/:id/history`); route-id names mix `home` / `overview` / `list` / `settings` for the same role.
- **Missing titles** (document title + future breadcrumb label): about, api-docs, all auth routes, catalog.config, catalog.systemDetail, gitops.home, gitops.kinds, integration.*, notification.*.
- **Gating smells**: routes with no `accessRule` that read gated data (catalog.home, catalog.systemDetail, slo.overview, auth.settings, notification.deliveryAttempts, incident/maintenance systemHistory); healthcheck list nav on READ vs route on MANAGE; run history on MANAGE.
- **Hardcoded paths** that bypass `resolveRoute` (break on remount): logstream (`DangerZoneSection.tsx:40`, `CreateStreamDialog.tsx:58`, `LogStreamListPage.tsx:195`, `LogStreamDetailPage.tsx:130`), metricstream (`CreateStreamDialog.tsx:58`, `DangerZoneSection.tsx:40`, `MetricStreamListPage.tsx:219`, `MetricStreamDetailPage.tsx:74`), tracestream (`DangerZoneSection.tsx:41`, `CreateStreamDialog.tsx:58`, `TraceStreamDetailPage.tsx:101`, `TraceStreamListPage.tsx:190`), auth (`RegisterPage.tsx:227`, `OnboardingCheck.tsx:23-28`, `ForgotPasswordPage.tsx:32`, `return-to.logic.ts:28` - all `/auth/*`, which stays put).
- **URL consumers outside the frontend**: backend command routes (20 backends), notification action URLs built with `resolveRoute` and persisted (`anomaly-backend/src/notification.ts:66`, `healthcheck-backend/src/health-notification-content.ts:90`, `:136`, `incident-backend/src/notifications.ts`, `maintenance-backend/src/notifications.ts`, `dependency-backend/src/notifications.ts`, `satellite-backend/src/connection-notifications.ts`, `script-packages-backend/src/audit-runner.ts`), AI view links (`dashboards-backend/src/ai/view-links.ts:33-41`), the docs (22 pages name sidebar locations), 42 e2e specs with ~250 `goto()` calls (top: `/catalog/config` x26, `/incident/config` x10, `/maintenance/config` x8, `/auth/teams` x8), and `core/e2e/tests/navigation.spec.ts:42-132` asserting group names and labels.

---

## 2. Target state

### 2.1 Principles

1. **IA placement is data on the route definition, in `*-common`**, so the frontend (sidebar, breadcrumbs, palette), the backend (command palette page index, AI page links) and the CI guard read ONE definition (ai-parity "one definition for UI and AI").
2. **URLs name objects, not packages or IA groups.** Canonical URLs use the glossary noun (`/systems`, `/health-checks`, `/incidents`, `/settings/secrets`). The IA parent is metadata, so regrouping the sidebar later never moves a URL again (avoids Grafana's reshuffle cost). Settings is the one prefixed area because it is one searchable surface; its Personal / Organization / Platform section is NOT in the URL for the same stability reason.
3. **Public and auth-flow URLs never move**: `/statuspage/view/*`, `/dashboards/public/*`, `/auth/login|register|error|forgot-password|reset-password|onboarding|oauth-consent`.
4. **Every old URL redirects, permanently.** Stored notification `action.url`s and emailed links make old URLs immortal.
5. **No plugin can add a level-1 node.** Level-1 nodes are platform constants; plugins attach to them.

### 2.2 IA tree (typed, in `@checkstack/common`)

```ts
// core/common/src/ia.ts  (pure data, no React; *-common packages may import it)
export const IaNodes = {
  home: "home",
  systems: "systems",
  monitors: "monitors",
  incidents: "incidents",
  explore: "explore",
  automations: "automations",
  settings: "settings",
  settingsPersonal: "settings.personal",
  settingsOrganization: "settings.organization",
  settingsPlatform: "settings.platform",
} as const;
export type IaNodeId = (typeof IaNodes)[keyof typeof IaNodes];

/** Level-1 order (sidebar) and the landing route each node opens. */
export const IA_LEVEL1: readonly { id: IaNodeId; label: string; landing: string }[] = [
  { id: "home", label: "Home", landing: "/" },
  { id: "systems", label: "Systems", landing: "/systems" },
  { id: "monitors", label: "Monitors", landing: "/monitors" },
  { id: "incidents", label: "Incidents", landing: "/incidents" },
  { id: "explore", label: "Explore", landing: "/explore" },
  { id: "automations", label: "Automations", landing: "/automations" },
];
export const IA_SETTINGS_SECTIONS = [
  { id: "settings.personal", label: "Personal", audience: "you" },
  { id: "settings.organization", label: "Organization", audience: "managers" },
  { id: "settings.platform", label: "Platform", audience: "admins" },
] as const;

/** Where a route sits. Exactly one of parent / parentRoute / exempt. */
export type IaPlacement =
  | {
      parent: IaNodeId;           // a level-1 node or a settings section
      label: string;              // glossary name, sentence case; breadcrumb + nav + palette
      order?: number;             // among siblings (default 0)
      listed?: boolean;           // default true: shown as a child entry (sidebar or settings nav)
      keywords?: readonly string[];          // palette + settings search synonyms
      sections?: readonly IaSection[];       // searchable sub-features (tabs) of this page
    }
  | {
      parentRoute: string;        // qualified route id, e.g. "catalog.systemDetail"
      label: string;              // static fallback; pages may override at runtime
      sections?: readonly IaSection[];
      keywords?: readonly string[];
    }
  | { exempt: "public" | "auth-flow"; reason: string };

export interface IaSection {
  id: string;                     // URL segment or ?tab value, stable
  label: string;
  keywords?: readonly string[];
}
```

`createRoutes` accepts either the current string form (kept for third-party compatibility, but then the CI guard fails until `ia` is provided) or an object, plus a `mount` option:

```ts
// core/common/src/routes.ts (changed)
export interface RouteSpec { path: string; ia?: IaPlacement; legacy?: readonly string[] }
export interface RouteDefinition<TParams extends string = string> {
  id: string; pluginId: string; path: string; params: TParams[];
  /** NEW: absolute canonical path (mount-aware). resolveRoute uses this. */
  fullPath: string;
  /** NEW */ ia?: IaPlacement;
  /** NEW: absolute OLD paths (same param names) that redirect here. */
  legacy?: readonly string[];
}
export function createRoutes<T extends Record<string, string | RouteSpec>>(
  pluginId: string,
  routes: T,
  options?: { mount?: string },   // default `/${pluginId}`; e.g. "/health-checks"
): PluginRoutes<...>;
```

`resolveRoute` returns `fullPath` with params substituted, so every backend command, notification URL and AI link moves automatically when a common package is remounted. Example:

```ts
// core/healthcheck-common/src/routes.ts (target)
export const healthcheckRoutes = createRoutes("healthcheck", {
  list:   { path: "/", ia: { parent: IaNodes.monitors, label: "Health checks", order: 0,
            sections: [{ id: "runs", label: "Runs" }] }, legacy: ["/healthcheck/config"] },
  create: { path: "/new", ia: { parentRoute: "healthcheck.list", label: "New health check" },
            legacy: ["/healthcheck/config/create"] },
  edit:   { path: "/:configId", ia: { parentRoute: "healthcheck.list", label: "Health check" },
            legacy: ["/healthcheck/config/:configId/edit"] },
  runs:   { path: "/runs", ia: { parentRoute: "healthcheck.list", label: "Runs" },
            legacy: ["/healthcheck/history"] },
}, { mount: "/health-checks" });

// routes a plugin mounts under ANOTHER object's URL use a second createRoutes call
export const healthcheckSystemRoutes = createRoutes("healthcheck", {
  check: { path: "/:systemId/health-checks/:configurationId",
           ia: { parentRoute: "catalog.systemDetail", label: "Health check" },
           legacy: ["/healthcheck/history/:systemId/:configurationId"] },
  run:   { path: "/:systemId/health-checks/:configurationId/runs/:runId",
           ia: { parentRoute: "healthcheck.check", label: "Run" },
           legacy: ["/healthcheck/history/:systemId/:configurationId/:runId"] },
}, { mount: "/systems" });
```

Route ids keep the `<pluginId>.<name>` format so `usePluginRoute("maintenance.detail")` and `routeMap` keep working.

### 2.3 Frontend registration contract (`@checkstack/frontend-api`)

```ts
// core/frontend-api/src/plugin.ts (changed)
export interface NavPresentation {             // replaces NavEntry
  icon?: React.ComponentType<{ className?: string }>;   // level-2 entries: optional (Saga: icons on level 1 only)
  accessRule?: AccessRule;                     // unchanged semantics
  manageCapability?: ManageCapability;         // unchanged semantics
  isVisible?: (ctx: { accessRules: string[]; isAuthenticated: boolean; isInAnyTeam: boolean }) => boolean;
  /** Live count on the entry (e.g. open incidents). Lazy, rendered by the sidebar. */
  badge?: { load: () => Promise<{ default: React.ComponentType }> };
}
interface PluginRouteBase {
  route: RouteDefinition;                      // carries ia + legacy
  /** @deprecated document title now comes from route.ia.label; kept one minor */
  title?: string;
  accessRule?: AccessRule;
  manageCapability?: ManageCapability;
  nav?: NavPresentation;                       // `group`, `label`, `order` REMOVED (now ia)
  /** NEW: replaces `standalone`. "app" (default) | "minimal" (mark only: auth flows) | "none" (public). */
  chrome?: "app" | "minimal" | "none";
  /** @deprecated alias of chrome: "none" */
  standalone?: boolean;
  /** NEW: which global scope controls the top bar shows for this page. Default { environment: true, time: false }. */
  scope?: { environment?: boolean; time?: boolean };
  /** NEW: page supports ?kiosk wall mode. */
  kiosk?: boolean;
  /** NEW: record visits in Recent under this resource (detail pages). */
  recent?: { resourceType: ResourceType; idParam: string };
}
export interface FrontendPlugin {
  // ...unchanged fields
  /** NEW: query-aware redirects for old URLs that a plain `legacy` path cannot express. */
  redirects?: LegacyRedirect[];
}
export interface LegacyRedirect {
  from: string;   // absolute old path pattern
  to: (ctx: { params: Record<string, string>; search: URLSearchParams }) => string;
}
```

Registry changes (`core/frontend-api/src/plugin-registry.ts`): `getAllRoutes()` returns `id`, `fullPath`, `ia`, effective `nav`, `chrome`, `scope`, `kiosk`, `recent`; new `getIaTree()` (memoized per version) and `getRedirects()` (from every `route.legacy` + `plugin.redirects`). Registration throws on: duplicate `fullPath` across plugins, `parentRoute` pointing at an unknown id (warn while plugins stream in; hard-fail in CI).

New pure modules in frontend-api (all unit-tested, no React):

| Module | Exports |
|---|---|
| `ia-tree.ts` | `buildIaTree({ routes }) => IaTree`; `iaTrail({ tree, routeId }) => IaTrailItem[]`; `iaRootOf({ tree, routeId }) => IaNodeId \| undefined` |
| `route-match.ts` | `matchRouteId({ pathname, routes }) => { routeId, params } \| undefined` (wraps react-router `matchRoutes` semantics: static beats param, deeper beats shallower) |
| `ia-audit.ts` | `auditIaPlacement({ plugins, sentenceCaseAllowlist }) => IaGap[]` (CI) |
| `global-scope.ts` | types, URL codec `readScope/writeScope`, `GlobalScopeContext`, `useGlobalScope()`, `useGlobalScopeOptional()` |
| `page-context.ts` | `usePageContext()`, `useDeclarePageSubjects(subjects)`, `useBreadcrumbLabel({ routeId, label })`, `useCrossAreaLink()` |
| `kiosk.ts` | `useKioskMode() => { active: boolean; exit(): void }` |

Hooks in frontend-api read contexts that the shell (core/frontend, inside `BrowserRouter`) provides, so frontend-api does NOT need a react-router dependency.

### 2.4 Sidebar

- Top band: **Starred**, then **Recent** (collapsible, 5 items each, "Show all" opens a popover). Filled by `navigation-frontend` through a new `SidebarTopBandSlot` so the shell stays generic.
- Six level-1 entries from `IA_LEVEL1` with platform icons (mockup paths in `R3Home.dc.html` script: home, sys, mon, inc, exp, auto), each with an optional live badge (Home: open problems; Incidents: open incidents) contributed via `IaBadgeSlot` with metadata `{ node: IaNodeId }`.
- Level-2 children of the ACTIVE level-1 node only, indented below it (accordion; one open at a time; manual toggle persisted in `checkstack.sidebar.expanded.v3`). Children are `ia.listed !== false` routes whose `parent` is that node, gated exactly as today (`accessRule` OR `manageCapability` AND `isVisible`). A level-1 node with no visible child and no landing access is hidden.
- Bottom: **Settings** (gear). Settings children are NOT listed in the sidebar; they appear in the Settings page's own section nav (mockup `R3Settings.dc.html`, "Search settings" + Personal / Organization / Platform with audience labels "you / managers / admins"). The external "Docs" link moves to the account menu Help group.
- Active state from the IA, not the URL: `matchRouteId` -> `iaTrail` -> highlight the level-1 root and the level-2 ancestor. Fixes every case in 1.3 by construction (e.g. `/systems/:id/health-checks/:cid` highlights Systems; `/health-checks/runs` highlights Monitors > Health checks).
- Docked width 224px, rows 34px (brief); group headings sentence case, no uppercase.
- **Rail mode** ("collapsed"): 88px, 76x52 items with 18px icon above an 11px label (`R3Signals.dc.html` collapsed nav), badge becomes a 7px down-diamond with `aria-label="<n> need attention"`. Never icon-only. Starred/Recent fold into a "Starred" rail item opening a flyout. Hover or focus + Enter on a level-1 item opens a flyout with its children (keyboard: arrow keys, Esc). Toggle button at the sidebar bottom and shortcut `[`. Mode persisted per device in localStorage `checkstack.sidebar.mode.v1` (`"docked" | "rail"`); default `rail` below 1280px viewport width.
- **Mobile (< md)**: the drawer reuses the docked list (Starred/Recent, six roots with children expanded for the active one, Settings at the bottom) plus the existing in-drawer search entry. Drawer title "Navigation" stays for a11y.

### 2.5 Top bar (identical on every `chrome: "app"` page)

Left to right: ⌘K search (flex 1, max 400px) - spacer - freshness marker - Environment picker - Time range (only when the route declares `scope.time`; hidden on Home and Settings) - Assistant toggle - notifications bell - account menu. No backdrop blur, no shadow, solid `surface`, 1px bottom border.

Slots replacing `NavbarLeftSlot` / `NavbarCenterSlot` / `NavbarRightSlot`:

| New slot (frontend-api) | Metadata | Filled by |
|---|---|---|
| `ShellHeadlessSlot` (`core.shell.headless`) | - | auth onboarding guard, theme + tips synchronizers, incident + maintenance mention registrars |
| `TopBarSearchSlot` (`core.shell.topbar.search`) | - | command-frontend `NavbarSearch` |
| `TopBarScopeSlot` (`core.shell.topbar.scope`) | `{ kind: "environment" }` | catalog-frontend `EnvironmentScopePicker` (catalog owns environments; the shell cannot import catalog-common) |
| `TopBarActionsSlot` (`core.shell.topbar.actions`) | `{ position: "assistant" \| "notifications" \| "account"; priority?: number }` | ai-frontend assistant toggle, notification bell, auth account menu / "Sign in" |
| `ShellRightPanelSlot` (`core.shell.right-panel`) | `{ id: string; label: string; shortcut?: string }` | ai-frontend assistant panel |
| `SidebarTopBandSlot` (`core.shell.sidebar.top`) | `{ priority?: number }` | navigation-frontend Starred / Recent |
| `IaBadgeSlot` (`core.shell.ia-badge`) | `{ node: IaNodeId }` | home triage (problem count), incident-frontend (open incidents) |

The time-range control and freshness marker are shell-owned (platform concepts). The old three slots stay exported for one minor as deprecated aliases rendered into `ShellHeadlessSlot` (so a third-party headless filler keeps working and a visible one at least mounts); BREAKING note in the changeset.

### 2.6 Global scope: `useGlobalScope()`

```ts
// core/common/src/time-range.ts  (MOVED from dashboards-common; dashboards-common re-exports for one minor)
export const TimeExpressionSchema; export const TimeRangeSchema; export type TimeRange;
export function resolveTimeRange(...); export const TIME_RANGE_PRESETS; export function isRelativeTimeRange(...);

// core/frontend-api/src/global-scope.ts
export interface GlobalScope {
  environmentId: string | undefined;          // undefined = all environments
  timeRange: TimeRange;                       // default { from: "now-24h", to: "now" }
  resolved: { start: Date; end: Date };       // re-resolved on refresh ticks, second-quantized
  refreshSeconds: number;                     // 0 = off
  paused: { at: Date } | undefined;           // user pressed pause, or an absolute range
  setEnvironment(params: { environmentId: string | undefined }): void;
  setTimeRange(params: { range: TimeRange }): void;
  setRefresh(params: { seconds: number }): void;
  pause(): void; resume(): void; refresh(): void;
}
export function useGlobalScope(): GlobalScope;           // throws outside the shell
export function useGlobalScopeOptional(): GlobalScope | undefined; // public / standalone renderers
```

- URL params: `env`, `from`, `to`, `refresh` (same names as dashboards, so existing dashboard links stay valid). `kiosk` and `assistant` are separate shell params.
- Provider: `GlobalScopeProvider` in core/frontend inside `BrowserRouter`; it reads/writes `useSearchParams` with `replace`. **Sticky scope**: on navigation to a route whose `scope` consumes a control and whose URL lacks the param, the provider re-applies the current value with `navigate(..., { replace: true })`, so links never need to carry scope and the address bar is always shareable.
- Defaults: environment = user preference `defaultEnvironmentId` (navigation prefs, 2.8) else "All environments"; time = `now-24h..now`, `refresh` 30s for relative ranges.
- Pause: `paused` stops `refetchInterval`s of consumers and makes `SignalAutoInvalidator` buffer invalidations (flushed on resume). Absolute ranges are implicitly paused.
- Collision fix: incident/maintenance detail `?from=<systemId>` becomes the history-state origin (2.10); a `from` value that parses as a UUID on those two routes is still honoured for one minor.

**Pages that must consume it:**

| Page (owner) | Environment | Time | Today |
|---|---|---|---|
| Home triage (home plan) | yes (filter problems) | no (hidden) | n/a |
| Systems list `/systems` (catalog) | yes (status column per env) | no | URL facets via `useCatalogBrowseState` |
| System page + all tabs (catalog + tab owners) | yes (meta line, banner) | yes (heartbeat strips, charts) | none |
| Health checks list and runs (healthcheck) | yes (contract supports `environmentId`) | yes (runs) | local `DateRangeFilter`, env per drawer |
| System health check / run pages (healthcheck) | yes | yes | local state in `HealthCheckHistoryDetailPage.tsx`, `HealthCheckDrawer.tsx` |
| SLOs list and detail (slo) | marker "not environment-specific" | yes (chart window only; SLO windows stay fixed) | `SloDetailPage.tsx` local |
| Anomalies (anomaly, new) | yes (contract supports `environmentId`) | yes | none |
| Incidents, Maintenance lists (incident, maintenance) | marker | yes (created/started within range, default "open regardless of time") | none |
| Dashboards view (dashboards) | yes, exposed as a `$env` variable to panels | yes: `useDashboardTime` becomes a thin adapter over `useGlobalScope` (dashboard defaults apply when the URL has none) | own URL state |
| Signals explorer + stream detail (telemetry, log/metric/trace streams) | marker until streams carry env labels | yes | local `DateRangeFilter` in `ExploreTab.tsx:246`, `TracesTab.tsx:211`, `MetricQuickChart.tsx:59`, `OverviewTab.tsx` |
| Automation runs (automation) | no | yes | none |
| Dependency map (dependency) | yes (status colouring) | no | none |
| Settings pages | picker shown (mockup) but inert | hidden | - |

A page whose data ignores the environment shows the picker with a muted "Not environment-specific" hint (brief: top bar identical everywhere).

### 2.7 Freshness marker

Shell component `FreshnessMarker` (core/frontend) with pure `freshness.logic.ts`:

- Inputs: `isConnected` (SignalProvider), a new `lastSignalAt` from `useSignalActivity()` (signal-frontend), the newest `dataUpdatedAt` among active queries (react-query `QueryCache` subscription, throttled to 1 Hz), and `GlobalScope.paused`.
- States: "Live · updated 8s ago" (connected, relative range, not paused); "Paused at 14:22" (paused or absolute range; click resumes); "Reconnecting · updated 2m ago" (socket down; degraded colour + half-square glyph); hidden on Settings (mockup).
- `isLowPower`: update the relative label every 10s instead of 1s; no animation in any mode.

### 2.8 Starred and Recent

- New platform plugin trio `core/navigation-common`, `core/navigation-backend`, `core/navigation-frontend` (platform layer: depends on `backend-api`, `common`, `frontend-api`, `ui`, `auth-common` for `resolveResourceNames`; no domain imports).
- Table `user_nav_item` (navigation-backend): `user_id text`, `kind text ('star'|'recent')`, `key text` (stable hash of the target), `target jsonb`, `position int`, `visited_at timestamptz`, `created_at`; PK `(user_id, kind, key)`; index `(user_id, kind, visited_at desc)`. Table `user_nav_preference`: `user_id pk`, `default_environment_id text null`, `updated_at`.
- `target` (zod, `navigation-common`): `{ kind: "resource"; resourceType: string; resourceId: string } | { kind: "page"; routeId: string; params?: Record<string,string>; search?: string }`.
- What can be starred: any resource type registered in `resourceResolverRegistry` (systems, groups, health checks, SLOs, incidents, maintenance, status pages, dashboards, automations, log/metric/trace streams) and any page (route id), including Settings pages and saved Signals views. Star toggle lives in the page header (`PageLayout` action slot) and the palette (`⌘K` row action).
- Recent: recorded by the shell for routes declaring `recent` (detail pages) and for listed level-2 pages; client debounce 30s per key; server caps 20 per user (delete oldest in the same transaction).
- Rendering: names and access via ONE batched `auth.resolveResourceNames` call (fails closed: an item the user lost access to is hidden, not shown as a dead link); status glyph via `NavItemDecoratorSlot` keyed by `resourceType` (healthcheck-frontend contributes system status, matching the mockup's glyph before "checkout-api").
- State and scale: current state lives in Postgres; every pod reads the same rows; no duplication.

### 2.9 Breadcrumbs and "Back to"

- `PageLayout` renders `useIaBreadcrumbs()` by default (crumbs: level-1 root -> settings section -> ancestor routes -> current). The `breadcrumbs` prop becomes an override; `DashboardView.tsx` migrates to `useBreadcrumbLabel`.
- Dynamic labels: `useBreadcrumbLabel({ routeId: "catalog.systemDetail", label: system.name })` registers a label for an ancestor or the current crumb; synthetic crumbs (e.g. "Group: Payments") via `useBreadcrumbInsert({ after: "systems", items: [{ label, to }] })`. Fallback is the static `ia.label`.
- Ancestor crumb links fill params from the current match by name (e.g. `systemId`).
- "Back to <origin>": `useCrossAreaLink()` returns `{ to, state: { origin: { label, href } } }`; the shell shows a "Back to <label>" link next to the breadcrumb when `history.state.origin` exists and its IA root differs from the current one. Replaces the `?from=` param and ad-hoc `BackLink`s for cross-area jumps.

### 2.10 Command palette

- Client-side page index: command-frontend builds entries from `pluginRegistry.getIaTree()` (label, trail as subtitle, keywords, `sections` as sub-feature rows), filtered by the SAME visibility function as the sidebar (extract `isNavEntryVisible` from `Sidebar.logic.ts` into frontend-api). Merged into results under category "Pages" and "Settings".
- Recent first on empty query (from navigation-frontend).
- Backend: `registerSearchProvider` gains `pages` built from `*-common` route specs (`pagesFromRoutes({ routes, access })` helper in command-backend) so the backend `command.search` and the AI see the same page index. Fix `GlobalShortcuts` in command-frontend to use SPA navigation.

### 2.11 Assistant panel (mount contract)

- ai-frontend contributes `TopBarActionsSlot` `{ position: "assistant" }` (toggle, shortcut `⌘J`) and `ShellRightPanelSlot` `{ id: "assistant", label: "Assistant" }`. The shell renders the panel as a resizable right column (min 360px, persisted width) at `lg`+ and as a full-height `Sheet` below.
- Open state in the URL: `?assistant=1` (optionally `&conversation=<id>`), so "Ask about this system" can deep link and reload keeps it open.
- Page awareness: the panel sends `usePageContext()` = `{ routeId, path, trail: string[], params, scope: { environmentId, timeRange }, subjects: Array<{ resourceType, id, label? }> }`; pages declare subjects with `useDeclarePageSubjects`. Contract change in ai-common: optional `pageContext` on the chat send procedure (zod), injected server-side as untrusted context (owned by the AI plan; listed here as the dependency).
- `/ai/chat` redirects to `/assistant` (full view, history list) with `ia: { parentRoute: "automation.list", label: "Assistant" }`, `listed: false`; the panel has "Open full view".

### 2.12 Notifications bell and account menu

- Bell: unchanged data scope (the user's personal inbox: `getUnreadCount` / `getNotifications`); moves to `TopBarActionsSlot { position: "notifications" }`; "View all" goes to `/notifications`; the bell popover gets a "Notification preferences" link to `/settings/notifications`. No system alerts are added to the bell (Home owns problems).
- Account menu (`UserMenuItemsSlot`, priorities fixed):
  - header: name, email -> `/settings/profile` (exists, `LoginPage.tsx:510`)
  - 10 "Profile and password" (auth) -> `/settings/profile`
  - 20 "Notification preferences" (notification) -> `/settings/notifications`
  - 30 "Appearance" (theme) -> `/settings/appearance` (theme, density, low power move to this page; the three toggle menu items are removed)
  - 40 Help group (tips): "Take the tour", "Reset tips", "Keyboard shortcuts", "User guide" (external, moved from the sidebar)
  - 50 "About Checkstack" (about) -> `/settings/about`
  - 100 "Sign out" (auth; "Logout" renamed)
- Anonymous viewers: "Sign in" button plus an "Appearance" popover (the two anonymous navbar toggles move here; localStorage only).

### 2.13 Kiosk (wall) mode

- `?kiosk` (any value) on routes with `kiosk: true` (Home `/` and `/dashboards/:dashboardId`); ignored elsewhere.
- Shell variant `KioskLayout`: no sidebar, top bar, banners, palette shortcuts or assistant; forced dark theme via a new `ThemeProvider` `forcedTheme` prop (does not write the user's stored theme); a corner clock + freshness marker ("updated 3s ago · Esc to exit", `R3Wall.dc.html:21`); Esc or the exit control removes the param. Cursor hides after 3s idle. Content is page-owned (64px KPIs, tiles - wall plan).
- Exposed as `useKioskMode()` so pages switch to their wall rendering.
- `chrome: "none"` (public) and kiosk are distinct: kiosk still requires a session; unattended walls without a session use published dashboards.

### 2.14 Redirect map (every old route)

Implemented as `route.legacy` (plain path, same param names) unless marked **fn** (`FrontendPlugin.redirects` function). Query strings are preserved unless stated. All redirects use `replace` and are permanent.

| Old | New | Mechanism |
|---|---|---|
| `/` (home dashboard) | `/` (triage); dashboard view at `/?view=dashboard` | none (same path) |
| `/about/` | `/settings/about` | legacy |
| `/ai/chat` | `/assistant` | legacy |
| `/ai/memories` | `/automations/assistant/memory` | legacy |
| `/ai/skills` | `/automations/assistant/skills` | legacy |
| `/announcement/manage` | `/settings/announcements` | legacy |
| `/api-docs/` | `/settings/developer` | legacy |
| `/auth/settings` (`?tab=users`, default) | `/settings/access/users` | fn |
| `/auth/settings?tab=roles` | `/settings/access/roles` | fn |
| `/auth/settings?tab=applications` | `/settings/access/applications` | fn |
| `/auth/settings?tab=strategies` | `/settings/authentication/sign-in` | fn |
| `/auth/settings?tab=mcp` | `/settings/authentication/mcp` | fn |
| `/auth/teams?team=<id>` | `/settings/access/teams?team=<id>` | legacy |
| `/auth/profile` | `/settings/profile` | legacy |
| `/auth/change-password` | `/settings/profile/password` | legacy |
| `/auth/login`, `/register`, `/error`, `/forgot-password`, `/reset-password`, `/onboarding`, `/oauth-consent` | unchanged | - |
| `/automation/` | `/automations` | legacy |
| `/automation/new`, `/automation/new/blank` | `/automations/new`, `/automations/new/blank` | legacy |
| `/automation/playground` | `/automations/playground` | legacy |
| `/automation/:automationId` | `/automations/:automationId` | legacy |
| `/automation/:automationId/runs[/:runId]` | `/automations/:automationId/runs[/:runId]` | legacy |
| `/catalog/` | `/systems` | legacy |
| `/catalog/config` (`?tab=systems` or none) | `/systems` (`?action=create` kept) | fn |
| `/catalog/config?tab=groups` | `/systems/groups` | fn |
| `/catalog/config?tab=environments` | `/systems/environments` | fn |
| `/catalog/system/:systemId` | `/systems/:systemId` | legacy |
| `/dashboards/`, `/dashboards/:id`, `/dashboards/public/:id` | unchanged | - |
| `/dependency/map` | `/systems/map` | legacy |
| `/dependency/system/:systemId` (never registered) | `/systems/:systemId/dependencies` | legacy (defensive) |
| `/gitops/` | `/settings/gitops` | legacy |
| `/gitops/providers`, `/gitops/secrets`, `/gitops/status` (never registered) | `/settings/gitops/providers` etc. | legacy (defensive) |
| `/gitops/kinds` | `/settings/kind-registry` | legacy |
| `/healthcheck/config` (`?action=` kept) | `/health-checks` | legacy |
| `/healthcheck/config/create` (`?strategy=&systemId=` kept) | `/health-checks/new` | legacy |
| `/healthcheck/config/:configId/edit` | `/health-checks/:configId` | legacy |
| `/healthcheck/history` | `/health-checks/runs` | legacy |
| `/healthcheck/history/:systemId/:configurationId` | `/systems/:systemId/health-checks/:configurationId` | legacy |
| `/healthcheck/history/:systemId/:configurationId/:runId` | `/systems/:systemId/health-checks/:configurationId/runs/:runId` | legacy |
| `/incident/` | `/incidents` | legacy |
| `/incident/config` (`?action=create&systemId=X`) | `/incidents?action=create&system=X` | fn |
| `/incident/:incidentId?from=<systemId>` | `/incidents/:incidentId` (origin in history state) | fn |
| `/incident/system/:systemId/incidents` | `/systems/:systemId/incidents` | legacy |
| `/infrastructure/config?tab=<ext id>` | `/settings/queue-and-cache/<ext id>` | fn |
| `/integration/` | `/settings/integrations` | legacy |
| `/integration/connections/:providerId` | `/settings/integrations/:providerId` | legacy |
| `/logstream/` | `/signals/logs/streams` | legacy |
| `/logstream/:streamId` (`?tab=` kept) | `/signals/logs/streams/:streamId` | legacy |
| `/maintenance/` | `/maintenance` | none (trailing slash only) |
| `/maintenance/config` (`?action=&systemId=X`) | `/maintenance?action=create&system=X` | fn |
| `/maintenance/system/:systemId/history` | `/systems/:systemId/incidents?kind=maintenance` | fn |
| `/maintenance/:maintenanceId` | unchanged | - |
| `/metricstream/`, `/metricstream/:streamId` | `/signals/metrics/streams`, `/signals/metrics/streams/:streamId` | legacy |
| `/notification/` | `/notifications` | legacy |
| `/notification/settings` | `/settings/notifications` (org sections now at `/settings/notification-routing`) | legacy |
| `/notification/subscriptions` | `/settings/notifications/subscriptions` | legacy |
| `/notification/delivery-attempts` | `/settings/notification-routing/attempts` | legacy |
| `/pluginmanager/`, `/install`, `/events` | `/settings/plugins`, `/settings/plugins/install`, `/settings/plugins/events` | legacy |
| `/satellite/` | `/settings/satellites` | legacy |
| `/script-packages/`, `/script-packages/sandbox` | `/settings/script-packages`, `/settings/script-packages/sandbox` | legacy |
| `/secrets/` | `/settings/secrets` | legacy |
| `/slo/` | `/slos` | legacy |
| `/slo/config` (`?action=create` kept) | `/slos` | legacy |
| `/slo/config/:sloId` (never registered) | `/slos/:sloId` | legacy (defensive) |
| `/slo/:sloId` | `/slos/:sloId` | legacy |
| `/statuspage/` | `/status-pages` | legacy |
| `/statuspage/:id` | `/status-pages/:id` (the static `/statuspage/view/*` public routes win over this pattern) | legacy |
| `/statuspage/view/:slug[/incident/:id \| /maintenance/:id]` | unchanged | - |
| `/telemetry/sources` | `/settings/telemetry-sources` | legacy |
| `/tracestream/`, `/tracestream/:streamId` (`?tab=&trace=&service=` kept) | `/signals/traces/streams`, `/signals/traces/streams/:streamId` | legacy |

Redirect routes render `<Navigate replace>` inside the shell route list BEFORE the catch-all; while plugins stream in, an unmatched legacy path still shows the skeleton (`pluginsInitializing`) so a legacy URL never flashes "Not found".

---

## 3. Work breakdown

Ordered; each task lists packages, API changes, tests, docs, changesets, AI parity and size.

### T1. IA types, route specs and mount in `@checkstack/common` (M)
- Files: `core/common/src/ia.ts` (new), `core/common/src/routes.ts`, `core/common/src/index.ts`, `core/common/src/time-range.ts` (moved from `core/dashboards-common/src/time-range.ts` + `TimeExpressionSchema`/`TimeRangeSchema` from `schemas.ts`), dashboards-common re-exports.
- APIs: `IaNodes`, `IaNodeId`, `IA_LEVEL1`, `IA_SETTINGS_SECTIONS`, `IaPlacement`, `IaSection`, `RouteSpec`, `RouteDefinition.fullPath/ia/legacy`, `createRoutes(pluginId, routes, { mount })`; `resolveRoute` uses `fullPath`.
- Tests: `routes.test.ts` (string and object specs, mount, params, legacy kept verbatim, backward-compatible `id`), `time-range.test.ts` moved.
- Changeset: `@checkstack/common` minor, `@checkstack/dashboards-common` minor (re-export, deprecation).

### T2. Registry, contract and pure IA modules in `@checkstack/frontend-api` (L)
- Files: `plugin.ts` (`NavPresentation`, `chrome`, `scope`, `kiosk`, `recent`, `redirects`, `LegacyRedirect`; remove `NavEntry.group/label/order`), `plugin-registry.ts` (`getAllRoutes` with `id`/`fullPath`/`ia`; `getIaTree`, `getRedirects`, duplicate-path and unknown-parent errors), new `ia-tree.ts`, `route-match.ts`, `nav-visibility.ts` (`isNavEntryVisible` moved from `Sidebar.logic.ts`), `global-scope.ts`, `page-context.ts`, `kiosk.ts`, new slots in `slots.ts` (2.5 table), `nav-groups.ts` deleted (or kept one minor as deprecated constants mapping old groups to `IaNodes`), `manage-capability-audit.ts` (read `route.nav` new shape; `where: "nav"` unchanged).
- Tests: `ia-tree.test.ts` (trail for node parent, route parent chain, settings sections, cycles rejected), `route-match.test.ts` (static beats param: `/systems/map` vs `/systems/:systemId`; `/statuspage/view/x` vs legacy `/statuspage/:id`; trailing slash), `plugin-registry.test.ts` (duplicate fullPath throws; legacy collisions with canonical paths throw), `global-scope.test.ts` (URL codec round trip, invalid `from`/`to` fall back, `env` absent -> preference), `nav-visibility.test.ts` (ported cases from `Sidebar.logic.test.ts:27-256`), `manage-capability-audit.test.ts` updated.
- Docs: `developer-guide/frontend/routing.md`, `plugins.md`, `extension-points.md`, `access-gating.md`, `examples/plugin-templates.md`, `mentions.md` (headless slot), new `developer-guide/frontend/information-architecture.md`.
- Changeset: `@checkstack/frontend-api` minor with BREAKING notes (`nav.group/label/order` removed, Navbar slots deprecated, `standalone` deprecated).

### T3. CI guard `check:ia` (M)
- Files: `scripts/check-ia-placement.ts` (new), `scripts/lib/load-frontend-plugins.ts` (extract the loader from `scripts/check-manage-capabilities.ts:125-146` and reuse), `core/frontend-api/src/ia-audit.ts`, `package.json` script `check:ia`, CI workflow step next to `check:manage-capabilities`.
- `IaGap.kind`: `missing-ia` (route without `ia` and not `chrome: "none"`/exempt), `unknown-parent` (node or route id), `parent-cycle`, `duplicate-path`, `legacy-shadows-canonical`, `orphan-config-path` (any path segment `config` - no allowlist after T8), `not-sentence-case` (label regex with allowlist: GitOps, API, MCP, SLO, SLOs, LDAP, SAML, Jira, Webex, Slack, Checkstack), `listed-under-route-parent`, `level1-added` (a plugin declaring a parent outside `IaNodes`), `nav-without-listed` (`nav.icon` on an unlisted child), `missing-title-source` (no `ia.label`).
- Tests: `ia-audit.test.ts` with synthetic plugins for every gap kind.
- Docs: `information-architecture.md` "CI guard" section; `.claude/rules/` gets a short `ia-placement.md` rule file (maintainer decision; mirrors `rlac.md`).
- Changeset: none for scripts; included in frontend-api changeset for `ia-audit`.

### T4. Shell rewrite in `core/frontend` (L)
- Files: `App.tsx` (route list from `getAllRoutes` with `chrome`; redirect routes; `GlobalScopeProvider`, `PageContextProvider`, `KioskProvider`; remove `AmbientBackground`), new `components/TopBar.tsx`, `components/FreshnessMarker.tsx` + `freshness.logic.ts`, `components/TimeRangeControl.tsx`, `components/ShellBreadcrumbs.tsx`, `components/RightPanel.tsx`, `components/KioskLayout.tsx`, `components/MinimalLayout.tsx` (auth flows: mark only), `components/SettingsLanding.tsx` + `SettingsNav.tsx` (search over IA settings sections, audience labels), `Sidebar.tsx` + `Sidebar.logic.ts` (IA-driven tree, rail mode, flyouts, active state), `AppSkeletons.tsx` (`ShellSkeleton` to new geometry), `SignalAutoInvalidator.tsx` (buffer while paused).
- APIs: `selectSidebarModel({ tree, routes, visibility, activeRouteId }) => SidebarModel`, `selectActiveIa({ tree, routeId })`, `parseSidebarMode(raw)`, `freshnessState({ isConnected, lastSignalAt, lastDataAt, paused, now })`.
- Tests: `Sidebar.logic.test.ts` rewritten (every 1.3 bug case as a regression test: `/health-checks/runs` -> monitors + health-checks; `/systems/:id/health-checks/:cid` -> systems; `/notifications` -> settings; hidden section entry still highlights its root), `freshness.logic.test.ts`, `redirects.test.ts` (each row of 2.14 incl. fn cases and query preservation), `kiosk.logic.test.ts` (non-kiosk route ignores param).
- Performance: `isLowPower` - no flyout/drawer transitions, freshness ticks 10s, no blur anywhere (removed outright).
- Docs: `developer-guide/frontend/app-boot.md`, `user-guide/reference/ui-tour.md` (rewrite), new `user-guide/reference/navigation-changes.md` (2.14 as an old-to-new location map, Dynatrace style).
- Changeset: `@checkstack/frontend` minor.

### T5. Navigation plugin (Starred, Recent, default environment) (M)
- Packages: `core/navigation-common`, `core/navigation-backend`, `core/navigation-frontend` (via `bun run create`; `typecheck:references:generate`).
- Contract (`navigation-common/src/rpc-contract.ts`), all `userType: "authenticated"`, scoped to the caller's own rows by session user id. The type is not team-scopable, so no `instanceAccess` mode applies; the own-user scoping is pinned by behavioural tests (user A never reads or writes user B's rows):
  - `listStarred` (query) -> `NavItem[]`, `meta.ai: { effect: "read", description: "List the pages, systems, dashboards and other items the user starred in the sidebar" }`
  - `star({ target, label? })`, `unstar({ key })`, `reorderStarred({ keys })` (mutations), `meta.ai: { effect: "mutate", description: "Star or unstar a page or object in the user's sidebar" }` (trivial personal toggle; no dryRun)
  - `listRecent` (query), `meta.ai: { effect: "read", ... "recently visited" }`
  - `recordVisit({ target })` (mutation), `meta.ai: { exclude: "UI telemetry recorded by the shell on navigation; not a user action" }`
  - `getPreferences` / `setPreferences({ defaultEnvironmentId })`, read / mutate with descriptions.
- Backend: drizzle schema + `generate` (new migration only), router, cap enforcement in one transaction, tests for scoping (user A cannot read B), cap, idempotent star.
- Frontend: `SidebarTopBandSlot` filler (`StarredRecentBand`), `StarToggle` component exported for `PageLayout`, Recent recorder hook used by the shell, palette recent provider. `NavItemDecoratorSlot` (metadata `{ resourceType }`) is defined in `@checkstack/frontend-api` so domain frontends (healthcheck for system status) can fill it without importing a platform frontend.
- AI parity: tools above; guidance section `navigation.starring` via `aiGuidanceExtensionPoint` (short: use `listStarred` to resolve "my systems", resolve ids with `auth.resolveResourceNames`); add navigation-backend to `HAND_AUTHORED_SOURCES` only if it registers hand tools (it does not).
- Checks: `check:ai-exposure`, `check:ai-surface`.
- Docs: new `user-guide/concepts/starred-and-recent.md`, `developer-guide/frontend/information-architecture.md` (recent/star contract).
- Changesets: three new packages minor.

### T6. Migrate every `*-common` route file to `RouteSpec` + `ia` + `mount` + `legacy` (L, mechanical but wide)
- Files (all `core/*-common/src/routes.ts` listed in 1.10): notification, script-packages, pluginmanager, integration, dependency, infrastructure, status-page (management routes only; `statusPublicRoutes` gets `ia: { exempt: "public" }` and keeps `/statuspage` mount), auth (auth-flow routes exempt; profile/password/access/authentication remount under `/settings`), secrets, tracestream, dashboards (publicView exempt), automation, satellite, ai, announcement, gitops, maintenance, telemetry, incident, metricstream, logstream, healthcheck (+ `healthcheckSystemRoutes`), slo, queue (route file has an unused `config` route: delete), catalog; plus `aboutRoutes` (`core/about-frontend/src/index.tsx:9`) and `apiDocsRoutes` (`core/api-docs-frontend/src/index.tsx:6`) which live in frontends and should move to their `*-common`.
- Delete dead defs: `dependency.systemDependencies`, `gitops.providers/secrets/status` (re-add as GitOps sections), `slo.configDetail`, `queue.config`.
- Backends: no code change for commands/notifications (they call `resolveRoute`); update the docstring examples in `core/command-backend/src/registry.ts:128`, `:157`.
- Tests: snapshot test `core/common/src/route-inventory.test.ts`? No - the CI guard covers it; add per-package `routes.test.ts` only where `fn` redirects exist.
- Changesets: each `*-common` minor; BREAKING note "canonical URLs changed, old URLs redirect".

### T7. Migrate every `*-frontend` registration (L, mechanical)
- Files: every `core/*-frontend/src/index.tsx` with routes (26 packages): drop `nav.group/label/order`, keep `nav.icon` only on listed entries, add `scope`, `kiosk`, `recent`, `chrome`; slot moves (auth, command, notification, theme, tips, incident, maintenance, catalog env picker, ai toggle/panel, about menu item, theme Appearance page).
- Replace hardcoded paths with `resolveRoute` (the 12 stream files in 1.11) and remove ad-hoc cross-area `BackLink`s in favour of breadcrumbs.
- Rename `?from=` origin handling in `IncidentDetailPage.tsx:199-200` and `MaintenanceDetailPage.tsx`.
- Tests: existing page tests that assert links; e2e `navigation.spec.ts` rewritten (level-1 labels, rail toggle, breadcrumb trail on a deep link, redirect from `/catalog/config?tab=groups`); bulk replace `goto()` targets in 42 specs to canonical URLs, plus one `redirects.spec.ts` that visits every 2.14 old URL and asserts the final URL.
- Changesets: each frontend minor (BREAKING only where a public export changes).

### T8. Merge orphan `/x/config` pages into their working views (L; shared with domain plans)
- catalog (`CatalogPage` + `CatalogConfigPage`), healthcheck (config list + history as a "Runs" section), incident, maintenance, slo, infrastructure (Settings page), gitops (sections in URL), notification settings split (personal vs routing), auth settings split (access vs authentication).
- This task owns only the ROUTE side (one route, `sections`, redirects); page bodies belong to the respective domain plans.
- After T8 the CI guard's `orphan-config-path` runs with an empty allowlist.

### T9. Global scope adoption (M per consumer group)
- Shell control + provider (T4); catalog `EnvironmentScopePicker` (TopBarScopeSlot); dashboards `useDashboardTime` adapter; healthcheck, slo, anomaly, signals (telemetry + 3 stream plugins), incident, maintenance, automation runs, dependency map consumers per 2.6 table; remove local `DateRangeFilter` state where replaced.
- Tests: each consumer's query-key derivation from scope (pure helpers), dashboards URL compatibility (`?from=now-6h&to=now` still opens at 6h).
- Docs: `developer-guide/frontend/global-scope.md` (new), `user-guide/guides/monitor-across-environments.md`.

### T10. Assistant panel mount (M; content owned by AI plan)
- ai-frontend: toggle + `ShellRightPanelSlot` panel extracted from `ChatPage.tsx` (conversation list collapses into a header menu), `/assistant` full view, `?assistant=1&conversation=`.
- ai-common: optional `pageContext` schema on the send-message input (zod), ai-backend injects it as untrusted context; `usePageContext` consumer.
- "Ask about this system" action (system page plan) uses `useCrossAreaLink` -> opens the panel with the system as subject.
- AI parity: `pageContext` documented in `developer-guide/ai/chat.md`.

### T11. Palette page index (S-M)
- command-frontend: page/settings index from `getIaTree()`, sections as sub-feature rows, recent-first empty state, SPA navigation fix (`index.tsx:305-314`).
- command-backend: `pages` option on `registerSearchProvider` + `pagesFromRoutes` helper; owning backends pass their `*-common` routes (one line each).
- AI parity: give `command.search` a `meta.ai` read description ("Find pages, settings and objects by name") if it is not already exposed, so the agent can produce correct links.
- Tests: index visibility mirrors sidebar visibility; settings keyword hits ("rotate" -> Secrets).

### T12. Kiosk (S)
- frontend (KioskLayout, provider), ui (`ThemeProvider.forcedTheme`), dashboards + home declare `kiosk: true` and render wall variants (wall plan).
- Tests: Esc exits; theme not persisted; non-kiosk routes ignore the param.

### T13. Docs, docs index, glossary (M)
- Update: `developer-guide/frontend/{routing,plugins,extension-points,access-gating,app-boot,mentions,dashboards}.md`, `developer-guide/examples/plugin-templates.md`, `developer-guide/ai/{chat,memory}.md`, `developer-guide/architecture/status-pages.md`, `developer-guide/tooling/cockpit-pr-preview.md`, `user-guide/reference/ui-tour.md`, `user-guide/concepts/{log-streams,system-dashboards}.md`, `user-guide/guides/{connect-a-satellite,create-a-team,first-health-check,monitor-across-environments,open-and-resolve-incident,react-to-jira-issues,schedule-maintenance,ship-logs,ship-metrics}.md`, `user-guide/troubleshooting/notifications.md` (the 22 pages that name sidebar locations).
- New: `developer-guide/frontend/information-architecture.md`, `developer-guide/frontend/global-scope.md`, `user-guide/reference/navigation-changes.md`, `user-guide/reference/glossary.md` (one name per object: System, Group, Environment, Health check, Run, SLO, Anomaly, Incident, Maintenance, Status page, Dashboard, Signal, Stream, Automation, Assistant).
- `bun run generate:docs-index`; patch changeset `@checkstack/ai-backend`.

### T14. Opt-in rollout toggle (S, optional, see open question 1)
- `navigation-common` preference `shellVersion: "classic" | "porcelain"`; the shell renders the old sidebar from a compatibility adapter that maps `ia` back to groups. Redirects are always on (they are harmless for both shells).

---

## 4. Cross-team dependencies

**Must land first (this plan provides):**
- T1 + T2 (IA types, `RouteSpec`, mount, registry, slots, `useGlobalScope`, `usePageContext`, `useBreadcrumbLabel`) before any page plan migrates routes or reads scope.
- T3 CI guard can land in "report" mode with T2 and flip to failing after T6/T7.
- `TopBarScopeSlot`, `ShellRightPanelSlot`, `IaBadgeSlot`, `SidebarTopBandSlot`, `NavItemDecoratorSlot` before Home, AI, catalog and navigation plugin fillers.

**This plan relies on:**
- Visual foundations plan: tokens, Atkinson fonts, status glyph components (sidebar badges, freshness glyph, starred glyphs), `AmbientBackground` removal from `@checkstack/ui`, 32px controls, `ThemeProvider.forcedTheme`.
- System page plan: the `/systems/:systemId/:tab?` route and `SystemTabsSlot` contract (tab id = URL segment, sub-state in query); healthcheck system routes mount under it; "Ask about this system" and "Back to" usage.
- Home plan: triage view as `/` default, `?view=dashboard` alternative via `HomePageSlot`, Home badge count.
- Signals plan: `/signals/:type?` explorer owner (telemetry-frontend) and the per-type stream list/detail placement.
- Settings plan: page bodies for the split pages (access vs authentication, notifications vs routing, Appearance, API tokens, Queue and cache).
- Anomalies plan: `/anomalies` page and its `ia`.
- AI plan: `pageContext` in the chat contract and the panel body.

**Other plans rely on this plan for:** canonical URLs (2.14) for every link they render, `useGlobalScope` semantics, breadcrumb hooks instead of hand-made trails, and the CI guard as the merge gate for any new route.

---

## 5. Risks, migration and backwards compatibility

- **Plugin API break.** `NavEntry.group/label/order` removal, Navbar slot deprecation, `standalone` -> `chrome`. Mitigation: one-minor deprecation window where the registry maps an old `nav.group` to an IA parent (`Monitoring` -> monitors, `Response` -> incidents, `Telemetry` -> explore, `Automation & AI` -> automations, `Settings` -> settings.organization, `Platform`/`Developer` -> settings.platform) and logs a warning; `check:ia` fails in-tree regardless. Changesets: minor with "BREAKING CHANGES" sections per the beta rule.
- **URL changes.** Every old URL redirects permanently (persisted notification `action.url`s, emails, bookmarks, external docs, AI transcripts). Never delete a `legacy` entry; the CI guard asserts each legacy path still resolves. Public (`/statuspage/view`, `/dashboards/public`) and auth-flow URLs do not move, so custom domains, OAuth `consentPage` and emailed reset links are unaffected.
- **Route matching collisions.** Static segments must win over params (`/systems/map`, `/systems/groups`, `/systems/environments` vs `/systems/:systemId`; `/health-checks/new|runs` vs `/health-checks/:configId`; legacy `/maintenance/config` vs `/maintenance/:maintenanceId`; legacy `/statuspage/:id` vs public `/statuspage/view/*`). react-router ranks static higher, ids are UUIDs, and `route-match.test.ts` pins each pair.
- **Cross-plugin mounts** (`healthcheck` under `/systems`, `dependency` under `/systems/map`, stream plugins under `/signals`): duplicate-path detection at registration and in CI; mount ownership documented in the IA page.
- **Backend links** follow `resolveRoute` automatically, but only after the `*-common` change ships to the backend too; a frontend-only deploy is impossible in this monorepo (single image), so no skew.
- **Global scope adoption is incremental.** Until a page consumes scope, it ignores `env`/`from`/`to`; the sticky-scope logic only rewrites URLs for routes that declare `scope`. Dashboards keep their URL params, so existing shared dashboard links are unchanged.
- **`?from=` collision** on incident/maintenance detail: handled by a one-minor UUID check before switching to history-state origin.
- **e2e churn**: ~250 `goto()` calls; do the bulk rewrite in the same PR as T7 and keep a redirect spec so old paths stay tested.
- **Performance**: sidebar model is O(routes) and memoized on registry version + access inputs; per-row slot rules unaffected; palette page index computed once per registry version. Recent writes are debounced and capped.
- **State and scale**: Starred, Recent and default environment live in Postgres (navigation-backend), read identically on every pod; sidebar mode and group expansion are device-local UI state (localStorage), never a source of truth.
- **RLAC**: visibility logic is moved, not changed; `check:manage-capabilities` keeps auditing route and nav gates with the new `nav` shape. The healthcheck list READ/MANAGE mismatch (1.11) is fixed by making the list route `read + cap` and gating create/edit routes on manage.
- **Docs drift**: 22 user-guide pages name sidebar paths; update in the same PR plus the navigation-changes map; regenerate the docs index.

---

## 6. Open questions for the maintainer

1. **Rollout**: ship behind an opt-in shell toggle for one or two minors (research report recommends it), or switch outright? Redirects ship either way.
2. **Level-2 entries and landings**: the mockups show only six level-1 rows. Confirm the proposal (children of the active root expand below it; flyout in rail mode), and whether Monitors and Explore get real landing pages (`/monitors`, `/explore` with child cards and problem counts) or redirect to their first visible child.
3. **URL style**: flat object nouns (`/health-checks`, `/slos`, `/settings/secrets`) as proposed, or IA-mirroring paths (`/monitors/health-checks`, `/settings/organization/secrets`)? Flat survives future regrouping without new redirects.
4. **Announcements**: Settings > Organization (proposed) or Incidents (it is a communication surface next to status pages)?
5. **API tokens under Personal**: no personal token concept exists; today "Applications" (`/auth/settings?tab=applications`) are org service identities and MCP connection info is per user. Build personal tokens, or point "API tokens" at the MCP connection info and keep Applications under Organization?
6. **Maintenance on the system page**: own tab, or the Incidents tab with a maintenance filter (proposed, matching the brief's tab list)?
7. **Default environment**: per-user preference only (proposed), or also an org-wide default (needs an `isDefault` flag on catalog environments)?
8. **Global time range default**: `now-24h` (matches `R3System` "Last 24 hours") or per-page defaults (dashboards keep their saved default when the URL has none)?
9. **Recent storage**: server-side cross-device (proposed) or localStorage only (zero write traffic, device-local)?
10. **Kiosk scope**: only Home and dashboard views (brief), or also the system page and status-page previews?
11. **Deprecation length** for the old `nav.group` mapping and Navbar slot aliases: one minor (proposed) or until 1.0?
12. **`.claude/rules/ia-placement.md`**: add a binding rule file for the IA contract and the `check:ia` guard (like `rlac.md`)?
