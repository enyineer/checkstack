> [!NOTE]
> Section of the Porcelain redesign plan. Where it disagrees with [PLAN.md](../PLAN.md) section 2 (binding decisions and maintainer answers), PLAN.md wins. Notably: no user-facing toggle, flat URLs, no tree test.

# 06 - Delivery: rollout, tests, guards, docs, AI parity, changesets, plugin authors, validation

Scope: the cross-cutting work that keeps the Porcelain redesign consistent and shippable. This section does not design the shell, Home, system page, Signals or Settings (other sections do); it defines how those land: the rollout mechanism, the phase plan and its parallelism, the test and CI-guard changes, docs, AI parity, changesets, third-party plugin migration and usability validation.

All paths are relative to the repo root `/Users/nicoenking/Development/Projects/node/checkstack/.claude/worktrees/checkstack-design-navigation-2c2c1a`.

---

## 1. Current state

### 1.1 Shell structure (how feasible are two shells side by side?)

- The whole authenticated chrome is ONE layout route, `AppShellLayout`, `core/frontend/src/App.tsx:305-375`. It renders `GlobalShortcuts`, `AmbientBackground` (`:312`), `InstanceNamespaceBanner` (`:314`), `AnnouncementBanner` (`:315`), a `backdrop-blur-sm` header (`:316-320`, blur only when not `isLowPower`), the logo + `<h1>Checkstack</h1>` (`:332-340`), the three navbar slots (`NavbarLeftSlot :342`, `NavbarCenterSlot :346`, `NavbarRightSlot :353`), `Sidebar` (`:358`) and `<Outlet/>` inside `max-w-7xl` (`:366-367`).
- Plugin routes are shell-agnostic: `AppContent` (`App.tsx:377-453`) maps `pluginRegistry.getAllRoutes()` into `<Route>`s under the layout route (`:422-449`); standalone routes render outside it (`:407-420`). Every plugin page renders through `<Outlet/>`, so swapping the layout component does not touch any page. This is the key fact that makes an opt-in shell cheap.
- Home is special-cased: `HomeRoute` (`App.tsx:462-471`) renders the first `HomePageSlot` filler (dashboards plugin, `core/dashboards-frontend/src/index.tsx:51`) or the stacked `DashboardSlot` sections.
- Unknown paths: catch-all `path="*"` renders `NotFound` (`App.tsx:445-448`). There is NO redirect mechanism anywhere in the router or in `PluginRoute` (`core/frontend-api/src/plugin.ts:184-225`, fields: `route`, `title`, `accessRule`, `manageCapability`, `nav`, `standalone`, `load|element`).
- Providers: `ThemeProvider` (storage key `checkstack-ui-theme`) + `DensityProvider` wrap everything (`App.tsx:615-627`); `PerformanceProvider` inside (`:601`).
- Route URLs are always `/{pluginId}/...`: `createRoutes` (`core/common/src/routes.ts:65-104`) + auto-prefix (documented in `docs/src/content/docs/developer-guide/frontend/routing.md`, section "Auto-Prefixing"). 26 `createRoutes(` call sites across `core/*-common/src`.
- Backend code emits app deep links with `resolveRoute` in 27 files (notifications, command palette, AI view links), e.g. `core/healthcheck-backend/src/health-notification-content.ts`, `core/incident-backend/src/notifications.ts`, `core/maintenance-backend/src/notifications.ts`, `core/anomaly-backend/src/notification.ts`, `core/dependency-backend/src/notifications.ts`, `core/satellite-backend/src/connection-notifications.ts`, `core/script-packages-backend/src/audit-runner.ts`, `core/dashboards-backend/src/ai/view-links.ts:33`. Those links live on in emails, Slack, Jira and bookmarks, so every old URL must keep resolving indefinitely.

### 1.2 Navigation registration today

- `NavEntry` (`core/frontend-api/src/plugin.ts:135-181`): `group: string`, `icon`, `label?`, `order?`, `accessRule?`, `manageCapability?`, `isVisible?`.
- `NavGroups` (`core/frontend-api/src/nav-groups.ts:8-23`): Monitoring, Response, Telemetry, Automation & AI, Settings, Platform, Developer; `NAV_GROUP_ORDER` (`:28-36`); `NAV_GROUPS_COLLAPSED_BY_DEFAULT` (`:43-46`). Unknown groups are appended alphabetically, i.e. a catch-all bucket is allowed by design.
- Sidebar: `core/frontend/src/components/Sidebar.tsx` (357 lines, `<nav aria-label="Primary">` at `:215`, Docs link `:312`, collapse state in localStorage `GROUP_STATE_KEY` `:87-96`) + pure logic `Sidebar.logic.ts` (`selectNavGroups :54`, `selectActiveNavPath :140`, `parseGroupCollapseOverrides :171`, `isGroupCollapsed :196`) tested by `Sidebar.logic.test.ts` (323 lines).
- 31 `nav` registrations in 25 frontend packages (from `grep "nav: {"`):

| Package `src/index.tsx` | Current group(s) |
|---|---|
| announcement-frontend | Response |
| ai-frontend (3: chat, memory, skills; `core/ai-frontend/src/index.tsx:14-52`) | Automation & AI |
| auth-frontend (2) | Settings |
| api-docs-frontend | Developer |
| automation-frontend | Automation & AI |
| catalog-frontend | Monitoring |
| dashboards-frontend | Monitoring |
| dependency-frontend | Monitoring |
| gitops-frontend (2) | Developer, Platform |
| healthcheck-frontend | Monitoring |
| incident-frontend | Response |
| infrastructure-frontend | Platform |
| maintenance-frontend | Response |
| integration-frontend | Platform |
| logstream-frontend | Telemetry |
| metricstream-frontend | Telemetry |
| notification-frontend (2) | Settings |
| pluginmanager-frontend | Platform |
| satellite-frontend | Platform |
| script-packages-frontend (2) | Developer |
| secrets-frontend | Settings |
| slo-frontend | Monitoring |
| telemetry-frontend | Telemetry |
| status-page-frontend | Response |
| tracestream-frontend | Telemetry |

  `anomaly-frontend` has no nav entry (the new Anomalies page is net-new). `plugins/` contains NO `*-frontend` packages today (all are backend/common), so every in-repo nav change is under `core/`; third-party frontends exist only outside the repo.
- Orphan config routes (`/x/config`) in common route files: `catalog-common/src/routes.ts:8`, `infrastructure-common/src/routes.ts:7`, `healthcheck-common/src/routes.ts:7-9` (+ `/config/create`, `/config/:configId/edit`), `incident-common/src/routes.ts:31`, `maintenance-common/src/routes.ts:32`, `queue-common/src/routes.ts:7`, `slo-common/src/routes.ts:27-28`.

### 1.3 Shell slots used as a headless mount point

`NavbarRightSlot` / `NavbarLeftSlot` are used not only for visible chrome but as an app-root mount for headless singletons. A new top bar that drops these slots would silently break them:

| Contribution | File | Visible? |
|---|---|---|
| `incident.mention-registrar` | `core/incident-frontend/src/index.tsx:105` | headless |
| `theme.navbar.synchronizer` | `core/theme-frontend/src/index.tsx:43` | headless |
| `theme.navbar.toggle`, `theme.navbar.performance.toggle` | `core/theme-frontend/src/index.tsx:49,55` | visible (logged-out only) |
| `tips.navbar.synchronizer` | `core/tips-frontend/src/index.tsx:28` | headless |
| `auth.navbar.action` (login/avatar) | `core/auth-frontend/src/index.tsx:286` | visible |
| `auth.onboarding-guard` (in `NavbarLeftSlot`) | `core/auth-frontend/src/index.tsx:296` | headless |
| `notification.navbar.bell` | `core/notification-frontend/src/index.tsx:99` | visible |
| `maintenance` navbar extension | `core/maintenance-frontend/src/index.tsx:100` | headless registrar |
| `command.navbar.search` (`NavbarCenterSlot`) | `core/command-frontend/src/index.tsx:23` | visible |
| `UserMenuItemsSlot` fillers | theme-frontend `:23,30,37`, tips-frontend `:35`, about-frontend `:24`, auth-frontend `:290` | visible |

Slot definitions: `core/frontend-api/src/slots.ts:85-122`.

### 1.4 Command palette (the future ⌘K search)

Backend commands are registered per plugin with `registerSearchProvider` (example `core/secrets-backend/src/index.ts:192-205`: `id`, `title`, `subtitle`, `iconName`, `route`, `requiredAccessRules`). Registering plugins: announcement, auth, automation, catalog, dashboards, dependency, gitops, healthcheck, incident, integration, maintenance, notification, satellite, script-packages, secrets, slo, status-page (`core/*-backend/src/index.ts`), registry in `core/command-backend/src/registry.ts`. Comments in several of them say "so the sidebar destination is reachable from Cmd+K" (`status-page-backend/src/index.ts:199`, `gitops-backend/src/index.ts:117`, `notification-backend/src/index.ts:255`, `dependency-backend/src/index.ts:192`, `satellite-backend/src/index.ts:188`, `script-packages-backend/src/index.ts:453`, `secrets-backend/src/index.ts:193`). Commands carry no IA location, so search results cannot show "Settings / Organization / Secrets".

### 1.5 Styling baseline (what the "banned classes" guard would find today)

Counts over `core/*-frontend/src`, `core/ui/src`, `core/frontend/src`, non-test `.ts/.tsx` (measured with grep, this branch):

| Pattern | Files | Hits |
|---|---|---|
| Tailwind palette colours (`bg-violet-500`, `text-sky-400`, ...) | 10 | 65 |
| Hex literals `#rrggbb` | 5 | 18 |
| `bg-gradient-to*` | 68 | 79 |
| `backdrop-blur` | 6 | 12 |
| `shadow-sm/md/lg/xl/2xl` | 54 | 64 |
| `aurora` | 10 | 46 |
| `border-l-2/4` | 9 | 15 |
| `uppercase` | 47 | 87 |
| `animate-pulse/spin/ping/bounce` | 21 | 37 |
| `(bg|text|border|ring)-primary` | 116 | 308 |
| `AmbientBackground` | 3 | 8 |

