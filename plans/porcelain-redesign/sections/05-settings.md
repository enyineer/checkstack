> [!NOTE]
> Section of the Porcelain redesign plan. Where it disagrees with [PLAN.md](../PLAN.md) section 2 (binding decisions and maintainer answers), PLAN.md wins. Notably: no user-facing toggle, flat URLs, no tree test.

# 05 - Unified Settings area

Scope: every settings / admin / configuration surface, the Settings framework (registry, shell, search, deep links, palette integration), the Secrets "Used by" view, the personal vs organization split of notifications, and AI parity for all of it.

Repo root abbreviated as `.`; all paths are relative to the worktree.

---

## 1. Current state

### 1.1 How settings surfaces are registered today

- There is **no settings concept**. Admin pages are ordinary plugin routes that opt into the sidebar with `nav` (`core/frontend-api/src/plugin.ts:135-181` `NavEntry`, `:184-208` `PluginRouteBase`). Every route is auto-prefixed with `/{pluginId}` (`core/common/src/routes.ts:65`, docs `developer-guide/frontend/routing.md`).
- Sidebar sections are the `NavGroups` constants `settings`, `platform`, `developer` (`core/frontend-api/src/nav-groups.ts:8-23`); `platform` and `developer` start collapsed (`:43-46`). Grouping/filtering is `selectNavGroups` (`core/frontend/src/components/Sidebar.logic.ts:54`) fed by `pluginRegistry.getAllRoutes()` (`core/frontend/src/components/Sidebar.tsx:57-83`, `core/frontend-api/src/plugin-registry.ts:185`).
- Gating primitives that exist and must be reused: `accessRule`, `manageCapability` (`plugin.ts:115-128`), `nav.isVisible({ accessRules, isAuthenticated, isInAnyTeam })` (`plugin.ts:170-180`), `RouteGuard` (`core/frontend/src/App.tsx:245-260`), and the contract-derived gate `resolveProcedureGate` (`core/common/src/procedure-gate.ts:135`) behind `accessApi.useProcedureAccess`.
- RLAC CI guard `scripts/check-manage-capabilities.ts` audits only `routes` of each `*-frontend/src/index.tsx` (globs at `:36-43`) through `auditManageCapabilities` (`core/frontend-api/src/manage-capability-audit.ts`).
- Tabbed admin pages hand-roll tab state: `AuthSettingsPage` reads `?tab=` (`core/auth-frontend/src/components/AuthSettingsPage.tsx:47-66`), `InfrastructureConfigPage` reads `?tab=<extension-id>` (`core/infrastructure-frontend/src/pages/InfrastructureConfigPage.tsx:55`), `GitOpsPage` uses local `useState` with no deep link (`core/gitops-frontend/src/pages/GitOpsPage.tsx:15-22`).
- The one pluggable "settings page" precedent is `InfrastructureTabsSlot` (`core/infrastructure-common/src/slots.ts:24-47`: metadata `{ label, icon, readAccess, manageAccess, order }`, context `{ canUpdate }`), filled by queue (`core/queue-frontend/src/index.tsx:14-22`) and cache (`core/cache-frontend/src/index.tsx:14-22`).
- Command palette (⌘K) is backend-driven: plugins call `registerSearchProvider({ pluginMetadata, commands })` (`core/command-backend/src/registry.ts:33-102`), results are `SearchResultSchema` with `type: "entity" | "command"` (`core/command-common/src/index.ts:19-48`), filtered by `requiredAccessRules` / `manageCapability`. Procs `command.search` / `command.getCommands` are `userType: "public"`, no `meta.ai` (`core/command-common/src/index.ts:93-115`). Settings commands registered today: auth users/createUser/roles/mcpServer/applications (`core/auth-backend/src/index.ts:987-1037`), gitops home + kinds (`core/gitops-backend/src/index.ts:~120-136`), integration connections (`core/integration-backend/src/index.ts:~136-141`), notification settings (`core/notification-backend/src/index.ts:~262-266`), satellites (`core/satellite-backend/src/index.ts:~194-198`), script packages + sandbox (`core/script-packages-backend/src/index.ts:~459-471`), secrets (`core/secrets-backend/src/index.ts:~199-203`). Command palette frontend: `core/command-frontend/src/components/SearchDialog.tsx`, `NavbarSearch.tsx`.
- User menu (`UserMenuItemsSlot`, `core/frontend-api/src/slots.ts:95-122`) carries: Help + reset tips (`core/tips-frontend/src/index.tsx:31-38`, `components/HelpMenuItems.tsx:62-79`), theme / performance / density toggles (`core/theme-frontend/src/index.tsx:21-40`), About (`core/about-frontend/src/index.tsx:22-28`), Logout (`core/auth-frontend/src/index.tsx:290-295`). Unauthenticated navbar toggles: `NavbarThemeToggle`, `NavbarPerformanceToggle` (`core/theme-frontend/src/index.tsx:47-58`).
- Dead code found: `core/queue-frontend/src/components/UserMenuItems.tsx:13-24` (`QueueUserMenuItems`) links to `/queue/config` (`core/queue-common/src/routes.ts:7`), which no plugin registers; it is not registered in any slot. `cacheRoutes` does not exist; `queueRoutes.config` is orphaned.

### 1.2 Inventory of every settings / admin / config surface

Columns: current route (with registration), access gate, target Settings group and item, merge note. "Stays" means it is per-object config that belongs beside its working view (brief rule: no orphan `/x/config`; config becomes a Configure tab), not in global Settings.

