> [!NOTE]
> Section of the Porcelain redesign plan. Where it disagrees with [PLAN.md](../PLAN.md) section 2 (binding decisions and maintainer answers), PLAN.md wins. Notably: no user-facing toggle, flat URLs, no tree test.

# 03 - System page as the hub, and the Systems section

Scope: `core/catalog-frontend/src/components/SystemDetailPage.tsx` and everything that renders into it; the Systems section of the IA (catalog table + preview drawer, Groups, Environments, Dependency map as a Systems view, Configure merged into Systems). Target design: `R3System.dc.html` (breadcrumb, title + status badge, meta line, "Ask about this system" + overflow, outage banner, one row of plugin tabs with problem/total counts, Overview with heartbeat strips + SLO rulers, right rail with Owner and on-call / Depends on / Affected downstream / Recent changes).

All paths are relative to the repo root unless absolute.

---

## 1. Current state

### 1.1 The page itself

| Fact | Citation |
|---|---|
| Route `catalog.systemDetail` = `/catalog/system/:systemId`, no tab segment; registered with no `title`, no `accessRule` | `core/catalog-common/src/routes.ts:6-10`, `core/catalog-frontend/src/index.tsx:57-63` |
| The page loads **every** system (`getSystems({})`) and every group (`getGroups({})`) and then `.find()`s the one it needs, instead of `getSystem({systemId})` / `getSystemGroups` | `SystemDetailPage.tsx:164-169`, `:186`, `:197-204` (procedures exist: `core/catalog-common/src/rpc-contract.ts:143` `getSystem`, `:187` `getSystemGroups`) |
| Title rendered through `PageLayout` with an `Activity` icon; header actions = `SystemStateBadgesSlot` badges + "Edit system" (gated by `updateSystem.useGatedMutation` and GitOps lock) + `NotificationSubscriptionsManager` bell | `SystemDetailPage.tsx:148-159`, `:275-301` |
| No breadcrumbs, no status word, no owner/meta line, no environment status | `SystemDetailPage.tsx:295-302` |
| Top strip = `SystemDetailsTopSlot` (incident panel, maintenance panel, dependency alert) | `SystemDetailPage.tsx:303-304` |
| GitOps lock banner for managers when locked | `SystemDetailPage.tsx:306-310`, lock via `useProvenanceLock` `:134-138` |
| Main column = `SystemDetailsSlot` cards held behind a skeleton until each card reports via `onLoadingChange` (8s grace) | `SystemDetailPage.tsx:206-239`, `:268-273`, `:317-331` |
| Right column "context" box uses a gradient + drop shadow (both banned by Porcelain) | `SystemDetailPage.tsx:334` |
| Right column content: About (description, created/updated tiles), `SystemMetaSlot`, Contacts (read + pencil), Additional Links (read + pencil), Team Access (pencil, managers), Dependencies (pencil opening `SystemEditorSlot` in a dialog), Groups chips, Metadata | `SystemDetailPage.tsx:335-522` |
| Four manage dialogs (contacts, links, team access, dependencies) + `SystemEditor` dialog | `SystemDetailPage.tsx:64-70`, `:525-614` |
| Contacts are the only "people" data; a contact `label` like "On-Call" is free text | `core/catalog-backend/src/schema.ts:36-48`, `core/catalog-common/src/types.ts:17-47` |
| `System` has no owner/team column; ownership is a ReBAC owner grant written at create time (`teamId` is create-only input) | `core/catalog-common/src/types.ts:7-15`, `core/catalog-common/src/rpc-contract.ts:35-39`, `:214-218` |

### 1.2 Slots on or around the system page (all defined in `core/catalog-common/src/slots.ts`)

| Slot | Id | Context | Rendered by |
|---|---|---|---|
| `SystemDetailsTopSlot` | `plugin.catalog.system-details-top` | `{ system }` | `SystemDetailPage.tsx:304` |
| `SystemDetailsSlot` | `plugin.catalog.system-details` | `{ system, onLoadingChange? }` | `SystemDetailPage.tsx:212`, `:326-329` |
| `SystemStateBadgesSlot` | `plugin.catalog.system-state-badges` | `{ system }` | `SystemDetailPage.tsx:278`; `manage/SystemsTab.tsx:216`, `:650`; `browse/CatalogSystemRow.tsx:79` |
| `SystemMetaSlot` | `plugin.catalog.system-meta` | `{ system }` | `SystemDetailPage.tsx:369` |
| `SystemEditorSlot` | `plugin.catalog.system-editor` | `{ systemId }` | `SystemDetailPage.tsx:585-588` (dialog) |
| `SystemSignalsSlot` | `plugin.catalog.system-signals` | `{ systemIds, onSignals, onLoadingChange }` (headless) | NOT on the system page; `core/dashboard-frontend/src/components/DashboardSystemHealthSection.tsx:125`, `:294` |
| `CatalogSystemActionsSlot` | `plugin.catalog.system-actions` | `{ systemId, systemName, visibleSystemIds }` | `manage/SystemsTab.tsx:535` |
| `CatalogSystemBulkActionsSlot` | `plugin.catalog.system-bulk-actions` | `{ systems, onDone }` | `CatalogConfigPage.tsx` / `SystemsTab` bulk bar |
| `CatalogBrowseHealthSlot` | `plugin.catalog.browse-health` | `{ systemIds, onStatuses, onLoading? }` (headless) | `browse/CatalogBrowseHealth.tsx:35` |
| `CatalogBrowseDataBoundarySlot` | `plugin.catalog.browse-data-boundary` | `{ systemIds, groupIds }` + children | `browse/CatalogBrowseDataBoundary.tsx:31` |

Existing tab-with-metadata precedent: `InfrastructureTabsSlot` with `{ label, icon, readAccess, manageAccess, order }` metadata (`core/infrastructure-common/src/slots.ts:24-47`); `useSlotExtensions` returns `metadata` (`core/frontend-api/src/use-slot-extensions.ts:12-35`); `createSlot<TContext, TMetadata>` (`core/frontend-api/src/slots.ts:44-48`).

### 1.3 Every filler, by slot (registration line -> component file)