Palette-colour files: `api-docs-frontend/src/ApiDocsPage.tsx`, `dependency-frontend/src/components/DependencyMapPage.tsx`, `dependency-frontend/src/components/canvas/SystemNode.tsx`, `signal-frontend/src/useSignal.ts`, `slo-frontend/src/components/{StreakCounter,AttributionChart,DowntimeTimeline}.tsx`, `ui/src/components/{AnimatedNumber,StrategyConfigCard,TerminalFeed}.tsx`. Hex files: `dependency-frontend/src/components/canvas/dependencyEdge.logic.ts`, `ui/src/components/CodeEditor/editorTheme.ts`, `ui/src/components/TerminalFeed.tsx`, `ui/src/components/DynamicForm/FormField.tsx`, `ui/src/components/ColorPicker.tsx`. Aurora files: `about-frontend/src/AboutHero.tsx`, `dashboards-frontend/src/lib/palette.ts`, `healthcheck-frontend/src/components/HealthCheckLatencyChart.tsx`, `metricstream-frontend/src/components/ExemplarLane.tsx`, `secrets-frontend/src/components/SecretsInventorySummary.tsx`, `ui/src/components/{AmbientBackground,Page}.tsx`, `ui/src/components/charts/{TimeSeriesChart,RadialGauge,index}.ts(x)`. Blur files: `command-frontend/src/components/SearchDialog.tsx`, `dependency-frontend/.../DependencyMapPage.tsx`, `.../canvas/SystemNode.tsx`, `frontend/src/App.tsx`, `ui/src/components/CodeEditor/CodeEditor.tsx`, `ui/src/components/CommandPalette.tsx`.

Tokens today: `core/ui/src/themes.css` (349 lines): `--primary: 262 83% 58%` violet (`:11`), `--aurora-1..3` (`:92-94`), `--status-ok/warn/down/unknown/info` (`:105-119`, info is blue), density vars `--d-*` (`:130-161`). Tailwind maps them in `core/ui/tailwind.config.js` and the published preset `core/frontend/tailwind-preset.js`.

Module Federation fact that matters for tokens: `@checkstack/ui` is NOT a shared singleton; it is bundled per consumer (`core/frontend/vite.config.ts:139-152` comment) and only `react`, `react-dom`, `react-router`, `@tanstack/react-query`, `@checkstack/frontend-api` (+ the editor) are shared (`:114-134`). A runtime-installed plugin therefore ships its own compiled Tailwind classes built from the preset. CSS variable VALUES are global (host `themes.css`), so remapping a token's value restyles old remotes, but REMOVING or RENAMING a token/utility breaks them.

### 1.6 Existing lint rules and CI guards

Custom ESLint rules in `scripts/eslint-rules/` (plugin `checkstack-plugin.mjs`): `enforce-architecture-deps`, `enforce-package-metadata`, `no-direct-health-run-insert`, `no-direct-role-membership-writes`, `no-direct-rpc-in-components`, `no-direct-system-status-read`, `no-eslint-disable-any`, `no-extraneous-runtime-deps`, `no-inline-detail-card-chrome` (error, scoped to 7 card files, `eslint.config.mjs` "Detail-card chrome drift guard" block), `no-mutation-in-deps`, `no-pod-local-entity-state` (warn), `no-shared-process-test-pollution`, `no-state-seed-in-effect` (warn), `no-unguarded-animation` (warn, frontend + ui, stories excluded), `no-unmanaged-entity-state` (warn), `prefer-gated-mutation` (warn, automation pages only). `eslint.config.mjs` ignores `**/*.test.ts*`, `docs/**`, `.claude/worktrees/**`.

Root scripts (`package.json` "scripts") and the CI step that runs them (`.github/workflows/pr-checks.yml`, Typecheck job):

| Script | CI line | Touched by redesign? |
|---|---|---|
| `generate:sdk:check` | `pr-checks.yml:49` | Only if new contract procs (UI preference, starred/recent, triage ack) change the SDK surface: yes, needs a `*-common` changeset |
| `generate:docs-index:check` | `:57` | Yes, every docs edit |
| `generate:release-version:check` | `:65` | Indirect (release bump) |
| `check:manage-capabilities` (`scripts/check-manage-capabilities.ts`, 195 lines; pure audit `core/frontend-api/src/manage-capability-audit.ts`) | `:75` | Yes: reads `route.nav.manageCapability`; must read the new IA metadata |
| `check:ai-exposure` (`scripts/check-ai-exposure.ts`) | `:82` | Yes: every new proc needs `meta.ai` |
| `check:ai-surface` (`scripts/check-ai-surface.ts` + `.logic.ts`, `HAND_AUTHORED_SOURCES`) | `:89` | Yes if a new backend registers hand tools/guidance (Home triage) |
| `typecheck` (= `typecheck:references:check && tsgo -b`) | `:115-119` | Yes: new `@checkstack/*` deps need `typecheck:references:generate` |
| `lint` (`eslint .`) | `:148-152` | Yes: new rule(s) |
| `deps:check`, `audit:overrides:check` | `:210-214` | Only if new deps (fonts, storybook test-runner) |
| `test` (`scripts/run-tests.ts`) | Test job `:265` | Yes |
| e2e (`bun run test:e2e`, sharded) | `:648` | Yes |

### 1.7 Frontend unit tests

`bun:test` files under `src/` (count): ui 56, healthcheck-frontend 23, automation-frontend 18, catalog-frontend 15, telemetry-frontend 12, logstream-frontend 12, dashboards-frontend 11, auth-frontend 10, frontend-api 9, frontend 8, status-page-frontend 7, metricstream-frontend 7, ai-frontend 7, tracestream-frontend 6, notification-frontend 6, maintenance-frontend 6, dependency-frontend 5, dashboard-frontend 4, slo/script-packages/satellite/incident-frontend 3 each, pluginmanager/gitops/api-docs/announcement-frontend 2 each, theme/secrets/queue/integration/cache/anomaly/about-frontend 1 each, tips/test-utils/signal/infrastructure/command-frontend 0. Only 19 are `.test.tsx` (render tests); the codebase convention is pure `*.logic.ts` + `*.logic.test.ts` (e.g. `Sidebar.logic.ts`, `UserMenu.logic.ts`, `ThemeProvider.logic.ts`, `DensityProvider.logic.ts`, `Stepper.logic.ts`). Shell-relevant tests: `core/frontend/src/components/Sidebar.logic.test.ts`, `core/frontend-api/src/{slots,extension-slot-memo,manage-capability-audit}.test.ts`, `core/ui/src/components/{Page.header,Tabs,UserMenu.logic,ThemeProvider.logic,DensityProvider.logic}.test.*`, `core/common/src/docs-links.test.ts` (asserts every in-app docs slug exists).

### 1.8 Storybook

- Lives in `@checkstack/ui` only: `core/ui/.storybook/{main.ts,preview.tsx,preview.css,mock-access-api.ts,manager-head.html}`; stories in `core/ui/stories/*.stories.tsx` (87 + `Introduction.mdx`) and `core/ui/stories/charts/*.stories.tsx` (12). Storybook 10 with `addon-docs`, `addon-themes` (class-based light/dark), `addon-a11y` (`main.ts`). Sort order "Introduction, Foundations, Components[Inputs, Display, Feedback, Navigation, Overlays, Forms, Layout, Data]" (`preview.tsx:38-45`). Decorators: `MemoryRouter`, `ApiProvider` with a mock access API, `ThemeProvider`, `ToastProvider`, `PerformanceProvider` (`preview.tsx:46-70`). Backgrounds still the old palette (`hsl(0 0% 100%)`, `hsl(240 10% 4%)`, `preview.tsx:30-34`).
- Built only for the docs site: `.github/workflows/deploy-docs.yml:62` (`storybook:build`), linked from the docs sidebar (`docs/astro.config.mjs:147-148`). No visual regression, no story test-runner, no Chromatic; a11y addon findings are not gated.
- Components without a story today: `BrandIcon`, `HealthBadge`, `LoadingSpinner`, `ReferencedItems`, `SearchShortcutHint`, `StatusBadge`, `SystemMultiSelect`, `TemplateInput`, `ToastProvider`, `iconRegistry` (`core/ui/src/components/*.tsx` vs `core/ui/stories/`).
- Code-style rule: every new `@checkstack/ui` component needs a story (`.claude/rules/architecture.md`, "When updating docs").

### 1.9 E2E (Playwright, `core/e2e`)

Config `core/e2e/playwright.config.ts:68-116`: projects `setup-admin`, `setup-member`, `empty-state` (`*.empty.spec.ts`), `chromium` (admin storage state), `member` (`permissions.spec.ts`). 40 spec files in `core/e2e/tests/`. 153 `exact: true` selectors (case-sensitive, break on sentence-case renames); non-exact `getByRole` name matching is case-insensitive substring and survives case changes. 24 `level: 2` heading assertions (PageLayout titles).

Specs that depend on the shell, nav labels or routes that the IA moves:

| Spec | Depends on |
|---|---|
| `navigation.spec.ts` (188 lines) | `h1 "Checkstack"` (`:30,169`), `button "Open search"` (`:33`), `navigation "Primary"` (`:45,140`), group buttons Monitoring/Response/Settings/Platform (`:50-61`), links Dashboard/Automations/Health Checks/Catalog/Incidents (`:65-158`), `/healthcheck/config` URL (`:112`), user menu has no "Monitoring" (`:88`), `/ai/chat` heading "AI assistant" (`:176-180`) |
| `permissions.spec.ts` | links "Auth Settings", "Teams" absent for member (`:55-57`); `/auth/settings` AccessDenied |
| `user-guide.spec.ts` | sidebar link "Docs" -> `/checkstack/user-guide/` (`:33-43`) |
| `about.spec.ts` | user menu `button ADMIN_NAME` -> `dialog` -> `menuitem "About Checkstack"` (`:103-108`) |
| `theme.spec.ts` | theme radio group inside the user menu (`:35-47`), `light/dark` class on `<html>`, localStorage `checkstack-ui-theme` |
| `profile.spec.ts` | `/auth/profile`, `/auth/change-password`, `/auth/settings`, link "Change Password" (`:60`) |
| `command.spec.ts` | palette from `/` |
| `queue.empty.spec.ts`, `infrastructure.empty.spec.ts` | `navigation "Infrastructure settings"` (`:15`), `/infrastructure/config` |
| `cache.spec.ts` | `/infrastructure/config` |
| `catalog.spec.ts`, `catalog-clone.spec.ts`, `rlac-catalog-groups.spec.ts`, `rlac-team-scoped.spec.ts` | `/catalog/`, `/catalog/config` |
| `healthcheck.spec.ts`, `rlac-healthcheck-anomaly.spec.ts` | `/healthcheck/config`, `/healthcheck/config/create`, `/healthcheck/history` |
| `incident.spec.ts`, `maintenance.spec.ts`, `markdown-editor.spec.ts`, `status-page-event-rendering.spec.ts` | `/incident/config`, `/maintenance/config`, `/catalog/config`, "Report Incident" button |
| `slo.spec.ts` | `/slo/`, `/slo/config` |
| `dependency.spec.ts` | `/dependency/map`, `/catalog/config` |
| `onboarding.empty.spec.ts` | many routes + links "Manage catalog", "Add system", "New automation", "Manage SLOs", "View History" |
| `dashboard.empty.spec.ts` | `/` is the dashboards home: links "View catalog", "Manage catalog" (`:101-104`). The Home-as-triage change breaks this spec in the new shell |
| `notification.empty.spec.ts` | `/notification/`, `/notification/settings`, `/notification/subscriptions`, headings "Notification Settings", "Your Subscriptions" |
| `ai.empty.spec.ts` | `/ai/chat`, `/ai/memories`, `/ai/skills`; "chat sidebar" new-chat control |
| `auth.spec.ts`, `rlac-automation-team.spec.ts`, `automation.spec.ts`, `onboarding.empty.spec.ts` | `/auth/settings`, `/auth/teams`, `/auth/settings?tab=applications` |
| `gitops.empty.spec.ts`, `secrets.spec.ts`, `script-packages.spec.ts`, `satellite.spec.ts`, `pluginmanager.spec.ts`, `integration.spec.ts`, `apidocs.spec.ts`, `announcement.spec.ts`, `status-page-announcement.spec.ts` | their `/x/` routes (all move under Settings or a new parent) |
| `status-page.spec.ts`, `status-page-announcement.spec.ts` | public page renders NO `navigation` (`:137`, `:96`) - must stay true for standalone routes |

### 1.10 Screenshot pipeline

`core/screenshots` (`bun run screenshots`) boots a throwaway backend, seeds data and captures `core/screenshots/src/capture/manifest.ts:100-246` (routes `/`, `/catalog/`, `/catalog/system/:id`, `/healthcheck/config(/create, /:id/edit)`, `/healthcheck/history/...`, `/slo/`, `/slo/:id`, `/slo/config`, `/dependency/map`, `/incident/config`, `/incident/:id`, `/maintenance/config`, `/maintenance/:id`, `/ai/chat`, `/automation/`, `/notification/`, `/notification/settings`, `/integration/`, `/gitops/`, `/gitops/kinds`, `/satellite/`, `/auth/settings`, `/auth/teams`, `/auth/profile`, `/api-docs/`, `/infrastructure/config`, `/script-packages/sandbox`, `/announcement/manage`, command palette). Output in `.screenshots/out`, copied by hand into `assets/screenshots/*.png` (53 files) used by `README.md:24`. The docs site itself uses no screenshots.

### 1.11 Docs that describe navigation, UI, theming and the frontend plugin API

172 pages under `docs/src/content/docs/`. Pages that state a UI location, the sidebar layout, or the shell/plugin-frontend API (counts are grep hits of sidebar/navbar/user-menu/group labels/config URLs):

Developer guide (contract pages, must be rewritten):
- `developer-guide/frontend/routing.md` (10): "Sidebar navigation", "Canonical groups" table, "One entry per feature", `nav.isVisible`.
- `developer-guide/frontend/extension-points.md` (9): core slots list incl. Navbar*/UserMenu/Dashboard/HomePage slots, "Example: User Menu Extension", "Example: Dashboard Widget".
- `developer-guide/frontend/plugins.md` (4): scaffold quick start, `routes`, "Extension Slots / Available Slots", "Example: User Menu Items", "UI Components".
- `developer-guide/frontend/theming.md`: HSL token model, "Available Theme Tokens", "Brand & Actions" (violet primary), patterns, "Migration Guide: Hardcoded to Semantic", ThemeProvider.
- `developer-guide/frontend/app-boot.md` (3): shell skeleton, plugin loading, first paint.
- `developer-guide/frontend/access-gating.md` (3): nav/route gating.
- `developer-guide/frontend/performance.md`: `isLowPower` idiom + `no-unguarded-animation` (AmbientBackground/blur examples go away).
- `developer-guide/frontend/infrastructure-config.md`: Infrastructure page tabs (moves under Settings > Platform).
- `developer-guide/frontend/dashboards.md`, `master-detail.md`, `list-states.md`, `data-table.md`, `healthcheck-charts.md`, `tips.md`, `mentions.md`: component visuals and placements.
- `developer-guide/architecture/plugin-system.md` (2), `packages-vs-plugins.md`, `status-pages.md` (public bundle "no sidebar").
- `developer-guide/getting-started/plugin-development.md`, `contributing.md` (screenshots).
- `developer-guide/backend/command-palette.md` (search providers -> ⌘K with IA location).
- `developer-guide/ai/chat.md` (4, "sidebar" of chat, delete/new chat; chat becomes a right panel), `ai/memory.md` ("Assistant memory settings page"), `ai/context-tools.md`, `ai/system-issues.md` (Home triage overlaps).
- Backend pages naming a UI location: `backend/secrets.md:40` ("Settings → Secrets"), `backend/integrations/providers.md:628` ("Integrations in the user menu"), `backend/gitops/entity-kinds.md:348` ("Kind Registry ... user menu"), `backend/notifications/strategies.md`, `backend/teams.md`, `backend/metricstream.md`, `backend/automations/primitives.md`, `security/auth-error-handling.md`.

User guide (task pages, every click path must be re-checked):
- `user-guide/reference/ui-tour.md` (13): the whole sidebar table (`:12-24`) and per-page tour. Full rewrite; becomes the old-to-new location map host.
- Click-path guides (grep hits for "go to / open **X** / click **X**"): `guides/build-your-first-automation.md` (16), `wire-up-slack.md` (10), `open-and-resolve-incident.md` (9), `troubleshooting/notifications.md` (8), `guides/monitor-across-environments.md` (8), `first-health-check.md` (8), `configure-saml-sso.md` (8), `concepts/system-dashboards.md` (8), `guides/connect-an-mcp-client.md` (7), `connect-a-satellite.md` (7), `schedule-maintenance.md` (6), `manage-script-packages.md` (6), `gitops-quickstart.md` (6), `create-a-team.md` (6), `silence-alerts.md` (5), `manage-sessions-and-connected-apps.md` (5), `installation/first-run-setup.md` (4), `guides/test-scripts-in-the-ui.md` (4), `serve-a-status-page-on-a-custom-domain.md` (3), `configure-ldap.md` (3), `troubleshooting/faq.md` (2), `reference/api-keys.md` (2), `guides/ship-metrics.md` (2), `ship-logs.md` (2), `react-to-jira-issues.md` (2), `install-a-plugin.md` (2), `concepts/log-streams.md` (2), `concepts/health-checks.md` (2), `reference/authentication-strategies.md`, `guides/monitor-containers.md`, `customise-auto-incident.md`, `concepts/{overview,notifications,environments,automations,incidents,catalog-and-dashboards,systems-and-groups,maintenances,integrations}.md`, `reference/gitops-kinds.md:337` ("Kind Registry ... user menu").
- The docs already disagree with the app: "From the user menu, open GitOps / Satellites / Script Packages / Plugin Manager / Integrations / Kind Registry / Notification settings" (`gitops-quickstart.md:34`, `connect-a-satellite.md:12`, `manage-script-packages.md:12`, `install-a-plugin.md:10`, `wire-up-slack.md:64`, `reference/gitops-kinds.md:337`, `silence-alerts.md:66`) while the user menu is account-only (`navigation.spec.ts:75-89`); `create-a-team.md:12` says "Configuration -> Teams"; `configure-ldap.md:29` / `configure-saml-sso.md:53` say "Settings -> Authentication -> Strategies". Nothing checks these paths today.
- In-app docs links: `core/common/src/docs-links.ts:11-20` (`APP_DOC_SLUGS`), guarded by `docs-links.test.ts`.

Docs-index rule: any edit under `docs/src/content/docs/` requires `bun run generate:docs-index`, committing `core/ai-backend/src/generated/docs-index.ts`, and a patch changeset for `@checkstack/ai-backend` (`.claude/rules/docs-index.md`). The generated index currently embeds the routing page verbatim (incl. the `NavGroups` table), so the assistant answers nav questions from it.

### 1.12 AI parity touchpoints

- The assistant answers "how do I" questions "in product terms: the steps in the Checkstack UI as the docs describe them" (`core/ai-backend/src/chat/system-prompt.ts:77-85`). UI-location knowledge therefore comes from the docs index, not from guidance prose: stale docs = wrong assistant directions.
- Guidance sections (`aiGuidanceExtensionPoint`): `core/dashboards-backend/src/ai/guidance.ts`, `core/healthcheck-backend/src/ai/guidance.ts`, `core/metricstream-backend/src/ai/guidance.ts`, automation (`core/automation-backend/src/index.ts:456`), logstream (`core/logstream-backend/src/index.ts:57`). None name a sidebar location; dashboards guidance refers to "the start page" and `setMyHomeDashboard` / `setGlobalHomeDashboard` (`guidance.ts:45-47`), which changes meaning when Home becomes triage and the dashboard becomes the alternative view. Dashboards propose returns an app URL built with `resolveRoute(dashboardsRoutes.routes.view)` (`core/dashboards-backend/src/ai/view-links.ts:33-41`).
- Tool descriptions that say "in the UI" (credential rotation): `core/satellite-common/src/rpc-contract.ts:54,123`, `core/telemetry-common/src/rpc-contract.ts:72,193,211`, `core/satellite-common/src/ai-projections.ts:10`, `core/telemetry-common/src/ai-projections.ts:10`. Fine as-is but better as "under Settings > Organization > Telemetry sources" once the IA exists.
- ai-frontend is a full page route (`/ai/chat`, `core/ai-frontend/src/pages/ChatPage.tsx`) plus memory/skills pages, nav'd under Automation & AI. No chat procedure accepts page context (no `pageContext`/`uiContext` in `core/ai-common/src` or `core/ai-backend/src/chat`), so a "page-aware" panel has no backend contract yet.
- Existing per-user preference contract to extend: `core/theme-common/src/rpc-contract.ts:6-53` (`ThemeSchema = light|dark|system`, `getTheme`/`setTheme`, exposed to MCP as `theme_getTheme`/`theme_setTheme`).