| # | Surface | Current route / registration | Access gate today | Target | Merge |
|---|---|---|---|---|---|
| 1 | Profile (name, email, change-password link) | `/auth/profile` - `core/auth-frontend/src/index.tsx:266-269`, `components/ProfilePage.tsx:183-281`; no nav, linked from `UserMenu` `profileHref` (`components/LoginPage.tsx:510`) | authenticated (page-internal) | Personal > Profile | - |
| 2 | Change password | `/auth/change-password` (`auth-frontend/src/index.tsx:262-265`) | credential account | Personal > Profile, section "Password" (keep standalone route for the forced-reset flow) | into 1 |
| 3 | Connect an AI agent (MCP client setup) | card on profile, `components/ConnectAiAgentCard.tsx`, `ProfilePage.tsx:282` | authenticated | Personal > Sessions and AI agents | - |
| 4 | My sessions / connected apps | `components/sessions/MySessionsCard.tsx`, `ProfilePage.tsx:283` | authenticated | Personal > Sessions and AI agents | into 3 |
| 5 | Your notification channels (per-user delivery prefs, OAuth link/unlink, test) | `/notification/settings` top half - `core/notification-frontend/src/pages/NotificationSettingsPage.tsx:~240-283`; nav `NavGroups.settings` "Notification Settings" (`notification-frontend/src/index.tsx:55-72`) | `isAuthenticated`; procs `getUserDeliveryChannels`/`setUserDeliveryPreference`/`getDeliveryOAuthUrl`/`unlinkDeliveryChannel`/`sendTestNotification` `access: []` (`notification-common/src/rpc-contract.ts:786-881`) | Personal > Notifications, section "Channels" | with 6 |
| 6 | Your subscriptions | `/notification/subscriptions` - `pages/NotificationSubscriptionsPage.tsx`; nav "Your Subscriptions" (`notification-frontend/src/index.tsx:73-88`) | `isAuthenticated`; `getSubscriptions/subscribe/unsubscribe` `access: []` (`rpc-contract.ts:165-215`) | Personal > Notifications, section "Subscriptions" | with 5 |
| 7 | Delivery channels (strategy admin config) | `/notification/settings` admin block "Delivery Channels" (`NotificationSettingsPage.tsx:~285-335`, gated `isAdmin` at `:43`) | `notificationAccess.admin` (`notification-common/src/access.ts:11-14`); `getDeliveryStrategies`/`updateDeliveryStrategy` (`rpc-contract.ts:718-784`) | Organization > Notification routing, section "Delivery channels" | split out of 5 |
| 8 | Delivery attempts (log) | `/notification/delivery-attempts`, no nav (`notification-frontend/src/index.tsx:89-95`), linked from settings (`NotificationSettingsPage.tsx:~338-360`) | page route ungated; proc `getDeliveryAttempts` `notificationAccess.admin` (`rpc-contract.ts:290-298`) | Organization > Notification routing, section "Delivery log" (sub-route) | into 7 |
| 9 | Notification retention policy | `/notification/settings` admin block "Retention Policy" (`NotificationSettingsPage.tsx:~364-...`) | `notificationAccess.admin`; `getRetentionSchema/getRetentionSettings/setRetentionSettings` (`rpc-contract.ts:237-289`) | Organization > Notification routing, section "Retention" | into 7 |
| 10 | Health-check platform notification defaults | dialog inside the health-check assignment editor `core/healthcheck-frontend/src/components/assignments/PlatformDefaultsDialog.tsx`, opened from `AssignmentPanels.tsx:248` | read `healthcheck.configuration.read`; write `healthcheck.configuration.manage` + `instanceAccess: { global: true }` (`healthcheck-common/src/rpc-contract.ts:717-760`) | Organization > Notification routing, section "Health check defaults" (contributed by healthcheck-frontend); keep dialog entry in editor as a link | contributes to 7 |
| 11 | Auth settings - Users and roles tab | `/auth/settings?tab=users` (`AuthSettingsPage.tsx:134-138`, route `auth-frontend/src/index.tsx:225-235` nav "Auth Settings" gated `authAccess.strategies`) | `authAccess.users.read/create/manage` (`auth-common/src/access.ts:14-31`) | Organization > Teams and access, section "Users" | - |
| 12 | Auth settings - Roles and access rules tab | `?tab=roles` (`AuthSettingsPage.tsx:139-144`) | `authAccess.roles.*` (`access.ts:32-55`) | Organization > Teams and access, section "Roles" | - |
| 13 | Auth settings - Auth strategies tab (+ registration toggle) | `?tab=strategies` (`AuthSettingsPage.tsx:145-150`, `StrategiesTab.tsx:29-51`) | `authAccess.strategies`, `authAccess.registration` (`access.ts:56-75`) | Organization > Sign-in, sections "Strategies", "Registration" | - |
| 14 | Auth settings - MCP server tab | `?tab=mcp` (`AuthSettingsPage.tsx:151-158`, `McpServerTab.tsx`) | `authAccess.strategies` (comment at `:152`) | Organization > Sign-in, section "MCP server and OAuth" | - |
| 15 | Auth settings - Applications tab (service accounts, API keys) | `?tab=applications` (`AuthSettingsPage.tsx:159-164`, `ApplicationsTab.tsx`); deep-linked by `automation-frontend/src/components/RunAsServiceAccountPicker.tsx:35`, `e2e/tests/automation.spec.ts:38` | `authAccess.applications` (`access.ts:76-85`) | Organization > Teams and access, section "Applications" | - |
| 16 | Teams | `/auth/teams` (`auth-frontend/src/index.tsx:236-253`, `components/TeamsPage.tsx`, `TeamsTab.tsx`) | `isInAnyTeam || authAccess.teams.read` (`index.tsx:249-251`); teams is team-scoped (managers) | Organization > Teams and access, section "Teams" (default section) | merges with 11, 12, 15 |
| 17 | Secrets (platform store) | `/secrets/` nav `NavGroups.settings` order 4 (`core/secrets-frontend/src/index.tsx:22-35`), `pages/SecretsSettingsPage.tsx` (backend card `:135-136`) | `secretsAccess.secret.manage` route; procs `secrets.secret.read/manage` (`secrets-common/src/access.ts:11-25`) | Organization > Secrets | absorbs 18 |
| 18 | GitOps > Secrets tab | `/gitops/` tab "Secrets" (`gitops-frontend/src/pages/GitOpsPage.tsx:16,47-49`; `components/SecretList.tsx`, `SecretEditor.tsx`, `SecretRotateDialog.tsx`) | `gitopsAccess.secret.read/manage` (`gitops-common/src/access.ts:30-41`) - a DIFFERENT rule pair | removed; becomes Secrets filtered "Used by GitOps" | **same store** (see 1.3) |
| 19 | GitOps providers + sync status | `/gitops/` tabs "Providers", "Sync Status" (`GitOpsPage.tsx:15,17`); nav `NavGroups.platform` (`gitops-frontend/src/index.tsx:13-23`) | `gitopsAccess.provider.read` | Organization > GitOps, sections "Providers", "Sync status" | - |
| 20 | Kind registry | `/gitops/kinds` nav `NavGroups.developer` (`gitops-frontend/src/index.tsx:24-37`) | `gitopsAccess.kinds.read` (`access.ts:69`) | Platform > Developer tools, section "Kind registry" | with 21 |
| 21 | API documentation | `/api-docs/` nav `NavGroups.developer` (`core/api-docs-frontend/src/index.tsx:6-24`) | `apiDocsAccess.view` (`api-docs-common/src/access.ts:12`) | Platform > Developer tools, section "API reference" | with 20 |
| 22 | Integrations (providers + connections) | `/integration/` and `/integration/connections/:providerId` (`integration-frontend/src/index.tsx:19-41`), nav `NavGroups.platform` | `integrationAccess.manage` (`integration-common/src/access.ts:12-15`) | Organization > Integrations (sub-route `:providerId`) | - |
| 23 | Telemetry sources | `/telemetry/sources` nav `NavGroups.telemetry` (`telemetry-frontend/src/index.tsx:35-52`) | `telemetryAccess.read` + `manageCapability { objectType: telemetry.source }` (team-scoped) | Organization > Telemetry sources | - |
| 24 | Infrastructure (Queue tab, Cache tab) | `/infrastructure/config` nav `NavGroups.platform` with `isVisible` over `InfrastructureTabsSlot` (`infrastructure-frontend/src/index.tsx:15-42`) | per tab `queueAccess.settings.read/manage`, `cacheAccess.settings.read/manage` (`queue-common/src/access.ts:11-15`, `cache-common/src/access.ts:11-15`) | Platform > Queue and cache (sections "Queue", "Cache") | Infrastructure page + slot retired |
| 25 | Plugin manager (installed, install, events) | `/pluginmanager/`, `/install`, `/events` (`pluginmanager-frontend/src/index.tsx:12-43`) | `pluginManagerAccess.view` / `.manage` (`pluginmanager-common/src/access.ts:13-16`) | Platform > Plugins (sub-routes `install`, `events`) | - |
| 26 | Satellites | `/satellite/` nav `NavGroups.platform` (`satellite-frontend/src/index.tsx:13-24`) | `satelliteAccess.satellite.manage` | Platform > Satellites | - |
| 27 | Script packages | `/script-packages/` nav `NavGroups.developer` (`script-packages-frontend/src/index.tsx:28-42`) | `scriptPackagesAccess.manage` (`script-packages-common/src/access.ts:35-38`) | Platform > Script packages, section "Packages", "Registry", "Storage" | with 28 |
| 28 | Script sandbox policy | `/script-packages/sandbox` (`index.tsx:43-57`) | `scriptSandboxAccess.manage` (`access.ts:64-67`) | Platform > Script packages, section "Sandbox policy" | into 27 |
| 29 | Theme (light/dark/system, persisted server-side) | user menu `ThemeToggleMenuItem` + `theme.getTheme/setTheme` (`theme-common/src/rpc-contract.ts:13-45`) | authenticated | Personal > Appearance, section "Theme" (keep quick toggle in account menu) | with 30, 31 |
| 30 | Density (comfortable / compact) | user menu `DensityToggleMenuItem` (localStorage via `DensityProvider`) | none | Personal > Appearance, section "Density" | into 29 |
| 31 | Performance mode (low power) | user menu `PerformanceToggleMenuItem`, `core/ui/src/components/PerformanceProvider.tsx:45-138` (localStorage) | none | Personal > Appearance, section "Performance" | into 29 |
| 32 | Tips (reset dismissed tips) | Help section of user menu (`tips-frontend/src/components/HelpMenuItems.tsx:62-79`), `tips.reset` (`tips-common/src/rpc-contract.ts:132`) | authenticated | Personal > Appearance, section "Tips and help" (Help stays in account menu) | into 29 |
| 33 | About | `/about/` no nav, user-menu link (`about-frontend/src/index.tsx:9-28`) | none | Settings footer link "About Checkstack" (all groups), keep route | - |
| 34 | AI assistant: model connection | none in settings; chat reads `ai.listChatIntegrations` (`ai-frontend/src/pages/ChatPage.tsx:256`), models are integration connections | integration rules | Organization > Integrations (filter "AI models"); link from AI section | - |
| 35 | AI memories, skills | `/ai/memories`, `/ai/skills` nav `NavGroups.automation` (`ai-frontend/src/index.tsx:26-52`) | `aiAccess.memoryRead`, `skillRead` | **Not Settings**: Automations > Assistant (per brief) | - |
| 36 | Home dashboard global default | `HomeMenu` (`dashboards-frontend/src/components/HomeMenu.tsx:35,158`) | `DashboardsApi.contract.setGlobalHomeDashboard` | Stays on Home (view switcher); listed in settings search as a "jump" entry only | - |
| 37 | Health-check retention | per assignment `RetentionPanel.tsx` in the assignment editor; `getRetentionConfig` takes `systemId + configurationId` (`healthcheck-common/src/rpc-contract.ts:779-830`) | `healthcheck.configuration.read/manage` + idParam | **Stays** (per-object). Searchable from Settings as a jump entry to the health-check editor | - |
| 38 | Anomaly config | per health-check config `AnomalyConfigPanel.tsx`; `getAnomalyConfig/updateAnomalyConfig` `parentScope` on the configuration (`anomaly-common/src/rpc-contract.ts:158-200`) | `anomaly.anomaly_feed.manage` OR parent grant | **Stays** (Monitors > Anomalies rules / health-check editor). Searchable jump entry | - |
| 39 | Status page custom domains, announcements | `statuspage` page settings, `/announcement/...` nav `NavGroups.response` | own rules | **Stays** under Incidents | - |
| 40 | Cache config dead route | `queueRoutes.config` `/queue/config` (`queue-common/src/routes.ts:7`) + `QueueUserMenuItems` | n/a | delete | - |

Non-settings auth routes untouched by this section: `/auth/login`, `/register`, `/error`, `/forgot-password`, `/reset-password`, `/onboarding`, `/oauth-consent` (`core/auth-common/src/routes.ts:6-25`).

### 1.3 Secrets: platform store vs GitOps tab