| Slot | Plugin | Extension id | Registration | Component | Data it reads |
|---|---|---|---|---|---|
| SystemDetailsTopSlot | incident | `incident.system-details-top.panel` | `core/incident-frontend/src/index.tsx:113` | `core/incident-frontend/src/components/SystemIncidentPanel.tsx` (237 lines) | `incident.getIncidentsForSystem` (`:101`); "Report incident" link to `/incident/config?action=create&systemId=` gated by `useProcedureAccess` (`:80-91`) |
| SystemDetailsTopSlot | maintenance | `maintenance.system-details-top.panel` | `core/maintenance-frontend/src/index.tsx:108` | `core/maintenance-frontend/src/components/SystemMaintenancePanel.tsx` (168) | `maintenance.getMaintenancesForSystem` (`:60`); "Schedule" link (`:39-50`) |
| SystemDetailsTopSlot | dependency | `dependency.system-details-top.alert` | `core/dependency-frontend/src/index.tsx:65` | `core/dependency-frontend/src/components/DependencyAlert.tsx` (138) | `dependency.getWarningsForSystem` (`:61`) |
| SystemDetailsSlot | healthcheck | `healthcheck.system-details.overview` | `core/healthcheck-frontend/src/index.tsx:203` | `core/healthcheck-frontend/src/components/HealthCheckSystemOverview.tsx` (287) | `healthcheck.getSystemHealthOverview` (`:81`), `catalog.getSystemEnvironments` (`:91`), `catalog.listEnvironments` (`:100`) |
| SystemDetailsSlot | slo | `slo.system-details.panel` | `core/slo-frontend/src/index.tsx:86` | `core/slo-frontend/src/components/SystemSloPanel.tsx` (86) | `slo.getObjectivesForSystem` (`:24`) |
| SystemDetailsSlot | anomaly | `anomaly.system-details.widget` | `core/anomaly-frontend/src/plugin.tsx:66` | `core/anomaly-frontend/src/components/SystemAnomalyWidget.tsx` (561) | `anomaly.getAnomalies` x2 (`:333`, `:339`), `listAnomalyNotificationMutes` (`:345`), `catalog.getSystemEnvironments` (`:354`); mute/unmute/suppress mutations (`:369-398`) |
| SystemDetailsSlot | dependency | `dependency.system-details.up-downstream` | `core/dependency-frontend/src/index.tsx:69` | `core/dependency-frontend/src/components/SystemDependenciesPanel.tsx` (315) | `dependency.getDependencies` (`:196`), **`catalog.getSystems` (all systems, `:201`)**, `healthcheck.getBulkSystemHealthStatus` (`:227`) |
| SystemDetailsSlot | dashboards | `dashboards.system-details.card` | `core/dashboards-frontend/src/index.tsx:57` | `core/dashboards-frontend/src/components/SystemDashboardsCard.tsx` (86) | `dashboards.listDashboardsForSystem` (`:24`); hides when empty and no create right (`:35`) |
| SystemDetailsSlot | logstream | `logstream.system-details.logs` | `core/logstream-frontend/src/index.tsx:63` | `core/logstream-frontend/src/components/LogsSystemCard.tsx` (41) | `logstream.listStreamsForSystem` (`:21`); chrome = catalog's `LinkedStreamsCard` |
| SystemDetailsSlot | metricstream | `metricstream.system-details.metrics` | `core/metricstream-frontend/src/index.tsx:54` | `core/metricstream-frontend/src/components/MetricsSystemCard.tsx` (41) | `metricstream.listStreamsForSystem` (`:21`) |
| SystemDetailsSlot | tracestream | `tracestream.system-details.traces` | `core/tracestream-frontend/src/index.tsx:70` | `core/tracestream-frontend/src/components/TraceSystemLinksCard.tsx` (47) | `tracestream.listStreamsForSystem` (`:27`) |
| SystemStateBadgesSlot | healthcheck | `healthcheck.system-health-badge` | `core/healthcheck-frontend/src/index.tsx:183` | `core/healthcheck-frontend/src/components/SystemHealthBadge.tsx` (50) | `getSystemHealthStatus` (`:29`) |
| SystemStateBadgesSlot | incident | `incident.system-incident-badge` | `core/incident-frontend/src/index.tsx:109` | `core/incident-frontend/src/components/SystemIncidentBadge.tsx` (77) | `getIncidentsForSystem` (`:50`) |
| SystemStateBadgesSlot | maintenance | `maintenance.system-maintenance-badge` | `core/maintenance-frontend/src/index.tsx:104` | `core/maintenance-frontend/src/components/SystemMaintenanceBadge.tsx` (52) | `getMaintenancesForSystem` (`:39`) |
| SystemStateBadgesSlot | slo | `slo.system-state-badge` | `core/slo-frontend/src/index.tsx:75` | `core/slo-frontend/src/components/SystemSloBadge.tsx` (57) | `getObjectivesForSystem` (`:28`) |
| SystemStateBadgesSlot | anomaly | `anomaly.system-badge` | `core/anomaly-frontend/src/plugin.tsx:48` | `core/anomaly-frontend/src/components/SystemAnomalyBadge.tsx` (59) | `getAnomalies` x2 (`:29`, `:34`) |
| SystemStateBadgesSlot | dependency | `dependency.system-state-badge` | `core/dependency-frontend/src/index.tsx:52` | `core/dependency-frontend/src/components/DependencyBadge.tsx` (49) | `getWarningsForSystem` (`:31`) |
| SystemMetaSlot | auth | `auth.catalog.system-access-meta` | `core/auth-frontend/src/index.tsx:308` | `core/auth-frontend/src/components/SystemAccessMeta.tsx` -> `ResourceManagedBy.tsx` | team relations + `auth.getTeam` per managing team |
| SystemMetaSlot | ai | `ai.system-meta.memories` | `core/ai-frontend/src/index.tsx:59` | `core/ai-frontend/src/components/SystemMemoryButton.tsx` (67) | `ai.listMemories({systemId})` in a Sheet; gated by `aiAccess.memoryRead` |
| SystemEditorSlot | dependency | `dependency.system-editor` | `core/dependency-frontend/src/index.tsx:79` | `core/dependency-frontend/src/components/DependencyEditor.tsx` (629) | dependency CRUD |
| SystemSignalsSlot | healthcheck, incident, maintenance, slo, anomaly, dependency, logstream, metricstream, tracestream | `*.dashboard.signals` | healthcheck `index.tsx:195`, incident `:117`, maintenance `:112`, slo `:90`, anomaly `plugin.tsx:59`, dependency `:88`, logstream `:72`, metricstream `:64`, tracestream `:80` | `*SignalsFiller.tsx` in each plugin | bulk per-system reads |
| CatalogSystemActionsSlot | healthcheck | `healthcheck.catalog.system-actions` | `core/healthcheck-frontend/src/index.tsx:213` | `SystemHealthCheckAssignment.tsx` (136) | bulk assigned counts |
| CatalogSystemActionsSlot | auth | `auth.catalog.system-scope-to-team` | `core/auth-frontend/src/index.tsx:304` | `ScopeSystemToTeamAction.tsx` | - |
| CatalogSystemBulkActionsSlot | auth | `auth.catalog.system-bulk-scope-to-team` | `core/auth-frontend/src/index.tsx:300` | `BulkScopeToTeamSystems.tsx` | - |
| CatalogBrowseHealthSlot | healthcheck | `healthcheck.catalog.browse-health` | `core/healthcheck-frontend/src/index.tsx:187` | `CatalogBrowseHealthFiller.tsx` | bulk status |
| CatalogBrowseDataBoundarySlot | healthcheck, slo, anomaly, dependency, notification, dashboard | various | healthcheck `:220`, slo `:82`, anomaly `plugin.tsx:55`, dependency `:61`, notification `core/notification-frontend/src/index.tsx:109`, dashboard `core/dashboard-frontend/src/index.tsx:67` | `CatalogBrowse*DataFiller.tsx`, `BulkSubscriptionStatusProvider.tsx` | bulk providers |

No filler lives under `plugins/` (only backend strategy/integration plugins there).

### 1.4 Backend data available for the banner and rail

| Need | What exists | Gap |
|---|---|---|
| Rolled-up status | `healthcheck.getSystemHealthStatus` -> `{ status, evaluatedAt, checkStatuses[ {configurationId, configurationName, status, lastRunAt, sliceCount, failingSliceCount, slices[{environmentId, sourceId, sourceLabel, status, lastRunAt}]} ], override? {status, source, reason, sourceId} }` (`core/healthcheck-common/src/rpc-contract.ts:36-118`, `:1147-1160`); cached on the shared platform cache, 15s TTL (`core/healthcheck-backend/src/cache.ts:13`) | none |
| Per-env status | `getBulkSystemHealthMatrix` (`rpc-contract.ts:1181-1224`) | none |
| "Down since" | `inStatusSince`/`inStatusForMs` exist ONLY on service-typed `getHealthState` / `getBulkHealthState` (`rpc-contract.ts:126-148`, `:1448-1481`), backed by `health_check_state_transitions` with a `(system_id, environment_id, to_status, transitioned_at)` index (`core/healthcheck-backend/src/schema.ts:181-216`). User-facing: per-check/per-slice `lastSuccessfulRunAt` in `getSystemHealthOverview` (`rpc-contract.ts:1272-1281`, `:1325-1331`) | no user-facing "status since" |
| Failing check + regions | `checkStatuses[].slices[]` with `sourceLabel` (satellite/region) and `failingSliceCount/sliceCount` | none for counts; "3 of 3 regions" derivable |
| Last result ("HTTP 503") | run `result` jsonb carries `message` ("Check failed: ..." or "Completed in Xms") and `metadata.collectors` (`core/healthcheck-backend/src/queue-executor.ts:1477-1485`, `:1657-1667`) | no curated one-line failure summary; assertion failures are not summarised; not exposed on any status read |
| Linked incident + last update | `incident.getIncidentsForSystem` (active, `core/incident-common/src/rpc-contract.ts:134-151`), `getBulkIncidentUpdates` (`:196`); the health `override.sourceId` names the forcing incident | no human-readable incident number (no `INC-208`; `IncidentSchema` has only uuid `id`, `core/incident-common/src/schemas.ts:62-77`) |
| Acknowledge | nothing; incident status enum has no acknowledged state (`schemas.ts:8-14`) | owned by Home triage plan (see section 4) |
| Downstream reach | `dependency.getDependencies({systemId, direction})` (`core/dependency-common/src/rpc-contract.ts:19-43`), `getWarningsForSystem` (`:90-102`) | count only after client-side filtering; edges to unreadable systems are dropped silently (accessNote `:29-32`) |
| Status page components | system ids live inside `status_pages.draft_layout` / `published_layout` jsonb widgets (`core/status-page-common/src/widget-types.ts:45-120`, `core/status-page-backend/src/schema.ts:46-52`) | no reverse lookup "which status pages show system X" |
| GitOps provenance | `gitops.getProvenance({kind, entityId})` (`core/gitops-common/src/rpc-contract.ts:18-38`): `lastSyncHash`, `lastSyncedAt`, `sourceUrl` (`core/gitops-backend/src/schema.ts:47-68`) | current state only, no sync history |
| Health-check config audit | `health_check_configurations.updatedAt` only; no revision table (`core/healthcheck-backend/src/schema.ts:39-75`) | no "timeout 5s -> 2s" history |
| Automation runs | `automation_runs.context_key` is "typically the systemId" for system triggers (`core/automation-backend/src/schema.ts:79-81`, `builtin-triggers.ts:303`); index only `(automation_id, context_key)` (`schema.ts:93-96`); `listRuns` filters only by `automationId`/`status` (`core/automation-common/src/schemas.ts:995-1000`) | no "runs for system" read, no index leading on `context_key` |
| Maintenance windows | `maintenance.getMaintenancesForSystem`, `systemHistory` page route (`core/maintenance-common/src/routes.ts:27-35`) | none |
| Generic transition log | `entity_transitions (kind, entity_id, field, from, to, at)` (`core/automation-backend/src/schema.ts:478-507`) | not readable by the UI |
| Audit / event log | none; `/pluginmanager/events` is the plugin event catalogue (`core/pluginmanager-common/src/routes.ts:20`, `core/pluginmanager-frontend/src/index.tsx:36-41`) | no audit log |
| On-call | nothing (no schedule/rotation concept anywhere; only a contact `label`) | entirely missing |
| Owner | team owner grant in ReBAC; read via `auth.listObjectRelations` / `listObjectRelationsBulk` (`core/auth-common/src/rpc-contract.ts:1272-1290`); `ResourceManagedBy` renders it | none |
| All problems for one system | backend `system.issues` AI tool fans out over `systemSignalsExtensionPoint` contributors (incident, maintenance, dependency, anomaly, ...) (`core/ai-backend/src/tools/system-issues.ts:184-200`, `core/ai-backend/src/extension-points.ts:80-128`) | lives in ai-backend; signal shape is label/detail strings, not structured banner facts |

### 1.5 AI ("Ask about this system")

Assistant is a full page only: routes `/ai/chat`, `/ai/memories`, `/ai/skills` (`core/ai-common/src/routes.ts:4-8`). `createConversation` takes no context (`core/ai-common/src/rpc-contract.ts:180-197`). No page-context API, no side panel, no query-param seeding. The only system-page AI surface is the memories button (`SystemMemoryButton.tsx`).

### 1.6 Systems section today