### 1.13 Third-party plugin scaffolding

- Templates: `core/scripts/src/templates/{frontend,react,common,backend,node,standalone-root}/`; scaffolder `core/scripts/src/scaffold/scaffold-plugin.ts`; standalone CLI `core/create-checkstack-plugin/src/scaffold-standalone.ts`.
- `core/scripts/src/templates/frontend/src/index.tsx.hbs:30-37` emits `nav: { group: "Workspace", icon: Boxes, label: "{{pluginNamePascal}}" }`: a custom group, i.e. the catch-all bucket the IA forbids.
- `frontend/src/components/{{pluginNamePascal}}ListPage.tsx.hbs:29-77` uses `Card` + Tailwind token classes (`text-destructive`, `text-muted-foreground`, `font-semibold`).
- `standalone-root/eslint.config.mjs.hbs` intentionally omits all `checkstack/*` rules, so external plugins get no styling guard.
- MF pin lockstep test `core/scripts/src/scaffold/mf-version-lockstep.test.ts`.

### 1.14 Versions and publishing

All key packages are public: `@checkstack/frontend-api` 0.20.0, `@checkstack/ui` **1.36.0**, `@checkstack/frontend` 0.18.1, `@checkstack/common` 0.25.0, `@checkstack/scripts` 0.7.9, `create-checkstack-plugin` 0.1.20, `theme-common` 0.3.0, `command-*` 0.3-0.6, `ai-frontend` 0.7.8, `dashboards-frontend` 0.1.1, `dashboard-frontend` 0.13.1, `test-utils-frontend` 0.1.5. Rule: BETA, never major; minor + "BREAKING CHANGES" text (`.claude/rules/changesets.md`). Changeset config `.changeset/config.json` (`updateInternalDependencies: patch`); never name `@checkstack/sdk` (`.changeset/README.md`).

### 1.15 Usage telemetry

There is no product-usage analytics in the frontend or backend (no trackEvent/analytics hooks; only `tips-frontend/src/hooks/useTipState.ts` persists dismissals). Checkstack is self-hosted, so any findability telemetry must stay on the instance.

---

## 2. Target state

1. **One global opt-in toggle, not per-surface.** A single per-user preference `uiShell: "classic" | "porcelain"` (plus an org default set by an admin and a `?ui=` URL override for testing) chooses the layout route, the token scope and the Home route. Every plugin page is shared between the two shells and restyled once, in tokens, so the side-by-side period costs one extra layout component, not two copies of the app. Per-page toggles are explicitly out (the Dynatrace "stuck in classic" failure, report line 23 and 88).
2. **Fixed timeline:** opt-in (release R) -> default-on with opt-out (R+1) -> classic removed on a fixed calendar date (R+2). Redirects for every old route are permanent (they outlive the toggle, because old URLs live in notifications and bookmarks).
3. **IA is data.** Every route declares its IA parent; breadcrumbs, sidebar, ⌘K result locations, docs location map and the redirect table all derive from one IA tree. A CI guard rejects orphans, catch-all groups, unknown parents, duplicate names and broken redirects.
4. **Style is guarded.** Porcelain tokens are defined once in TS, emitted as CSS, contrast-tested in CI, and a ratcheting style budget blocks new banned classes while the backlog shrinks to zero.
5. **Docs, AI and plugin authors move in the same PRs:** each phase PR updates its docs pages, regenerates the docs index, and carries changesets; a plugin-author migration guide and updated scaffolder ship with the frontend-api change.
6. **Validated twice:** a tree test before building (gate on >= 75% per task, >= 80% triage), first-click tests on prototypes, then on-instance findability telemetry after launch.

---

## 3. Work breakdown

Phases are PR-sized. "Parallel with" lists phases that can run at the same time. Effort: S (< 1 day), M (1-3 days), L (3-8 days).

### Phase map

```text
P0 validation (tree test)  ───────────────┐ (gates P4 IA labels, not P1-P3)
P1 tokens + glyph primitives ─┐            │
P2 shell switch infra ────────┼─> P4 Porcelain chrome ─> P5a..P5g area pages (parallel) ─> P7 default flip ─> P8 removal
P3 IA registry + guards ──────┘            │                    │
P6 guards/tooling (style budget, contrast, story coverage, docs-paths) runs from P1 on
P9 docs/plugin-author/AI parity lands inside each phase; final sweep before P7
```

- P1, P2, P3 and P6 can all start in parallel (they touch disjoint files: `core/ui` tokens; `core/frontend` + `theme-*`; `frontend-api` IA types + scripts; `scripts/eslint-rules` + `scripts/check-*`).
- P4 needs P1 (tokens/glyphs), P2 (switch) and P3 (IA tree).
- P5a-P5g (Home, System hub, Monitors/Anomalies, Explore/Signals, Settings consolidation, Assistant panel, Wall) are independent of each other once P4 lands; each owns its own plugin packages.
- P0 runs alongside P1-P3 and must finish before IA labels are frozen in P4.

### P0 - Usability validation before building (S engineering, M research)

- Files: none in repo; artefacts in `reports/` (new `reports/ia-tree-test-results.md` if the maintainer wants them in-tree).
- Deliverable: tree-test protocol (section 3.12), results, and a label/glossary decision log that feeds P3's IA tree constants.
- Done when: every task >= 75% success, triage tasks >= 80%, no task < 50%; failing labels revised and retested.

### P1 - Porcelain tokens and primitives behind a scope (L) [owned by Foundations section; delivery requirements here]

Delivery requirements this section imposes:
- Tokens defined ONCE in TS: new `core/ui/src/tokens/porcelain.ts` exporting `porcelainTokens: { light: Record<TokenName, Hex>; dark: Record<TokenName, Hex> }` and a generator that writes the CSS block, so the contrast test (P6) reads the same object the CSS is built from. Emitted under `:root[data-ui="porcelain"]` and `:root[data-ui="porcelain"].dark` so the classic shell is pixel-identical until the toggle flips.
- Keep every existing token NAME (`--primary`, `--card`, `--surface-*`, `--status-*`, `--d-*`, Tailwind `primary`, `card`, ...) alive and REMAP its value under the porcelain scope (e.g. `--primary` -> ink, `--ring` -> accent, `--status-info` -> neutral). Old remote plugins compiled against the preset then restyle for free. New names (`--ground`, `--ink`, `--accent`, `--up`, `--degraded`, `--down`, `--maintenance`) are added, not swapped.
- `--aurora-*` remapped to neutral/ink under the porcelain scope (charts in `ui/src/components/charts/*` and the 10 aurora files keep rendering); deleted only in P8.
- Fonts: self-host Atkinson Hyperlegible Next/Mono in `core/frontend/public/fonts` (no CDN; offline installs). Adds no npm dependency if the woff2 files are vendored; if `@fontsource/*` is used, run `deps:check` and add a changeset.
- New ui components (each with a story in `core/ui/stories/Foundations/` or `Components/Display/`, a `*.logic.ts` + test where there is logic): `StatusGlyph`, `HeartbeatStrip`, `SloRuler`, `FreshnessMarker`, `KpiNumber`, `AppMark`.
- Tests: `porcelain-tokens.test.ts` (contrast, see P6), `HeartbeatStrip.logic.test.ts` (bucket -> tick height mapping), `StatusGlyph` render test for each status (shape + accessible name).
- Docs: rewrite `developer-guide/frontend/theming.md`; new `developer-guide/frontend/status-glyphs.md`; update `performance.md` (AmbientBackground examples removed).
- Changesets: `@checkstack/ui` minor (new components, scoped tokens; no break yet), `@checkstack/frontend` patch (fonts).

### P2 - Shell switch infrastructure (M)