- **They are the same store.** `gitops.listSecrets/createSecret/rotateSecret/deleteSecret/resolveSecret` are proxies onto `secretAdminRef` / `secretResolverRef` from `@checkstack/secrets-backend` (`core/gitops-backend/src/router.ts:321-392`, comment `:323-327`: "these handlers proxy to keep the existing gitops UI working until it is retired"; wiring `core/gitops-backend/src/index.ts:24,92-112,146-160`).
- The legacy gitops table `secrets` still exists in the schema (`core/gitops-backend/src/schema.ts:70-81`, created in `drizzle/0000_tense_stryfe.sql`) but rows were migrated to the platform local backend and the table is no longer read.
- The access rules differ: the GitOps tab is gated by `gitopsAccess.secret.read/manage` (`gitops-common/src/access.ts:30-41`, not default), the Secrets page by `secretsAccess.secret.read` (default) / `.manage` (`secrets-common/src/access.ts:11-25`). A role holding only `gitops.secret.manage` can manage platform secrets today through the GitOps proxy.
- Internal (platform-managed) secrets use the reserved `__internal__:` prefix and are hidden from `listSecrets` (`secrets-common/src/internal-secrets.ts:1-25`, `secrets-backend/src/admin-service.ts:48-53`): integration connection inline credentials (`integration-backend/src/connection-credentials.ts:1-21`), telemetry source `x-secret` fields (`telemetry-backend/src/secrets.ts:1-20`), metricstream scrape bearer, script-packages registry token (`script-packages-backend/src/registry-token.ts`).
- `SecretMetadata` = `{ id, name, description, hasValue, backend, createdBy, createdAt, updatedAt }` (`secrets-common/src/metadata.ts:8-19`). No owner team, no rotation policy, no last-tested time for the backend.

### 1.4 Secret usage / reference APIs

- **Exists only for GitOps:** `gitops.getSecretUsage({ secretName })` (`gitops-common/src/rpc-contract.ts:295-305`, `meta.ai` read; handler `gitops-backend/src/router.ts:398-412`) queries the materialized `provenance.secret_refs` text[] column (`gitops-backend/src/schema.ts:60-61`), written at reconcile time.
- **Does not exist** for health checks, automations, integrations, telemetry sources. What exists is the shared, schema-free collector `collectSecretReferenceNames({ value })` and write-time authz `authorizeSecretReferences` (`secrets-common/src/secret-reference-authz.ts:38-142`) called from `healthcheck-backend/src/secret-reference-access.ts` and `automation-backend/src/write-access.ts`.
- `secrets-backend` already owns one extension point (`secretBackendExtensionPoint`, `secrets-backend/src/secret-backend.ts:87-94`) and three service refs (`secretResolverRef`, `secretAdminRef`, `internalSecretsRef`, `secrets-backend/src/index.ts:50-75`). Every plugin that stores `${{ secrets.NAME }}` references already depends on `@checkstack/secrets-backend`: healthcheck (`core/healthcheck-backend/package.json:41`), automation (`:46`), integration (`:25`), telemetry (`:41`), metricstream (`:45`), gitops. So a contributor extension point needs **no new dependency edge**.
- Reference precedent for "fan out across plugins, filter per principal": `systemSignalsExtensionPoint` (`core/ai-backend/src/extension-points.ts:63-127`) and the palette's `FilterAccessibleIds` (`core/command-backend/src/search-access.ts:1-40`).

### 1.5 AI parity today

- All contract procs of the settings surfaces declare `meta.ai` (enforced by `bun run check:ai-exposure`; `service`/`anonymous` skipped, `scripts/check-ai-exposure.ts:7`). Agents can already read/edit secrets (`secrets_*`), notification strategies/retention, queue/cache config, auth strategies/roles/applications/teams, script packages/sandbox, telemetry sources, satellites, theme, tips.
- There is **no agent-facing way to answer "where is X configured / which page"** and no settings discovery tool. `command.search` is public and not projected.
- Guidance (`aiGuidanceExtensionPoint`, `core/ai-backend/src/extension-points.ts:56-61`, `AiGuidanceSection` `core/ai-backend/src/guidance.ts:14-29`) has no section for secrets or settings.

### 1.6 Docs and tests that describe the current layout

- Dev docs: `docs/src/content/docs/developer-guide/frontend/routing.md` (NavGroups table), `frontend/extension-points.md`, `frontend/infrastructure-config.md`, `frontend/config-schemas.md`, `backend/command-palette.md`, `backend/notifications/delivery.md`, `backend/notifications/strategies.md`, `backend/script-packages.md`, `backend/telemetry-sources.md`, `backend/satellite-telemetry.md`, `backend/healthchecks/strategies.md`, `security/script-sandbox.md`, `architecture/plugin-system.md`, `examples/config-patterns.md`, `tooling/sdk.md`.
- User docs: `user-guide/reference/ui-tour.md`, `concepts/teams-and-access.md`, `guides/create-a-team.md`, `concepts/gitops.md`, `guides/gitops-quickstart.md`, `reference/secret-encryption.md`, `reference/api-keys.md`, `reference/authentication-strategies.md`, `guides/manage-sessions-and-connected-apps.md`, `guides/connect-an-mcp-client.md`, `guides/configure-saml-sso.md`, `guides/configure-ldap.md`, `concepts/satellites.md`, `troubleshooting/notifications.md`, `troubleshooting/plugins.md`, `troubleshooting/faq.md`.
- E2E specs hitting these routes: `core/e2e/tests/{about,apidocs,auth,automation,cache,gitops.empty,infrastructure.empty,integration,navigation,notification.empty,onboarding.empty,permissions,pluginmanager,profile,queue.empty,rlac-automation-team,rlac-catalog-groups,rlac-healthcheck-anomaly,rlac-team-scoped,satellite,script-packages,secrets}.spec.ts`.
- Code linking to settings routes (must switch to the new resolver): `core/auth-backend/src/index.ts`, `core/auth-frontend/src/components/LoginPage.tsx`, `TeamAccessEditor.tsx`, `core/automation-frontend/src/components/RunAsServiceAccountPicker.tsx`, `core/automation-frontend/src/editor/action-leaf-cards.tsx`, `core/dashboard-frontend/src/components/GettingStartedChecklist.tsx`, `core/integration-frontend/src/pages/IntegrationsLandingPage.tsx`, `ProviderConnectionsPage.tsx`, `core/pluginmanager-frontend/src/pages/InstallPluginPage.tsx`, `InstalledPluginsPage.tsx`, `core/gitops-backend/src/index.ts`, `core/integration-backend/src/index.ts`, `core/notification-backend/src/index.ts`, `core/satellite-backend/src/index.ts`, `core/script-packages-backend/src/index.ts`, `core/secrets-backend/src/index.ts`. **Persisted links in already-sent notifications**: `core/satellite-backend/src/connection-notifications.ts:52` (`satelliteRoutes.list`) and `core/script-packages-backend/src/audit-runner.ts:182` (`scriptPackagesRoutes.settings`) - old URLs live forever in notification rows, so redirects are mandatory.

---

## 2. Target state

### 2.1 Information architecture

One sidebar entry **Settings** pinned at the bottom (owned by the navigation section). `/settings` opens a two-column shell: left a section nav with search, right the page. Groups render in this order, each labelled with who can see it (mock `R3Settings.dc.html`: Personal "you", Organization "managers", Platform "admins"). A group with no visible items is hidden; an item is visible when any of its sections is visible to the caller.

| Group (who) | Item (page id) | Sections (section id) | Owner plugin | Replaces |
|---|---|---|---|---|
| Personal (you) | Profile `profile` | Account `account`, Password `password` | auth | `/auth/profile`, `/auth/change-password` (kept for forced flow) |
| | Notifications `notifications` | Channels `channels`, Subscriptions `subscriptions` | notification | `/notification/settings` (user part), `/notification/subscriptions` |
| | Appearance `appearance` | Theme `theme`, Density `density`, Performance `performance`, Tips and help `tips` | theme (+ tips section) | user-menu toggles (toggles stay as shortcuts) |
| | Sessions and AI agents `sessions` | Active sessions `sessions`, Connect an AI agent `mcp-client` | auth | profile cards |
| Organization (managers) | Teams and access `access` | Teams `teams`, Users `users`, Roles `roles`, Applications `applications` | auth | `/auth/teams`, `/auth/settings?tab=users|roles|applications` |
| | Sign-in `sign-in` | Strategies `strategies`, Registration `registration`, MCP server `mcp` | auth | `?tab=strategies|mcp` |
| | Notification routing `notification-routing` | Delivery channels `channels`, Health check defaults `healthcheck-defaults` (healthcheck), Retention `retention`, Delivery log `delivery-log` (sub-route) | notification (+ healthcheck section) | admin half of `/notification/settings`, `/notification/delivery-attempts` |
| | Secrets `secrets` | Secrets `list` (with Used by), Storage `storage` | secrets | `/secrets/`, GitOps Secrets tab |
| | Integrations `integrations` | Providers `providers`; sub-route `:providerId` | integration | `/integration/`, `/integration/connections/:providerId` |
| | GitOps `gitops` | Providers `providers`, Sync status `status` | gitops | `/gitops/` |
| | Telemetry sources `telemetry-sources` | Sources `sources` | telemetry | `/telemetry/sources` |
| Platform (admins) | Queue and cache `infrastructure` | Queue `queue` (queue), Cache `cache` (cache) | infrastructure shell, sections from queue/cache | `/infrastructure/config`, `InfrastructureTabsSlot` |
| | Script packages `script-packages` | Packages `packages`, Registry `registry`, Storage `storage`, Sandbox policy `sandbox` | script-packages | `/script-packages/`, `/script-packages/sandbox` |
| | Satellites `satellites` | Satellites `list` | satellite | `/satellite/` |
| | Plugins `plugins` | Installed `installed`; sub-routes `install`, `events` | pluginmanager | `/pluginmanager/*` |
| | Developer tools `developer` | API reference `api` (api-docs), Kind registry `kinds` (gitops) | api-docs shell, gitops section | `/api-docs/`, `/gitops/kinds` |
| footer | About Checkstack | - | about | `/about/` (kept, also linked) |