| Surface | Facts |
|---|---|
| `/catalog/` browse | `CatalogPage.tsx` grouped list (`browse/CatalogGroupSection.tsx`, `browse/CatalogSystemRow.tsx` link at `:56-57`), toolbar + URL state (`browse/browseState.logic.ts`, `group` param at `:23`), health rollup via `CatalogBrowseHealth.tsx`, bulk providers via `CatalogBrowseDataBoundary.tsx`. Header "Manage catalog" + "Add system" link to `/catalog/config` (`CatalogPage.tsx:81-99`). Nav in `NavGroups.monitoring` (`index.tsx:37-44`). No preview drawer, no owner column, no per-env column. |
| `/catalog/config` | `CatalogConfigPage.tsx` (766 lines) "Catalog Management" with in-memory tabs Systems / Groups / Environments (`:62`, `:84`, `:590-603`; tab NOT in URL); `manage/SystemsTab.tsx`, `GroupsTab.tsx`, `EnvironmentsTab.tsx`, `AssignMenu.tsx`, `MembershipChips.tsx`; `manageCapability` on the route (`index.tsx:47-56`). `?action=create` consumed once (`catalog-entry-points.logic.ts:13-18`). |
| Links into `/catalog/config` from elsewhere | `core/catalog-backend/src/index.ts:575`, `:584` (command/onboarding entries); `core/dashboard-frontend/src/components/DashboardWelcomeSection.tsx:57`; `DashboardSystemHealthSection.tsx:12`, `:227`, `:323`; `GettingStartedChecklist.tsx:62` |
| Dependency map | `/dependency/map`, nav `NavGroups.monitoring` order 3, `dependencyAccess.map` (`core/dependency-frontend/src/index.tsx:33-42`). `dependencyRoutes.systemDependencies` (`/dependency/system/:systemId`) is DEFINED but never registered (`core/dependency-common/src/routes.ts:28`). |
| Per-system pages in other plugins | `/incident/system/:systemId/incidents` (`core/incident-frontend/src/index.tsx:86-91`), `/maintenance/system/:systemId/history` (`core/maintenance-frontend/src/index.tsx:72-77`), `/healthcheck/history/:systemId/:configurationId` (`core/healthcheck-common/src/routes.ts:6-13`) |
| Global indexes accepting `?systemId=` as a FILTER | none. `systemId` is read only as a create-intent seed (`IncidentConfigPage.tsx:272`, `MaintenanceConfigPage.tsx:222`, `HealthCheckIDEPage.tsx:98`, `StrategyPickerPage.tsx:65`) |

### 1.7 Dependency-direction facts that constrain the design

- Domain backends already depend on `@checkstack/catalog-backend` (anomaly, dependency, dashboards, healthcheck, incident, maintenance, slo `package.json`), importing `CATALOG_SYSTEM_ENTITY_KIND`. So catalog-backend can own a backend extension point those plugins contribute to.
- `status-page-backend` depends on no catalog package (correct per `dependencies.md`); `status-page-frontend`, `automation-frontend`, `ai-frontend`, `auth-frontend` already depend on `@checkstack/catalog-common`.
- `catalog-frontend` already depends on `gitops-frontend`, `auth-frontend`, `notification-frontend`, `automation-common` (`core/catalog-frontend/package.json`); `logstream/metricstream/tracestream-frontend` depend on `catalog-frontend` (for `LinkedStreamsCard`).
- `telemetry-frontend` does not depend on catalog-common.
- Cross-plugin cache invalidation needs `foreignSignals` (`core/frontend-api/src/plugin.ts:240-251`); catalog-frontend cannot list healthcheck's `SYSTEM_STATUS_CHANGED` (`core/healthcheck-common/src/index.ts:97`) without a cycle.

### 1.8 Tests, docs, screenshots that touch this scope

- e2e: `core/e2e/tests/catalog.spec.ts`, `catalog-clone.spec.ts`, `rlac-catalog-groups.spec.ts`, `rlac-team-scoped.spec.ts`, `dependency.spec.ts`, `incident.spec.ts`, `maintenance.spec.ts`, `slo.spec.ts`, `onboarding.empty.spec.ts`, `status-page-event-rendering.spec.ts`, `markdown-editor.spec.ts`; `core/e2e/scripts/authed-e2e.workflow.mjs`.
- Screenshots: `core/screenshots/src/capture/manifest.ts`, `core/screenshots/src/seed/notifications-inbox.ts`.
- Unit: `core/catalog-frontend/src/catalog-entry-points.logic.test.ts`, `browse/*.logic.test.ts`, `components/SystemPreviewPicker.test.tsx`, `core/frontend-api/src/extension-slot-memo.test.ts`.
- Docs referencing the page/slots: `docs/src/content/docs/developer-guide/frontend/extension-points.md`, `developer-guide/frontend/routing.md`, `user-guide/concepts/systems-and-groups.md`, `user-guide/concepts/incidents.md`, `user-guide/concepts/maintenances.md`, `user-guide/concepts/health-checks.md`, `user-guide/concepts/anomaly-detection.md`, `user-guide/guides/first-health-check.md`, `user-guide/guides/schedule-maintenance.md`, `user-guide/installation/first-run-setup.md`, `user-guide/installation/upgrading.md`, `developer-guide/backend/system-links.md`, `developer-guide/backend/healthchecks/anomaly-detection.md`, `developer-guide/backend/notifications/subscriptions.md`, `developer-guide/ai/memory.md`, `user-guide/troubleshooting/notifications.md`.

---

## 2. Target state

### 2.1 Page anatomy (`/catalog/system/:systemId[/:tab[/*]]`)

```
Breadcrumb   Systems / Group: Payments / checkout-api          (IA tree, not history)
             [Back to Home]  (only when arrived cross-area, from shell's origin state)
H1           checkout-api  [diamond] Down                        Ask about this system   [...]
Meta         Owned by Payments · production [diamond] down · staging [square] up
Banner       (only when status != up / no_data) Down for · Failing · Response · Reach   [Acknowledge] [Open INC-208 | Declare incident]
Tabs         Overview | Health checks 1/4 | SLOs 1/2 | Incidents 1 | Anomalies 1 | Signals | Dependencies 3 | Dashboards 2 | Automations 3 ......... Settings
Body         tab content                                                          | Right rail (Overview only; collapses under 1200px)
```

- **Status badge** = one glyph + word derived from the situation read (`up | degraded | down | maintenance | no_data | paused`), never from a stack of plugin badges. `SystemStateBadgesSlot` stops rendering on this page (still used on list rows).
- **Meta line**: owner team(s) from the ReBAC owner grant; per-environment status from `situation.environments`.
- **Actions**: "Ask about this system" (secondary) + overflow menu `SystemActionsSlot` (Declare incident, Schedule maintenance, Add health check, Create SLO, Create dashboard, Link streams, Subscribe to notifications, Edit system, Delete system). The single filled ink button on the view is the banner's primary when the banner shows, otherwise none.
- **Tabs** one tier, from `SystemTabsSlot`; hidden when the plugin has neither content nor (for managers) configuration; `Settings` pinned right; counts as grey total or red outlined `problem/total`. Each tab body has a "View all in <global index>" link pre-filtered by `?systemId=` and the global index rows link back.
- **Overview**: summary cards contributed by tabs (`overview` metadata): Health checks heartbeat (full width), SLO rulers (half width each), then compact anomaly/incident/dashboards summaries only when non-empty. Plus the right rail.
- **Right rail**: Owner and on-call; Depends on (problems first); Affected downstream (systems + status page components); Recent changes.
- **Settings tab** (everyone sees read-only; managers edit): About (description, metadata, created/updated), Ownership and team access, Contacts, Links, Groups, Environments, Notifications subscription, Assistant memory, GitOps provenance, Danger zone (delete). Replaces the whole current right column and the four dialogs.

### 2.2 Slot decisions

| Today | Decision | New home |
|---|---|---|
| `SystemDetailsTopSlot` (incident, maintenance, dependency) | **Remove** (BREAKING). | Banner (situation read) for incident/maintenance/upstream facts; full lists move to Incidents / Dependencies tabs |
| `SystemDetailsSlot` (healthcheck, slo, anomaly, dependency, dashboards, logstream, metricstream, tracestream) | **Remove** (BREAKING), replaced by `SystemTabsSlot` (tab body + `overview` card) and `SystemTabSectionsSlot`. Keep a one-release compat shim: catalog renders legacy `SystemDetailsSlot` fillers in an "Other" section of Overview and logs a dev warning. | see 2.3 |
| `SystemStateBadgesSlot` | **Keep** for list rows (browse table, manage table, preview drawer, group views). **Stop rendering** on the system page header. | list rows only |
| `SystemMetaSlot` (auth access, ai memories) | **Rename** to `SystemSettingsSectionsSlot` with metadata `{ order, title }` (BREAKING; keep `SystemMetaSlot` as deprecated alias for one release). | Settings tab sections |
| `SystemEditorSlot` (dependency editor) | **Remove** (BREAKING); the editor renders inline in the Dependencies tab for managers. | Dependencies tab |
| `SystemSignalsSlot` | Unchanged here (Home plan owns its future). | Home |
| `CatalogSystemActionsSlot`, `CatalogSystemBulkActionsSlot`, `CatalogBrowseHealthSlot`, `CatalogBrowseDataBoundarySlot` | Keep; consumed by the merged Systems table. | Systems table |
| New `SystemActionsSlot` | header overflow items + banner primary candidates | header / banner |
| New `SystemRailSectionsSlot` | optional extra rail sections (e.g. future on-call integration) | right rail |

### 2.3 Tab assignment (owner plugin -> tab)

