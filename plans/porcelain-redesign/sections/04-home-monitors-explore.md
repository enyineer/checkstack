> [!NOTE]
> Section of the Porcelain redesign plan. Where it disagrees with [PLAN.md](../PLAN.md) section 2 (binding decisions and maintainer answers), PLAN.md wins. Notably: no user-facing toggle, flat URLs, no tree test.

# 04 - Home (triage), Monitors, Incidents, Explore (Dashboards + Signals), Automations, Kiosk

Scope: the Home triage queue and its aggregated "issues" read, the Monitors section (health checks, run history, SLOs, new Anomalies page), the Incidents section (incidents, maintenance, status pages, announcements), Explore (dashboards + one Signals explorer over logs/metrics/traces), the Automations section (automations, runs, templates, assistant skills and memory, AI chat moving to the top-bar Assistant panel) and the wall-screen / kiosk view.

Shell concerns (sidebar, top bar, breadcrumbs from the IA tree, redirects mechanism, `?kiosk` chrome suppression, Assistant panel container, Environment/Time pickers in the URL) are owned by the shell/IA plan. This plan states what it needs from them in section 4.

---

## 1. Current state

### 1.1 Home today

| Fact | Citation |
|---|---|
| `/` is rendered by `HomeRoute`: the FIRST `HomePageSlot` filler wins; with none, `DashboardSlot` sections are stacked. | `core/frontend/src/App.tsx:424-425`, `core/frontend/src/App.tsx:462-472` |
| `HomePageSlot` is a single-filler, context-less slot ("first registered extension renders the home route"). | `core/frontend-api/src/slots.ts:78-85` |
| `DashboardSlot` sections carry `priority/title/description/icon/defaultSize` so they double as home-dashboard widgets. | `core/frontend-api/src/slots.ts:58-76` |
| dashboards-frontend fills `HomePageSlot` with a configurable home dashboard. | `core/dashboards-frontend/src/index.tsx:48-56` |
| `HomePage` resolves user > global > built-in default home (`getHomeDashboard`); default = every `DashboardSlot` widget stacked full width. | `core/dashboards-frontend/src/pages/HomePage.tsx:72-109`, `core/dashboards-frontend/src/lib/home.ts` (`buildDefaultHomePanels`, `buildDefaultHomeDashboard`) |
| dashboard-frontend contributes three `DashboardSlot` sections: Welcome (p0), System health (p10), Recent activity (p30), plus the catalog browse badge data boundary. | `core/dashboard-frontend/src/index.tsx:14-70` |
| Announcements contributes a `DashboardSlot` section (p5). | `core/announcement-frontend/src/index.tsx:34-45` |
| Maintenance contributes an "Upcoming maintenance" dashboard section. | `core/maintenance-frontend/src/index.tsx:129` |
| "System health" section = the current "needs attention" list. It renders the headless `SystemSignalsSlot` and merges every filler's per-system map in the browser; it loads ALL systems via `catalog.getEntities` and hands every id to every filler. | `core/dashboard-frontend/src/components/DashboardSystemHealthSection.tsx:68-120` |
| Client-side aggregation logic: tone weights, merge, sort worst-tone -> more signals -> oldest; severity counts. | `core/dashboard-frontend/src/logic/systemSignals.ts:8-106` |
| Frontend contract: `SystemSignal { source, tone: error|warn|info, label, detail?, href?, accessRule?, since?, iconName? }`, `SystemSignalsMap`, `SystemSignalsSlot` (`plugin.catalog.system-signals`) with `onSignals` / `onLoadingChange`. | `core/catalog-common/src/slots.ts:223-327` |
| `SystemSignalsSlot` fillers today (10): healthcheck, slo, anomaly, incident, maintenance, dependency, logstream, metricstream, tracestream (+ telemetry shared engine). | `core/healthcheck-frontend/src/index.tsx:195`, `core/slo-frontend/src/index.tsx:90`, `core/anomaly-frontend/src/plugin.tsx:59`, `core/incident-frontend/src/index.tsx:117`, `core/maintenance-frontend/src/index.tsx:112`, `core/dependency-frontend/src/index.tsx:88`, `core/logstream-frontend/src/index.tsx:72`, `core/metricstream-frontend/src/index.tsx:64`, `core/tracestream-frontend/src/index.tsx:80`, engine `core/telemetry-frontend/src/hooks/useLinkedStreamSignals.ts` |
| Stream signal fillers surface only `spike` important events; `new_pattern`, `silence`, `threshold` are deliberately not signals. | `core/logstream-frontend/src/lib/system-signals.logic.ts:16-26` |
| No Mine / My teams / All scoping, no acknowledge, no snooze, no "My tasks", no folded counts exist anywhere. Grep for `snooze` finds nothing; `acknowledg*` only exists for automation migration failures and incident notification suppression. | `core/automation-common/src/rpc-contract.ts` (`acknowledgeMigrationFailure`), `core/incident-common/src/rpc-contract.ts:443` |
| No incident follow-ups / action items, no assignee, no on-call schedule model. Incidents have status + severity only. | `core/incident-backend/src/schema.ts:59-150`, `core/incident-common/src/schemas.ts:8-21` |

### 1.2 The `system.issues` AI tool (backend aggregator that already exists)

| Fact | Citation |
|---|---|
| Hand-authored AI tool `system.issues` (`effect: read`, `core: true`), gated by `catalog.system.read`, input `systemIds?`, output `{ systems[{systemId, signals[{source,tone,label,detail,since}]}], totalSystems, totalSignals, checkedSources, inaccessibleSources, failedSources }`. | `core/ai-backend/src/tools/system-issues.ts:13-69`, `:195-224` |
| Fan-out with `Promise.allSettled`, per-source classification checked / inaccessible / failed, pure merge. | `core/ai-backend/src/tools/system-issues.ts:86-182` |
| Extension point `ai.systemSignalsExtensionPoint` with `SystemSignalsContributor { sourceId, read({principal}) -> {accessible, signals} }`. Per-source access is the contributor's job. | `core/ai-backend/src/extension-points.ts:63-129` |
| Shared gate helper `createGatedSystemSignalsContributor` (global rule OR team grants via auth `listAccessibleObjectIds`). | `core/ai-backend/src/system-signals-contributor.ts:1-80` |
| Registered in ai-backend init; contributor array wired in register. | `core/ai-backend/src/index.ts:105-122`, `:246-257`, `core/ai-backend/src/registry-wiring.ts:60-81` |
| Backend contributors (6): healthcheck, slo, incident, maintenance, anomaly, dependency. **Missing**: logstream, metricstream, tracestream, automation (failed runs). | `core/healthcheck-backend/src/index.ts:392-408` (+ `src/ai/system-signals-contributor.ts:42`), `core/slo-backend/src/index.ts:221` (+ `src/signals-contributor.ts:47`), `core/incident-backend/src/index.ts:237-242` (+ `src/system-signals.ts:25`), `core/maintenance-backend/src/index.ts:237-242` (+ `src/system-signals.ts:29`), `core/anomaly-backend/src/plugin.ts:108-113` (+ `src/system-signals.ts`), `core/dependency-backend/src/index.ts:177-180` (+ `src/ai/system-signals-contributor.ts:32` ) |
| Frontend and backend share pure derivers in each `*-common` so both surfaces emit identical signals. | `core/healthcheck-common/src/system-signals.ts`, `core/slo-common/src/signals.ts`, `core/incident-common/src/signals.ts`, `core/maintenance-common/src/system-signals.ts`, `core/anomaly-common/src/signals.ts`, `core/dependency-common/src/signals.ts` |
| Healthcheck emits ONE rollup signal per system ("Unhealthy"/"Degraded", detail "N of M checks failing"), **no `since`**, links to the first failing check's history only for `configuration.manage` holders. | `core/healthcheck-common/src/system-signals.ts:60-118` |
| The healthcheck contributor reads status through the shared platform cache (`createHealthCheckCache`). | `core/healthcheck-backend/src/index.ts:385-408` |
| MCP server instructions and the chat system prompt tell agents to start with `{{tool:system.issues}}`. | `core/ai-backend/src/prompt-sections.ts:126-135`, `:227-231` |
| Docs page for the tool. | `docs/src/content/docs/developer-guide/ai/system-issues.md` |
| Dependency-direction smell: ai-backend (platform) imports `catalog-common` (domain) for `SystemSignal` types and `catalogAccess`. | `core/ai-backend/src/tools/system-issues.ts:4-8`, `core/ai-backend/src/system-signals-contributor.ts:5` |

Conclusion: the backend fan-out can back the UI (same derivers, shared cache, access-gated, durable sources) but (a) it is only reachable as an AI tool, not an RPC; (b) it lives in ai-backend, so Home would depend on the AI plugin; (c) its item shape lacks kind, environment, folded counts, a stable id, `since` for health, and system names; (d) it has no per-source cache of its own.

### 1.3 Ownership and teams (for Mine / My teams / All)