Canonical URL: `/settings/<group>/<page>[/<section-or-subroute>][?q=]`. Examples: `/settings/organization/secrets`, `/settings/organization/access/roles`, `/settings/organization/integrations/jira`, `/settings/platform/plugins/install`. Section ids and sub-route paths share one namespace per page (registry rejects collisions). `#field-<id>` anchors scroll to a field and briefly outline it (2px accent focus ring, no animation when `isLowPower`).

Page chrome (Porcelain): breadcrumb `Settings / <Group> / <Item>` from the registry (never history), h1 26/32 700, one-line description, ONE filled ink primary action per page (e.g. "Add secret"), sections as bordered `bg-surface` cards (6px radius, opaque per code-style rule), sentence case, no time-range picker (brief: hidden on Settings).

### 2.2 Settings framework

#### A. One definition, shared by UI, palette and agents (`@checkstack/common`)

New file `core/common/src/settings.ts` (pure data, zod-validated, no React):

```ts
export const SettingsGroups = {
  personal: "personal",
  organization: "organization",
  platform: "platform",
} as const;
export type SettingsGroup = (typeof SettingsGroups)[keyof typeof SettingsGroups];

export const SETTINGS_GROUP_META: Record<SettingsGroup, { label: string; audience: string; order: number }> = {
  personal: { label: "Personal", audience: "you", order: 0 },
  organization: { label: "Organization", audience: "managers", order: 1 },
  platform: { label: "Platform", audience: "admins", order: 2 },
};

/** Who may see a page/section. OR-combined: any satisfied clause reveals it. */
export interface SettingsGate {
  /** Derive from the contract proc the section LOADS (preferred, rlac.md). */
  procedure?: ProcedureWithMeta;            // from ./procedure-gate
  accessRule?: AccessRule;                  // global RBAC
  anyAccessRule?: AccessRule[];
  manageCapability?: { objectType: ResourceType; parentType?: ResourceType };
  requiresAuth?: boolean;                   // per-user pages
  inAnyTeam?: boolean;                      // Teams
}

export interface SettingsFieldDescriptor {
  id: string;            // anchor: #field-<id>
  label: string;         // indexed by search
  keywords?: string[];
}

export interface SettingsSectionDescriptor {
  id: string;
  label: string;
  description?: string;
  keywords?: string[];
  fields?: SettingsFieldDescriptor[];
  gate: SettingsGate;
  /** Tools an agent uses for this section, `<plugin>.<proc>`; validated by check:ai-surface. */
  aiTools?: string[];
  order?: number;
}

export interface SettingsPageDescriptor {
  /** Owning plugin, qualifies ids and access rules. */
  pluginId: string;
  id: string;                       // page id, unique across the registry
  group: SettingsGroup;
  label: string;
  description: string;
  iconName: LucideIconName;
  keywords?: string[];
  order?: number;
  sections: SettingsSectionDescriptor[];
  /** Explicit sub-routes (path segments with :params) rendered by the page. */
  subRoutes?: { path: string; label: string }[];
  /** Old paths that must redirect here (exact or prefix with `*`), incl. query mapping. */
  legacyPaths?: { from: string; toSection?: string; query?: Record<string, string> }[];
}

export function defineSettingsPage(page: SettingsPageDescriptor): SettingsPageDescriptor; // validates ids
export function defineSettingsSection(params: { pageId: string; pluginId: string; section: SettingsSectionDescriptor }): ContributedSettingsSection;
export function resolveSettingsPath(params: { page: SettingsPageDescriptor; section?: string; subPath?: Record<string,string> | string; field?: string }): string;
export function settingsFieldsFromSchema(params: { schema: z.ZodType; prefix?: string }): SettingsFieldDescriptor[]; // uses z.toJSONSchema titles/descriptions (zod ^4, core/common/package.json:18)
export function evaluateSettingsGate(params: { gate: SettingsGate; accessRules: string[]; isAuthenticated: boolean; isInAnyTeam: boolean; manageableTypes: ReadonlySet<string> }): boolean; // pure, unit-tested; `procedure` resolved via resolveProcedureGate
export function buildSettingsSearchIndex(params: { pages: SettingsPageDescriptor[]; sections: ContributedSettingsSection[] }): SettingsSearchEntry[];
export function searchSettings(params: { index: SettingsSearchEntry[]; query: string; limit?: number }): SettingsSearchHit[]; // ranks label > keyword > field label > description; token prefix match, case/diacritic-insensitive
```

Each owning plugin declares its descriptor in its `*-common` (e.g. `secrets-common/src/settings.ts` exports `secretsSettingsPage`), so the frontend renders it, the backend registers it for the palette and agents, and both enforce the same gate. This is the ai-parity "one definition" rule and keeps dependency direction: `*-common` -> `@checkstack/common` only. Cross-plugin sections (healthcheck defaults into notification routing, queue/cache into infrastructure, kind registry into developer tools) reference the TARGET page by string id via `defineSettingsSection({ pageId: "notification-routing", ... })`, so healthcheck-common never imports notification-common.

#### B. Frontend registration (`@checkstack/frontend-api`)

```ts
// core/frontend-api/src/settings.ts
export interface SettingsPageRegistration {
  descriptor: SettingsPageDescriptor;
  /** Lazy page body. Receives the active section/sub-route. */
  load: () => Promise<{ default: React.ComponentType<SettingsPageProps> }>;
  /** Optional per-section bodies when the shell should render sections as stacked cards. */
  sections?: Record<string, () => Promise<{ default: React.ComponentType<SettingsSectionProps> }>>;
}
export interface SettingsSectionRegistration {
  section: ContributedSettingsSection;              // targets another plugin's page by id
  load: () => Promise<{ default: React.ComponentType<SettingsSectionProps> }>;
}
export interface SettingsPageProps { activeSection?: string; subPath?: string; params: Record<string, string> }
export interface SettingsSectionProps { canManage: boolean } // mirrors InfrastructureTabContext.canUpdate

// FrontendPlugin (plugin.ts:231) gains:
settings?: { pages?: SettingsPageRegistration[]; sections?: SettingsSectionRegistration[] };

export function useSettingsRegistry(): { pages: ResolvedSettingsPage[]; visible: ResolvedSettingsPage[] }; // applies evaluateSettingsGate with useAccessRules + useManageableTypes (one query each, no per-row hooks)
export function useSettingsSearch(query: string): SettingsSearchHit[];
export function createRedirectRoute(params: { to: string | ((loc) => string) }): PluginRoute["element"];
```

`pluginRegistry` (`core/frontend-api/src/plugin-registry.ts`) indexes `settings.pages/sections` on register (throws on duplicate page id, duplicate section id within a page, or a section targeting a page id that never registers: warn in dev, hidden in prod). `useSlotExtensions` is not used, so the per-row memo rules in performance.md do not apply.

#### C. Settings shell (new package `core/settings-frontend`, pluginId `settings`)

- Registers one route `/settings/*` (pluginId prefix yields `/settings`), `title: "Settings"`, no `nav` (the navigation section renders the pinned bottom entry; if that section is not ready, give it `nav: { group: NavGroups.settings }` temporarily).
- Components: `SettingsShell` (two columns, `aside aria-label="Settings sections"`), `SettingsSectionNav` (groups with audience label, items 30px rows, current item accent + inset background), `SettingsSearchField` ("Search settings", placeholder "e.g. token, routing, retention"), `SettingsSearchResults` (hit rows show `Group / Item / Section > Field`), `SettingsPageFrame` (breadcrumb, h1, description, section cards), `SettingsEmptyState` ("No settings match"), `SettingsAccessDenied`.
- Routing: `/settings` -> first visible item (Personal > Profile for every signed-in user); `/settings/:group/:page/*` resolves page, then section-or-subroute; an item the caller cannot see renders the standard access-denied (never a blank page). Deep links survive the guard; unauthenticated -> `signInPathReturningTo` (`core/auth-common/src/routes.ts:34-42`).
- Search: client-side over `buildSettingsSearchIndex` of VISIBLE descriptors (instant, no RPC), 150ms debounce, keyboard: `/` focuses search, Up/Down/Enter navigates, Esc clears. Field-label hits deep-link with `#field-<id>`.
- Mobile: section nav collapses into a select at top.
- Retires `core/infrastructure-frontend` (shell moves into settings-frontend as the `infrastructure` page whose sections are contributed) and `InfrastructureTabsSlot`.

#### D. Backend registration and ⌘K (`command-backend` / `command-common`)

- `RegisterSearchProviderOptions` (`core/command-backend/src/registry.ts:79-102`) gains `settings?: { pages?: SettingsPageDescriptor[]; sections?: ContributedSettingsSection[] }`. The registry converts each page, section and field into palette results with `type: "setting"` (add to the `SearchResultSchema.type` enum, `core/command-common/src/index.ts:25`), `category: "Settings"`, `subtitle: "Settings / Organization / Secrets"`, `route: resolveSettingsPath(...)`. Access: `SettingsGate` is converted to `requiredAccessRules` + `manageCapability` (procedure gates resolved with `resolveProcedureGate`; `requiresAuth` -> authenticated-only; `inAnyTeam` -> new `requiresTeamMembership` flag on `SearchResultSchema`, honoured by `filterByAccessRules`).
- The palette's existing settings `commands` (list in 1.1) are replaced by these descriptors; action commands that are not pages stay commands (e.g. "Create user" -> `route: resolveSettingsPath({ page: accessSettingsPage, section: "users" }) + "?action=create"`).
- Palette UI (`core/command-frontend/src/components/SearchResultRow.tsx`) renders `setting` rows with a gear glyph and the breadcrumb subtitle; empty-query state lists "Settings" as one group of recent settings pages (recents owned by the navigation section).
- New authenticated, AI-projected proc in `command-common`: `findSettings` (see 2.5).