| Tab id | Label | Owner (declares tab) | Co-contributors (sections) | `useTabState` source (single per-system query, shared cache key with tab body) | count / problemCount | Overview card | Global index link |
|---|---|---|---|---|---|---|---|
| `overview` | Overview | catalog-frontend | - | always visible | - | - | - |
| `checks` | Health checks | healthcheck-frontend | - | `getSystemHealthStatus({systemId})` (already fetched by `SystemHealthBadge`) | `checkStatuses.length` / non-healthy count (env-scoped when env picker set) | Heartbeat strips (from `getSystemHealthOverview` recentRuns), full width | `/healthcheck/config?systemId=` (Monitors > Health checks) |
| `slos` | SLOs | slo-frontend | - | `getObjectivesForSystem` | objectives / breaching+at-risk | Ruler cards, half width | `/slo?systemId=` |
| `incidents` | Incidents | incident-frontend | maintenance-frontend (section "Maintenance") | `getIncidentsForSystem` + `getMaintenancesForSystem` | active incidents (red) / active+scheduled maintenances (grey) | Compact "Open incidents" list only when > 0 | `/incident?systemId=` |
| `anomalies` | Anomalies | anomaly-frontend | - | `getAnomalies({systemId, suppression:"active"})` | total active / state=anomaly | Compact list only when > 0 | new Monitors > Anomalies index `?systemId=` (Monitors plan) |
| `signals` | Signals | catalog-frontend (container tab, no own data) | logstream, metricstream, tracestream sections | `listStreamsForSystem` x3 (existing) | linked streams total / streams with important events in range | none (rail-free) | Explore > Signals `?systemId=` (Explore plan) |
| `dependencies` | Dependencies | dependency-frontend | - | `getDependencies({systemId,"both"})` + `getWarningsForSystem` | edges / upstream problems | none (rail covers it) | Systems > Dependency map `?focus=<systemId>` |
| `dashboards` | Dashboards | dashboards-frontend | - | `listDashboardsForSystem` | dashboards | none | `/dashboards?systemId=` |
| `automations` | Automations | automation-frontend | - | NEW `automation.listRunsForSystem({systemId, limit: 50})` | automations that ran for the system / failed runs (last 7d) | none | `/automation?systemId=` |
| `settings` | Settings | catalog-frontend (pinned end) | auth (ownership/access), ai (memory), notification (subscription), gitops (provenance) via `SystemSettingsSectionsSlot` | always visible | - | - | `/catalog?view=configure` |

Visibility rule (per tab): `visible = hasContent || (canConfigure && configurable)`. "Configurable" tabs (checks, slos, dependencies, dashboards, signals) show for a manager of the system even when empty, with an empty-state CTA; for read-only viewers an empty tab is hidden. Overview and Settings are always visible.

### 2.4 Outage banner

Shown when `situation.status in {down, degraded, maintenance}`; hidden for `up`, `no_data`, `paused`. Four facts plus actions, all from ONE read (`catalog.getSystemSituation`):

| Fact | Source |
|---|---|
| "Down for 34 min · since 13:48 in production" | healthcheck contributor: latest `health_check_state_transitions` row into the current status for the worst environment (indexed lookup) |
| "https /health from 3 of 3 regions · HTTP 503" | healthcheck contributor: worst check, `failingSliceCount/sliceCount` over slices with a `sourceLabel`, plus NEW `lastFailureSummary` of the newest failing run |
| "INC-208 investigating · updated 6 min ago" | incident contributor: active incidents for the system (prefer the one in `override.sourceId`), newest update time; needs NEW incident `number` |
| "4 dependent systems · 1 status page component" | dependency contributor (transitive downstream count, readable vs hidden) + status-page reverse lookup read by catalog-backend through `status-page-common` |
| Acknowledge | Home triage ack mutation (owned by Home plan), scoped to this system |
| Primary | `SystemActionsSlot` candidate with highest priority whose `visible` is true: incident-frontend yields "Open INC-208" when `situation.response.incidents[0]` exists, else "Declare incident" when `createIncident` is allowed for this system; else no primary |

Maintenance variant: hatched glyph, "In maintenance until 15:00 · <title>", primary "Open maintenance".

### 2.5 Right rail

| Section | Source | Notes |
|---|---|---|
| Owner and on-call | owner team(s) via `auth.listObjectRelations({objectType:"catalog.system", objectId})` filtered to `owner`; first user contacts whose label matches /on.?call/i as an interim "on-call"; `SystemRailSectionsSlot` for a future on-call integration | there is no on-call model; do NOT invent one here (open question) |
| Depends on | `dependency.getDependencies(direction:"upstream")` + `getBulkSystemHealthStatus` for status; sorted problems first, with "degraded 41m" from situation contributor | reuse `SystemDependenciesPanel` logic, but stop loading all systems (use `catalog.getEntities`/names resolve) |
| Affected downstream | `situation.reach.downstream[]` (status + since) and `situation.reach.statusPageComponents[]` | public pages labelled "public" |
| Recent changes | NEW `catalog.getSystemActivity({systemId, limit: 10})` fan-out (state transitions, incidents opened/resolved, maintenance started/ended, automation runs, GitOps syncs, check config edits) | v1 sources listed in 3.T6 |

### 2.6 New backend contracts (catalog owns the aggregate; domains contribute)

Owning plugin: **catalog-backend** defines `systemHubExtensionPoint`; domain backends that already depend on catalog-backend contribute. Platform data (GitOps, automation runs, status pages) is read by catalog-backend itself through those platforms' `*-common` client definitions (domain -> platform, allowed). No platform package imports catalog.

```ts
// core/catalog-common/src/system-situation.ts
export const SystemDisplayStatusSchema = z.enum(["up", "degraded", "down", "maintenance", "no_data", "paused"]);

export const SystemSituationSchema = z.object({
  systemId: z.string(),
  evaluatedAt: z.date(),
  status: SystemDisplayStatusSchema,
  /** When the system entered `status` (worst environment); null = unknown. */
  since: z.date().nullable(),
  /** Environment the `since` refers to; null = env-less / rollup. */
  sinceEnvironmentId: z.string().nullable(),
  environments: z.array(z.object({
    environmentId: z.string(),
    name: z.string(),
    status: SystemDisplayStatusSchema,
  })),
  failing: z.array(z.object({
    sourceId: z.string(),                 // "healthcheck" | "slo" | "anomaly" | ...
    kind: z.enum(["check", "slo", "anomaly", "dependency", "stream"]),
    id: z.string(),
    name: z.string(),
    status: SystemDisplayStatusSchema,
    since: z.date().nullable(),
    locations: z.object({ failing: z.number().int(), total: z.number().int(), labels: z.array(z.string()) }).nullable(),
    lastResult: z.string().max(200).nullable(),   // masked, one line
    lastResultAt: z.date().nullable(),
    href: z.string().nullable(),
  })),
  response: z.object({
    incidents: z.array(z.object({
      id: z.string(), reference: z.string(), title: z.string(),
      status: z.string(), severity: z.string(),
      forcesStatus: z.boolean(), lastUpdateAt: z.date().nullable(), href: z.string(),
    })),
    maintenances: z.array(z.object({
      id: z.string(), title: z.string(), status: z.string(),
      startsAt: z.date(), endsAt: z.date().nullable(), href: z.string(),
    })),
  }),
  reach: z.object({
    downstream: z.array(z.object({ systemId: z.string(), name: z.string(), status: SystemDisplayStatusSchema, since: z.date().nullable() })),
    hiddenDownstreamCount: z.number().int(),
    statusPageComponents: z.array(z.object({ statusPageId: z.string(), statusPageName: z.string(), label: z.string(), published: z.boolean() })),
  }),
  coverage: z.object({
    checkedSources: z.array(z.string()),
    inaccessibleSources: z.array(z.string()),
    failedSources: z.array(z.string()),
  }),
});
export type SystemSituation = z.infer<typeof SystemSituationSchema>;

export const SystemActivityItemSchema = z.object({
  id: z.string(),                         // `${sourceId}:${nativeId}`
  sourceId: z.string(),
  kind: z.enum(["status", "incident", "maintenance", "automation-run", "gitops-sync", "config-change", "catalog-change"]),
  at: z.date(),
  title: z.string(),                       // "Check edited · timeout 5s -> 2s"
  status: SystemDisplayStatusSchema.nullable(),
  actor: z.string().nullable(),
  href: z.string().nullable(),
});
```

```ts
// core/catalog-common/src/rpc-contract.ts (additions)
getSystemSituation: proc({
  ai: {
    effect: "read",
    description:
      "Get the current situation of one system in one call: its status and since when, which checks are failing from which locations and their last result, linked open incidents and maintenance, and how many dependent systems and status page components are affected. Resolve the system id with {{tool:catalog.listSystems}}. For problems across all systems use {{tool:system.issues}}.",
  },
  operationType: "query",
  userType: "public",
  access: [catalogAccess.system.read],
  instanceAccess: { idParam: "systemId" },
  accessNote: { summary: "each section is included only when the caller may read that source (health status, incidents, dependencies, status pages); unreadable sources are listed in coverage.inaccessibleSources; downstream systems the caller cannot read are counted in hiddenDownstreamCount, never named." },
})
  .input(z.object({ systemId: z.string(), environmentId: z.string().nullable().optional() }))
  .output(SystemSituationSchema),

getSystemActivity: proc({
  ai: {
    effect: "read",
    description:
      "List recent changes and events for one system, newest first: status changes, incidents opened or resolved, maintenance windows, automation runs, GitOps syncs and health check edits. Use it to answer what changed before a system broke. Resolve the system id with {{tool:catalog.listSystems}}.",
  },
  operationType: "query",
  userType: "public",
  access: [catalogAccess.system.read],
  instanceAccess: { idParam: "systemId" },
  accessNote: { summary: "items from a source the caller may not read are omitted and the source is listed in coverage.inaccessibleSources." },
})
  .input(z.object({ systemId: z.string(), limit: z.number().int().min(1).max(100).default(20), before: z.date().optional() }))
  .output(z.object({ items: z.array(SystemActivityItemSchema), coverage: SystemSituationSchema.shape.coverage })),
```

