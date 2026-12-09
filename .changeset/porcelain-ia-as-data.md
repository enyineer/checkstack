---
"@checkstack/common": minor
"@checkstack/frontend-api": minor
"@checkstack/frontend": minor
"@checkstack/scripts": minor
"@checkstack/about-common": minor
"@checkstack/about-frontend": minor
"@checkstack/ai-common": minor
"@checkstack/ai-frontend": minor
"@checkstack/announcement-common": minor
"@checkstack/announcement-frontend": minor
"@checkstack/api-docs-common": minor
"@checkstack/api-docs-frontend": minor
"@checkstack/auth-common": minor
"@checkstack/auth-frontend": minor
"@checkstack/automation-common": minor
"@checkstack/automation-frontend": minor
"@checkstack/catalog-common": minor
"@checkstack/catalog-frontend": minor
"@checkstack/dashboards-common": minor
"@checkstack/dashboards-frontend": minor
"@checkstack/dependency-common": minor
"@checkstack/dependency-frontend": minor
"@checkstack/gitops-common": minor
"@checkstack/gitops-frontend": minor
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-frontend": minor
"@checkstack/incident-common": minor
"@checkstack/incident-frontend": minor
"@checkstack/infrastructure-common": minor
"@checkstack/infrastructure-frontend": minor
"@checkstack/integration-common": minor
"@checkstack/integration-frontend": minor
"@checkstack/logstream-common": minor
"@checkstack/logstream-frontend": minor
"@checkstack/maintenance-common": minor
"@checkstack/maintenance-frontend": minor
"@checkstack/metricstream-common": minor
"@checkstack/metricstream-frontend": minor
"@checkstack/notification-backend": minor
"@checkstack/notification-common": minor
"@checkstack/notification-frontend": minor
"@checkstack/pluginmanager-common": minor
"@checkstack/pluginmanager-frontend": minor
"@checkstack/queue-common": minor
"@checkstack/queue-frontend": minor
"@checkstack/satellite-common": minor
"@checkstack/satellite-frontend": minor
"@checkstack/script-packages-common": minor
"@checkstack/script-packages-frontend": minor
"@checkstack/secrets-common": minor
"@checkstack/secrets-frontend": minor
"@checkstack/slo-common": minor
"@checkstack/slo-frontend": minor
"@checkstack/status-page-common": minor
"@checkstack/status-page-frontend": minor
"@checkstack/telemetry-common": minor
"@checkstack/telemetry-frontend": minor
"@checkstack/tracestream-common": minor
"@checkstack/tracestream-frontend": minor
---

Information architecture as data: flat-noun URLs, IA placement on every route,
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