### 2.3 Secrets with "Used by"

Target page (mock `R3Settings.dc.html`): title "Secrets", subtitle "One list for health checks, automations, integrations and GitOps providers.", primary "Add secret", storage strip ("Storage: HashiCorp Vault · connected · checked 2 min ago" + "Change storage" -> Storage section), filter chips (All, Used by GitOps / Check / Automation / Integration, Not rotated in 90 days, Not used), table Name (mono) | Used by (chips `kind name`, linking to the object) | Owner | Last rotated (glyph + age + due/overdue), footer "Values are never shown here. Rotating a secret updates every place listed under Used by."

Backend design (platform defines, domain contributes, compute-on-read):

```ts
// core/secrets-common/src/usage.ts
export const SecretReferenceSchema = z.object({
  secretName: z.string(),
  sourceId: z.string(),               // "healthcheck" | "automation" | "integration" | "gitops" | "telemetry" ...
  kindLabel: z.string(),              // "Check", "Automation", "Integration", "GitOps"
  objectType: z.string(),             // qualified resource type, e.g. "healthcheck.healthcheck"
  objectId: z.string(),
  objectName: z.string(),
  href: z.string().optional(),        // resolved app path of the object
  fieldPath: z.string().optional(),   // e.g. "collectors[1].config.password" (never a value)
});
export const SecretUsageSchema = z.object({
  references: z.array(SecretReferenceSchema),
  /** Per secret name: references the caller may NOT see (never names them). */
  hiddenCounts: z.record(z.string(), z.number().int()),
  /** Sources skipped because the caller cannot read them at all. */
  inaccessibleSources: z.array(z.string()),
});

// core/secrets-backend/src/secret-reference.ts
export interface SecretReferenceContributor {
  sourceId: string;
  kindLabel: string;
  /** All references from this source, optionally narrowed to names. MUST read
   *  shared storage (state-and-scale) and split by what `principal` may read. */
  listReferences(context: { principal: AuthUser; secretNames?: string[] }): Promise<{
    accessible: boolean;
    visible: SecretReference[];
    hiddenCounts: Record<string, number>;
  }>;
}
export interface SecretReferenceExtensionPoint { contribute(contributor: SecretReferenceContributor, metadata: PluginMetadata): void; }
export const secretReferenceExtensionPoint = createExtensionPoint<SecretReferenceExtensionPoint>("secrets.secretReferenceExtensionPoint");
```

New procs in `secrets-common/src/rpc-contract.ts`:

- `getSecretUsage` - `{ secretNames?: string[] }` -> `SecretUsageSchema`; `access: [secretsAccess.secret.read]`; `meta.ai: { effect: "read", description: "List where secrets are used: health checks, automations, integrations and GitOps entities that reference each secret name. Check this before rotating or deleting a secret." }`. One call for the whole list (no per-row N+1).
- `deleteSecret` gains `force?: boolean`; without it, a secret with references (visible or hidden) is rejected with a `CONFLICT` listing the visible references + hidden count (dry-run style safety, ai-parity requirement 3).
- `getBackendConfig` output gains `lastCheck?: { ok: boolean; checkedAt: Date; message?: string }`, written by `testBackend` into the existing backend-config store (`secrets-backend/src/backend-config-store.ts`, shared DB) - drives "connected · checked 2 min ago".

Contributors (each owning backend, from its own `init`, using `collectSecretReferenceNames`; per-principal filtering via its own read verdict, mirroring `SystemSignalsContributor`):

| Source | Package | Reads | Filter |
|---|---|---|---|
| healthcheck | `core/healthcheck-backend` (new `src/secret-usage-contributor.ts`) | health-check configurations incl. collector configs (SQL prefilter `config::text LIKE '%secrets.%'`) | `healthcheck.healthcheck` read via auth `filterAccessibleIds` |
| automation | `core/automation-backend` (`src/secret-usage-contributor.ts`) | automation definitions (action configs + `secretEnv`) | automation read grants |
| integration | `core/integration-backend` | connection configs: `${{ secrets.NAME }}` references only (inline `__connref__` markers are internal, excluded) | `integration.read` |
| gitops | `core/gitops-backend` | existing `provenance.secret_refs` (no scan) | `gitops.provenance` read |
| telemetry | `core/telemetry-backend` | source configs, references only (`__tlsecret__` markers excluded) | `telemetry.source` grants |
| metricstream | `core/metricstream-backend` | scrape-target configs if they accept references (verify; internal markers excluded) | stream read |

`gitops.getSecretUsage` becomes a thin wrapper over the gitops contributor and is marked deprecated (`meta.ai: { coveredBy: "secrets.getSecretUsage" }`). The GitOps Secrets tab and `gitops.listSecrets/createSecret/rotateSecret/deleteSecret` are removed after one release (proxies deprecated now, `meta.ai.coveredBy` the `secrets.*` procs).

Frontend: `core/secrets-frontend` - `pages/SecretsSettingsPage.tsx` rebuilt as the `secrets` settings page; new `components/SecretUsageChips.tsx`, `components/SecretFilters.tsx` (+ `secretFilters.logic.ts`), `components/StorageStatusStrip.tsx`; `SecretsInventorySummary.tsx` (gradient + shadow + `animate-in`, violates Porcelain) removed; `SecretRow.tsx` restyled; `BackendConfigCard.tsx` moves into the Storage section. Rotation age uses `updatedAt`; "due/overdue" needs a policy (open question Q3). Owner column needs secret ownership (open question Q2); until decided, show "Created by".

### 2.4 Notifications: personal vs organization