```ts
// core/catalog-backend/src/system-hub/extension-point.ts
export interface SystemSituationPart {
  status?: { status: SystemDisplayStatus; since: Date | null; sinceEnvironmentId: string | null;
             environments: Array<{ environmentId: string; status: SystemDisplayStatus }> };
  failing?: SystemSituation["failing"];
  incidents?: SystemSituation["response"]["incidents"];
  maintenances?: SystemSituation["response"]["maintenances"];
  downstream?: { items: SystemSituation["reach"]["downstream"]; hiddenCount: number };
}
export interface SystemHubContributor {
  sourceId: string;
  readSituation?(ctx: { systemId: string; environmentId: string | null; principal: AuthUser }):
    Promise<{ accessible: false } | { accessible: true; part: SystemSituationPart }>;
  readActivity?(ctx: { systemId: string; before: Date; limit: number; principal: AuthUser }):
    Promise<{ accessible: false } | { accessible: true; items: SystemActivityItem[] }>;
}
export interface SystemHubExtensionPoint {
  contribute(contributor: SystemHubContributor, meta: PluginMetadata): void;
}
export const systemHubExtensionPoint = createExtensionPoint<SystemHubExtensionPoint>("catalog.systemHub");
```

Merge rules (pure, tested): worst status wins with `maintenance` only when no `down`; `since` from the contributor that set the worst status; failing sorted down > degraded, then oldest `since`; contributor timeouts (2s each) land in `failedSources` and never fail the read.

Live updates: add `SYSTEM_SITUATION_CHANGED` signal to `catalog-common` (`resourceKey: systemId`). catalog-backend emits it from hook subscriptions on the events the contributors already publish (health status change, incident created/updated/resolved, maintenance status, dependency edge change); catalog-frontend's own auto-invalidator then refreshes `getSystemSituation` / `getSystemActivity` without catalog listing foreign signals.

Caching (per `optimization.md`): v1 no new cache. Every contributor read is an indexed point query on one system (`health_check_state_transitions_lookup_idx`; health status already on the shared cache; incidents/maintenance by system join; dependency by `source/target_system_id`). The status-page reverse lookup is the only scan (jsonb layouts); it gets a shared-cache entry via `createScopedCache` keyed `statuspage:system-refs:<systemId>` invalidated on publish/update/delete of any page (all pods see the delete with the Redis backend). Re-measure before adding any situation-level cache; if added, it must be the shared `CacheManager`, keyed per system AND per principal access fingerprint, never pod-local.

### 2.7 Frontend tab contract (catalog-common owns, domains contribute)

```ts
// core/catalog-common/src/system-tabs.ts
import type React from "react";
import { createSlot } from "@checkstack/frontend-api";
import type { AccessRule } from "@checkstack/common";
import type { System } from "./types";
import type { SystemSituation } from "./system-situation";

/** URL-safe tab id: /^[a-z][a-z0-9-]{1,31}$/; becomes /catalog/system/:systemId/:tab. */
export type SystemTabId = string;

/** Well-known ids so co-contributors and deep links agree without importing the owner. */
export const SystemTabIds = {
  overview: "overview", checks: "checks", slos: "slos", incidents: "incidents",
  anomalies: "anomalies", signals: "signals", dependencies: "dependencies",
  dashboards: "dashboards", automations: "automations", settings: "settings",
} as const;

export interface SystemTabStateInput {
  systemId: string;
  /** Global environment picker (from the URL); null = all environments. */
  environmentId: string | null;
  /** Caller can manage THIS system (global rule or team grant). */
  canManageSystem: boolean;
}

export interface SystemTabState {
  /** false = no content and nothing to configure for this caller: tab hidden. */
  visible: boolean;
  /** Grey total, e.g. 4 checks. Omit for no count. */
  count?: number;
  /** Red outlined numerator ("1/4"); 0 or omitted renders the grey total only. */
  problemCount?: number;
  /** Initial load only (TanStack `isLoading`), never background refetches. */
  loading: boolean;
}

export interface SystemTabGlobalLink {
  /** Resolved path of the global index, pre-filtered to this system. */
  href: string;
  /** Link text, e.g. "All health checks". */
  label: string;
  /** Rule needed to open `href`; the link renders as text without it. */
  accessRule?: AccessRule;
}

/** Context passed to a tab body / tab section component. */
export interface SystemTabContext {
  system: System;
  situation: SystemSituation | undefined;
  environmentId: string | null;
  canManageSystem: boolean;
  /** Remaining path after the tab segment (e.g. a check id), for in-tab deep links. */
  subPath: string | null;
}

/** Context passed to an Overview summary card. */
export interface SystemOverviewCardContext {
  system: System;
  environmentId: string | null;
  /** Href of the owning tab, for the card header link ("Health checks tab"). */
  tabHref: string;
  onLoadingChange: (sourceId: string, loading: boolean) => void;
}

interface SystemTabMetadataBase {
  id: SystemTabId;
  label: string;
  /** Ascending; core tabs use 10..90 in steps of 10. */
  order: number;
  /** "end" pins the tab to the right edge (Settings). */
  pinned?: "end";
  /** Coarse read gate; the tab is hidden without it (in addition to useTabState). */
  readAccess?: AccessRule;
  /** Pure function (no hooks) building the global-index link. */
  globalLink?: (input: { systemId: string; systemName: string }) => SystemTabGlobalLink | null;
  /** Optional Overview summary card. */
  overview?: {
    order: number;
    width: "full" | "half";
    load: () => Promise<{ default: React.ComponentType<SystemOverviewCardContext> }>;
  };
}

export type SystemTabMetadata =
  | (SystemTabMetadataBase & {
      kind?: "owned";
      /**
       * Hook returning the tab's state. MUST issue at most ONE per-system query
       * (or reuse queries the tab body / an existing badge already issues, so the
       * TanStack key dedupes) - never a list fan-out. Called by the page inside a
       * dedicated probe component per tab, so the hook order is stable.
       */
      useTabState: (input: SystemTabStateInput) => SystemTabState;
    })
  | (SystemTabMetadataBase & {
      /** No data of its own; visible iff any SystemTabSectionsSlot section for this id is. */
      kind: "container";
    });

/** One tab: `component`/`load` is the tab body, metadata describes it. */
export const SystemTabsSlot = createSlot<SystemTabContext, SystemTabMetadata>(
  "plugin.catalog.system-tabs",
);

export interface SystemTabSectionMetadata {
  tabId: SystemTabId;
  order: number;
  title?: string;
  readAccess?: AccessRule;
  /** Same contract as the tab hook; counts are summed into the tab's badge. */
  useSectionState: (input: SystemTabStateInput) => SystemTabState;
}

/** A section a second plugin adds to another plugin's (or a container) tab. */
export const SystemTabSectionsSlot = createSlot<SystemTabContext, SystemTabSectionMetadata>(
  "plugin.catalog.system-tab-sections",
);

export interface SystemActionMetadata {
  /** "menu" = overflow item; "primary" = banner primary candidate. */
  placement: "menu" | "primary";
  /** Higher wins for primary; ascending order for menu. */
  priority: number;
  group?: "respond" | "monitor" | "manage" | "danger";
  useAction: (input: { system: System; situation: SystemSituation | undefined }) => {
    visible: boolean;
    label: string;
    href?: string;
    onSelect?: () => void;
    /** Shows the item disabled with a reason instead of hiding it. */
    disabledReason?: string;
  };
}
export const SystemActionsSlot = createSlot<{ system: System }, SystemActionMetadata>(
  "plugin.catalog.system-actions-menu",
);

export const SystemSettingsSectionsSlot = createSlot<
  { system: System; canManageSystem: boolean; isGitOpsLocked: boolean },
  { order: number; title: string; readAccess?: AccessRule }
>("plugin.catalog.system-settings-sections");

export const SystemRailSectionsSlot = createSlot<
  { system: System; situation: SystemSituation | undefined },
  { order: number; title: string }
>("plugin.catalog.system-rail-sections");
```

Page mechanics (catalog-frontend `SystemHubPage`):
- `useSlotExtensions(SystemTabsSlot)` + `useSlotExtensions(SystemTabSectionsSlot)` read once; for each owned tab render `<TabStateProbe key={ext.id} useTabState={ext.metadata.useTabState} input={input} onState={report} />` (eager, renders `null`), memoised with stable `input` (`useMemo`) so `ExtensionSlot`-style memo bail-out holds (`performance.md`).
- Tab bar renders skeleton chips until every probe reported once (bounded 3s, like `SystemDetailPage.tsx:234-239`), so tabs do not pop in.
- Active tab from route param; unknown or hidden tab id -> redirect to `overview` (replace).
- Only the active tab body mounts (lazy). Overview mounts overview cards with the existing settle-together gate.
- Cost: one probe per tab, each a single per-system query that the badge/body/overview already issue -> no N+1 and no extra request on a warm cache. Unit test enforces "probe hooks call <= 1 query" via a fake client counter for each core tab.

### 2.8 Routes and breadcrumbs

```ts
// core/catalog-common/src/routes.ts
export const catalogRoutes = createRoutes("catalog", {
  home: "/",                                  // Systems table
  groups: "/groups",                          // Groups (browse + manage)
  groupDetail: "/groups/:groupId",            // group view (systems table filtered + group settings)
  environments: "/environments",              // Environments (browse + manage)
  map: "/map",                                // Dependency map view (element contributed by dependency-frontend)
  config: "/config",                          // legacy: redirects (see 5)
  systemDetail: "/system/:systemId",          // = overview
  systemTab: "/system/:systemId/:tab",
  systemTabDeep: "/system/:systemId/:tab/*",  // e.g. checks/<configurationId>
});
```