Files: `core/frontend/src/App.tsx`, new `core/frontend/src/shell/{ShellSwitch.tsx,useUiShell.ts,useUiShell.logic.ts,ClassicShellLayout.tsx}` (move today's `AppShellLayout` verbatim), `core/frontend-api/src/slots.ts`, `core/theme-common/src/rpc-contract.ts`, `core/theme-backend/src/{router.ts,schema.ts}` + new drizzle migration, `core/theme-frontend/src/*`, the headless contributors listed in 1.3.

APIs:
- `theme-common`: `UiShellSchema = z.enum(["classic", "porcelain"])`; procs `getUiPreferences` -> `{ shell: UiShell; shellSource: "user" | "org" | "default" }` and `setUiPreferences` input `{ shell: UiShell | null }` (null = follow org default). Both user-scoped like `getTheme`/`setTheme`. `meta.ai`: `{ effect: "read", description: "Read whether the current user sees the new or the classic interface" }` / `{ effect: "write", description: "Switch the current user's interface between the new navigation and the classic one" }`.
- Org default: `getUiShellDefault` / `setUiShellDefault` (admin access rule, e.g. `themeAccess.orgDefaults.manage` - a new `accessPair("org-defaults", ...)` global-only, no instanceAccess, so `check:manage-capabilities` stays green). `meta.ai` effect read/write.
- Frontend: `useUiShell(): { shell: UiShell; loading: boolean; setShell(next: UiShell | null): void }`. Precedence (pure, in `useUiShell.logic.ts`): `?ui=` query param > user preference > org default > `"classic"` (R) / `"porcelain"` (R+1). Cache the resolved value in localStorage `checkstack-ui-shell` and set `document.documentElement.dataset.ui` synchronously before first paint (same pattern as the theme), so there is no flash.
- New slot `AppRootSlot = createSlot("core.app-root")`: headless singletons mounted once at the app root by BOTH layouts. Migrate `incident.mention-registrar`, `theme.navbar.synchronizer`, `tips.navbar.synchronizer`, `auth.onboarding-guard`, the maintenance registrar into it. Keep `NavbarLeft/Center/RightSlot` rendered by the classic layout until P8; the porcelain top bar renders the visible ones through new, purpose-named slots defined by the Shell section (e.g. `TopBarStatusSlot`, `TopBarActionsSlot`) and does NOT render Navbar* slots.
- `HomeRoute` becomes shell-aware: porcelain -> Home triage route (owned by the Home section); classic -> today's `HomePageSlot`/`DashboardSlot` behaviour.
- Toggle UI: a "Try the new interface" switch in the user menu (classic) and in Settings > Personal > Appearance (porcelain), contributed by `theme-frontend` via `UserMenuItemsSlot`, plus a dismissible one-time banner. Include "Send feedback" link (open question: destination).
- Tests: `useUiShell.logic.test.ts` (precedence matrix incl. invalid query value), `theme-backend/src/router.test.ts` additions (user-scoped read/write, org default requires the admin rule), `slots.test.ts` for `AppRootSlot`, a render test that both layouts mount `AppRootSlot` exactly once (guards the headless-singleton regression).
- E2E: add Playwright project `porcelain` (`core/e2e/playwright.config.ts`) using the admin storage state plus `localStorage["checkstack-ui-shell"]="porcelain"` (or `?ui=porcelain` via a fixture in `core/test-utils-frontend/src/playwright.ts`); runs `smoke.spec.ts` + a new `shell-switch.spec.ts` (toggle persists across reload and devices, `?ui=` override, standalone status page still has no `navigation`).
- Docs: `developer-guide/frontend/app-boot.md` (shell switch, AppRootSlot), `developer-guide/frontend/extension-points.md` (AppRootSlot; Navbar* marked deprecated), new `user-guide/reference/new-interface.md` (how to opt in/out, timeline).
- Migration: `core/theme-backend/drizzle/` new generated migration only (append-only rule).
- State-and-scale answer for the changeset: preference lives in the theme plugin's Postgres table, read the same on every pod; no pod-local state.
- Changesets: `@checkstack/theme-common` minor, `@checkstack/theme-backend` minor, `@checkstack/theme-frontend` minor, `@checkstack/frontend-api` minor (new slot), `@checkstack/frontend` minor, incident/tips/auth/maintenance-frontend patch (moved to AppRootSlot).

### P3 - IA registry, breadcrumbs data, redirects and the IA guard (M)

Files: `core/frontend-api/src/{plugin.ts,nav-groups.ts,ia.ts(new),ia-audit.ts(new),redirects.ts(new),plugin-registry.ts,index.ts}`, `core/frontend/src/App.tsx`, `scripts/check-ia.ts` (new), `package.json` (script), `.github/workflows/pr-checks.yml` (step), all 25 `core/*-frontend/src/index.tsx` with `nav`.

APIs (exact shapes are proposed; the Shell/IA section owns the final tree contents):
- `core/frontend-api/src/ia.ts`:
  ```ts
  export const IaNodes = {
    home: "home", starred: "starred", recent: "recent",
    systems: "systems", "systems.groups": "systems.groups", "systems.environments": "systems.environments", "systems.dependencies": "systems.dependencies",
    monitors: "monitors", "monitors.healthChecks": "monitors.healthChecks", "monitors.slos": "monitors.slos", "monitors.anomalies": "monitors.anomalies",
    incidents: "incidents", "incidents.maintenance": "incidents.maintenance", "incidents.statusPages": "incidents.statusPages",
    explore: "explore", "explore.dashboards": "explore.dashboards", "explore.signals": "explore.signals",
    automations: "automations",
    settings: "settings", "settings.personal": "settings.personal", "settings.organization": "settings.organization", "settings.platform": "settings.platform",
  } as const;
  export type IaNodeId = (typeof IaNodes)[keyof typeof IaNodes];
  export interface IaPlacement {
    /** IA parent of this route; breadcrumbs and sidebar derive from it. */
    parent: IaNodeId;
    /** Show as a sidebar/settings entry (omit for detail/sub pages). */
    entry?: { label: string; icon: React.ComponentType<{ className?: string }>; order?: number; audience?: "everyone" | "admins" };
    /** For a working view's Configure tab (replaces orphan /x/config pages). */
    tab?: { of: RouteDefinition; label: string };
  }
  export const IA_TREE: readonly IaTreeNode[]; // labels, order, who-can-see notes for Settings groups
  export function buildBreadcrumbs(input: { routeId: string; params: Record<string, string>; registry: IaRouteIndex }): Breadcrumb[];
  ```
- `PluginRouteBase` gains `ia?: IaPlacement`. `nav` stays, `@deprecated`, and is mapped to an `ia` placement by `NAV_GROUP_TO_IA_PARENT` (Monitoring -> monitors, Response -> incidents, Telemetry -> explore.signals, Automation & AI -> automations, Settings -> settings.organization, Platform -> settings.platform, Developer -> settings.platform, unknown custom group -> `settings.platform` "Plugins" and a console warning in dev) so un-migrated third-party plugins still appear (never in a catch-all bucket). Removed in P8.
- Redirects: `core/frontend-api/src/redirects.ts`:
  ```ts
  export interface RouteRedirect {
    /** Old absolute path pattern, e.g. "/healthcheck/config" or "/slo/config/:sloId". */
    from: string;
    /** New target: a route definition + param mapping, or an absolute path. */
    to: { route: RouteDefinition; params?: (old: Record<string, string>) => Record<string, string>; search?: string } | string;
    /** Release that introduced it; the docs location map is generated from this. */
    since: string;
  }
  ```
  `FrontendPlugin.redirects?: RouteRedirect[]`; `App.tsx` renders each as `<Route path={from} element={<RedirectTo .../>} />` (uses `<Navigate replace>` and preserves `search`/`hash`), in BOTH shells, before the catch-all. Redirects never expire.
- Breadcrumbs, sidebar and ⌘K consume the same tree: `command-common` search command gains optional `location?: string[]` (IA labels) filled by the backend from a shared `ia-locations.ts` map in each `*-common` (backend cannot import frontend-api; put `IaNodeId` string constants + labels in `@checkstack/common` so both sides share them; `frontend-api` re-exports).
- Guard `bun run check:ia` (`scripts/check-ia.ts`, mirrors `check-manage-capabilities.ts`: globs `core/*-frontend/src/index.tsx` + `plugins/*-frontend/src/index.tsx`, imports descriptors, runs pure `auditIa` from `core/frontend-api/src/ia-audit.ts`). Gap kinds:
  - `missing-parent`: a non-standalone route without `ia` (or `nav` during the transition window).
  - `unknown-parent`: `parent` not in `IA_TREE`.
  - `orphan-config`: a path matching `/config` or `/config/...` that is neither a `tab` of a working view nor a redirect source.
  - `catch-all-group`: a `nav.group` that is not a canonical group (blocks new `"Workspace"`-style buckets in-repo).
  - `duplicate-label`: two entries under one parent share a label, or a label differs from the glossary term for its object (glossary table `IA_GLOSSARY` in `ia.ts`).
  - `label-case`: label not sentence case (first word capitalised, rest lower-case unless in an allowlist of proper nouns: GitOps, SLOs, API, AI, MCP, ...).
  - `redirect-collision`: a redirect `from` equals a live route path; `redirect-dangling`: `to.route` not registered; `redirect-loop`/`redirect-chain` (> 1 hop).
  - `manage-capability-lost`: an entry gated on a team-scopable manage rule without `manageCapability` (reuse `auditManageCapabilities` input so the RLAC guard keeps reading `ia.entry` as well as `nav`).
- Update `auditManageCapabilities` (`core/frontend-api/src/manage-capability-audit.ts`) to treat `ia.entry` like `nav` (`where: "route" | "nav" | "ia-entry"`).
- Tests: `ia-audit.test.ts` (one synthetic case per gap kind + a clean case), `redirects.test.ts` (param mapping, search preservation, loop detection), `breadcrumbs.test.ts` (route -> IA crumbs incl. "Systems / Group: X / name" with a resolver), extend `manage-capability-audit.test.ts`.
- CI: add step "Check every route declares its IA parent and every old route redirects" -> `bun run check:ia` in `pr-checks.yml` next to `check:manage-capabilities` (`:74-75`). Initially run in report-only mode (`--baseline scripts/ia-baseline.json`) until P5 migrates every plugin, then strict.
- Docs: rewrite `developer-guide/frontend/routing.md` ("Sidebar navigation" -> "Information architecture", "Redirects"); `access-gating.md` (ia.entry gating); new `developer-guide/frontend/ia.md` (tree, glossary, rules).
- Changesets: `@checkstack/frontend-api` minor (ia, redirects; `nav`/`NavGroups` deprecated, not yet removed), `@checkstack/common` minor (IA ids/labels), `@checkstack/frontend` minor, `@checkstack/command-common`/`-backend`/`-frontend` minor (location).

### P4 - Porcelain chrome (L) [owned by Shell section]

Delivery requirements:
- Lives in `core/frontend/src/shell/porcelain/` and is selected by `ShellSwitch`; must not change any page component.
- Keep accessible names the e2e suite and screen readers rely on, or change them deliberately in the same PR: `<nav aria-label="Primary">`, `button "Open search"`, the account button named after the user, `menuitem "About Checkstack"`, a heading or `aria-label` "Checkstack" on the mark (today `h1`, `navigation.spec.ts:30`). Proposed: keep `aria-label="Primary"` for the sidebar; add `aria-label="Breadcrumb"`, `role="search"` on ⌘K, `aria-label="Assistant"` on the panel.
- `isLowPower`: no blur/animation in the chrome at all (Porcelain bans them), so no guard needed; the existing header blur goes away with the classic layout in P8.
- Tests: sidebar/starred/recent logic as `*.logic.ts` tests (`Sidebar.logic.test.ts` is the model), breadcrumbs from P3, top-bar time/env URL sync logic.
- E2E: new `navigation.porcelain.spec.ts` (porcelain project) mirroring every test in `navigation.spec.ts` with the new labels; keep `navigation.spec.ts` on the classic project until P8.

### P5 - Area pages (parallel; each M-L, owned by their sections)

| Phase | Area | Packages | Delivery requirements |
|---|---|---|---|
| P5a | Home triage | new triage backend or `dashboard-*`, `dashboards-frontend` (home becomes alternative view) | `meta.ai` on triage read + Acknowledge/Snooze procs; reuse `system_issues` semantics (`docs/.../developer-guide/ai/system-issues.md`); update `dashboard.empty.spec.ts` for porcelain; update dashboards guidance (`core/dashboards-backend/src/ai/guidance.ts:45-47`) to say "home dashboard view" |
| P5b | System hub | `catalog-frontend`, every `SystemDetailsSlot` contributor | tab slot metadata (counts) declared in `catalog-common`; extend `no-inline-detail-card-chrome` scope or replace it with the style budget; screenshot routes `system-detail`, `healthcheck-drawer` |
| P5c | Monitors + Anomalies list | `anomaly-frontend` (new route + `ia.entry`), `healthcheck-frontend`, `slo-frontend` | orphan `/healthcheck/config`, `/slo/config(/:sloId)` become tabs + redirects |
| P5d | Explore / Signals | `logstream-`, `metricstream-`, `tracestream-`, `telemetry-frontend` | three stream lists -> one route; redirects from `/logstream/`, `/metricstream/`, `/tracestream/` list routes (detail routes keep their URLs) |
| P5e | Settings consolidation | auth, notification, secrets, integration, gitops, telemetry, infrastructure, queue, cache, script-packages, satellite, pluginmanager, api-docs frontends | each gets `ia.parent: settings.*`; Settings search index; redirects; `queue.empty.spec.ts` / `infrastructure.empty.spec.ts` selectors |
| P5f | Assistant panel | `ai-frontend`, `ai-common`, `ai-backend` | see 3.9 |
| P5g | Wall / kiosk | `dashboards-frontend`, Home | `?kiosk` route param; Esc exits; no chrome; e2e smoke |

Each P5 PR: migrates its plugins' `nav` -> `ia`, adds its redirects, updates the docs pages listed for that area (section 3.8), regenerates the docs index, adds changesets, updates its e2e specs for the porcelain project and updates `core/screenshots/src/capture/manifest.ts` entries.

### P6 - Guards and tooling (parallel from day one)

P6.1 Style budget guard (M). Two layers:
- ESLint rule `checkstack/no-banned-styles` (`scripts/eslint-rules/no-banned-styles.mjs` + `.test.ts`, registered in `checkstack-plugin.mjs`). Inspects the same literal positions as `no-unguarded-animation` (JSX `className`, `cn/clsx/cva` args, template quasis). Bans, with one message per family:
  - Tailwind palette colours `(bg|text|border|ring|fill|stroke|from|via|to|outline|decoration)-(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}` -> "use a token (ink, muted, accent, up, degraded, down, maintenance)".
  - Arbitrary colours `\[(#|rgb|hsl)` and hex in className.
  - `bg-gradient-*`, `from-*`/`to-*` with a gradient, `backdrop-blur*`, `blur-*`, `drop-shadow*`, `shadow-*` except on an allowlist of floating-layer components (`Popover`, `Menu`, `Dialog`, `Sheet`, `Tooltip`, `Toast`, `CommandPalette`).
  - `aurora`, `animate-pulse|ping|bounce` (spin allowed only under the existing isLowPower guard), `border-l-[2-8]` on card containers, `uppercase` combined with `font-mono` or `tracking-*` (mono eyebrow), `rounded-(lg|xl|2xl|3xl)` on cards/controls (radius 4/6 only), and `(bg|border)-primary` big fills on non-button elements (heuristic: allowed inside `Button`/`buttonVariants`).
  - Emoji in JSX text (Unicode `\p{Extended_Pictographic}`), e.g. `App.tsx:557` uses one.
  - Options: `allowFiles` (glob list: `core/ui/src/components/CodeEditor/editorTheme.ts`, `ColorPicker.tsx`, chart palettes), `allowClasses`.
- Ratchet script `bun run check:style-budget` (`scripts/check-style-budget.ts` + `scripts/style-budget.json` baseline, per-file counts of the same patterns). Fails when any file's count goes UP or a new file appears with violations; `--update` rewrites the baseline only downward. This lets the rule exist at `error` for migrated files (listed in `eslint.config.mjs` like the detail-card guard) without blocking the backlog, and respects the repo's "do not escalate warn rules to error" convention for the unscoped rule (`warn` repo-wide, `error` for files in the migrated list). Target: baseline empty before P8.
- CI: add to the Lint job (`pr-checks.yml:148`).
- Docs: `developer-guide/frontend/theming.md` "Banned patterns" section; `performance.md` cross-link.

P6.2 Token contrast check (S). `core/ui/src/tokens/porcelain-tokens.test.ts` reads `porcelainTokens` (P1) and asserts WCAG 2.x ratios per mode:
- `ink`, `muted` on `ground|surface|inset` >= 4.5:1 (text).
- `accent` on `ground|surface|inset` >= 4.5:1 (links); focus ring (accent) vs adjacent background >= 3:1.
- Status colours used as TEXT (`up|degraded|down|maintenance` + word) >= 4.5:1; used only as glyph/tick (non-text, WCAG 1.4.11) >= 3:1.
- `border-strong` on `surface` >= 3:1 if it is the only boundary of an input (1.4.11).
- Measured now with the brief's values (computed in this planning pass):

| Pair (light) | ground | surface | inset |
|---|---|---|---|
| ink | 15.83 | 17.15 | 14.85 |
| muted | 6.05 | 6.55 | 5.68 |
| accent | 8.20 | 8.88 | 7.69 |
| up | 4.75 | 5.15 | **4.46** |
| degraded | **3.76** | **4.07** | **3.52** |
| down | 5.11 | 5.53 | 4.79 |
| maintenance | **3.62** | **3.92** | **3.40** |
| border-strong | 1.78 | 1.93 | 1.67 |

| Pair (dark) | ground | surface | inset |
|---|---|---|---|
| ink | 15.15 | 13.89 | 12.50 |
| muted | 7.28 | 6.68 | 6.01 |
| accent | 7.89 | 7.24 | 6.51 |
| up / degraded / down | 8.05 / 8.76 / 6.77 | 7.38 / 8.03 / 6.21 | 6.64 / 7.23 / 5.58 |
| maintenance | 5.74 | 5.26 | 4.74 |
| border-strong | 2.13 | 1.95 | 1.75 |

  Light `degraded` and `maintenance` fail 4.5:1 as text everywhere (pass 3:1 as glyphs); light `up` on `inset` misses 4.5 by a hair; `border-strong` is below 3:1 in both modes, so inputs need another cue (or a darker border-strong). The test therefore encodes the rule "status colours may be text only via a darker `*-text` variant" or the Foundations section adjusts values; either way the test catches it. Flagged for the maintainer (section 6).
- Also a heartbeat check: `degraded` tick at 12px vs `up` 6px at 55% opacity on `surface` must stay distinguishable by height alone (shape-first rule) - covered by `HeartbeatStrip.logic.test.ts`, not by contrast.

P6.3 Story coverage check (S). `core/ui/src/story-coverage.test.ts` (or `scripts/check-story-coverage.ts`): parse `core/ui/src/index.ts` exports of components (PascalCase, `.tsx` source under `src/components`), require `core/ui/stories/**/<Name>.stories.tsx` or a `parameters.storyCoverage: ["Name"]` declaration in a grouping story. Baseline allowlist = today's 10 missing (BrandIcon, HealthBadge, LoadingSpinner, ReferencedItems, SearchShortcutHint, StatusBadge, SystemMultiSelect, TemplateInput, ToastProvider, iconRegistry); new components cannot be added to it. Additionally require each new Porcelain component story to have `light` and `dark` variants (addon-themes) and the a11y addon not disabled.
- Storybook config changes: `preview.tsx` backgrounds to Porcelain ground values; a toolbar global `ui: classic | porcelain` that sets `data-ui` on the story root (so both token sets are reviewable); new "Foundations" stories (tokens table rendered from `porcelainTokens`, type scale, glyphs, heartbeat, SLO ruler).
- Optional (open question): `@storybook/test-runner` + axe in CI to gate a11y on stories; and Playwright screenshot diffs of Foundations stories.

P6.4 Docs UI-path check (S-M). `scripts/check-docs-ui-paths.ts` (+ `.logic.test.ts`): scans `docs/src/content/docs/**/*.md(x)` for location phrases in a fixed syntax, `**Settings > Organization > Secrets**` (bold, `>` separator), and validates every segment against the exported IA tree labels (from `@checkstack/common` IA labels). Also flags the legacy phrasings found today ("from the user menu, open X" where X is not an account item, "in the sidebar" with a non-existent label). Runs after P3; strict after P9. Docs style rule addition in `.claude/rules/docs-style.md`: "Write UI locations as `**A > B > C**` using IA labels".

P6.5 Existing guards: no code change but must keep passing: `check:manage-capabilities` (updated in P3 to read `ia.entry`), `check:ai-exposure` (new procs in P2, P5a, P5f), `check:ai-surface` (add any new backend to `HAND_AUTHORED_SOURCES` in `scripts/check-ai-surface.logic.ts`), `typecheck:references:check` (run `typecheck:references:generate` after any new `@checkstack/*` dep, e.g. frontend -> theme-common, command-common -> common IA ids), `generate:docs-index:check`, `generate:sdk:check` (new `*-common` procs need a changeset on that `*-common`).

P6.6 e2e helpers (S). In `core/test-utils-frontend/src/playwright.ts` add `shell` fixture (`"classic" | "porcelain"`, sets localStorage before navigation) and locator helpers `sidebar(page)`, `openAccountMenu(page)`, `openSearch(page)`, `breadcrumbs(page)` so specs stop hard-coding chrome selectors; migrating specs to the helpers first (P2) makes the P8 switch a helper change.

### P7 - Default flip (S)

- Change the default in `useUiShell.logic.ts` to `porcelain`; classic remains via preference/org default.
- Switch the Playwright `chromium` project to porcelain; move classic-only specs (`navigation.spec.ts`, `dashboard.empty.spec.ts` classic variant) to a `classic` project.
- Regenerate screenshots (`bun run screenshots`), replace `assets/screenshots/*.png`, update `README.md:24`.
- Docs sweep complete (P9), `check:docs-ui-paths` and `check:ia` strict, style budget at zero for core.
- Release notes include the old-to-new location map and the removal date.
- Changesets: `@checkstack/frontend` minor with "BREAKING CHANGES: the new interface is now the default; set ... to keep classic until <date>".

### P8 - Classic removal on the fixed date (M)

- Delete `ClassicShellLayout`, `core/frontend/src/components/Sidebar.tsx` (+ logic/test, or keep logic reused by porcelain), `AmbientBackground` (+ story, export from `core/ui/src/index.ts`), `--aurora-*` and the violet values, `NavGroups`/`NAV_GROUP_ORDER`/`NAV_GROUPS_COLLAPSED_BY_DEFAULT`, `NavEntry` and `PluginRoute.nav`, `NavbarLeft/Center/RightSlot`, the `?ui=` override, the preference procs (or keep as no-op reads for one more release), `classic` Playwright project and specs.
- KEEP: all `redirects` (permanent), `AppRootSlot`, IA, token names that external plugins compile against (keep `--primary` etc. as aliases until the next scheduled preset break, announced separately).
- Remove the `theme-backend` column only via a new migration (append-only).
- Changesets: `@checkstack/frontend-api` minor BREAKING (nav, NavGroups, Navbar* slots removed), `@checkstack/ui` BREAKING note (AmbientBackground removed; see open question on 1.x versioning), `@checkstack/frontend` minor BREAKING, `@checkstack/theme-*` minor BREAKING (shell preference removed), `@checkstack/scripts` + `create-checkstack-plugin` patch (templates already migrated in P9).

### P9 - Docs, plugin authors, AI parity (spread across phases; final sweep before P7) (L total)

3.8 Docs pages to rewrite or update, grouped by the phase that owns them:

| Phase | Pages |
|---|---|
| P1 | `developer-guide/frontend/theming.md` (rewrite), new `developer-guide/frontend/status-glyphs.md`, `performance.md`, `healthcheck-charts.md`, `dashboards.md` (widget visuals) |
| P2 | `developer-guide/frontend/app-boot.md`, `extension-points.md` (AppRootSlot, deprecations), new `user-guide/reference/new-interface.md` |
| P3 | `developer-guide/frontend/routing.md` (rewrite nav sections), new `developer-guide/frontend/ia.md`, `access-gating.md`, `developer-guide/backend/command-palette.md` (location), `developer-guide/architecture/plugin-system.md` |
| P4 | `user-guide/reference/ui-tour.md` (rewrite: top bar, sidebar, Starred/Recent, breadcrumbs, environment/time pickers), `user-guide/installation/first-run-setup.md`, `user-guide/guides/first-health-check.md` (`:12` "Use the main sidebar") |
| P5a | `user-guide/concepts/catalog-and-dashboards.md`, `concepts/system-dashboards.md`, `developer-guide/ai/system-issues.md`, `developer-guide/frontend/dashboards.md`, `extension-points.md` ("Start-page sections are dashboard widgets") |
| P5b | `user-guide/concepts/systems-and-groups.md`, `concepts/environments.md`, `guides/monitor-across-environments.md`, `guides/create-a-team.md` (`:12`, `:46`, `:82`), `developer-guide/frontend/master-detail.md`, `developer-guide/backend/system-links.md` |
| P5c | `user-guide/concepts/health-checks.md`, `concepts/slo.md`, `guides/silence-alerts.md`, `guides/connect-a-satellite.md` (`:130`), `developer-guide/backend/healthchecks/anomaly-detection.md` |
| P5d | `user-guide/concepts/log-streams.md`, `metric-streams.md`, `trace-streams.md` (if present), `guides/ship-logs.md`, `guides/ship-metrics.md`, `developer-guide/backend/{logstream,metricstream,tracestream,telemetry-sources,trace-correlation}.md` |
| P5e | `guides/gitops-quickstart.md:34`, `connect-a-satellite.md:12`, `manage-script-packages.md:12`, `install-a-plugin.md:10`, `wire-up-slack.md:64`, `configure-ldap.md:29`, `configure-saml-sso.md:53`, `react-to-jira-issues.md:10`, `manage-sessions-and-connected-apps.md`, `connect-an-mcp-client.md`, `test-scripts-in-the-ui.md`, `serve-a-status-page-on-a-custom-domain.md`, `reference/api-keys.md`, `reference/authentication-strategies.md`, `reference/gitops-kinds.md:337`, `troubleshooting/notifications.md:10`, `concepts/notifications.md`, `concepts/integrations.md`, `developer-guide/frontend/infrastructure-config.md`, `developer-guide/backend/secrets.md:40`, `backend/integrations/providers.md:628`, `backend/gitops/entity-kinds.md:348`, `backend/notifications/strategies.md`, `backend/teams.md` |
| P5f | `developer-guide/ai/chat.md` (`:79-98` chat sidebar -> panel), `ai/memory.md:39`, `ai/context-tools.md`, `user-guide/guides/connect-an-mcp-client.md` |
| P5c/P5e | `guides/open-and-resolve-incident.md:14`, `guides/schedule-maintenance.md:14`, `concepts/incidents.md`, `concepts/maintenances.md`, `guides/customise-auto-incident.md`, `build-your-first-automation.md`, `concepts/automations.md` |
| P9 | new `developer-guide/frontend/migrating-to-porcelain.md` (plugin-author guide), new `user-guide/reference/location-map.md` (old -> new table, generated from `RouteRedirect` + IA labels), `developer-guide/getting-started/{plugin-development,contributing}.md`, `developer-guide/frontend/plugins.md` (scaffold output, slots, user menu example), `developer-guide/index.mdx`, `index.mdx` |

Rules for every docs PR: frontmatter `title` + `description`, sentence-case headings, no em-dashes, slug links `/checkstack/...`, `bun run generate:docs-index`, commit `core/ai-backend/src/generated/docs-index.ts`, patch changeset for `@checkstack/ai-backend` ("Docs index now reflects the new navigation for <area>"). If a docs slug in `APP_DOC_SLUGS` (`core/common/src/docs-links.ts:11-20`) moves, update it (the `docs-links.test.ts` guard fails otherwise).

3.9 AI parity work:
- New procs need `meta.ai` (P2 preferences, P5a triage ack/snooze/list, Starred/Recent read/write if backend-persisted). Starred/Recent: `effect: "read"` for list; for star/unstar either `{ effect: "write", ... }` or `{ exclude: "personal UI bookmark state; not an operator task" }` - decide once (open question).
- IA in AI answers: add a tool `ai.getUiLocation` (or extend `ai.searchDocs` results) that returns `{ label, breadcrumb: string[], url }` for a page or object type from the IA tree, so the assistant can say "Settings > Organization > Secrets" without relying on docs prose. Source of truth = `@checkstack/common` IA labels + each plugin's `ia-locations.ts`. Register via `aiToolProjectionExtensionPoint` or a hand tool in ai-backend (then add it to `HAND_AUTHORED_SOURCES`).
- Guidance edits: `core/dashboards-backend/src/ai/guidance.ts:45-47` ("start page" -> "home dashboard view; Home shows the triage queue by default"); `TOOL_PRIVACY_INSTRUCTION` (`system-prompt.ts:77-85`) add "name UI locations as breadcrumbs (Area > Page)"; tool descriptions saying "in the UI" (satellite/telemetry contracts listed in 1.12) -> "in Settings > Organization > Telemetry sources" once P5e lands.
- Page-aware assistant panel (P5f): add `pageContext?: { routeId: string; params: Record<string, string>; ia: string[]; environment?: string; timeRange?: { from: string; to: string } }` to the chat send input in `core/ai-common/src/rpc-contract.ts`; ai-backend renders it as an untrusted-data "Current page" prompt section (`prompt-sections.ts`), never as instructions. The `/ai/chat` route stays as a full-page fallback and redirects to `/?assistant=open` only if the Shell section decides so. Memory/skills move under Automations (IA parent `automations`).
- `check:ai-exposure` and `check:ai-surface` must pass in each PR; add `dryRun` tests only where a propose tool is added (Home triage has none).

3.10 Changesets (per `.changeset/README.md` and `.claude/rules/changesets.md`: minor + "BREAKING CHANGES:" text, never major, never `@checkstack/sdk`):

| Package | Bump | When | BREAKING note |
|---|---|---|---|
| `@checkstack/frontend-api` | minor | P2 (AppRootSlot), P3 (ia, redirects, nav deprecated) | P8: `NavEntry`, `PluginRoute.nav`, `NavGroups`, `NAV_GROUP_ORDER`, `NAV_GROUPS_COLLAPSED_BY_DEFAULT`, `NavbarLeft/Center/RightSlot` removed; use `ia`, `AppRootSlot`, top-bar slots |
| `@checkstack/ui` | minor | P1 (tokens, glyphs, components), P8 | P8: `AmbientBackground` removed, aurora tokens removed, `Page` hero/aurora props removed; default radii/shadows change (visual break for plugin UIs) |
| `@checkstack/frontend` (+ `tailwind-preset.js`) | minor | P2, P4, P7, P8 | P7: new interface default; P8: classic removed; preset token values changed |
| `@checkstack/common` | minor | P3 | none (additive IA ids) |
| `@checkstack/theme-common`, `-backend`, `-frontend` | minor | P2, P8 | P8: shell preference removed (if removed) |
| `@checkstack/command-common`, `-backend`, `-frontend` | minor | P3/P4 | search result shape gains `location` (additive) |
| `@checkstack/ai-common`, `ai-backend`, `ai-frontend` | minor | P5f | chat page becomes a panel; `/ai/chat` redirects |
| `@checkstack/ai-backend` | patch | every docs PR | docs index regenerated |
| every migrated `core/*-frontend` (25 listed in 1.2 + anomaly-frontend) | minor | their P5 PR | routes moved; old URLs redirect (not breaking for users; note it for plugin authors deep-linking to them) |
| `@checkstack/dashboards-frontend`, `dashboard-frontend` | minor | P5a | Home no longer renders the dashboard by default (BREAKING for users relying on it as landing; setting remains) |
| `@checkstack/scripts` | minor | P9 | scaffolded frontend uses `ia` instead of `nav.group` |
| `create-checkstack-plugin` | patch/minor | P9 | follows templates |
| `@checkstack/test-utils-frontend` | minor | P6.6 | new shell fixtures |
| every `*-common` adding procs (theme-common, triage owner) | minor | P2/P5a | none; required so `generate:sdk:check` passes |

Each stateful changeset (preferences, Starred/Recent, Acknowledge/Snooze) answers the three state-and-scale questions (`.claude/rules/state-and-scale.md`).

3.11 Third-party plugin migration:
- Templates (P9, `core/scripts/src/templates/`):
  - `frontend/src/index.tsx.hbs:30-37`: replace `nav: { group: "Workspace", ... }` with `ia: { parent: IaNodes["settings.platform"], entry: { label: "{{pluginNameSentence}}", icon: Boxes } }` and a comment listing the IA parents; add a commented `redirects: []` example. Add a `pluginNameSentence` helper to the scaffolder (`scaffold-plugin.ts`) so labels are sentence case.
  - `frontend/src/components/{{pluginNamePascal}}ListPage.tsx.hbs`: use `PageLayout` + `DataTable`/list primitives and `StatusGlyph` instead of hand-styled `Card` grid; no `font-semibold` card titles beyond the type scale.
  - `react/src/components/*.tsx.hbs`: same token-only styling.
  - `standalone-root/eslint.config.mjs.hbs`: ship `no-banned-styles` to external plugins. The rule lives in `scripts/eslint-rules` (monorepo-only); publish it as `@checkstack/eslint-plugin` (new package, or export from `@checkstack/scripts`) so standalone workspaces can enable it. Open question.
  - `frontend/README.md.hbs`: link to the migration guide.
  - Update `core/scripts/src/templates.test.ts` and `scaffold/scaffold-plugin.test.ts` snapshots; `create-checkstack-plugin/src/scaffold-standalone.test.ts`.
- Migration guide (`developer-guide/frontend/migrating-to-porcelain.md`): table `NavGroups.* -> IaNodes.*` (the same as `NAV_GROUP_TO_IA_PARENT`), `NavbarRightSlot` headless -> `AppRootSlot`, visible navbar items -> top-bar slots or Settings entries, `/config` page -> Configure tab + redirect, token cheat-sheet (old class -> new token), banned patterns list, how to test both shells (`?ui=porcelain`), timeline with dates, "what happens if you do nothing" (R: appears via the nav->ia mapping; R+2: build breaks on `nav`).
- Runtime compatibility: because `@checkstack/frontend-api` is a shared MF singleton with `requiredVersion: false` (`core/frontend/vite.config.ts:129-133`), an old remote calling a removed export fails at runtime after P8. Mitigation: in P8 keep `NavGroups` as a frozen deprecated constant export (values only, unused by the host) for one extra release, and have `plugin-registry.ts` log a clear deprecation error naming the plugin when a route still has `nav` but no `ia`, and still map it (do not drop the plugin's pages).

3.12 Usability validation protocol (P0 before, P7 after):
- Tree test (between-subjects, Treejack-style, text-only): arms = current tree (baseline), recommended hybrid (the BRIEF IA), plus optional pure-B / pure-A arms per the report (line 96). 15-25 participants per arm (report: card sorting 10-30; tree tests need similar). Recruit from Checkstack users (GitHub discussions, the maintainer's network) and on-call engineers unfamiliar with Checkstack, split roughly evenly; record role.
- Tasks (10-15, from report line 96, mapped to the target tree): find why checkout-api is red (triage); see all anomalies from the last day (triage); see all open incidents (triage); create an SLO for checkout-api; add a widget to the public status page; rotate a secret; change your notification preferences; find the trace for a failing request; pause a health check during maintenance; connect a GitOps repository; add yourself to a team; find which systems depend on payments-db; install a plugin; change the default environment; find the API docs.
- Metrics: success per task, directness, time, first click. Targets: >= 75% success every task, >= 80% triage tasks (first three), any task < 50% = structural defect (re-tree, not relabel). Compare against the 62% median.
- First-click tests on prototypes (the R3 mockups as static images or a clickable prototype): sidebar label noticed; system tabs found from a deep link (land on a system page from a notification, "where are this system's SLOs?"); Home triage grouping understood ("which system should you look at first?"); Acknowledge vs Snooze understood; environment picker found; "Back to <origin>" vs breadcrumb used correctly. Target first-click success >= 80%.
- Run again after P7 (same tasks, porcelain tree only) to confirm no regression on the real build.
- After launch telemetry (on-instance, privacy-preserving, opt-in by admin, never sent off the instance): a tiny `ui-metrics` endpoint (or OTel metrics through the existing backend observability, `docs/.../developer-guide/backend/observability.md`) recording aggregate counters only: (a) navigation source per page view (`sidebar | breadcrumb | search | in-page link | back-to-origin | redirect | direct`), (b) ⌘K searches with zero results and the query's IA-area guess (no raw query text stored unless the admin enables it), (c) redirect hits per old route (tells when bookmarks die out; never removes them though), (d) time-to-first-action on Home triage (open system, acknowledge, open incident), (e) shell toggle opt-outs with optional reason, (f) Settings search usage vs sidebar entry clicks, (g) "Back to <origin>" use. Report as a Platform settings page or as metrics in the instance's own Checkstack metric stream (dogfooding). Requires `meta.ai` on any read procedure. Open question whether to build this at all.

---

## 4. Cross-team dependencies

- Foundations (tokens/type/glyphs) -> needed by P4/P5; must deliver `porcelainTokens` as a TS object (P6.2 depends on it) and keep legacy token names as aliases (1.5 MF fact).
- Shell/IA section -> owns the IA tree contents, top-bar slots and labels; P3 here provides the mechanism (`ia`, redirects, guard). The glossary and labels must be frozen after P0.
- Home section -> needs P2's shell-aware `HomeRoute` and the triage backend `meta.ai`; the dashboards guidance change follows it.
- System page section -> tab metadata in `catalog-common`; the style guard's scope list for its card files replaces `no-inline-detail-card-chrome`.
- Signals/Explore section -> redirects for the three stream lists.
- Settings section -> largest redirect set and docs set (P5e); depends on P3 guard + P6.4 docs paths.
- AI/assistant section -> `pageContext` contract; relies on P2 toggle and P3 IA labels for `getUiLocation`.
- Everyone relies on P6.6 e2e helpers and the `porcelain` Playwright project to land their e2e updates without breaking the classic suite.
- What must land first: P1 token scope + P2 switch + P3 IA mechanism (in any order, in parallel). Nothing user-visible ships before P0 results freeze the labels.

---

## 5. Risks, migration and backwards compatibility

1. **Side-by-side drift (Dynatrace).** Two shells invite diverging pages. Mitigation: one global toggle, shared pages, token-scoped styling, fixed dates in the first release note, and P8 scheduled as a tracked issue with the date in its title.
2. **Headless slot breakage.** Dropping `NavbarRightSlot` in the new top bar would silently stop theme sync, tips sync, mention registration and the onboarding guard (1.3). Mitigation: `AppRootSlot` in P2 before any porcelain chrome; test that it mounts once in both layouts.
3. **Old URLs in the wild.** Notifications, Slack, Jira issues and bookmarks hold `/healthcheck/config`, `/incident/config`, `/catalog/config`, etc. (27 backend files emit links). Redirects are permanent; backend links switch to canonical new routes in the same PR as the move; `check:ia` blocks dangling redirects and chains.
4. **Remote plugin styling.** `@checkstack/ui` is bundled per remote; removing token names or Tailwind colour keys from the preset breaks installed plugins' CSS. Mitigation: remap values, never rename, until a separately announced preset break.
5. **Runtime API removal for remotes.** `@checkstack/frontend-api` is a singleton; removing `NavGroups`/Navbar slots in P8 crashes old remotes that import them. Mitigation: keep inert deprecated exports one release longer; registry maps `nav` -> `ia` with a logged warning.
6. **E2E churn.** 153 case-sensitive selectors and 24 h2 assertions break on sentence-case renames. Mitigation: helpers (P6.6), porcelain project runs a growing subset, classic project keeps the full suite until P7; each P5 PR owns its specs.
7. **Contrast failures in the brief's palette** (light degraded/maintenance as text, border-strong). Must be resolved by Foundations before P4 or the P6.2 test blocks merges.
8. **Docs/assistant drift.** The assistant gives directions from the docs index; docs already contradict the app (1.11). Mitigation: P6.4 docs UI-path check + `getUiLocation` tool + docs updated in the same PR as each move.
9. **Home default change** surprises users whose landing page is a configured dashboard. Mitigation: Home view switch remembers the last choice per user; org admins can set the dashboard as default view; BREAKING note in `dashboards-frontend`.
10. **`@checkstack/ui` is 1.36.0**: "minor with BREAKING note" is a semver violation at 1.x. Needs a maintainer decision.
11. **Toggle state read path.** Preference must be read from Postgres via the theme plugin (same on every pod); the localStorage copy is only a first-paint cache, never authoritative.
12. **Performance.** Porcelain removes blur/aurora, which helps low-power devices; the remaining risk is heartbeat strips per row (System list, Home). Respect `.claude/rules/performance.md` per-row slot rules; memoize contexts.

BREAKING changeset notes to pre-write (text for P7/P8):
- "BREAKING CHANGES: The new interface (Porcelain) is now the default. Users can switch back under Settings > Personal > Appearance until <date>; admins can set the organization default."
- "BREAKING CHANGES: `PluginRoute.nav`, `NavEntry`, `NavGroups`, `NAV_GROUP_ORDER`, `NAV_GROUPS_COLLAPSED_BY_DEFAULT` and `NavbarLeftSlot`/`NavbarCenterSlot`/`NavbarRightSlot` are removed. Declare `ia: { parent, entry }` on routes and mount headless components in `AppRootSlot`. See /checkstack/developer-guide/frontend/migrating-to-porcelain/."
- "BREAKING CHANGES: `AmbientBackground` and the `--aurora-*` tokens are removed from `@checkstack/ui`."

---

## 6. Open questions for the maintainer

1. Timeline: which release is R (opt-in), and the fixed calendar date for classic removal? Proposal: R+1 default flip 4 weeks after R, removal 8 weeks after the flip.
2. Toggle scope: per-user preference + org default (proposed), or org-wide only? Should admins be able to force-lock porcelain before R+1?
3. URLs: keep plugin-prefixed URLs (`/secrets/`) with IA parents (fewest redirects, proposed), or move to IA URLs (`/settings/organization/secrets`) with redirects for everything? This decides the size of P5e.
4. `@checkstack/ui` is already 1.x: accept "minor + BREAKING note" at 1.x, or treat the P8 removal as the one allowed major?
5. Publish the `no-banned-styles` rule for external plugins (new `@checkstack/eslint-plugin` package) or keep it monorepo-only?
6. Light-mode status colours: RESOLVED. `*-text` variants added (brief hues kept for glyphs/fills/ticks), `border-strong` darkened to 3:1; guarded by `core/ui/src/themes.contrast.test.ts`.
7. Add `@storybook/test-runner` + axe (and optional screenshot diffs) to CI, or keep Storybook docs-only?
8. Starred/Recent: server-side per user (cross-device, needs procs + `meta.ai`) or localStorage only? Expose star/unstar to the assistant or `exclude`?
9. On-instance findability telemetry: build it (admin opt-in, aggregate only), or rely on tree/first-click tests only?
10. Feedback channel for the opt-in banner: GitHub discussion link, or an in-app form?
11. Should `/ai/chat` remain a full page alongside the panel, or redirect to the panel?
12. Who recruits tree-test participants, and is a paid tool (Treejack/Optimal Workshop, Maze) acceptable, or an open-source alternative?