| Surface | Group | Procs | Gate |
|---|---|---|---|
| Channels: which delivery channels reach ME, link/unlink OAuth, per-channel config, send test | Personal > Notifications > Channels | `getUserDeliveryChannels`, `setUserDeliveryPreference`, `getDeliveryOAuthUrl`, `unlinkDeliveryChannel`, `sendTestNotification` | `requiresAuth` |
| Subscriptions: what I want to hear about (systems, groups, incidents), inheritance | Personal > Notifications > Subscriptions | `getSubscriptions`, `subscribe`, `unsubscribe`, `resolveSubscriptionInheritance`, `listSubscriptionSpecs` | `requiresAuth` |
| Inbox | Bell (top bar) + `/notification/` (unchanged) | `getNotifications`, ... | `requiresAuth` |
| Delivery channels: enable/configure strategies (SMTP, Slack, ...) for the org | Organization > Notification routing > Delivery channels | `getDeliveryStrategies`, `updateDeliveryStrategy` | `procedure: NotificationApi.contract.getDeliveryStrategies` (-> `notification.admin`) |
| Health check defaults: platform-wide notification policy assignments inherit | Organization > Notification routing > Health check defaults (section contributed by healthcheck-frontend) | `healthcheck.getPlatformNotificationDefaults` / `setPlatformNotificationDefaults` | `procedure: HealthCheckApi.contract.setPlatformNotificationDefaults` for edit; read with configuration.read |
| Retention | Organization > Notification routing > Retention | `getRetentionSchema/Settings`, `setRetentionSettings` | `notification.admin`; fields from `settingsFieldsFromSchema(retentionSchema)` |
| Delivery log | Organization > Notification routing > Delivery log (sub-route `delivery-log`) | `getDeliveryAttempts` | `notification.admin` (also fixes today's ungated route, 1.2 #8) |

The old "Two pieces fit together: channels and subscriptions" explainer (`NotificationSettingsPage.tsx:~240`) becomes the Personal > Notifications page description. Delivery-channel cards (`components/StrategyCard.tsx`, `UserChannelCard.tsx`) are restyled (Porcelain) and split between the two pages. Note: the research report recommends routing config "next to operations" (`reports/Observability platform navigation patterns.md:27,52`); the brief places it under Organization; see Q6.

### 2.5 AI parity

1. **Discoverable:** new proc `command.findSettings` in `core/command-common/src/index.ts`: input `{ query?: string; group?: SettingsGroup }`, output `Array<{ path: string; breadcrumb: string; label: string; description: string; sections: { id; label; path; fields: string[]; tools: string[] }[] }>`, `userType: "authenticated"`, `meta.ai: { effect: "read", description: "Find where a setting lives in Settings (profile, notifications, teams and access, secrets, integrations, GitOps, telemetry sources, queue and cache, script packages, satellites, plugins) and which tools change it." }`, filtered by the caller's gates. This is the read tool that lists the pluggable parts available on THIS instance (ai-parity requirement 1); it hands back `aiTools` so the agent jumps straight to the editing tools and can give the user a deep link.
2. **Understandable:** `aiTools` on every section, validated: `scripts/check-ai-surface.logic.ts` gains a check that every `aiTools` name of every registered settings descriptor resolves to a registered tool (reuse `checkPlaceholders`). Add `command-backend` and `secrets-backend` to `HAND_AUTHORED_SOURCES` if they contribute guidance.
3. **Guidance** (`aiGuidanceExtensionPoint`): `secrets.managing` (secrets-backend): discover with `{{tool:secrets.listSecrets}}` + `{{tool:secrets.getSecretUsage}}`, never ask for or echo values, check usage before `{{tool:secrets.deleteSecret}}`/rotation, reference syntax `${{ secrets.NAME }}`, team users need `secrets.secret.use.manage` to reference. `settings.navigation` (contributed from `command-backend` if it may depend on ai-backend; otherwise from ai-backend core prompt sections, `core/ai-backend/src/prompt-sections.ts`): when the user asks "where do I change X", call `{{tool:command.findSettings}}` and answer with the path; personal vs organization semantics; never claim a setting does not exist without searching. Update `gitops` guidance/descriptions that point at `gitops.getSecretUsage`.
4. **Proposable / editable:** existing settings procs are single-object updates with before/after semantics already (e.g. `updateAnomalyConfig` "send the complete object back"). New: `secrets.deleteSecret` conflict-on-use with `force`. No new propose tool required; settings registry itself is read-only metadata.
5. `meta.ai` for every new proc (`getSecretUsage`, `findSettings`); `check:ai-exposure` covers it.

---

## 3. Work breakdown

Ordered. Sizes S (< 1 day), M (1-3 days), L (> 3 days).

### T1. Settings descriptor model in `@checkstack/common` - M
- Files: new `core/common/src/settings.ts`, `core/common/src/settings.test.ts`; export from `core/common/src/index.ts`.
- APIs: `SettingsGroups`, `SETTINGS_GROUP_META`, `SettingsGate`, `SettingsFieldDescriptor`, `SettingsSectionDescriptor`, `SettingsPageDescriptor`, `ContributedSettingsSection`, `defineSettingsPage`, `defineSettingsSection`, `resolveSettingsPath`, `settingsFieldsFromSchema`, `evaluateSettingsGate`, `buildSettingsSearchIndex`, `searchSettings` (shapes in 2.2 A).
- Tests: id validation and collision errors; `resolveSettingsPath` with section, sub-route params, field anchor; `evaluateSettingsGate` for global-rule holder, team-grant holder (manageCapability), team member (`inAnyTeam`), anonymous, `procedure` gate per `ProcedureGateKind` (global, typeScoped, open, create); `searchSettings` ranking (label > keyword > field > description), prefix match, diacritics, empty query.
- Docs: new `docs/src/content/docs/developer-guide/frontend/settings.md` (title/description, how to declare a page/section, gates, deep links, search fields, example). Regenerate docs index (T14).
- Changeset: `@checkstack/common` minor.

### T2. Frontend registry + shell package - L
- Files: `core/frontend-api/src/settings.ts` (+ export in `index.ts`), `core/frontend-api/src/plugin.ts` (`FrontendPlugin.settings`), `core/frontend-api/src/plugin-registry.ts` (index + validation), `core/frontend-api/src/settings-registry.test.ts`; `createRedirectRoute` in `core/frontend-api/src/utils.tsx` (or reuse the navigation section's redirect primitive, see section 4).
- New package `core/settings-frontend` (`package.json`, `tsconfig.json` extending frontend.json, `src/index.tsx`, `src/components/{SettingsShell,SettingsSectionNav,SettingsSearchField,SettingsSearchResults,SettingsPageFrame,SettingsEmptyState}.tsx`, `src/settings-route.logic.ts` + test for path resolution/fallback/denied, `src/settings-search.logic.ts` + test). Plus `settings-common` is NOT needed (descriptors in `@checkstack/common`).
- Wire into the app plugin list (`core/frontend/src/plugin-loader.ts` / build config wherever core plugins are enumerated), run `bun run typecheck:references:generate`.
- Storybook stories for any new `@checkstack/ui` primitives (e.g. `SettingsNavItem` if promoted to ui) per architecture rule.
- Performance: no infinite animations; highlight on anchor uses a static outline when `isLowPower`.
- Tests: route logic, registry collisions, gate evaluation hook with mocked access (test-utils-frontend).
- Docs: `developer-guide/frontend/settings.md` (shell), `developer-guide/frontend/routing.md` (settings pages are not `nav` routes; NavGroups `settings/platform/developer` deprecated), `developer-guide/frontend/extension-points.md`.
- Changesets: `@checkstack/frontend-api` minor, `@checkstack/settings-frontend` minor (new), `@checkstack/frontend` minor.

### T3. RLAC guard covers settings - S
- Files: `core/frontend-api/src/manage-capability-audit.ts` (+ test) audits `plugin.settings.pages[].descriptor.sections[].gate` and contributed sections: a gate on a `manage` rule of a team-scopable type needs `manageCapability` (or a `procedure` gate, which is drift-free by construction); `scripts/check-manage-capabilities.ts` reads settings registrations.
- Tests: audit cases for a settings section with manage rule and no capability; a procedure-gated section passes.
- Docs: `.claude/rules/rlac.md` mention settings sections (maintainer decision; rules file edit) and `developer-guide/frontend/settings.md`.
- Changeset: covered by T2 (`@checkstack/frontend-api`).

### T4. Palette + agent discovery (`command-*`) - M
- Files: `core/command-common/src/index.ts` (`SearchResultSchema.type` += `"setting"`, `requiresTeamMembership`, `findSettings` proc + output schema), `core/command-backend/src/registry.ts` (`settings` option, conversion, `filterByAccessRules` handles `requiresAuth`/team flag), `core/command-backend/src/router.ts` (`findSettings` handler using `searchSettings` over gate-filtered descriptors), tests `registry.test.ts`, `find-settings.test.ts` (global holder, team-scoped, anonymous, unknown query), `core/command-frontend/src/components/SearchResultRow.tsx` + `PaletteEmptyState.tsx`.
- AI: `meta.ai` on `findSettings`; guidance `settings.navigation`; add source to `HAND_AUTHORED_SOURCES` if guidance is contributed here; check `aiTools` names in `scripts/check-ai-surface.logic.ts` (+ test).
- Docs: `developer-guide/backend/command-palette.md` (settings results, `findSettings`), AI docs page listing tools if one exists.
- Changesets: `@checkstack/command-common`, `@checkstack/command-backend`, `@checkstack/command-frontend` minor.

### T5. Personal: Profile, Sessions and AI agents (auth) - M
- Files: `core/auth-common/src/settings.ts` (descriptors `profileSettingsPage`, `sessionsSettingsPage`, `accessSettingsPage`, `signInSettingsPage`), `core/auth-frontend/src/index.tsx` (settings registrations; old routes `/auth/profile`, `/auth/teams`, `/auth/settings` become redirects with `?tab=` -> section mapping: users->access/users, roles->access/roles, applications->access/applications, strategies->sign-in/strategies, mcp->sign-in/mcp), split `ProfilePage.tsx` into `settings/ProfileSettingsPage.tsx` and `settings/SessionsSettingsPage.tsx`; `ChangePasswordPage` keeps its route and is also the Password section.
- Backend: `core/auth-backend/src/index.ts:987-1037` switch commands to `settings` descriptors (keep "Create user" as a command to the new path).
- Callers: `LoginPage.tsx:510` `profileHref`, `TeamAccessEditor.tsx`, `automation-frontend/src/components/RunAsServiceAccountPicker.tsx:35`, `dashboard-frontend/src/components/GettingStartedChecklist.tsx` -> `resolveSettingsPath`.
- Tests: redirect mapping logic (`auth-settings-redirect.logic.test.ts`), e2e `profile.spec.ts`, `auth.spec.ts`, `permissions.spec.ts`, `automation.spec.ts:38`, `rlac-team-scoped.spec.ts`.
- Docs: `user-guide/reference/ui-tour.md`, `guides/manage-sessions-and-connected-apps.md`, `guides/connect-an-mcp-client.md`.
- Changesets: `@checkstack/auth-common`, `@checkstack/auth-frontend`, `@checkstack/auth-backend` minor (BREAKING: routes moved, redirects kept).

### T6. Organization: Teams and access, Sign-in (auth) - L
- Files: `core/auth-frontend/src/components/AuthSettingsPage.tsx` retired; new `settings/AccessSettingsPage.tsx` (sections Teams = `TeamsTab`, Users = `UsersTab`, Roles = `RolesTab`, Applications = `ApplicationsTab`), `settings/SignInSettingsPage.tsx` (Strategies = `StrategiesTab` minus registration, Registration section extracted, MCP = `McpServerTab`). Section gates: Teams `{ inAnyTeam: true, accessRule: authAccess.teams.read, manageCapability: { objectType: auth team type } }`; Users `{ procedure: AuthApi.contract.getUsers }`; Roles `{ procedure: getRoles }`; Applications `{ procedure: getApplications }`; Strategies/MCP `{ procedure: getStrategies / getMcpOAuthSettings }`; Registration `{ accessRule: authAccess.registration }`.
- Fields for search: role names are data, not fields; fields = "Allow registration", "Default role", "Client registration (DCR)", strategy names from `getStrategies` are dynamic so add keywords per known strategy (credential, GitHub, LDAP, SAML) in the descriptor.
- Remove `nav` from `/auth/settings` and `/auth/teams` (`index.tsx:225-253`).
- Tests: gate evaluation per section (team manager without global rule sees Teams only), e2e `rlac-team-scoped.spec.ts`, `permissions.spec.ts`.
- Docs: `user-guide/concepts/teams-and-access.md`, `guides/create-a-team.md`, `reference/api-keys.md`, `reference/authentication-strategies.md`, `guides/configure-saml-sso.md`, `guides/configure-ldap.md`.
- Changesets: `@checkstack/auth-frontend`, `@checkstack/auth-common` minor (BREAKING note).

### T7. Notifications split - M
- Files: `core/notification-common/src/settings.ts` (`notificationsSettingsPage` Personal, `notificationRoutingSettingsPage` Organization with `subRoutes: [{ path: "delivery-log" }]`, retention fields via `settingsFieldsFromSchema`), `core/notification-frontend/src/index.tsx` (remove `nav` at `:55-88`; old routes `/notification/settings`, `/notification/subscriptions`, `/notification/delivery-attempts` -> redirects; keep `/notification/` inbox), new `settings/PersonalNotificationsPage.tsx` (Channels from the user half of `NotificationSettingsPage.tsx`, Subscriptions from `NotificationSubscriptionsPage.tsx` / `NotificationSubscriptionsManager`), `settings/NotificationRoutingPage.tsx` (Delivery channels, Retention, Delivery log = `DeliveryAttemptsPage.tsx`); delete `NotificationSettingsPage.tsx`, `NotificationSubscriptionsPage.tsx` after move.
- Healthcheck contribution: `core/healthcheck-common/src/settings.ts` exports `healthcheckNotificationDefaultsSection = defineSettingsSection({ pageId: "notification-routing", ... gate: { procedure: HealthCheckApi.contract.getPlatformNotificationDefaults } })`; `core/healthcheck-frontend/src/index.tsx` registers it with a body extracted from `PlatformDefaultsDialog.tsx` (`settings/PlatformNotificationDefaultsSection.tsx`); `AssignmentPanels.tsx:248` keeps the dialog but adds "Edit in Settings" link.
- Backend: `core/notification-backend/src/index.ts:~262` commands -> descriptors; `healthcheck-backend` registers its section descriptor.
- Tests: section gating (non-admin sees only Personal), e2e `notification.empty.spec.ts`, healthcheck defaults section render with read-only vs manage.
- Docs: `developer-guide/backend/notifications/delivery.md`, `notifications/strategies.md`, `user-guide/troubleshooting/notifications.md`, `ui-tour.md`.
- Changesets: `@checkstack/notification-common/-frontend/-backend`, `@checkstack/healthcheck-common/-frontend/-backend` minor.

### T8. Secret usage platform API - L
- Files: `core/secrets-common/src/usage.ts` (+ export), `core/secrets-common/src/rpc-contract.ts` (`getSecretUsage`, `deleteSecret.force`, `getBackendConfig.lastCheck`), `core/secrets-backend/src/secret-reference.ts` (extension point + aggregator `aggregateSecretUsage({ contributors, principal, secretNames })`, failure of one contributor isolated, reported in `inaccessibleSources`), `core/secrets-backend/src/index.ts` (register point, export), `core/secrets-backend/src/router.ts` (handlers; `deleteSecret` conflict), `core/secrets-backend/src/backend-config-store.ts` (`lastCheck` persistence; no migration if stored as JSON config, else NEW drizzle migration via `generate`).
- Contributors: `core/healthcheck-backend/src/secret-usage-contributor.ts`, `core/automation-backend/src/secret-usage-contributor.ts`, `core/integration-backend/src/secret-usage-contributor.ts`, `core/gitops-backend/src/secret-usage-contributor.ts` (+ `gitops.getSecretUsage` delegates; `meta.ai.coveredBy`), `core/telemetry-backend/src/secret-usage-contributor.ts`, optional metricstream.
- Index check (optimization rule): healthcheck/automation scans are one query each per call; add a GIN or expression index only if measured; no pod-local cache. State-and-scale answers for the PR: lives in each plugin's Postgres tables (compute-on-read); same on every pod; no duplication (gitops keeps its existing `secret_refs`).
- Tests: aggregator (merging, hidden counts, contributor throw -> inaccessible), each contributor (reference found in nested config and `secretEnv`, internal markers ignored, principal without read gets hidden count not names), `deleteSecret` conflict + force, router authz (`secret.read` required), `ai-exposure.test.ts` update.
- AI: `meta.ai` on `getSecretUsage`; guidance `secrets.managing`; update `deleteSecret` and gitops descriptions; `HAND_AUTHORED_SOURCES` += secrets-backend.
- Docs: `user-guide/reference/secret-encryption.md` (Used by, delete safety), `developer-guide/backend/` new section "Reporting secret references" (extension point contract + example), `user-guide/concepts/gitops.md`.
- Changesets: `@checkstack/secrets-common`, `@checkstack/secrets-backend`, `@checkstack/healthcheck-backend`, `@checkstack/automation-backend`, `@checkstack/integration-backend`, `@checkstack/gitops-backend`, `@checkstack/gitops-common`, `@checkstack/telemetry-backend` minor (BREAKING: `deleteSecret` rejects in-use secrets without `force`).

### T9. Secrets page + GitOps tab retirement - M
- Files: `core/secrets-common/src/settings.ts` (`secretsSettingsPage`, sections `list` gate `{ procedure: SecretsApi.contract.listSecrets }`, `storage` gate `{ procedure: getBackendConfig }`, keywords "vault, credentials, token, password, api key, rotate", `legacyPaths: [{ from: "/secrets/" }, { from: "/gitops/", query: { tab: "secrets" } }]`), `core/secrets-frontend/src/index.tsx`, `pages/SecretsSettingsPage.tsx` rebuilt, new `components/SecretUsageChips.tsx`, `SecretFilters.tsx`, `secretFilters.logic.ts` (+ test: used-by kind, not used incl. hidden counts, rotation age buckets), `StorageStatusStrip.tsx`; remove `SecretsInventorySummary.tsx`; `core/secrets-backend/src/index.ts:~199` commands -> descriptor.
- GitOps: `core/gitops-frontend/src/pages/GitOpsPage.tsx` drops the Secrets tab (`:16,47-49`), delete `components/SecretList.tsx`, `SecretEditor.tsx`, `SecretRotateDialog.tsx`; add a "Secrets used by GitOps" link to `/settings/organization/secrets?usedBy=gitops`.
- Access transition: see Risks R3 / Q1.
- Tests: e2e `secrets.spec.ts`, `gitops.empty.spec.ts`; logic tests above.
- Docs: `user-guide/reference/secret-encryption.md`, `concepts/gitops.md`, `guides/gitops-quickstart.md`.
- Changesets: `@checkstack/secrets-frontend`, `@checkstack/gitops-frontend` minor (BREAKING: GitOps Secrets tab removed).

### T10. Organization: Integrations, GitOps, Telemetry sources - M
- Files: `core/integration-common/src/settings.ts` (`subRoutes: [{ path: ":providerId" }]`, gate `{ procedure: IntegrationApi.contract.listProviders }`, keywords "webhook, jira, teams, webex, slack, connection, credentials, AI model"), `core/integration-frontend/src/index.tsx` (routes -> settings page + redirects `/integration/`, `/integration/connections/:providerId`), `pages/IntegrationsLandingPage.tsx`, `ProviderConnectionsPage.tsx` (internal links), `core/automation-frontend/src/editor/action-leaf-cards.tsx` (link); `core/integration-backend/src/index.ts:~136`.
- `core/gitops-common/src/settings.ts` (`gitopsSettingsPage` providers/status; `kindRegistrySection = defineSettingsSection({ pageId: "developer", ... })`), `core/gitops-frontend/src/index.tsx` (remove `nav`, redirects `/gitops/`, `/gitops/kinds`), `GitOpsPage.tsx` tabs -> sections; `core/gitops-backend/src/index.ts:~120-136`.
- `core/telemetry-common/src/settings.ts` (gate `{ accessRule: telemetryAccess.read, manageCapability: { objectType: telemetryResourceTypes.source } }`), `core/telemetry-frontend/src/index.tsx:35-52` (redirect `/telemetry/sources`), `pages/SourcesPage.tsx`; `StreamSourcesSection` stays embedded on stream pages.
- Tests: e2e `integration.spec.ts`, `gitops.empty.spec.ts`; manage-capability audit passes for telemetry.
- Docs: `developer-guide/backend/telemetry-sources.md`, `backend/gitops/entity-kinds.md`, `user-guide/reference/gitops-kinds.md`, `ui-tour.md`.
- Changesets: integration/gitops/telemetry common+frontend+backend minor.

### T11. Platform: Queue and cache, Script packages, Satellites, Plugins, Developer tools - M
- Queue and cache: `core/infrastructure-common/src/settings.ts` (`infrastructureSettingsPage`, no sections of its own), `core/queue-common/src/settings.ts` + `core/cache-common/src/settings.ts` (`defineSettingsSection({ pageId: "infrastructure", gate: { procedure: QueueApi.contract.getConfiguration } })` etc.), `core/queue-frontend/src/index.tsx`, `core/cache-frontend/src/index.tsx` (settings sections replacing `InfrastructureTabsSlot` extensions; `QueueInfrastructureTab`/`CacheInfrastructureTab` receive `canManage`), delete `core/queue-frontend/src/components/UserMenuItems.tsx`, `queueRoutes.config`; retire `core/infrastructure-frontend` (redirect `/infrastructure/config?tab=queue.infrastructure.tab` -> `/settings/platform/infrastructure/queue`) and deprecate `InfrastructureTabsSlot` (keep exported one release, BREAKING note).
- Script packages: `core/script-packages-common/src/settings.ts` (sections packages/registry/storage gate `scriptPackagesAccess.manage`, sandbox gate `scriptSandboxAccess.manage`, `settingsFieldsFromSchema` over the sandbox policy schema in `core/common/src/sandbox-policy.ts`), `core/script-packages-frontend/src/index.tsx`, pages merged; `core/script-packages-backend/src/index.ts:~459` and `audit-runner.ts:182` (new path; old path redirects).
- Satellites: `core/satellite-common/src/settings.ts`, `core/satellite-frontend/src/index.tsx`, `core/satellite-backend/src/index.ts:~194`, `connection-notifications.ts:52`.
- Plugins: `core/pluginmanager-common/src/settings.ts` (`subRoutes: install, events`), `core/pluginmanager-frontend/src/index.tsx`, `InstalledPluginsPage.tsx`, `InstallPluginPage.tsx` links.
- Developer tools: `core/api-docs-common/src/settings.ts` (page `developer`, section `api`), `core/api-docs-frontend/src/index.tsx` (move `apiDocsRoutes` out of the frontend into common if needed for redirects), gitops kind registry section from T10.
- Tests: e2e `cache.spec.ts`, `queue.empty.spec.ts`, `infrastructure.empty.spec.ts`, `script-packages.spec.ts`, `satellite.spec.ts`, `pluginmanager.spec.ts`, `apidocs.spec.ts`.
- Docs: `developer-guide/frontend/infrastructure-config.md` (rewrite as "contributing a settings section"; keep file path, update content), `backend/script-packages.md`, `security/script-sandbox.md`, `user-guide/concepts/satellites.md`, `guides/connect-a-satellite.md`, `troubleshooting/plugins.md`, `tooling/sdk.md`.
- Changesets: queue, cache, infrastructure, script-packages, satellite, pluginmanager, api-docs packages minor (BREAKING: `InfrastructureTabsSlot` deprecated, routes moved).

### T12. Personal: Appearance (theme, density, performance, tips) - S
- Files: `core/theme-common/src/settings.ts` (`appearanceSettingsPage` sections theme/density/performance, gate `requiresAuth` for theme persistence, density/performance visible to all), `core/tips-common/src/settings.ts` (section `tips` on page `appearance`), `core/theme-frontend/src/index.tsx` + new `settings/AppearanceSettingsPage.tsx` reusing `ThemeModeSelector.tsx`; `core/tips-frontend/src/index.tsx` section body (reset tips via `useResetAllTips`). User-menu toggles stay as quick toggles; add "All settings" link in the account menu.
- Tests: appearance page renders for anonymous (no theme persistence) vs signed in.
- Docs: `ui-tour.md`.
- Changesets: theme/tips common+frontend minor.

### T13. About and account menu - S
- `core/about-frontend/src/index.tsx`: keep `/about/` and user-menu entry; settings shell footer link.
- Account menu (owned by navigation section) gains "Settings" and "Profile" deep links.
- Changeset: `@checkstack/about-frontend` patch.

### T14. Cleanup, docs index, NavGroups - S
- Remove `NavGroups.settings`, `.platform`, `.developer` usage from core plugins; keep the constants exported, `@deprecated`, so third-party plugins still compile (`core/frontend-api/src/nav-groups.ts`).
- Regenerate `core/ai-backend/src/generated/docs-index.ts` (`bun run generate:docs-index`) + patch changeset for `@checkstack/ai-backend`.
- Run `bun run lint`, `bun run typecheck`, `bun run test`, `bun run check:ai-exposure`, `bun run check:ai-surface`, `bun run check:manage-capabilities`, `bun run typecheck:references:generate` (new package, new deps).

---

## 4. Cross-team dependencies

- **Navigation / app shell section** (sidebar, top bar, breadcrumbs, redirects): must provide (a) the pinned bottom "Settings" sidebar entry, (b) a generic legacy-route redirect primitive (if they ship one, T2 uses it instead of `createRedirectRoute`), (c) the IA-tree breadcrumb component (settings pages feed it `Settings / <Group> / <Item>`), (d) hiding the time-range picker on `/settings/*`, (e) recents for the palette. T2 can land behind the existing sidebar with a temporary `nav` entry.
- **Command palette (⌘K) section**: owns `SearchDialog` restyle and ranking; this section adds `type: "setting"` results and `command.findSettings` (T4). Agree on the `SearchResultSchema` change before either lands.
- **Design system / tokens section**: Porcelain tokens, `PageLayout` without aurora, `Tabs`/section-nav primitives, glyphs (status glyph for rotation due/overdue). T2 and T9 need the 32px controls, 30/34px nav rows, opaque `bg-surface` cards.
- **System page / Configure tabs section**: per-object config (health-check retention, anomaly config, status-page domains) stays beside the working view; settings search lists them only as jump entries. They need to expose stable deep links for those editors so `findSettings` can return them.
- **Monitors > Anomalies section**: anomaly rules page is where anomaly config lives; not in Settings.
- **Automations section**: AI memories/skills move under Automations; Settings only links to them.
- Must land first inside this section: T1 -> T2 -> T3 -> (T4, T5..T13 in parallel); T8 before T9.

## 5. Risks, migration and backwards compatibility

- **R1 Old URLs.** Every moved route keeps a redirect for at least two minor releases: `/auth/settings[?tab=]`, `/auth/teams`, `/auth/profile`, `/notification/settings`, `/notification/subscriptions`, `/notification/delivery-attempts`, `/secrets/`, `/gitops/[?tab=secrets]`, `/gitops/kinds`, `/integration/`, `/integration/connections/:providerId`, `/telemetry/sources`, `/infrastructure/config[?tab=]`, `/script-packages/`, `/script-packages/sandbox`, `/satellite/`, `/pluginmanager/`, `/pluginmanager/install`, `/pluginmanager/events`, `/api-docs/`. Notification rows already store old URLs (`satellite-backend/src/connection-notifications.ts:52`, `script-packages-backend/src/audit-runner.ts:182`), so these redirects are effectively permanent. Keep the old `createRoutes` entries in each `*-common` (marked `@deprecated`) so `resolveRoute` callers in third-party code still compile.
- **R2 Plugin API breaks (BREAKING notes, minor bumps):** `InfrastructureTabsSlot` deprecated then removed; `NavGroups.settings/platform/developer` deprecated; `FrontendPlugin.settings` added; `SearchResultSchema.type` gains `"setting"` (consumers switching exhaustively on `type` break); `secrets.deleteSecret` rejects in-use secrets without `force`; `gitops.listSecrets/createSecret/rotateSecret/deleteSecret/getSecretUsage` deprecated (removed one release later); GitOps Secrets tab removed.
- **R3 Access-rule mismatch on secrets.** Users who manage secrets only through `gitops.secret.manage` lose that ability when the GitOps tab goes. Options: (a) one-time role migration copying `gitops.secret.*` grants to `secrets.secret.*` (auth-backend owns role rows; a NEW auth migration, append-only), (b) make the Secrets page gate `anyAccessRule: [secrets.secret.manage, gitops.secret.manage]` for one release with a deprecation banner. Recommend (a) + (b) for the transition release. See Q1.
- **R4 Information leak via "Used by".** References reveal object names; contributors must filter by the caller's read verdict and only count the rest (`hiddenCounts`). A secret with only hidden references must NOT show "Not used" (it would invite deletion); show "Used by 2 items you cannot see". Behavioral tests per contributor (rlac rule: handler-enforced authz needs pure-function tests) and `accessNote` on `getSecretUsage`.
- **R5 Scan cost.** Compute-on-read scans health-check configs and automations on each Secrets page load. Mitigation: SQL prefilter on `'%secrets.%'`, single call for all names, measure before any index or shared-cache entry (optimization rule); never a pod-local cache.
- **R6 RLAC drift.** New registration surface must be in `check:manage-capabilities` (T3) or a team manager could lose Teams / Telemetry sources. Prefer `procedure` gates.
- **R7 Lazy pages and search.** Field-label search only covers fields declared in descriptors (or derived from zod schemas); dynamic, data-driven fields (strategy configs from JSON schema at runtime) are only searchable by keywords. Document the limitation.
- **R8 E2E churn.** ~22 specs navigate to old paths; redirects keep most passing, but selectors on tab names ("Auth Settings", "Your Subscriptions", Infrastructure tab ids) change.
- **R9 Mixed personal/admin pages for anonymous instances.** Appearance must still work when anonymous browsing is enabled (theme toggles in navbar today); gate theme persistence only.

## 6. Open questions for the maintainer

1. Secrets access: migrate `gitops.secret.*` role grants to `secrets.secret.*` with a NEW auth migration, or keep both rules as an OR gate for a release (R3)?
2. Secret **Owner** column (mock shows a team): add team ownership to secrets (new `owner_team_id` in the secrets metadata store + `instanceAccess` making `secrets.secret` team-scopable, which changes who can rotate), or show "Created by" only?
3. Rotation policy ("due"/"overdue", filter "Not rotated in 90 days"): fixed 90-day default, a per-secret `rotateEveryDays`, or drop from v1? For Vault (read-through) `updatedAt` may not reflect rotation in Vault; is the Vault metadata reliable enough?
4. Personal "API tokens" (mock): no personal tokens exist today; only org-level Applications. Build personal access tokens (new auth feature, separate plan) or label the item "Sessions and AI agents" as proposed?
5. MCP server settings: under Organization > Sign-in (proposed) or a separate Organization > "AI assistant" page that also links model connections (integrations) and Automations > Assistant?
6. Notification routing under Organization (brief) vs next to Incidents/operations (research report lines 27, 52)? Proposal keeps it in Settings but adds an "Edit routing" link from incident and health-check surfaces.
7. Delete `core/infrastructure-frontend` outright (its page becomes a settings page in settings-frontend) or keep the package as the owner of the `infrastructure` page id? Proposal: keep `infrastructure-common` for the descriptor, delete `infrastructure-frontend`.
8. Should `deleteSecret` hard-block on hidden references the caller cannot see (safer) or only on visible ones with `force` overriding both?
9. Telemetry sources are team-scoped working objects rather than settings; confirm they belong in Settings (brief) and not in Explore > Signals > Sources.
10. Keep theme/density/performance quick toggles in the account menu after Appearance exists, or move them entirely?