- IA parent for all of the above: `systems` node (shell plan owns the IA tree + CI guard; this plan declares the parents).
- Breadcrumb: `Systems / Group: <name> / <system>`. Group choice: `?group=<id>` carried from the origin (Systems table grouped view, group page) if the system is a member; else the first group by `sortOrder` from `getSystemGroups`; else omit the group crumb. Tab label is NOT a crumb (tabs are local navigation).
- Old per-system routes redirect into tabs: `/incident/system/:systemId/incidents` -> `/catalog/system/:systemId/incidents`; `/maintenance/system/:systemId/history` -> `/catalog/system/:systemId/incidents#maintenance`; unregistered `dependencyRoutes.systemDependencies` removed from `dependency-common`; `/dependency/map` -> `/catalog/map` (keep `dependencyRoutes.map` as redirect).

### 2.9 Systems section

| Page | Content |
|---|---|
| Systems (`/catalog`) | One table (replaces grouped list): columns status glyph+word, name, group(s), owner team, environments (glyph per env from `getBulkSystemHealthMatrix`), checks `failing/total`, open incidents, last change. Toolbar: search, scope Mine / My teams / All (owner grants via `auth.listObjectRelationsBulk`), group, environment, status, tag facets (existing `browseState.logic.ts`). Group-by toggle keeps the current grouped view as an option. Row click opens the preview drawer; name link / Enter opens the hub. "Configure" mode toggle (manage capability) reveals checkboxes, bulk bar (`CatalogSystemBulkActionsSlot`), row overflow (`CatalogSystemActionsSlot`, edit, clone, delete), "Add system". |
| Preview drawer | Right Sheet (opaque `bg-surface`, shadow allowed as a floating layer): title + status, meta line, situation banner facts (compact), top 3 failing items, owner + contacts, tab shortcuts with counts (from the same probes, mounted only for the open system), "Open system", "Ask about this system". URL `?preview=<systemId>` so it is deep-linkable and Back closes it. |
| Groups (`/catalog/groups`) | Group list with rollup status + member counts (existing rollup logic `healthRollup.logic.ts`), manage actions from `GroupsTab.tsx` inline (create/rename/reorder/delete, membership). Group detail = Systems table pre-filtered + group settings. |
| Environments (`/catalog/environments`) | Environment list with per-env rollup + member counts; manage actions from `EnvironmentsTab.tsx` inline. |
| Dependency map (`/catalog/map`) | Existing `DependencyMapPage` element contributed by dependency-frontend via a `CatalogViewsSlot` (`{ id, label, order, accessRule, load }`) so catalog does not import dependency. `?focus=<systemId>` centres a system (the Dependencies tab links here). |

---

## 3. Work breakdown (ordered)

Each task lists packages/files, API changes, tests, docs, changeset, AI parity, size.

### T1. Hub contracts in catalog-common (S)
- Files: new `core/catalog-common/src/system-tabs.ts`, `system-situation.ts`; edit `slots.ts` (deprecations), `routes.ts` (2.8), `index.ts` exports, `signals.ts` (`SYSTEM_SITUATION_CHANGED`, resourceKey `systemId`).
- APIs: everything in 2.6 (schemas) and 2.7 (slots), `catalogRoutes` additions.
- Tests: `system-tabs.test.ts` (tab id regex, `SystemTabIds` uniqueness), `signals.test.ts` extension, `routes` resolve test.
- Changeset: `@checkstack/catalog-common` minor ("BREAKING: SystemDetailsSlot, SystemDetailsTopSlot, SystemEditorSlot deprecated, removed in T13; SystemMetaSlot renamed to SystemSettingsSectionsSlot").
- Docs: `developer-guide/frontend/extension-points.md` (new "System hub" section with the contract, rules: one query per probe, visibility rule, container tabs, sections), `developer-guide/frontend/routing.md` (tab routes). Regenerate docs index + ai-backend patch changeset.

### T2. catalog-backend system hub extension point + reads (L)
- Files: new `core/catalog-backend/src/system-hub/{extension-point.ts, merge.logic.ts, situation-service.ts, activity-service.ts, status-page-refs.ts, gitops-activity.ts, automation-activity.ts}`; `core/catalog-backend/src/index.ts` (register EP, router handlers, hook subscriptions emitting `SYSTEM_SITUATION_CHANGED`); `core/catalog-common/src/rpc-contract.ts` (`getSystemSituation`, `getSystemActivity`).
- catalog-backend new deps: `@checkstack/gitops-common` (already a frontend dep), `@checkstack/automation-common`, `@checkstack/status-page-common` (domain -> platform: allowed); run `bun run typecheck:references:generate`.
- Authz: handler-enforced per-source gating (each contributor returns `accessible:false`); downstream names filtered by `catalog.system` read. Pure `resolveSituationCoverage` + `mergeSituation` functions; behavioral tests per principal kind (global rule holder, team grant holder, neither, service) per `rlac.md`; `accessNote` on both procs (text in 2.6).
- Tests: `merge.logic.test.ts` (worst-wins, maintenance precedence, since selection, ordering, timeout -> failedSources), `situation-access.test.ts`, `activity-merge.test.ts` (sort, limit, `before` paging), router tests with fake contributors.
- AI parity: both procs carry `meta.ai` read (2.6); add guidance section via `aiGuidanceExtensionPoint` "Investigating one system" (chain: `catalog.listSystems` -> `catalog.getSystemSituation` -> `catalog.getSystemActivity` -> drill into `healthcheck.getSystemHealthOverview` / `incident.get`); `bun run check:ai-exposure`, `check:ai-surface` (add catalog-backend to `HAND_AUTHORED_SOURCES` in `scripts/check-ai-surface.logic.ts` if guidance registered).
- State and scale: all state is in plugin Postgres tables; reads are identical on every pod; nothing duplicated.
- Changesets: `@checkstack/catalog-backend` minor, `@checkstack/catalog-common` minor.
- Docs: new `docs/src/content/docs/developer-guide/backend/system-hub.md` (extension point, contributor contract, merge rules), `user-guide/concepts/systems-and-groups.md` (system page section).

### T3. Domain contributors to `systemHubExtensionPoint` (M each, L total)
| Plugin | Contribution | New/changed backend | Files |
|---|---|---|---|
| healthcheck-backend | status + since (from `health_check_state_transitions`), environments, failing checks with locations, `lastResult` | NEW pure `summarizeRunFailure(run)` -> one-line masked text: transport `message` minus "Check failed: " prefix; else first failed assertion "statusCode equals 200 (got 503)"; persisted? no - computed from the newest unhealthy run's `result` | `core/healthcheck-backend/src/system-hub-contributor.ts`, `run-failure-summary.ts` (+ tests incl. secret masking), `index.ts` |
| healthcheck-backend | activity: status transitions; config edits (after T3a) | - | same |
| incident-backend | active incidents + last update time; activity: opened/resolved | NEW `incidents.number` (T3b) | `core/incident-backend/src/system-hub-contributor.ts` |
| maintenance-backend | active/next maintenance; activity: started/ended | - | `core/maintenance-backend/src/system-hub-contributor.ts` |
| dependency-backend | downstream (transitive) with status/since, hidden count; activity: edge added/removed (from `updatedAt`, v1) | - | `core/dependency-backend/src/system-hub-contributor.ts` |
| slo-backend | failing = breaching objectives | - | `core/slo-backend/src/system-hub-contributor.ts` |
| anomaly-backend | failing = active anomalies (state `anomaly`) | - | `core/anomaly-backend/src/system-hub-contributor.ts` |
- Tests per contributor: accessible/inaccessible principal, empty system, worst-case ordering; healthcheck "HTTP 404 is a completed request" style test for `summarizeRunFailure` (no transport error -> assertion summary).
- Changesets: minor per backend.

### T3a. Health-check configuration change log (M) - healthcheck plan may own; needed for "Check edited · timeout 5s -> 2s"
- New table `health_check_configuration_changes (id, configuration_id, changed_at, changed_by, changed_by_name, change jsonb {field, from, to}[])`, index `(configuration_id, changed_at desc)`; new migration via `bun run --filter '@checkstack/healthcheck-backend' generate` (append-only).
- Written in `updateConfiguration`, `pauseConfiguration`, `resumeConfiguration`, `associateSystem`, `disassociateSystem`, GitOps reconcile (actor "GitOps"). Secrets never diffed (field name only).
- Retention: covered by healthcheck retention job.
- Tests: diff builder (pure), secret redaction, write on each mutation.

### T3b. Incident human reference (S-M) - incident plan may own
- `incidents.number integer` with a sequence, backfilled by `created_at` order in the same migration; `IncidentSchema.reference = "INC-" + number`; `resolveIncidentRefs` accepts `INC-208`. Needed by banner, rail, Home.

### T4. Status page reverse lookup (S)
- `core/status-page-common/src/rpc-contract.ts`: `listSystemReferences({ systemId })` -> `{ pages: [{ statusPageId, statusPageName, published, components: [{ widgetType, label }] }] }`, `userType: "authenticated"`, `access: [statusPageAccess.read]` (whatever the page read rule is), `meta.ai` read ("Which status pages show this system, and under which public label").
- `core/status-page-backend`: resolver walks draft + published layouts (`widget-types.ts` `SystemBindingSchema`, banner `systemIds`, `GroupStatusConfig.groupId` -> needs group members: status-page-backend must NOT call catalog; return `groupIds` and let catalog-backend expand). Shared-cache entry per `systemId`, invalidated on page create/update/publish/unpublish/delete.
- Tests: resolver per widget type, cache invalidation.