| Fact | Citation |
|---|---|
| Systems table has no owner column. | `core/catalog-backend/src/schema.ts:18-34` |
| Per-system contacts (`type user|mailbox`, `userId`, `label` such as "On-Call") exist. | `core/catalog-backend/src/schema.ts:36-66` |
| Ownership is a ReBAC tuple: `relation_tuple(objectType="catalog.system", relation="owner", subject team:<id>)`, at most one owning team per object (partial unique). | `core/auth-backend/src/schema.ts:270-330` |
| Team membership: `user_team`, `application_team`. | `core/auth-backend/src/schema.ts:202-251` |
| `auth.getMyTeams` (caller's teams), `auth.listMyAccessibleResources`, `auth.listObjectRelationsBulk` (owners for many objects, STAKE-filtered), S2S `listAccessibleObjectIds`. No S2S "objects owned by these teams" read. | `core/auth-common/src/rpc-contract.ts:1417-1429`, `:1616-1636`, `:1265-1300`, S2S block from `:1640` |

### 1.4 Realtime

| Fact | Citation |
|---|---|
| Signals auto-invalidate the owning plugin's React Query cache `[[pluginId]]`, coalesced 300 ms; `foreignSignals` lets a plugin opt into another plugin's signals. | `core/frontend/src/components/SignalAutoInvalidator.tsx:17-60`, `core/frontend-api/src/plugin.ts:240-262` |
| Domain signals that change problem state: `SYSTEM_STATUS_CHANGED`, `HEALTH_CHECK_RUN_COMPLETED` (healthcheck), `SLO_STATUS_CHANGED`, `ANOMALY_STATE_CHANGED`, `INCIDENT_UPDATED`, `MAINTENANCE_UPDATED`, `DEPENDENCY_WARNINGS_CHANGED`, `LOGSTREAM_IMPORTANT_EVENT`, `METRICSTREAM_IMPORTANT_EVENT`, `TRACESTREAM_IMPORTANT_EVENT`, `AUTOMATION_RUN_COMPLETED`. | `core/healthcheck-common/src/index.ts:71,97`, `core/slo-common/src/index.ts:56`, `core/anomaly-common/src/index.ts:35`, `core/incident-common/src/index.ts:86`, `core/maintenance-common/src/index.ts:73`, `core/dependency-common/src/index.ts:63`, `core/logstream-common/src/signals.ts:33`, `core/metricstream-common/src/signals.ts:31`, `core/tracestream-common/src/signals.ts:31`, `core/automation-common/src/signals.ts:35` |

### 1.5 Monitors

| Route (full path) | Page | Nav today | Citation |
|---|---|---|---|
| `/healthcheck/config` | `HealthCheckConfigPage` (list, 489 lines), route gate `configuration.manage` + `manageCapability {configuration, parentType system}` | Monitoring #1 "Health Checks" (nav gate `configuration.read`) | `core/healthcheck-frontend/src/index.tsx:63-89`, `core/healthcheck-common/src/routes.ts:7` |
| `/healthcheck/config/create` | `StrategyPickerPage` | none | `core/healthcheck-frontend/src/index.tsx:90-105`, `routes.ts:8` |
| `/healthcheck/config/:configId/edit` | `HealthCheckIDEPage` (IDE layout, 917 lines; tree nodes contributed by anomaly etc. via `HealthCheckConfigIDENodeSlot` / `AssignmentIDENodeSlot`) | none | `core/healthcheck-frontend/src/index.tsx:106-124`, `core/anomaly-frontend/src/plugin.tsx:68-120` |
| `/healthcheck/history` | `HealthCheckHistoryPage` (global paginated `getDetailedHistory`, 106 lines) | none | `core/healthcheck-frontend/src/index.tsx:125-141`, `core/healthcheck-frontend/src/pages/HealthCheckHistoryPage.tsx:56-100` |
| `/healthcheck/history/:systemId/:configurationId` | `HealthCheckHistoryDetailPage` | none | `core/healthcheck-frontend/src/index.tsx:142-156` |
| `/healthcheck/history/:systemId/:configurationId/:runId` | `HealthCheckHistoryDetailPage` (run) | none | `core/healthcheck-frontend/src/index.tsx:157-170` |
| `/slo` | `SloOverviewPage` "SLO Dashboard" (145 lines) | Monitoring #2 | `core/slo-frontend/src/index.tsx:29-44`, `core/slo-common/src/routes.ts:26` |
| `/slo/config` | `SloConfigPage` "SLO Management" (392 lines) | none (orphan `/x/config`) | `core/slo-frontend/src/index.tsx:46-59`, `routes.ts:27` |
| `/slo/config/:sloId` | (config detail) | none | `core/slo-common/src/routes.ts:28` |
| `/slo/:sloId` | `SloDetailPage` | none | `core/slo-frontend/src/index.tsx:61-67` |
| (none) | Anomalies have **no page**: only a system-details widget, state badge, browse-data filler, dashboard signal filler and IDE nodes/panels ("Anomaly Defaults", "Anomaly Exceptions"). | - | `core/anomaly-frontend/src/plugin.tsx:44-121` |

Anomaly backend: `getAnomalies` (AI `anomaly.list`, core) filters `systemId?, configurationId?, environmentId?, state?, kind?, suppression?, limit=50`; no cursor, no time window, no system name. Config reads are per check (`getAnomalyConfig({configurationId})`) and per assignment (`getAnomalyAssignmentConfig({systemId, configurationId})`); no "list all rules". Feed is NOT team-scoped (comment at contract `:223`). Tables `anomalies`, `anomaly_baselines`, `anomaly_configurations`, `anomaly_assignments`, `anomaly_notification_mutes`. Citations: `core/anomaly-common/src/rpc-contract.ts:96-131`, `:158-270`, `core/anomaly-backend/src/router.ts:24-31`, `core/anomaly-backend/src/schema.ts:35,105,131,136,153`.

### 1.6 Incidents section

| Route | Page | Nav today | Citation |
|---|---|---|---|
| `/incident` | `IncidentsPage` switches to `IncidentConfigPage` (manage table, 832 lines) or `IncidentOverviewPage` (read) by capability | Response #0 | `core/incident-frontend/src/index.tsx:36-57`, `core/incident-frontend/src/pages/IncidentsPage.tsx:21-40` |
| `/incident/config` | `IncidentConfigPage`, no nav (orphan config route kept for `?action=create` deep links) | none | `core/incident-frontend/src/index.tsx:58-73` |
| `/incident/:incidentId` | `IncidentDetailPage` | none | `core/incident-frontend/src/index.tsx:74-83` |
| `/incident/system/:systemId/incidents` | `SystemIncidentHistoryPage` | none | `core/incident-frontend/src/index.tsx:85-91`, `core/incident-common/src/routes.ts:33` |
| `/maintenance` | `MaintenancesPage` switch (`MaintenanceConfigPage` 752 lines / `MaintenanceOverviewPage`) | Response #1 | `core/maintenance-frontend/src/index.tsx:38-54` |
| `/maintenance/config` | `MaintenanceConfigPage`, no nav | none | `core/maintenance-frontend/src/index.tsx:55-70` |
| `/maintenance/system/:systemId/history` | `SystemMaintenanceHistoryPage` | none | `core/maintenance-frontend/src/index.tsx:71-78` |
| `/maintenance/:maintenanceId` | `MaintenanceDetailPage` | none | `core/maintenance-frontend/src/index.tsx:79-86` |
| `/statuspage` | `StatusPagesListPage` | Response #2 | `core/status-page-frontend/src/index.tsx:31-40`, `core/status-page-common/src/routes.ts:8-10` |
| `/statuspage/:id` | `StatusPageBuilderPage` | none | `core/status-page-frontend/src/index.tsx:41-52` |
| `/statuspage/view/:slug[...]` | public pages (`standalone`) | - | `core/status-page-frontend/src/index.tsx:53-87` |
| `/announcement/manage` | `AnnouncementManagePage` (902 lines) | Response #3 "Announcements" | `core/announcement-frontend/src/index.tsx:20-29` |
| (shell) | `AnnouncementBanner` rendered inside `AmbientBackground` in the app shell | - | `core/frontend/src/App.tsx:78`, `:312-315` |

### 1.7 Explore

| Item | Citation |
|---|---|
| `/dashboards` list (Monitoring #4), `/dashboards/:dashboardId`, `/dashboards/public/:dashboardId` (standalone). | `core/dashboards-frontend/src/index.tsx:18-43`, `core/dashboards-common/src/routes.ts:11-14` |
| Dashboard view state in URL (`from`, `to`, `refresh`, `viewPanel`); `DashboardView` variants `page|home|public`; `fit-layout` helper exists. | `core/dashboards-frontend/src/lib/url-state.ts:1-55`, `core/dashboards-frontend/src/components/DashboardView.tsx:68`, `core/dashboards-frontend/src/lib/fit-layout.ts` |
| Each stream plugin contributes a dashboard data source + query editor (`LogsQueryEditor`, `MetricQueryEditor`, `TracesQueryEditor`). | `core/logstream-frontend/src/dashboards/`, `core/metricstream-frontend/src/dashboards/`, `core/tracestream-frontend/src/dashboards/` |
| Three separate stream areas, each "list of streams -> stream detail with tabs", nav group Telemetry: `/logstream` (tabs Overview, Explore, Patterns, Sources, Settings), `/metricstream` (Overview, Metrics, Sources, Settings), `/tracestream` (Overview, Traces, Services, Sources, Settings). `/telemetry/sources` global Sources page. | `core/logstream-frontend/src/index.tsx:84-118`, `core/logstream-frontend/src/pages/LogStreamDetailPage.tsx:31-35`; `core/metricstream-frontend/src/index.tsx:75-110`, `core/metricstream-frontend/src/pages/MetricStreamDetailPage.tsx:22-25`; `core/tracestream-frontend/src/index.tsx:92-127`, `core/tracestream-frontend/src/pages/TraceStreamDetailPage.tsx:30-34`; `core/telemetry-frontend/src/index.tsx:34-52` |
| Explorer components are all **single-stream** (`streamId` prop): `ExploreTab` (keyset-paged `searchEvents`, filters text/severity/pattern/traceId/range), `PatternsTab`, `MetricsBrowser` + `MetricQuickChart` (`listMetricNames`, `getMetricBuckets`, exemplars -> `tracestream.findTraceById`), `TracesTab` (`searchTraces`, `listServices`, `listOperations`), `TraceView`, `SpanDetailPanel`, `CorrelatedLogs`, `ViewTraceLink`, `ExemplarLane`. | `core/logstream-frontend/src/components/tabs/ExploreTab.tsx:40-140`, `core/logstream-frontend/src/components/tabs/PatternsTab.tsx:68`, `core/metricstream-frontend/src/components/MetricsBrowser.tsx:32-38`, `core/metricstream-frontend/src/components/MetricQuickChart.tsx:69-94`, `core/tracestream-frontend/src/components/tabs/TracesTab.tsx:65-164` |
| Backend reads are per stream (`streamId` required) except the two cross-stream correlation lookups: `logstream.findEventsByTraceId` (`instanceAccess: { listKey: "matches" }`) and `tracestream.findTraceById` (`listKey: "matches"`). | `core/logstream-common/src/schemas.ts:314-327`, `core/logstream-common/src/rpc-contract.ts:290-325`; `core/metricstream-common/src/schemas.ts:345-354`; `core/tracestream-common/src/schemas.ts:208-220`, `core/tracestream-common/src/rpc-contract.ts:373-386` |
| Per-system stream discovery exists: `listStreamsForSystem`, `listSystemLinks`, `listLinkedStreamStatuses` in all three. | `core/logstream-common/src/rpc-contract.ts:187-271`, `core/metricstream-common/src/rpc-contract.ts:205-285`, `core/tracestream-common/src/rpc-contract.ts:229-310` |
| Package graph: all three stream frontends already depend on `telemetry-common` + `telemetry-frontend`; logstream/metricstream frontends already depend on `tracestream-common` (cross-links). `telemetry-common` depends on `frontend-api` (can define slots; it already defines `SourceConfigSlot`). | `core/{logstream,metricstream,tracestream}-frontend/package.json`, `core/telemetry-common/src/slots.ts`, `core/telemetry-frontend/src/index.tsx:58-75` |

### 1.8 Automations and AI

| Route | Page | Nav today | Citation |
|---|---|---|---|
| `/automation` | `AutomationListPage` | "Automation & AI" #0 | `core/automation-frontend/src/index.tsx:46-58` |
| `/automation/new`, `/automation/new/blank` | `AutomationTemplatePickerPage`, editor | none | `:59-80` |
| `/automation/:automationId` | `AutomationEditPage` | none | `:81-92` |
| `/automation/:automationId/runs`, `/automation/:automationId/runs/:runId` | `RunsPage`, `RunDetailPage` (per automation only) | none | `:93-107`, `core/automation-frontend/src/pages/RunsPage.tsx:89` |
| `/automation/playground` | `TemplatePlaygroundPage` | none | `:108-115` |
| `/ai/chat` | `ChatPage` (full page) | "Automation & AI" #1 | `core/ai-frontend/src/index.tsx:14-24` |
| `/ai/memories` | `MemoriesPage` | #2 | `core/ai-frontend/src/index.tsx:26-38` |
| `/ai/skills` | `SkillsPage` | #3 | `core/ai-frontend/src/index.tsx:40-52` |
| `automation.listRuns` already accepts an optional `automationId` and a status filter, so a global runs list needs no backend change. | `core/automation-common/src/rpc-contract.ts:247-270` |
| Runs are not system-keyed (no `system_id` on `automation_runs`); dwell timers / window events carry an optional context key that is "typically the systemId". | `core/automation-backend/src/schema.ts:64-95`, `:328-350`, `:405-420` |

### 1.9 Kiosk / wall screen

No kiosk, TV or fullscreen mode exists (grep for `kiosk|requestFullscreen` in `core/*/src` is empty). The only chrome-less pages are `standalone` routes (public dashboards and status pages) rendered outside the shell layout (`core/frontend/src/App.tsx:400-418`). The shell wraps everything in `AmbientBackground` (`core/frontend/src/App.tsx:312-372`), which the brief removes.

### 1.10 Nav groups today

`NavGroups` = Monitoring, Response, Telemetry, Automation & AI, Settings, Platform, Developer (`core/frontend-api/src/nav-groups.ts:8-36`). Target replaces them with the IA tree (shell plan).

---

## 2. Target state

### 2.1 Home = triage queue (default view)

Layout per `R3Home.dc.html`: title "Home"; heading "Needs attention" with summary "N issues on M systems · K alerts folded into them · worst first"; scope segmented control Mine / My teams / All; "My tasks" strip (up to 3 cards: kind line + text); then one card per system group, worst first: status glyph + system name, state word + "for 34 min" + owning team, actions Acknowledge and Snooze 1h, then issue rows (kind, title, folded count, age). Healthy systems fold to one line "38 systems in My teams are up · Show all systems". A view switch "Triage | Dashboard" (dashboard = today's configurable home dashboard). Time range picker hidden (brief). Nav "Home" badge = number of unacknowledged groups in the user's default scope.

Rules:

- **Grouping**: one group per system. Environment is a property of each issue; with an environment selected in the top bar, only issues of that environment (or env-less) are shown.
- **Ordering**: unacknowledged before acknowledged; then worst severity (`critical` > `error` > `warn` > `info`); then more issues; then oldest `since` (reuse `TONE_WEIGHT` logic from `core/dashboard-frontend/src/logic/systemSignals.ts:8-93`, moved server-side).
- **Dedup and folding** (server-side, pure, tested):
  1. Same `(source, systemId, dedupeKey)` from one source collapses to one issue; `foldedCount` sums.
  2. When a system has an open incident, the healthcheck issue(s) of that system fold INTO the incident issue (`foldedCount += failing check runs since incident start`, `foldedUnit: "alerts"`); SLO, anomaly and log-pattern issues stay separate rows (matches mockup).
  3. A system whose only issues are dependency issues caused by another system that is itself in the list is folded under that root system as "Affected downstream: N" (`downstreamSystemIds`), not shown as its own group (wall view still shows it as "Down via checkout-api").
  4. Maintenance in progress turns the group state to `maintenance` and demotes check failures of the same system to `info` "expected during maintenance" (folded), never hides them.
- **Scope**: `mine` = systems where the caller is a catalog user contact; `teams` = systems whose owning team (ReBAC `owner`, plus `editor`) is one of the caller's teams; `all` = every system the caller may read. Default `teams` if the caller has a team, else `all`. Choice persisted per user.
- **Acknowledge** (shared, per system): marks a group as seen by a person; shows "Acknowledged by NE · 12 min ago"; moves it below unacknowledged groups; auto-clears when the group resolves (no issues) or escalates (a new issue with higher severity or a new source appears; tracked by a fingerprint). Does NOT suppress notifications (open question 1).
- **Snooze** (personal, per system): hides the group from the caller's Home (and badge) for 1h / 4h / until tomorrow 09:00; it re-surfaces early on escalation (fingerprint change to a worse severity).
- **My tasks** (pluggable): v1 sources = maintenance starting within 24 h on scoped systems (maintenance), open incidents on my systems with no update in the last 60 min "Post an update" (incident), failed automation runs of automations I created (automation). Incident follow-ups and on-call are future contributors (no model exists; section 6).
- **Realtime**: the page re-reads on a `TRIAGE_ISSUES_CHANGED` signal emitted by the triage backend (debounced), plus a 60 s safety refetch. The top bar freshness marker reads `generatedAt`.

### 2.2 Ownership of the aggregated issues read (dependency direction)

New **platform** plugin `triage` (`core/triage-common`, `core/triage-backend`, `core/triage-frontend`), same layer as ai-backend / automation-backend:

- `triage-backend` OWNS the extension points `triage.issuesExtensionPoint` (replaces `ai.systemSignalsExtensionPoint`), `triage.scopeExtensionPoint` (who owns which system) and `triage.tasksExtensionPoint` ("My tasks"). It imports no domain package.
- Domain plugins (healthcheck, slo, anomaly, incident, maintenance, dependency, logstream, metricstream, tracestream) CONTRIBUTE issue sources; **catalog-backend** contributes the scope + system-description provider (names, href, owner team); automation-backend (platform, same layer) contributes failed runs.
- `SystemSignal` / `SystemSignalsMap` / `SystemSignalsSlot` types move to `triage-common`; `catalog-common` re-exports them (deprecated) so third-party fillers keep compiling. This also removes ai-backend's import of `catalog-common` for this feature.
- The AI tool becomes a **contract procedure** `triage.getIssues` with `meta.ai { name: "system.issues", core: true }`, projected like every other procedure. ai-backend's hand-authored tool, its extension point and helper are deleted (kept as deprecated re-exports for one minor; see section 5).

Why not catalog or ai-backend: Home must work without the AI plugin; catalog is classed as a domain plugin by `.claude/rules/dependencies.md`, and automation-backend (platform) must be able to contribute failed runs without importing catalog-backend.

### 2.3 Monitors

| Page | Target route | Content |
|---|---|---|
| Health checks | `/healthcheck` (tabs: Checks, Runs, Configure) | Global index table: name, strategy, systems x environments, current state glyph + word, last run, interval, paused. Filters system/env/strategy/state (URL). Row -> IDE editor. "Runs" tab = today's history page (adds filters by system/check/status). "Configure" tab = platform notification defaults + retention (today `getPlatformNotificationDefaults`, `getRetentionConfig`). Read users see Checks + Runs; manage actions gated inline (`useGatedMutation`). |
| Health check editor | `/healthcheck/:configId` (IDE layout kept), create `/healthcheck/new` | Unchanged IDE; breadcrumb Monitors / Health checks / name. |
| Run detail | `/healthcheck/runs/:systemId/:configurationId[/:runId]` | Today's history detail page. |
| SLOs | `/slo` (tabs: Objectives, Configure) | Merge `SloOverviewPage` + `SloConfigPage`: one table with ruler (ticks 25/50/75, remaining budget in status colour), burn rate, window, system; create/edit/delete inline-gated. |
| SLO detail | `/slo/:sloId` (tabs: Overview, Configure) | `configDetail` folds into Configure tab. |
| Anomalies (new) | `/anomaly` (tabs: Detected, Rules) | Detected: every anomaly (active, suppressed, recovered) with system, check, field, environment, kind, state, deviation, started/recovered, filters + cursor paging, suppress/unsuppress, mute. Rules: one row per health check that has anomaly settings (template) with exception count per system; editing opens a drawer with the existing `AnomalySettingsForm` / `AnomalyFieldOverridesEditor`, or deep-links into the IDE node. |

### 2.4 Incidents section

| Page | Target route | Notes |
|---|---|---|
| Incidents | `/incident` | One index for everyone: read table, manage affordances inline (capability-gated). `?action=create` supported on the index. `IncidentsPage` switcher and `IncidentConfigPage` merge into `IncidentsIndexPage`. |
| Incident detail | `/incident/:incidentId` | unchanged route; restyled. |
| Maintenance | `/maintenance`, `/maintenance/:id` | same pattern as incidents. |
| Status pages | `/statuspage` (tabs: Pages, Announcements), builder `/statuspage/:id` | Announcements move here as a tab (they are org communications and also a status-page widget); route `/announcement` becomes the tab's canonical URL `/statuspage?tab=announcements`, IA parent Incidents / Status pages. In-app banner stays in the shell (restyled, no aurora). |
| System-scoped histories | redirect to `/incident?system=<id>` and `/maintenance?system=<id>` | The system page "Incidents" tab (systems plan) is the in-context view. |

### 2.5 Explore

- **Dashboards**: `/dashboards`, `/dashboards/:id` unchanged routes, IA parent Explore. New ad-hoc route `/dashboards/explore` (single-panel scratch query editor seeded from `?ds=<dataSourceId>&q=<base64url JSON>`) = target of "Open as query". Kiosk variant (2.7).
- **Signals**: one page `/telemetry/signals` (owned by telemetry-frontend, the platform the three stream plugins already depend on), IA node Explore / Signals. Layout per `R3Signals.dc.html`: breadcrumb, optional "Back to <origin>", title + "Open as query" (secondary), tabs Logs / Metrics / Traces with counts (accent underline on current), a shared filter chip row ("checkout-api production ×", "Level is warn or worse ×", "Add filter"), then the tab body. Time range + environment from the top bar (URL). Queryless defaults:
  - Logs: lines-per-minute histogram (errors taller, `getSeverityBuckets`), patterns table (pattern, level, lines, change vs yesterday) from `listPatterns` + `getPatternBuckets`; select a pattern -> right rail "Linked to the selected pattern" (trace via `tracestream.findTraceById` on a sample traceId, metric, incident) + "Alert when this pattern appears" (opens `healthcheck.propose` flow per `logstream.log-pattern-alerts` guidance); "Lines" sub-view = today's ExploreTab.
  - Metrics: list of metric names across scoped streams with sparklines; click -> `MetricQuickChart` with exemplar lane.
  - Traces: services table (`getOpBuckets`/serviceStats) + slow/error traces list; click -> `TraceView` waterfall with "Logs for this trace" (`findEventsByTraceId`).
- Cross-links become URL hops inside Signals: log line traceId -> `?type=traces&traceId=…`; trace -> `?type=logs&traceId=…`; exemplar -> trace.
- Stream management (list, create, settings, sources, retention) leaves Explore: stream list + detail Settings/Sources tabs move under Settings > Organization > Telemetry (settings plan places them; this plan only redirects the Explore-ish tabs).

### 2.6 Automations section

Tabs on `/automation`: Automations | Runs (new global list) | Templates (today's picker gallery) | Playground. Assistant sub-node: Skills (`/ai/skills`), Memory (`/ai/memories`), URLs unchanged, IA parent Automations. `/ai/chat` stops being a nav item: the Assistant is the top-bar right panel (page-aware: receives `{ route, systemId?, objectRef? }`), with "Open full view" -> `/ai/chat` kept as a full-page route.

### 2.7 Kiosk / wall screen

`?kiosk` on `/` (Home) and `/dashboards/:id`: no sidebar/top bar, forced dark tokens, Esc (or the "Esc to exit" hint) removes the param. Home kiosk = `WallView` per `R3Wall.dc.html`: header "<scope label> · <environment>", clock (Mono, 64/68) and "updated 3s ago"; KPI row (down / degraded / up counts, 64 px numbers with glyphs); tile grid of systems in scope, worst first, each with glyph, name, state line ("Down 34 min · INC-208", "Down 31 min · via checkout-api", "Maintenance in 2 h") and a 36-bucket heartbeat strip (up 6px @55% opacity, degraded 12-13px, down full height, maintenance hatch, no data 1px dot). Dashboard kiosk = `DashboardView variant="kiosk"` (no edit actions, fit-to-viewport via `fit-layout`). Kiosk honours `scope`, `env`, `refresh` URL params; reconnect + stale marker ("Paused at 14:22" when no fresh data for > 2 x refresh).

---

## 3. Work breakdown

Tasks are ordered; IDs are referenced in section 4.

### H1. Create the `triage` platform plugin skeleton and move the signal contract (L)

Files/packages:
- New `core/triage-common` (`plugin-metadata.ts` pluginId `triage`, `access.ts`, `schemas.ts`, `rpc-contract.ts`, `signals.ts`, `slots.ts`, `routes.ts`, `index.ts`), `core/triage-backend` (`index.ts`, `extension-points.ts`, `aggregate.ts`, `dedupe.ts`, `scope.ts`, `ack-store.ts`, `router.ts`, `schema.ts`, `drizzle/`), `core/triage-frontend`.
- Move from `core/catalog-common/src/slots.ts:218-327` to `core/triage-common/src/slots.ts`: `SystemSignalTone`, `SystemSignal`, `SystemSignalsMap`, `SystemSignalsSlotContext`, `SystemSignalsSlot`. Keep **the slot id string `plugin.catalog.system-signals` unchanged** so existing fillers keep matching. `catalog-common` re-exports with `@deprecated`.
- Move `SystemSignalsContributor`, `SystemSignalsContribution`, `principalGrantedRuleIds` from `core/ai-backend/src/extension-points.ts:63-150` and `createGatedSystemSignalsContributor`, `SystemAccessResolver`, `createSystemAccessResolver` from `core/ai-backend/src/system-signals-contributor.ts` into `triage-backend`.
- Run `bun run typecheck:references:generate`.

New API (backend, `core/triage-backend/src/extension-points.ts`):
```ts
export interface TriageIssueSource {
  sourceId: string;                       // "healthcheck" | "slo" | ...
  kind: TriageIssueKind;                  // default kind for its issues
  accessRule: AccessRule;                 // per-source global rule (gate applied centrally)
  resourceType?: string;                  // team-scoped type for SystemAccessResolver (e.g. "catalog.system")
  readAll(): Promise<TriageIssueDraftsBySystem>; // ALL systems, durable storage only
}
export interface TriageIssuesExtensionPoint {
  contribute(source: TriageIssueSource, meta: PluginMetadata): { notifyChanged(args: { systemIds?: string[] }): void };
}
export const triageIssuesExtensionPoint = createExtensionPoint<TriageIssuesExtensionPoint>("triage.issuesExtensionPoint");

export interface TriageScopeProvider {      // contributed by catalog-backend
  resolveScope(args: { principal: AuthUser; scope: "mine" | "teams" }): Promise<string[]>; // system ids
  describeSystems(args: { systemIds: string[] }): Promise<Array<{ id: string; name: string; href: string; ownerTeam: { id: string; name: string } | null }>>;
  listReadableSystemIds(args: { principal: AuthUser }): Promise<string[] | "all">;
}
export const triageScopeExtensionPoint = createExtensionPoint<{ provide(p: TriageScopeProvider, meta: PluginMetadata): void }>("triage.scopeExtensionPoint");

export interface TriageTaskSource {
  sourceId: string;
  accessRule: AccessRule;
  readForPrincipal(args: { principal: AuthUser; systemIds: string[] }): Promise<TriageTask[]>;
}
export const triageTasksExtensionPoint = createExtensionPoint<{ contribute(s: TriageTaskSource, meta: PluginMetadata): void }>("triage.tasksExtensionPoint");
```
The contributor shape changes from `read({principal})` to global `readAll()` + central gate, so results can be cached once per source on the shared cache (H3). A compatibility adapter `fromLegacySystemSignalsContributor(c)` wraps old `read({principal})` contributors (no caching) for third-party plugins during the deprecation window.

Schemas (`core/triage-common/src/schemas.ts`, zod):
```ts
export const TriageSeveritySchema = z.enum(["critical", "error", "warn", "info"]);
export const TriageIssueKindSchema = z.enum(["check", "incident", "slo", "anomaly", "maintenance", "dependency", "log_pattern", "metric", "trace", "automation", "other"]);
export const TriageIssueSchema = z.object({
  id: z.string(),                       // stable fingerprint `${source}:${systemId}:${dedupeKey}`
  systemId: z.string(),
  environmentId: z.string().nullable(),
  source: z.string(),
  kind: TriageIssueKindSchema,
  severity: TriageSeveritySchema,
  tone: z.enum(["error", "warn", "info"]),   // kept for SystemSignal parity
  title: z.string(),                    // "INC-208 · Elevated 5xx on /pay · investigating"
  detail: z.string().optional(),
  since: z.string().datetime().nullable(),
  foldedCount: z.number().int().min(1),
  foldedUnit: z.string(),               // "alerts" | "runs" | "lines" | "signals" | "objectives" | "checks"
  href: z.string().optional(),
  accessRule: z.string().optional(),    // qualified rule id; UI renders link only when satisfied
  relatedIncidentId: z.string().optional(),
  causedBySystemId: z.string().optional(),
});
export const TriageGroupSchema = z.object({
  systemId: z.string(), systemName: z.string(), systemHref: z.string(),
  ownerTeam: z.object({ id: z.string(), name: z.string() }).nullable(),
  state: z.enum(["down", "degraded", "maintenance", "at_risk"]),
  worstSeverity: TriageSeveritySchema,
  since: z.string().datetime().nullable(),
  issues: z.array(TriageIssueSchema),
  foldedTotal: z.number().int(),
  downstreamSystemIds: z.array(z.string()),
  acknowledgement: z.object({ byUserId: z.string(), byName: z.string(), at: z.string().datetime(), note: z.string().nullable() }).nullable(),
  snoozedUntil: z.string().datetime().nullable(),   // caller's own snooze only
  fingerprint: z.string(),
});
export const GetIssuesInputSchema = z.object({
  scope: z.enum(["mine", "teams", "all"]).optional(),       // default: user pref
  systemIds: z.array(z.string()).max(500).optional(),         // AI narrowing (UUIDs)
  environmentId: z.string().nullish(),
  includeSnoozed: z.boolean().default(false),
  includeAcknowledged: z.boolean().default(true),
});
export const GetIssuesOutputSchema = z.object({
  groups: z.array(TriageGroupSchema),
  healthy: z.object({ count: z.number().int(), scopeLabel: z.string() }),
  totals: z.object({ issues: z.number().int(), systems: z.number().int(), folded: z.number().int() }),
  scope: z.enum(["mine", "teams", "all"]),
  checkedSources: z.array(z.string()), inaccessibleSources: z.array(z.string()), failedSources: z.array(z.string()),
  generatedAt: z.string().datetime(),
});
```

Tests: schema round-trip; compatibility adapter; re-export identity test in catalog-common (`SystemSignalsSlot.id === "plugin.catalog.system-signals"`).
Docs: new `docs/src/content/docs/developer-guide/backend/triage.md` (extension points, contributor shape, caching, signal); update `developer-guide/frontend/extension-points.md` (slot moved), `developer-guide/ai/system-issues.md` (now a contract procedure), `developer-guide/ai/tool-registry.md`, `developer-guide/ai/mcp-server.md`, `developer-guide/ai/index.mdx`, `developer-guide/backend/system-links.md`. Regenerate docs index.
Changesets: minor `@checkstack/triage-*` (new), minor `@checkstack/catalog-common` (re-exports, deprecation), minor `@checkstack/ai-backend` (BREAKING: `systemSignalsExtensionPoint` deprecated -> `triageIssuesExtensionPoint`).
AI parity: n/a in this task (H4).

### H2. Pure aggregation: dedupe, fold, sort, scope (M)

`core/triage-backend/src/aggregate.ts` (pure):
- `mergeDrafts({ bySource })`, `applyDedupe(issues)`, `foldIntoIncidents(groups)`, `foldDownstream(groups)`, `applyMaintenance(groups)`, `deriveGroupState(group)`, `sortGroups({ groups, now })`, `fingerprintGroup(group)` (hash of sorted `source:kind:severity`), `applyAckAndSnooze({ groups, acks, snoozes, now })` (auto-expire on resolve/escalation), `toCount(groups)`.
- Reuse and then delete client-side `core/dashboard-frontend/src/logic/systemSignals.ts` (move tests from `systemSignals.test.ts`).
Tests (bun): each dedupe rule; incident folding counts; downstream folding with a cycle (A depends on B depends on A) does not hide both; maintenance demotion; ordering ties; fingerprint stability; ack auto-clears on escalation and on resolve; snooze re-surfaces on escalation; environment filter.
Size M.

### H3. Aggregator service + shared cache + change signal (M)

`core/triage-backend/src/service.ts`:
- Per-source global result cached on the platform cache (`createScopedCache` per `.claude/rules/optimization.md`), key `triage:source:<sourceId>`, TTL 15 s, evicted by `notifyChanged`. Gate per principal applied after the cache using `SystemAccessResolver` (batched `listAccessibleObjectIds` once per resource type per request).
- `notifyChanged` evicts and emits `TRIAGE_ISSUES_CHANGED` (new signal in `triage-common/src/signals.ts`, payload `{ systemIds?: string[] }`, debounced 1 s per pod via the queue/event bus so a burst of check runs produces one signal).
- Contributors wire `notifyChanged` from their existing change points: healthcheck on `SYSTEM_STATUS_CHANGED` emission, slo on `SLO_STATUS_CHANGED`, anomaly on `ANOMALY_STATE_CHANGED`, incident on `INCIDENT_UPDATED`, maintenance on `MAINTENANCE_UPDATED`, dependency on `DEPENDENCY_WARNINGS_CHANGED`, streams on `*_IMPORTANT_EVENT`, automation on `AUTOMATION_RUN_COMPLETED` (status failed).
- State-and-scale answers: current state lives in each owner's tables (derivation); the cache is shared (Redis in multi-pod); ack/snooze in triage tables. Every pod returns the same answer.
Tests: cache hit/miss, eviction on notify, gate for global holder / team grant holder / neither / service principal; failed source does not break the call.

### H4. RPC contract + AI parity for Home (M)

`core/triage-common/src/rpc-contract.ts`:

| Procedure | Shape | Access / instanceAccess | `meta.ai` |
|---|---|---|---|
| `getIssues` | `GetIssuesInputSchema -> GetIssuesOutputSchema` | `userType: "authenticated"`, `access: [triageAccess.read]` (default-granted to users), handler-enforced per-source gate + `accessNote` (rlac rule: behavioral test `issues-access.test.ts`) | `{ effect: "read", name: "system.issues", core: true, description: <today's text updated: scope, folded counts, acknowledgement>, projectResult: projectIssuesForModel }` |
| `getIssueCount` | `{ scope? } -> { unacknowledged: number, total: number }` | same | `{ coveredBy: "system.issues" }` |
| `acknowledgeSystem` | `{ systemId, note?: string(max 280) } -> { acknowledgement }` | `access: [triageAccess.acknowledge]`, `instanceAccess: { parentScope: { resourceType: catalogResourceTypes.system, action: "read", idParam: "systemId" } }` (see open question 2 on read vs manage) | `{ effect: "mutate", description: "Acknowledge a system's current problems so others see someone is on it..." }` |
| `unacknowledgeSystem` | `{ systemId } -> { ok }` | same | `{ effect: "mutate", ... }` |
| `snoozeSystem` | `{ systemId, until: datetime (max now+7d) } -> { snoozedUntil }` | `access: [triageAccess.read]`, personal (row keyed on caller) | `{ effect: "mutate", description: "Hide a system from your own Home until a time; it reappears early if it gets worse." }` |
| `unsnoozeSystem` | `{ systemId } -> { ok }` | same | `{ effect: "mutate" }` |
| `getMyTasks` | `{} -> { tasks: TriageTask[], checkedSources, inaccessibleSources }` | `access: [triageAccess.read]` | `{ effect: "read", description: "List the current user's tasks: maintenance starting soon on their systems, incidents waiting for an update, failed runs of their automations." }` |
| `getHomePreferences` / `setHomePreferences` | `{ defaultScope, homeView: "triage" | "dashboard" }` | personal | `{ effect: "read" }` / `{ effect: "mutate" }` |

`TriageTask = { id, sourceId, kind: "maintenance_soon" | "incident_needs_update" | "automation_failed" | string, title, detail?, dueAt?: datetime, href?, systemId? }`.

Access (`core/triage-common/src/access.ts`): `triageAccess.read` (default user role, not anonymous), `triageAccess.acknowledge` (default user role). Not team-scoped itself; system visibility comes from contributors' gates.

AI parity:
- Remove the hand-authored tool (`core/ai-backend/src/tools/system-issues.ts`, `core/ai-backend/src/index.ts:246-257`, `registry-wiring.ts:60-81`); the projected procedure keeps the name `system.issues`, so `prompt-sections.ts:126-135` / `:227-231` placeholders still resolve.
- Guidance section `triage.triage` via `aiGuidanceExtensionPoint` from triage-backend: "start with system.issues; report inaccessible/failed sources; acknowledge only when the operator asks; snooze is personal".
- Add triage-backend to `HAND_AUTHORED_SOURCES` in `scripts/check-ai-surface.logic.ts` (guidance contribution); remove ai-backend's `system.issues` hand tool from any expectation there.
- `bun run check:ai-exposure`, `bun run check:ai-surface`.
Tests: contract `ai-exposure.test.ts`; `issues-access.test.ts` (global rule / team grant / neither / service) for the handler-enforced gate; projection size test.
Migrations: `core/triage-backend/drizzle/0000_*.sql` generated from `schema.ts`:
```ts
triage_acknowledgements(system_id text PK, acked_by_user_id text not null, acked_at timestamptz not null default now(), fingerprint text not null, note text)
triage_snoozes(user_id text, system_id text, until timestamptz not null, fingerprint text not null, created_at timestamptz default now(), PK(user_id, system_id))  index (until)
triage_user_prefs(user_id text PK, default_scope text not null default 'teams', home_view text not null default 'triage', updated_at timestamptz)
```
Cleanup job (queue, recurring 10 min): delete expired snoozes; ack rows of systems with no issues. Catalog system deletion hook (catalog hooks) deletes ack/snooze rows.
Docs: `developer-guide/ai/system-issues.md` rewrite; new user-guide concept `docs/src/content/docs/user-guide/concepts/home.md` ("Home and triage": scope, acknowledge, snooze, my tasks); `user-guide/reference/ui-tour.md`; `user-guide/concepts/overview.md`; `user-guide/concepts/catalog-and-dashboards.md`.
Changesets: minor triage-*, minor ai-backend (BREAKING: `system.issues` output shape changed from `systems[].signals[]` to `groups[].issues[]`; MCP clients parsing the old JSON must update).

### H5. Migrate the 6 existing contributors + add 4 new ones (L)

| Plugin | Change | Kind / dedupeKey | Files |
|---|---|---|---|
| healthcheck | Emit ONE issue PER failing check (not per system rollup) with `environmentId`, `since` = start of the current non-healthy streak (from `entity_transitions` / last healthy run), `foldedCount` = failing runs since; log-pattern strategy checks map to `kind: "log_pattern"`, metric checks to `"metric"`; keep rollup state for group state. Contribute to `triageIssuesExtensionPoint`; call `notifyChanged` where `SYSTEM_STATUS_CHANGED` is emitted. Update `healthcheck-common` deriver + frontend filler to the same per-check shape. | `check` / `configurationId:environmentId` | `core/healthcheck-backend/src/index.ts:392-408`, `core/healthcheck-backend/src/ai/system-signals-contributor.ts`, `core/healthcheck-common/src/system-signals.ts`, `core/healthcheck-frontend/src/components/HealthSignalsFiller.tsx` |
| slo | Map `breaching` -> error, `at_risk` -> warn, title "Availability budget burning 2.4x too fast", `foldedUnit: "objectives"`. | `slo` / `objectiveId` | `core/slo-backend/src/index.ts:221`, `core/slo-backend/src/signals-contributor.ts`, `core/slo-common/src/signals.ts` |
| anomaly | Title "p95 latency 412 ms against a 300 ms baseline"; fold same `(configurationId, environmentId)` fields into one issue, `foldedUnit: "signals"`. | `anomaly` / `configurationId:environmentId` | `core/anomaly-backend/src/plugin.ts:108-113`, `core/anomaly-backend/src/system-signals.ts`, `core/anomaly-common/src/signals.ts` |
| incident | Severity critical -> `critical`; `relatedIncidentId`; title "INC-<n> · title · status". | `incident` / `incidentId` | `core/incident-backend/src/index.ts:237-242`, `core/incident-backend/src/system-signals.ts`, `core/incident-common/src/signals.ts` |
| maintenance | in-progress -> `maintenance` kind (`info`); also register a `TriageTaskSource` "maintenance_soon" (scheduled start within 24 h on given systems, uses `maintenance_list`/service). | `maintenance` / `maintenanceId` | `core/maintenance-backend/src/index.ts:237-242`, `core/maintenance-backend/src/system-signals.ts`, `core/maintenance-common/src/system-signals.ts` |
| dependency | `causedBySystemId` set to the failing upstream. | `dependency` / `upstreamSystemId` | `core/dependency-backend/src/index.ts:177-180`, `core/dependency-backend/src/ai/system-signals-contributor.ts`, `core/dependency-common/src/signals.ts` |
| logstream (new backend contributor) | `spike` and alerting `new_pattern` events of linked streams within the last 30 min (reuse `deriveLogstreamSignals`, extended), `foldedUnit: "lines"`. Backend reads `listLinkedStreamStatuses` source tables. | `log_pattern` / `streamId:patternId` | new `core/logstream-backend/src/triage-source.ts`, `core/logstream-backend/src/index.ts`, `core/logstream-frontend/src/lib/system-signals.logic.ts` (move deriver to logstream-common) |
| metricstream (new) | same pattern on metric important events. | `metric` / `streamId:metric` | new `core/metricstream-backend/src/triage-source.ts`, move deriver from `core/metricstream-frontend/src/lib/system-signals.logic.ts` to common |
| tracestream (new) | same on trace important events. | `trace` / `streamId:service` | new `core/tracestream-backend/src/triage-source.ts`, move deriver from `core/tracestream-frontend/src/lib/linked-stream-signals.ts` to common |
| automation (new) | Failed runs in the last 24 h whose run scope carries a `systemId` (add nullable `system_id` column to `automation_runs`, populated from the trigger scope at dispatch, new migration); runs without a system are NOT issues (they go to the automation owner's My tasks, `automation_failed`). | `automation` / `automationId` | `core/automation-backend/src/schema.ts:64-95` + new migration, `core/automation-backend/src/dispatch/*`, new `core/automation-backend/src/triage-source.ts` |

Each backend adds `@checkstack/triage-backend` (and the matching common adds `@checkstack/triage-common`) deps and drops `@checkstack/ai-backend` where it was only used for the signals extension point; run `typecheck:references:generate`. Tests: each contributor's existing `system-signals*.test.ts` updated to the new draft shape; new tests for the 4 new sources (transport of "only genuinely attention-worthy events").
Changesets: minor per touched backend/common (BREAKING note for healthcheck: dashboard signal is now per check).
Size L (10 plugins).

### H6. catalog-backend scope provider + auth S2S read (M)

- New auth S2S procedure `listObjectsForTeams` in `core/auth-common/src/rpc-contract.ts` (`userType: "service"`): `{ objectType, teamIds: string[], relations: ("owner"|"editor"|"viewer")[] } -> { objectIds: string[] }` (uses `relation_tuple_by_subject` index) and `getUserTeamIds` `{ userId } -> { teamIds }`. Handler in `core/auth-backend/src/router.ts`. Tests in `router.test.ts`.
- catalog-backend registers a `TriageScopeProvider` (new `core/catalog-backend/src/triage-scope.ts`): `mine` = `system_contacts.user_id = principal.id`; `teams` = owner/editor tuples for the caller's teams; `describeSystems` = names + `catalogRoutes` system href + owner team (S2S bulk owner read). Cached per user 30 s on the shared cache, evicted by `CATALOG_CHANGED` and team membership changes.
Tests: scope resolution per principal kind (user with teams, user without, application, service).
Docs: `developer-guide/backend/teams.md` (new S2S reads).
Changeset: minor auth-common/auth-backend/catalog-backend.

### H7. Home frontend: view slot + triage page (L)

- `core/frontend-api/src/slots.ts`: add `HomeViewSlot = createSlot<undefined, { id: string; title: string; order: number }>("core.home-view")`. `HomePageSlot` stays as deprecated alias (first filler) for one minor. `HomeRoute` (`core/frontend/src/App.tsx:462-472`) renders the selected view (pref from `triage.getHomePreferences`, `?view=` override) with a "Triage | Dashboard" switch in the page header when more than one view exists. (Shell owns App.tsx; see dependencies.)
- `core/triage-frontend`: `HomeTriagePage` (fills `HomeViewSlot` id `triage`, order 0), components `ScopeSwitch`, `MyTasksStrip`, `TriageGroupCard` (6px radius, opaque `bg-surface`, top border in status colour per mockup, glyph + state word), `TriageIssueRow`, `HealthyFoldLine`, `AckButton` (`client.acknowledgeSystem.useGatedMutation`), `SnoozeMenu` (1h / 4h / until tomorrow 09:00), empty state "Nothing needs attention in My teams". `useTriageIssues` hook (`getIssues` keyed by scope + env, `meta: { signalScope: "plugin" }`). Nav badge provider for Home (`getIssueCount`) via the shell's nav-badge contract.
- dashboards-frontend: switch its `HomePageSlot` filler (`core/dashboards-frontend/src/index.tsx:48-56`) to `HomeViewSlot` id `dashboard`, order 10, title "Dashboard".
- dashboard-frontend "System health" section (`DashboardSystemHealthSection.tsx`, `ProblemSystemCard.tsx`, `FleetHealthHeader.tsx`, `DashboardAllClear.tsx`) re-implemented on `triage.getIssues` (removes the in-browser fan-out of 10 fillers over all systems; perf win) or replaced by a compact `TriageSummaryWidget` from triage-frontend registered on `DashboardSlot`. `SystemSignalsSlot` remains for third-party fillers that have not moved (rendered only if any filler is not covered by a backend source; flagged in docs as deprecated).
- `isLowPower`: no animations needed; never `animate-pulse` on Live marker when low power.
Tests: logic tests for scope/pref selection and snooze menu time math (`*.logic.test.ts`); RTL smoke for `TriageGroupCard`. E2E: update `core/e2e/tests/dashboard.empty.spec.ts`, `navigation.spec.ts`, `onboarding.empty.spec.ts`; add `home-triage.spec.ts` (ack + snooze round trip). Screenshots manifest `core/screenshots/src/capture/manifest.ts`.
Storybook: stories for new `@checkstack/ui` pieces if any land in ui (status glyph / heartbeat strip are design-system work owned by the foundations plan).
Changesets: minor frontend-api (`HomeViewSlot`, deprecate `HomePageSlot`), dashboards-frontend, dashboard-frontend, triage-frontend.

### M1. Health checks index with tabs (M)

- Routes (`core/healthcheck-common/src/routes.ts`): add `index: "/"`, `create: "/new"`, `edit: "/:configId"`, `runs: "/runs"`, `runDetail: "/runs/:systemId/:configurationId"`, `runDetailRun: "/runs/:systemId/:configurationId/:runId"`; keep old keys as redirect sources.
- Pages: new `HealthChecksIndexPage` (tabs Checks / Runs / Configure) composing `HealthCheckConfigPage` list body, `HealthCheckHistoryPage` body, and a new `HealthCheckSettingsPanel` (platform notification defaults + retention, today reached where? ensure parity). Route gate becomes `configuration.read` with inline `useGatedMutation` gates (the list today requires `manage`, `index.tsx:71`) - read users get a read-only index (new capability for them).
- Backend: `getConfigurations` read path for read-only users with status columns: verify an existing read proc returns configs + current state in one call (`getBulkRunStats`, `getBulkSystemHealthMatrix`); if list is manage-gated, add `listConfigurationsOverview` (`access: configuration.read`, `instanceAccess: { listKey }`) with `meta.ai { effect: "read" }`.
- `check:manage-capabilities` must still pass (manageCapability on the index).
Tests: route redirect table test; `configEditing.logic.test.ts` unchanged; e2e `healthcheck.spec.ts`, `rlac-healthcheck-anomaly.spec.ts` updated URLs.
Docs: `user-guide/concepts/health-checks.md`, `user-guide/guides/first-health-check.md`, `user-guide/guides/silence-alerts.md`, `developer-guide/backend/healthchecks/*` (URLs), `developer-guide/frontend/routing.md`.
Changeset: minor healthcheck-common/frontend (BREAKING: routes moved; old URLs redirect).

### M2. SLO merge (S)

- `core/slo-common/src/routes.ts`: drop `config`, `configDetail` as pages (redirect `/slo/config` -> `/slo`, `/slo/config/:sloId` -> `/slo/:sloId?tab=configure`).
- `SloOverviewPage` + `SloConfigPage` -> `SloIndexPage` (table with `SloRuler`, inline gated create/edit/delete); `SloDetailPage` gets a Configure tab hosting today's config form.
Tests: e2e `slo.spec.ts`. Docs: `user-guide/concepts/slo.md`. Changeset minor slo-common/frontend.

### M3. Anomalies page (M)

Backend (`core/anomaly-common/src/rpc-contract.ts`, `core/anomaly-backend/src/{router,service}.ts`):
- Extend `getAnomalies` input (non-breaking, all optional): `systemIds?: string[] (max 200)`, `from?: date`, `to?: date`, `states?: AnomalyState[]`, `cursor?: { startedAt: string; id: string }`; output stays an array for compatibility; add sibling `listAnomaliesPage` `-> { items: AnomalyDto[], nextCursor }` (`meta.ai { coveredBy: "anomaly.list" }`) to avoid breaking the AI tool.
- New `listAnomalyRules` `{ } -> { rules: Array<{ configurationId, configurationName, hasTemplate: boolean, settingsSummary: string, exceptions: Array<{ systemId, fieldCount }>, activeAnomalyCount }> }`, `access: [anomalyAccess.feed.read]`, `meta.ai { effect: "read", description: "List which health checks have anomaly detection settings and per-system exceptions..." }`. Configuration names via `healthcheck-common` client (anomaly-backend already depends on healthcheck-common).
- New `getAnomalyCounts` `{ systemIds? } -> { active, suspicious, suppressed }` for tab counts (`coveredBy: "anomaly.list"`).
- Indexes: verify `anomalies(started_at, id)` and `(state, suppressed_at)`; add via new migration if missing (optimization rule step 1).
Frontend:
- `core/anomaly-common/src/routes.ts` (new): `anomalyRoutes = createRoutes("anomaly", { index: "/", detected: "/", rules: "/rules" })`.
- `core/anomaly-frontend/src/plugin.tsx`: add `routes` (index, read-gated `anomalyAccess.feed.read`, IA parent Monitors), pages `AnomaliesPage` (tabs), `DetectedAnomaliesTable`, `AnomalyRulesTable`, `AnomalyRuleDrawer` (reuses `AnomalySettingsForm`, `AnomalyFieldOverridesEditor`).
- Every system page anomaly widget (`SystemAnomalyWidget`) links to `/anomaly?system=<id>`.
AI parity: guidance section `anomaly.tuning` (find rule -> read config -> propose update via existing `updateAnomalyConfig` tools; common mistakes: muting vs suppressing). Check `ai-exposure.test.ts` in anomaly-common.
Tests: service paging test, rules aggregation test, access test (feed read).
Docs: `user-guide/concepts/anomaly-detection.md` (new page section "The Anomalies page").
Changeset: minor anomaly-common/backend/frontend.

### I1. Incidents and maintenance indexes (M)

- Merge `IncidentsPage` switch + `IncidentConfigPage` into `IncidentsIndexPage`: one table; manage controls (bulk resolve/delete, create, edit) render only with the verdict from `useGatedMutation`/`useProcedureAccess` (rlac); read-only users see the same table without them. Same for maintenance (`MaintenancesPage`, `MaintenanceConfigPage`).
- Routes: remove `config` page routes; redirects `/incident/config` -> `/incident` (preserve query, e.g. `?action=create`), `/maintenance/config` -> `/maintenance`, `/incident/system/:systemId/incidents` -> `/incident?system=:systemId`, `/maintenance/system/:systemId/history` -> `/maintenance?system=:systemId`. Index supports `?system=` and `?status=` filters (URL state).
- Delete `SystemIncidentHistoryPage`, `SystemMaintenanceHistoryPage` after the systems plan ships the system-page tabs (they can embed the filtered table component `IncidentTable` exported from incident-frontend).
Tests: `incidentConfig.logic.test.ts`, `maintenanceConfig.logic.test.ts` kept; e2e `incident.spec.ts`, `maintenance.spec.ts`, `rlac-team-scoped.spec.ts`.
Docs: `user-guide/concepts/incidents.md`, `maintenances.md`, `guides/open-and-resolve-incident.md`, `guides/schedule-maintenance.md`.
Changesets: minor incident-common/frontend, maintenance-common/frontend (BREAKING route removal with redirects).

### I2. Status pages + announcements (S)

- `StatusPagesListPage` gains tabs Pages / Announcements; Announcements tab mounts `AnnouncementManagePage` body via a new slot `StatusPagesTabSlot` in `status-page-common` (announcement-frontend already depends on status-page for `defineStatusWidgetRenderer`, `core/announcement-frontend/src/index.tsx:46-52`) - status-page stays ignorant of announcements.
- `announcementRoutes.manage` redirects to `/statuspage?tab=announcements`; remove its nav entry (`core/announcement-frontend/src/index.tsx:28`).
- Restyle `AnnouncementBanner` (shell) and the dashboard card.
Tests: e2e `announcement.spec.ts`, `status-page-announcement.spec.ts`. Docs: status page docs + any announcement mention. Changesets minor status-page-common/frontend, announcement-frontend.

### E1. Signals explorer shell + slot (L)

`core/telemetry-common/src/slots.ts` (platform owns the slot; stream plugins contribute; no inversion):
```ts
export type SignalsFilterKey = "system" | "environment" | "stream" | "level" | "text" | "service" | "operation" | "status" | "traceId" | "pattern" | "metric" | "label";
export interface SignalsFilterChip { key: SignalsFilterKey; op: "is" | "is_not" | "contains" | "gte"; value: string; label: string }
export interface OpenAsQueryTarget { dataSourceId: string; query: unknown; title: string }
export interface SignalsExplorerTabContext {
  systemIds: string[];               // resolved from the system chip(s); empty = all readable
  streamIds: string[] | null;        // explicit stream chip, null = all linked/readable
  environmentId: string | null;      // top-bar env
  from: Date; to: Date;              // top-bar time range
  live: boolean;                     // false when "Paused at 14:22"
  filters: SignalsFilterChip[];
  setFilters: (next: SignalsFilterChip[]) => void;
  reportCount: (count: { value: number; unit: string } | null) => void;   // "2,948" / "64 series"
  registerOpenAsQuery: (fn: (() => OpenAsQueryTarget) | null) => void;
  navigateTo: (args: { signal: string; filters: SignalsFilterChip[] }) => void; // cross-links
}
export interface SignalsExplorerTabMetadata { signal: "logs" | "metrics" | "traces" | (string & {}); label: string; order: number; supportedFilters: SignalsFilterKey[] }
export const SignalsExplorerTabSlot = createSlot<SignalsExplorerTabContext, SignalsExplorerTabMetadata>("telemetry.signals-explorer.tab");
```
- `core/telemetry-common/src/routes.ts`: add `signals: "/signals"`. URL state: `?type=logs&system=<id>&stream=<id>&f=<encoded chips>&traceId=…`; time + env via the shell's URL params.
- `core/telemetry-frontend/src/pages/SignalsPage.tsx`: header (breadcrumb from IA, "Back to <origin>" from shell, "Open as query" button -> `/dashboards/explore?ds=&q=`), tab bar from `useSlotExtensions(SignalsExplorerTabSlot)` filtered by each tab's read access, `FilterChipRow` (shared, unsupported chips shown muted with "not applied to Metrics"), `AddFilterMenu`, lazy tab body. Stable context values (`useMemo`) per performance rule.
- Route access: read if the caller can read any of the three stream types (`useSurfaceAccess`), IA parent Explore.
AI parity: the page itself calls only stream procedures (already `meta.ai`). Add guidance section `telemetry.investigating-signals` (start from `system.issues`, then `logstream.severityStats` -> `logstream.searchLogs` -> `tracestream.findTraceById` -> `logstream.findEventsByTraceId`; prefer counts over raw lines).
Tests: `signals-url-state.logic.test.ts` (chip encode/decode, cross-link target building), `filter-support.logic.test.ts`.
Docs: new `developer-guide/frontend/signals-explorer.md` (slot contract + example filler); `user-guide/concepts/log-streams.md`, `metric-streams.md`, plus traces concept page (create `user-guide/concepts/trace-streams.md` if absent); `developer-guide/backend/trace-correlation.md` (links).
Changesets: minor telemetry-common/frontend.

### E2. Stream tab fillers (L)

| Plugin | Filler | Reuses | New |
|---|---|---|---|
| logstream-frontend | `LogsSignalsTab` (signal `logs`, order 0, filters system/env/stream/level/text/pattern/traceId) | `ExploreTab` internals (`SeverityBandPills`, `LogEventRow`, `PatternOccurrencesChart`, `PatternBuilderDialog`), `PatternsTab` table | `LogsQuerylessView` (histogram + patterns table + linked rail), stream fan-out helper |
| metricstream-frontend | `MetricsSignalsTab` (signal `metrics`, order 10, filters system/env/stream/metric/label) | `MetricsBrowser`, `MetricQuickChart`, `ExemplarLane` | `MetricNamesAcrossStreams` list with sparklines |
| tracestream-frontend | `TracesSignalsTab` (signal `traces`, order 20, filters system/env/stream/service/operation/status/traceId) | `TracesTab`, `ServicesTab`, `TraceView`, `SpanDetailPanel`, `ViewTraceLink` | services overview queryless view |

- Each filler resolves `streamIds` from `systemIds` via its `listStreamsForSystem` / `listStreamsForPicker`; phase 1 = client fan-out over at most 5 streams (merge by timestamp; "Showing 5 of 8 streams, narrow with a stream filter" note), phase 2 = E3.
- `registerOpenAsQuery` builds the plugin's dashboard data-source query (same schema the `*QueryEditor` uses).
- Cross-links: `ViewTraceLink`, `CorrelatedLogs`, exemplar clicks call `navigateTo` instead of linking to stream detail pages.
- Stream detail pages: Explore/Patterns/Metrics/Traces/Services/Overview tabs redirect to Signals with `stream=<id>`; Settings/Sources remain (moved under Settings by the settings plan).
- Remove `nav` entries for `/logstream`, `/metricstream`, `/tracestream` from Explore; IA parent becomes Settings / Organization / Telemetry (settings plan).
Tests: per-plugin `*-signals-tab.logic.test.ts` (filter -> search input mapping, fan-out merge order, open-as-query payload).
Docs: `developer-guide/backend/logstream.md`, `metricstream.md`, `tracestream.md` (UI pointers).
Changesets: minor logstream/metricstream/tracestream frontends (BREAKING note: stream explore tabs moved to Signals; old URLs redirect).

### E3. Multi-stream backend reads (M, can follow E2)

New procedures (handler-enforced authz on an id array; per rlac: pure decision function + behavioral test + `accessNote`):
- `logstream.searchEventsAcrossStreams` `{ streamIds: string[] (1..20), text?, severityBands?, traceId?, from, to, cursor?, limit<=200 } -> { events: (LogEvent & { streamId })[], nextCursor, deniedStreamIds }`; `meta.ai { coveredBy: "logstream.searchLogs" }` or own read tool "logstream.searchLogsAcrossStreams".
- `logstream.getSeverityBucketsAcrossStreams` (histogram), `logstream.listPatternsAcrossStreams`.
- `tracestream.searchTracesAcrossStreams`, `tracestream.getServiceStatsAcrossStreams`.
- `metricstream.listMetricNamesAcrossStreams` (names + streamId).
Authorization: partition `streamIds` by `listAccessibleObjectIds` before querying; behavioral tests `*-multi-stream-access.test.ts` for global holder / team grant / neither / service.
Performance: single SQL with `stream_id = ANY($1)` on existing per-stream indexes; verify `(stream_id, ts desc)` indexes exist (logstream events) before shipping.
Changesets minor per stream common/backend.

### E4. Dashboards: Explore node, ad-hoc query route, kiosk variant (M)

- `core/dashboards-common/src/routes.ts`: add `explore: "/explore"` (before `/:dashboardId`). `core/dashboards-frontend/src/pages/ExploreQueryPage.tsx`: one panel, data source picker, query editor seeded from `?ds&q`, "Save to dashboard" (existing `createDashboard`/`updateDashboard`).
- `DashboardView` variant `"kiosk"`: no edit/customize, fit layout to viewport, honours `?refresh`.
- Nav: `/dashboards` moves to IA Explore / Dashboards.
Tests: `url-state.test.ts` extended (`ds`, `q` round trip, invalid q ignored). Docs: `developer-guide/frontend/dashboards.md`, `user-guide/concepts/catalog-and-dashboards.md`. Changeset minor dashboards-common/frontend.

### A1. Automations section (M)

- `core/automation-common/src/routes.ts`: add `allRuns: "/runs"`, `templates: "/templates"` (static segments rank above `/:automationId`; add a test). Keep `create: "/new"` redirecting to `/automation/templates`.
- `core/automation-frontend`: `AutomationsIndexPage` with tabs Automations / Runs / Templates / Playground; new `AllRunsPage` (reuses `RunsPage` table with an automation column, `listRuns` without `automationId`, status filter, `use-run-names.ts`); `AutomationTemplatePickerPage` body becomes the Templates tab.
- IA: `/ai/skills`, `/ai/memories` declare IA parent Automations / Assistant (shell contract); remove `/ai/chat` nav item (`core/ai-frontend/src/index.tsx:19-24`).
Tests: route-order test; `run-labels.test.ts`; e2e `automation.spec.ts`, `rlac-automation-team.spec.ts`. Docs: `user-guide/concepts/automations.md`, `guides/build-your-first-automation.md`, `developer-guide/ai/skills.md`, `developer-guide/ai/memory.md`. Changesets minor automation-common/frontend, ai-frontend.

### A2. Assistant panel (M, needs shell)

- Extract the conversation UI from `core/ai-frontend/src/pages/ChatPage.tsx` into `AssistantConversation` (props `{ conversationId?, pageContext }`); `ChatPage` becomes a thin full-view wrapper.
- Fill the shell's `TopBarPanelSlot` (id `assistant`) with `AssistantPanel`; page awareness via the shell's `usePageContext()` (route id, `systemId`, object refs) passed as the first-turn context (no new backend proc; existing chat procedures). "Ask about this system" on the system page opens the panel with `systemId`.
- `isLowPower`: panel slide-in transition disabled.
Tests: `page-context.logic.test.ts` (context -> prompt preamble). Docs: `developer-guide/ai/chat.md`. Changeset minor ai-frontend.

### K1. Bulk heartbeat read (M, shared with systems plan)

`healthcheck.getBulkSystemHeartbeat` in `core/healthcheck-common/src/rpc-contract.ts`: `{ systemIds: string[] (max 200), from, to, buckets: number (12..96), environmentId?: string | null } -> { heartbeats: Record<systemId, Array<{ start: string; status: "healthy" | "degraded" | "unhealthy" | "maintenance" | "no_data" }>> }`, `userType: "public"`, `access: [healthCheckAccess.status]`, `instanceAccess: { recordKey: "heartbeats" }`, `meta.ai { effect: "read", description: "Get a compact per-system status strip over a window..." }`. Backend computes from the existing aggregate tables (worst status per bucket across the system's checks), cached on the shared cache per (systemIds hash, window, buckets) 30 s, evicted by `SYSTEM_STATUS_CHANGED`. Maintenance overlay from maintenance windows requires a call to maintenance (`getMaintenanceWindowsForRange`) - do the overlay in the frontend to avoid a healthcheck -> maintenance dependency.
Tests: bucket folding (worst wins), no-data buckets, access filtering. Changeset minor healthcheck-common/backend.

### K2. Kiosk views (M, needs shell `?kiosk`)

- `core/triage-frontend/src/components/WallView.tsx`: uses `getIssues({ scope, environmentId })` + catalog systems in scope (from `getIssues.healthy` count and a new `triage.getWallSystems` read `{ scope, environmentId } -> { systems: Array<{ id, name, state, stateLine, since }> }` with `meta.ai { coveredBy: "system.issues" }`) + `getBulkSystemHeartbeat` + `getMaintenanceWindowsForRange`. KPI row, tile grid (auto-fit columns, worst first), clock (1 s tick only when not `isLowPower`; otherwise minute tick), freshness, Esc handler.
- Forced dark: wrap in the theme provider's `forceScheme="dark"` (foundations plan supplies tokens).
- Home `HomeRoute` renders `WallView` when `?kiosk` and view is triage; dashboards renders `variant="kiosk"`.
- Session: kiosk keeps the normal session; on 401 shows a full-screen "Session expired, sign in again" (no redirect loop).
Tests: `wall-layout.logic.test.ts` (sort, KPI counts, state line text), heartbeat tick mapping test. Docs: new section in `user-guide/concepts/home.md` "Wall screen". Changeset minor triage-frontend, dashboards-frontend.

### X1. Redirect table + docs index + cleanup (S)

- Register all redirects (section 5) through the shell's redirect mechanism.
- Delete dead code: `core/ai-backend/src/tools/system-issues.ts` (+ test), `system-signals-contributor.ts` (+ test) after the deprecation window; `IncidentsPage.tsx`, `MaintenancesPage.tsx`, `SloOverviewPage.tsx` / `SloConfigPage.tsx` (merged), `HealthCheckHistoryPage.tsx` (merged).
- `bun run generate:docs-index`, patch changeset for `@checkstack/ai-backend` (docs index).
- `bun run lint`, `bun run typecheck`, `bun run test`, `bun run check:ai-exposure`, `bun run check:ai-surface`, `bun run check:manage-capabilities`.

---

## 4. Cross-team dependencies

Must land first (from other plans):

| Need | From | Used by |
|---|---|---|
| IA tree + per-route `ia.parent` declaration, breadcrumbs, sidebar, nav badges contract (`NavBadgeSlot` or `nav.badge` query) | Shell / IA plan | H7 (Home badge), every route change here |
| Redirect mechanism for old routes (preserving query) | Shell | M1, M2, I1, I2, E2, A1, X1 |
| Top bar: environment + time range in URL (`useGlobalEnvironment()`, `useGlobalTimeRange()`), live/freshness marker API (`useFreshness().report({ generatedAt })`), "Back to <origin>" | Shell | H7, E1, K2 |
| `?kiosk` chrome suppression + Esc handling hook | Shell | K2, E4 |
| Assistant panel container (`TopBarPanelSlot`) and `usePageContext()` | Shell | A2 |
| Tokens, fonts, status glyphs (`StatusGlyph`), heartbeat strip (`HeartbeatStrip`), `SloRuler`, opaque card primitives, forced dark scheme | Foundations / design-system plan | H7, M2, K2 |
| System page tabs (Health checks, SLOs, Incidents, Anomalies, Signals) linking to the global indexes pre-filtered (`?system=`) | Systems plan | M1, M3, I1, E1 accept `?system=`; I1 deletes system history pages only after this ships |
| Owner display on systems (owner team) | Systems plan | H6 reuses the same S2S owner read; agree on one helper |
| Settings > Organization > Telemetry placement of stream lists / sources | Settings plan | E2 |

What others rely on from this plan:

- `triage.getIssues` / `getIssueCount` (H4): Systems plan (system page outage banner, Acknowledge button on the system page uses `acknowledgeSystem`), shell (Home nav badge, favicon worst-status glyph).
- `getBulkSystemHeartbeat` (K1): Systems plan (catalog table heartbeat column, system page strip).
- `SignalsExplorerTabSlot` + `/telemetry/signals` URL contract (E1): Systems plan "Signals" tab can embed the same tabs with `systemIds=[id]`.
- `/anomaly?system=`, `/incident?system=`, `/healthcheck?system=`, `/slo?system=` filter params: system page tabs.
- Triage moves `SystemSignalsSlot` types (H1): any plan touching catalog-common slots must rebase on it.

Internal order: H1 -> H2 -> H3 -> H4 -> H5/H6 (parallel) -> H7 -> K1 -> K2. M1-M3, I1-I2, A1 independent of H*. E1 -> E2 -> E3; E4 independent (E1's "Open as query" needs E4's route).

---

## 5. Risks, migration and backwards-compat

Redirects (old -> new):

| Old | New |
|---|---|
| `/healthcheck/config` | `/healthcheck` |
| `/healthcheck/config/create` | `/healthcheck/new` |
| `/healthcheck/config/:configId/edit` | `/healthcheck/:configId` |
| `/healthcheck/history` | `/healthcheck/runs` |
| `/healthcheck/history/:systemId/:configurationId[/:runId]` | `/healthcheck/runs/:systemId/:configurationId[/:runId]` |
| `/slo/config` | `/slo` |
| `/slo/config/:sloId` | `/slo/:sloId?tab=configure` |
| `/incident/config` | `/incident` (query kept) |
| `/incident/system/:systemId/incidents` | `/incident?system=:systemId` |
| `/maintenance/config` | `/maintenance` (query kept) |
| `/maintenance/system/:systemId/history` | `/maintenance?system=:systemId` |
| `/announcement/manage` | `/statuspage?tab=announcements` |
| `/logstream/:streamId?tab=explore|patterns|overview` | `/telemetry/signals?type=logs&stream=:streamId` (patterns view) |
| `/metricstream/:streamId?tab=metrics|overview` | `/telemetry/signals?type=metrics&stream=:streamId` |
| `/tracestream/:streamId?tab=traces|services|overview` | `/telemetry/signals?type=traces&stream=:streamId` |
| `/automation/new` | `/automation/templates` |
| `/ai/chat` | stays (full view); nav removed |

Hrefs baked into data: `SystemSignal.href` values are computed at read time from `resolveRoute(...)` (not stored), so route moves update them automatically; but notification emails / integration payloads that embed old URLs (`healthcheck`, `incident` notification templates) keep working only through redirects - keep redirects for at least two minors. GitOps docs links and `APP_DOC_SLUGS` unaffected.

Plugin API breaks (all minor bumps with BREAKING notes, per beta policy):
- `ai.systemSignalsExtensionPoint` / `SystemSignalsContributor` (ai-backend) deprecated -> `triage.issuesExtensionPoint`; legacy adapter registers old contributors for one minor (no caching), then removed.
- `SystemSignal*` types and `SystemSignalsSlot` move to `triage-common`; catalog-common re-exports for one minor; slot id string unchanged.
- `system.issues` output shape changes (`groups[].issues[]`, new fields). MCP clients and saved automations/skills that parse the JSON must update; the name and input (`systemIds`) stay; `projectResult` keeps the model-facing projection compact.
- `HomePageSlot` deprecated -> `HomeViewSlot`.
- healthcheck signal granularity changes from per-system rollup to per-check (dashboard widget and any third-party consumer of the frontend slot see more rows).
- Health check, SLO, incident, maintenance, announcement, stream route keys change (`healthcheckRoutes.routes.config` etc.); plugins resolving those keys (e.g. anomaly's IDE links, catalog "Manage health checks" link, `core/healthcheck-common/src/system-signals.ts:89-94`) must switch keys in the same PR.

Risks:
- **Permission regressions**: merging read and manage pages (M1, I1) changes route gates from manage to read; every manage control must use the contract-derived verdict or a read-only user sees dead buttons. Mitigation: e2e `permissions.spec.ts`, `rlac-*.spec.ts`; `check:manage-capabilities`.
- **Health check list for read users** may expose configuration details (URLs, headers) previously visible only to managers. Return a redacted overview DTO for read-only callers (no config payload).
- **Aggregation cost**: `getIssues` with 10 sources on every Home load and every signal. Mitigation: per-source shared cache (H3), debounced change signal, per-principal gate batched, `getIssueCount` for badge reuses the same cached sources. Multi-pod correctness relies on a distributed cache backend; with the memory cache backend on N pods, staleness is bounded by the 15 s TTL (document).
- **Fingerprint churn**: a flapping check toggles severity and clears acks repeatedly. Mitigation: ack clears only on escalation to a higher severity or a new source, not on de-escalation or re-occurrence within 10 min.
- **Downstream folding hides real independent failures**: only fold when the downstream system's ONLY issues are dependency issues caused by an upstream in the list.
- **Automation `system_id` column**: new nullable column + backfill not possible for historic runs (only new runs). Append-only migration rule applies.
- **Signals fan-out** (phase 1) can fire 5 x N requests; cap streams and show the cap; E3 removes it.
- **Kiosk sessions** expire on wall screens; no anonymous kiosk for Home in v1 (public dashboards remain the anonymous option).
- **Removing ai-backend's catalog-common import** must not break other ai-backend uses: `core/ai-backend/src/tools/memory-tools.ts` still imports catalog-common (separate smell, out of scope; note it).

---

## 6. Open questions for the maintainer

1. Should **Acknowledge** also suppress repeat notifications for that system (like acknowledged incidents suppress health-check notifications, `core/incident-common/src/rpc-contract.ts:443`)? Plan default: no, ack is UI-only.
2. Who may **acknowledge**: anyone who can read the system (plan default, rule `triage.acknowledge` granted to users), or only system managers (team `manage` grant)?
3. "**Mine**": is "I am a user contact on the system" the right definition, or should it be "systems owned by a team where I am a team manager"? There is no per-user owner today.
4. **Incident follow-ups and on-call** have no data model. Do we (a) add incident action items (new incident table + UI) in this redesign, (b) add an on-call schedule (or integrate PagerDuty/Opsgenie via integration-backend), or (c) ship My tasks with maintenance / stale-incident / failed-automation tasks only? Plan default: (c).
5. Is it acceptable to create a **new platform plugin `triage`** (3 packages) rather than putting the aggregator in catalog-backend? Catalog is classed as domain in `dependencies.md`, and automation-backend must contribute.
6. Should **Snooze** be per user (plan) or shared like ack? And should snooze be allowed for a whole group of systems (bulk actions mentioned in the research report)?
7. **Announcements** placement: tab under Status pages (plan), a separate Incidents sub-item, or Settings > Organization?
8. **Signals URL**: `/telemetry/signals` follows the plugin-prefix convention; do you want a vanity `/explore/signals` (would need a route not prefixed by its owning plugin)?
9. Stream **lists and settings**: confirm they move to Settings > Organization > Telemetry next to Sources (settings plan), so Explore only has Dashboards and Signals.
10. Health check index for **read-only users**: OK to expose names/strategy/state/systems (redacted config) to holders of `configuration.read`?
11. Keep `/ai/chat` as a full-page route, or redirect it to `/?assistant=open`?
12. Kiosk: do we need an **anonymous / token-based wall screen** for Home (like public dashboards), or is a signed-in session enough?
13. Should the default **Home view** be org-configurable (an admin can make the dashboard view the default for everyone), or only per user?