### T5. Automation runs for a system (S-M) - automation plan may own
- Migration: index `automation_runs_context_started_idx (context_key, started_at desc)`.
- `automation-common`: `listRunsForSystem({ systemId, limit, since? })` -> `PaginatedResult(AutomationRunSchema & { automationName })`; `access: [automationAccess.read]`; `instanceAccess: { listKey: "items" }` keyed on automation id (post-filter). `meta.ai` read.
- Used by the Automations tab (`useTabState`), and by catalog-backend activity (`automation-activity.ts`).
- Tests: team-scoped principal sees only runs of automations they can read.

### T6. GitOps sync history (M) - GitOps/Settings plan may own; v1 fallback = `lastSyncedAt`
- New `gitops.provenance_events (id, provenance_id, kind, entity_id, at, hash, previous_hash, outcome)` appended on hash change; `gitops.listProvenanceEvents({ kind, entityId, limit })` with `meta.ai`. catalog-backend reads it for kind `System` and for health checks assigned to the system.
- v1 (without T6): one activity item "Synced from <repo>/<path> @<hash7>" at `lastSyncedAt`.

### T7. System hub page shell (L)
- Files: replace `core/catalog-frontend/src/components/SystemDetailPage.tsx` with `components/system-hub/{SystemHubPage.tsx, SystemHubHeader.tsx, SystemStatusBadge.tsx, SystemMetaLine.tsx, SystemTabBar.tsx, TabStateProbe.tsx, SystemOutageBanner.tsx, SystemOverviewTab.tsx, SystemRail.tsx, SystemSettingsTab.tsx, SystemActionsMenu.tsx, systemHubTabs.logic.ts, outageBanner.logic.ts, breadcrumb.logic.ts}`; `index.tsx` route registrations (`systemDetail`, `systemTab`, `systemTabDeep`, `title: "System"`, IA parent `systems`).
- Data: `getSystem` (not `getSystems`), `getSystemGroups`, `getSystemSituation`, owner via `auth.listObjectRelations`.
- Moves: contacts/links/team access/groups/metadata/edit-system into `SystemSettingsTab`; `ContactsEditor`, `SystemLinksEditor`, `SystemEditor`, `TeamAccessEditor` render inline (no dialogs); GitOps lock banner at the top of Settings; Delete system in a Danger zone (`deleteSystem.useGatedMutation`).
- Porcelain: no gradient/shadow on rail (`SystemDetailPage.tsx:334` removed), opaque `bg-surface` on every card, glyph-first status, mono only for times/numbers, `isLowPower` disables tab underline animation.
- Tests: `systemHubTabs.logic.test.ts` (ordering, pinned end, container visibility from sections, counts summation, hidden-tab redirect, problem box when `problemCount > 0`), `outageBanner.logic.test.ts` (each status, durations, "3 of 3 regions", reach phrasing, maintenance variant), `breadcrumb.logic.test.ts` (group choice), component test for probe settle gate.
- Changeset: `@checkstack/catalog-frontend` minor (BREAKING notes: layout + slot changes).

### T8. Migrate fillers to tabs (M per plugin, L total)
| Plugin | Change | Files |
|---|---|---|
| healthcheck-frontend | `SystemTabsSlot` `checks` (body = `HealthCheckSystemOverview` expanded + per-check drill-in at `checks/<configurationId>` reusing history detail), `useHealthChecksTabState`, overview card `HealthHeartbeatCard` (new `HeartbeatStrip` from `@checkstack/ui`, Foundations plan), `SystemActionsSlot` "Add health check" (gated by `useProcedureAccess(createConfiguration)` / `createAndAssign`) | `core/healthcheck-frontend/src/index.tsx:183-219`, `components/HealthCheckSystemOverview.tsx`, new `components/system-hub/*` |
| slo-frontend | `slos` tab, ruler overview card, "Create SLO" action | `core/slo-frontend/src/index.tsx:75-95`, `components/SystemSloPanel.tsx` |
| incident-frontend | `incidents` tab (active + history, absorbing `SystemIncidentHistoryPage`), primary action ("Open INC-n" / "Declare incident" via `useProcedureAccess(IncidentApi.contract.createIncident)` with parent system), menu action "Declare incident"; drop `SystemDetailsTopSlot` filler | `core/incident-frontend/src/index.tsx:84-121`, `components/SystemIncidentPanel.tsx`, `pages/SystemIncidentHistoryPage.tsx` |
| maintenance-frontend | `SystemTabSectionsSlot` section in `incidents`, menu "Schedule maintenance", primary "Open maintenance" when in maintenance; drop top filler | `core/maintenance-frontend/src/index.tsx:70-117`, `components/SystemMaintenancePanel.tsx`, `pages/SystemMaintenanceHistoryPage.tsx` |
| anomaly-frontend | `anomalies` tab (body = `SystemAnomalyWidget` expanded), compact overview card when active | `core/anomaly-frontend/src/plugin.tsx:48-68`, `components/SystemAnomalyWidget.tsx` |
| dependency-frontend | `dependencies` tab: up/downstream lists + inline `DependencyEditor` for managers + mini-map + link to `/catalog/map?focus=`; drop `SystemDetailsTopSlot`, `SystemEditorSlot` fillers; contribute `CatalogViewsSlot` map view; fix `SystemDependenciesPanel.tsx:201` all-systems fetch | `core/dependency-frontend/src/index.tsx:33-95`, `components/SystemDependenciesPanel.tsx`, `DependencyEditor.tsx`, `DependencyAlert.tsx` (delete) |
| dashboards-frontend | `dashboards` tab + "Create dashboard" action | `core/dashboards-frontend/src/index.tsx:57`, `components/SystemDashboardsCard.tsx` |
| logstream / metricstream / tracestream-frontend | `SystemTabSectionsSlot` sections in `signals` (until Explore's unified explorer can be embedded scoped to `systemId`); "Link streams" action for managers | `core/logstream-frontend/src/index.tsx:63`, `metricstream-frontend/src/index.tsx:54`, `tracestream-frontend/src/index.tsx:70`, `catalog-frontend/src/components/LinkedStreamsCard.tsx` |
| automation-frontend | `automations` tab (runs for system via T5 + "Create automation for this system" seeded template) | `core/automation-frontend/src/index.tsx` |
| auth-frontend | `SystemSettingsSectionsSlot` "Ownership and access" (merge `SystemAccessMeta` + `TeamAccessEditor`) | `core/auth-frontend/src/index.tsx:300-316`, `components/SystemAccessMeta.tsx`, `ResourceManagedBy.tsx` |
| ai-frontend | `SystemSettingsSectionsSlot` "Assistant memory"; "Ask about this system" via T9 | `core/ai-frontend/src/index.tsx:59`, `components/SystemMemoryButton.tsx` |
| notification-frontend | `SystemSettingsSectionsSlot` "Notifications" (subscription manager) + menu item "Subscribe" | `core/notification-frontend/src/index.tsx` |
- Each plugin: test of its `use*TabState` (counts, problem counts, visibility for viewer vs manager, env scoping) with a fake client and a query counter (<= 1 query).
- Changesets: minor per frontend ("BREAKING: no longer fills SystemDetailsSlot/SystemDetailsTopSlot").

### T9. "Ask about this system" (M) - shared with shell/assistant plan
- `@checkstack/frontend-api`: `assistantApiRef` with `open(input: { context?: { kind: string; id: string; label: string }; prompt?: string }): void` and `usePageContext(context)` registration hook; default no-op implementation hides the button (`isAvailable: false`).
- ai-frontend implements it (right-panel assistant from the shell plan); `ai-common` `createConversation` input gains `context: z.object({ kind: z.string(), id: z.string() }).optional()`; ai-backend injects a context preamble by calling `catalog.getSystemSituation` with the caller's principal (so authz is identical) and pins `systemId` memories.
- Catalog page calls `assistantApi.open({ context: { kind: "catalog.system", id, label: name } })`; drawer reuses it.
- Tests: ai-backend preamble builder (inaccessible sources stated, no data leak), frontend button hidden without `aiAccess.chatUse`.

### T10. Systems table + preview drawer (L)
- Files: `core/catalog-frontend/src/components/CatalogPage.tsx` -> `systems/SystemsPage.tsx`, `systems/SystemsTable.tsx`, `systems/SystemPreviewDrawer.tsx`, `systems/systemsTable.logic.ts`; reuse `browse/*.logic.ts`; columns via new `CatalogSystemColumnsSlot` (`metadata: { id, label, order, minWidth }`, cell reads from the `CatalogBrowseDataBoundarySlot` providers so cells issue no per-row query) - healthcheck contributes Status/Environments/Checks columns, incident contributes "Incidents", auth contributes "Owner" (bulk relations provider).
- Scope filter Mine / My teams / All: owner grants via `auth.listObjectRelationsBulk` (provider in auth-frontend's DataBoundary filler); "Mine" = systems owned by a team the user belongs to, OR where the user is a contact.
- Drawer: `?preview=` URL param; data `getSystemSituation` for one id only; probes mounted for the open system only.
- Tests: table logic (sorting worst-first default, filters, scope), drawer URL state, `extension-slot-memo` stability of column contexts (`useMemo` `visibleSystemIds`).
- Changeset: catalog-frontend minor; healthcheck/incident/auth-frontend minor (new column fillers).

### T11. Merge `/catalog/config` into Systems (M)
- Configure mode on Systems table (from `manage/SystemsTab.tsx`), Groups page (from `GroupsTab.tsx`), Environments page (from `EnvironmentsTab.tsx`); delete `CatalogConfigPage.tsx` after move; keep `AssignMenu.tsx`, `MembershipChips.tsx`.
- `catalogManageHref` -> `/catalog?configure=1` (`?action=create` preserved); update callers: `core/catalog-backend/src/index.ts:575`, `:584`; `core/dashboard-frontend/src/components/DashboardWelcomeSection.tsx:57`, `DashboardSystemHealthSection.tsx:227`, `:323`, `GettingStartedChecklist.tsx:62`.
- `manageCapability` moves from the `/config` route to the Configure toggle (`useCanAccessType`) and the Groups/Environments manage controls; run `bun run check:manage-capabilities` (the guard covers routes/nav: `/catalog/config` keeps a redirect route with the same capability so deep links still guard correctly).
- Tests: `catalog-entry-points.logic.test.ts` updated; redirect mapping test.

### T12. Global indexes accept `?systemId=` and link back (M, cross-plan)
- healthcheck config list, SLO overview, incident overview/config, maintenance overview, dashboards list, automation list, anomalies index (new), Signals explorer: read `systemId` as a filter chip ("System: checkout-api x") and render each row's system as a link back to `/catalog/system/:id/<tab>`.
- Each owning plan implements; this plan specifies the param name `systemId` and the back-link target tab ids (`SystemTabIds`).

### T13. Remove deprecated slots and old routes (S)
- After all fillers migrated: delete `SystemDetailsSlot`, `SystemDetailsTopSlot`, `SystemEditorSlot`, `SystemMetaSlot` alias, the legacy compat section, `dependencyRoutes.systemDependencies`; add redirects (section 5).
- Changeset: catalog-common/frontend minor with BREAKING.

### T14. e2e, screenshots, docs sweep (M)
- Update specs listed in 1.8 (selectors for "Edit system", "Assistant Memories", dialogs -> Settings tab; `/catalog/config` -> Configure mode), add `system-hub.spec.ts` (tabs visible only with content, deep link `/catalog/system/:id/checks`, banner with linked incident, team-scoped manager sees Settings edit controls, viewer does not), `systems-table.spec.ts` (drawer, scope filter).
- Screenshots manifest entries for hub (down/up), drawer, Groups, Environments.
- Docs: `user-guide/concepts/systems-and-groups.md` (rewrite: Systems table, drawer, groups, environments, system page tabs), `user-guide/concepts/{incidents,maintenances,health-checks,anomaly-detection}.md` (where things moved), `user-guide/guides/{first-health-check,schedule-maintenance}.md`, `user-guide/installation/first-run-setup.md`, `user-guide/installation/upgrading.md` (old -> new location map), `developer-guide/frontend/extension-points.md`, `routing.md`, `developer-guide/backend/system-links.md`, `developer-guide/ai/memory.md`; then `bun run generate:docs-index` + `@checkstack/ai-backend` patch changeset.

### Effort summary
T1 S, T2 L, T3 L (T3a M, T3b S-M), T4 S, T5 S-M, T6 M, T7 L, T8 L, T9 M, T10 L, T11 M, T12 M (spread), T13 S, T14 M.

---

## 4. Cross-team dependencies

Must land first (from other plans):
- **Foundations / UI kit**: Porcelain tokens, `StatusGlyph`, `StatusBadge` (glyph + word), `HeartbeatStrip`, `SloRuler`, `Tabs` with count/problem-box variant, `Breadcrumb` from IA, opaque `Sheet` drawer. T7/T8/T10 consume them.
- **Shell / IA**: IA tree with `systems` node and route-parent declaration + CI guard; breadcrumb from IA; "Back to <origin>" state; global Environment picker and Time range in the URL (`environmentId` feeds `SystemTabStateInput`); assistant right panel (T9 implementation side).
- **Home triage**: the Acknowledge / Snooze model and mutation (banner "Acknowledge" calls it); ideally the triage read reuses `systemHubExtensionPoint.readSituation` in bulk (add `readSituationBulk(systemIds)` later) instead of a second aggregation; agree whether `system.issues` (ai-backend) is re-based on the same contributors.
- **Monitors**: Anomalies global index route (target of the Anomalies tab link); healthcheck config list `?systemId=` filter.
- **Incidents**: incident `number` (T3b) if they own the schema; `?systemId=` filters on incident/maintenance lists; status pages reverse lookup (T4) if they own status pages.
- **Explore**: unified Signals explorer embeddable with `systemId` scope (replaces the three stream sections in the `signals` container tab).
- **Automations**: `listRunsForSystem` (T5).
- **Settings / GitOps**: provenance events (T6); the Settings tab here is per-system and stays in catalog, not in global Settings.

Other plans rely on this plan for:
- `SystemTabIds` + `catalogRoutes.systemTab` for back-links from every global index row.
- `catalog.getSystemSituation` as the canonical "one system right now" read (Home cards, wall-screen tiles, preview drawer, assistant context).
- `SystemActionsSlot` primary-action convention (Home's per-system row can reuse "Open INC-n / Declare incident").
- The Systems table + scope filter (Mine / My teams / All) logic, which Home's scope switch should share (`ownership.logic.ts` in catalog-frontend or auth-frontend).

---

## 5. Risks, migration and backwards compatibility

- **Plugin API breaks (BREAKING, minor bump per beta rule)**: removal of `SystemDetailsSlot`, `SystemDetailsTopSlot`, `SystemEditorSlot`; `SystemMetaSlot` renamed. Mitigation: one release with deprecated aliases and the legacy "Other" section on Overview that renders unmigrated `SystemDetailsSlot` fillers; console warning naming the extension id. Third-party plugins (none in-tree under `plugins/`) get the migration recipe in `extension-points.md`.
- **Redirects** (all `replace`): `/catalog/config` -> `/catalog?configure=1` (`?tab=groups` -> `/catalog/groups`, `?tab=environments` -> `/catalog/environments`, `?action=create` preserved); `/incident/system/:systemId/incidents` -> `/catalog/system/:systemId/incidents`; `/maintenance/system/:systemId/history` -> `/catalog/system/:systemId/incidents#maintenance`; `/dependency/map` -> `/catalog/map` (query preserved). Backend-generated links (`catalog-backend/src/index.ts:575-584`, notification deep links, command palette entries) updated to new paths; old paths keep working via redirects for persisted notifications/emails.
- **Hook-in-metadata pattern**: `useTabState` lives in static metadata; it is only safe because each probe is its own component. Guard with a lint-friendly name (`use*`) and a test; document "never call metadata hooks in a loop".
- **Performance**: the hub mounts up to ~10 probes; each must reuse an existing per-system query key. Risk of a plugin adding a fan-out probe - mitigated by the per-plugin "<= 1 query" test and code review rule in docs. Removing `getSystems({})`/`getGroups({})` from the page (`SystemDetailPage.tsx:164-169`) and from `SystemDependenciesPanel.tsx:201` is a net win on large catalogs.
- **Authorization drift**: situation/activity are handler-enforced composites. Behavioral tests (T2) are the guard; `accessNote` documents it. Downstream systems the caller cannot read are counted, never named (matches dependency's existing omission rule, `dependency-common/src/rpc-contract.ts:29-32`). Status-page component labels are only shown to callers with the status page read rule.
- **Scale**: no pod-local state introduced; situation is computed from shared tables; the one cache (status-page refs) uses the shared `CacheManager` with explicit invalidation; the new signal propagates cluster-wide.
- **Secrets in "last result"**: run messages may echo config secrets; they are already masked at write (`queue-executor.ts:1474-1476`, `:1655`); `summarizeRunFailure` must only read masked fields and truncate to 200 chars; test with a secret-bearing fixture.
- **Migrations**: T3a, T3b, T5, T6 add tables/columns/indexes; all append-only, generated, with backfill SQL in the same file for `incidents.number`.
- **Tab ids are public URLs**: renaming a tab id later breaks links; freeze `SystemTabIds`.
- **Empty-tab policy** can hide entry points for viewers; managers still see configurable tabs; Settings and overflow always expose "Add ..." actions.
- **Opt-in rollout**: research recommends an opt-in toggle; if the shell plan adds one, the old `SystemDetailPage` stays registered behind it until the cutover date, and the slot removals (T13) wait until after cutover.

---

## 6. Open questions for the maintainer

1. **On-call**: there is no on-call model. Ship "Owner and on-call" as owner team + contacts labelled on-call (v1), or build a schedule/integration (PagerDuty/Opsgenie via integration providers contributing `SystemRailSectionsSlot`)?
2. **Acknowledge** in the banner: per-user, per-team, or global? Does it silence notifications or only the triage queue? (Home plan decision; this plan only calls it.)
3. **Incident reference**: add a sequential `INC-<n>` number (migration + backfill) or show a short uuid?
4. **Maintenance placement**: section inside the Incidents tab (research: "Incidents and maintenance") or its own tab? Mockup shows no Maintenance tab.
5. **Empty tabs for managers**: show configurable-but-empty tabs to managers (with CTA), or hide strictly and rely on the overflow "Add ..." actions?
6. **Ownership of the aggregate read**: OK for catalog-backend to own `systemHubExtensionPoint` + `getSystemSituation` (catalog becomes the system-anchor layer), versus moving the existing `systemSignalsExtensionPoint` out of ai-backend into a neutral package and extending it?
7. **Config change history** (T3a) and **GitOps sync history** (T6): in scope for this redesign, or ship Recent changes v1 with transitions/incidents/maintenance/automation runs/last sync only?
8. **Signals tab**: is the Explore plan's unified explorer embeddable per system in the same release, or do the three stream sections ship first?
9. **Settings tab visibility**: show read-only Settings to every viewer (About, contacts, links are already public reads) or hide for non-managers and surface About in the Overview rail?
10. **Dependency map URL**: move to `/catalog/map` (Systems view) or keep `/dependency/map` and only re-parent it in the IA tree?
11. **Group crumb** when a system is in several groups: first by `sortOrder`, or never show a group crumb unless the user came from that group?
12. **Layering cleanup**: `automation-frontend`, `ai-frontend`, `auth-frontend`, `status-page-frontend` (platform) already import `catalog-common`. Accept catalog-common as a foundation-level contract package (and say so in `dependencies.md`), or invert these over time?
