---
title: Upgrading to 1.0
description: Every breaking change in Checkstack 1.0 grouped by plugin, for API clients, plugin authors and operators, with what to do instead.
---

Checkstack 1.0 is the first stable release and every public package moves from 0.x to 1.0.0. This page lists the breaking changes in one place, grouped by plugin, so you can check your integrations, your plugins and your runbooks before you upgrade. It complements the general [Upgrading](/checkstack/user-guide/installation/upgrading/) steps (pin the image tag, back up, read the release notes).

Who should read what:

- **API clients and MCP users** (scripts, the generated SDK, CI jobs): read "API paths and versions", then the **API** bullets of the plugins you call.
- **Plugin authors** (third-party backend, frontend and common packages): read "Extension points and shared packages", then the **Plugin** bullets of the plugins you build on.
- **Operators**: read "Operator checklist" and the **Ops** bullets. Page addresses redirect, so bookmarks and stored notification links keep working.

> [!NOTE]
> From 1.0 on, a breaking change to an RPC contract ships as a new contract version served next to the old one, and a breaking change to any other public package is a major bump. See [API versioning and stability](/checkstack/developer-guide/architecture/api-versioning/). The release notes and the per-package changelogs are the authoritative list; this page is the readable summary.

## API paths and versions

Every plugin contract is now versioned. The versioned paths are `/api/<plugin>/v1/...` and `/rest/<plugin>/v1/...`. The unversioned paths (`/api/<plugin>/...`, `/rest/<plugin>/...`) are a permanent alias of v1, so a client that only used paths and kept working procedure names needs no change. OAuth redirect URIs and the plugin HTTP handlers (OAuth callbacks, better-auth, WebSockets) are not versioned and keep their paths.

What does break an API client is a renamed or removed procedure, because the REST path and the oRPC envelope key follow the procedure name:

```bash
# 0.x
curl -H "Authorization: Bearer $TOKEN" "$BASE_URL/api/catalog/getSystems"

# 1.0 (the unversioned path still works as an alias of v1)
curl -H "Authorization: Bearer $TOKEN" "$BASE_URL/api/catalog/v1/listSystems"
```

If you use the generated SDK, regenerate it (`bun run generate:sdk`); it follows the contract version and marks deprecated procedures with `@deprecated`. AI tool names follow the procedure names too (`catalog.getSystemContacts` is now `catalog.listSystemContacts`), so saved prompts and MCP allow-lists that name a renamed tool must be updated.

Across all plugins, public inputs gained bounds (`.max()` on ids, names, descriptions, free text and arrays; integer ranges on limits and counts). A request that used to pass with an oversized value now fails validation with `BAD_REQUEST`. The per-plugin bullets below name the limits that matter.

## Extension points and shared packages

These changes affect plugin authors regardless of which plugin they extend.

### @checkstack/common and @checkstack/frontend-api

- **Plugin** `createRoutes` throws when a plugin mounts outside its default `/<pluginId>` or a noun reserved for it in `RESERVED_MOUNTS`. `resolveRoute` returns the mount-aware path (`fullPath`), so links that resolved `/catalog/...` now resolve `/systems/...`. Code that compares `location.pathname` to hard-coded old paths must switch to `resolveRoute`. Every route needs an `ia` placement (`bun run check:ia`); old URLs go in `legacy: [...]`.
- **Plugin** `NavEntry` lost `group`, `label` and `order`; placement comes from `RouteSpec.ia`. `NAV_GROUP_ORDER` and `NAV_GROUPS_COLLAPSED_BY_DEFAULT` are removed and `NavGroups` is deprecated. A built plugin that still sets `nav.group` is mapped to an IA node at runtime with a warning. `PluginRoute.title` and `PluginRoute.standalone` are deprecated (use `ia.label` and `chrome: "none"`).
- **Plugin** `NavbarLeftSlot`, `NavbarCenterSlot` and `NavbarRightSlot` are removed from `@checkstack/frontend-api`. Mount headless components (synchronizers, guards, registrars) on `ShellHeadlessSlot`, the search trigger on `TopBarSearchSlot` and top bar controls on `TopBarActionsSlot` (`metadata: { position: "notifications" | "account", priority? }`).
- **Plugin** `HomePageSlot` is removed (`@checkstack/frontend-api`). Contribute a `HomeViewSlot` view instead. `/` no longer opens the home dashboard by default; it is Home's `dashboard` view (`/?view=dashboard`).
- **Plugin** The time-range grammar (`TimeRangeSchema`, `resolveTimeRange`, presets, refresh intervals) lives in `@checkstack/common`. Import it from there (see dashboards).
- **Plugin** Third-party plugins created with an older scaffold: the scaffold now adds `@checkstack/eslint-plugin` and `checkstack.configs.recommended`; add them to keep the Porcelain visual rules in your own lint run.

### @checkstack/ui

- **Plugin** `StatusBadge` has a new API (`{ status, label?, size?, bordered? }`). Removed: `StatusCard`, `MetricTile`, `AnimatedNumber`, `useAnimatedNumber`, `HealthBadge` (use `StatusBadge` with `healthStatusToKind`), `RadialGauge` (use `KpiValue` with `GraduatedScale` or `SloScale`), `UptimeRibbon` (use `HeartbeatStrip`), `AmbientBackground` (render on `bg-background`), `pillToneStyles` and `neutralToneStyle` (read `statusKindStyles[kind]`, or render `StatusPill` / `StatusBadge`).
- **Plugin** One status vocabulary: `StatusPillTone`, `pillToneKind` and `StatusTone` (`ok`, `warn`, `down`, `unknown`, `info`) are removed from `@checkstack/ui`. `StatusPill` takes `status: StatusOrNeutral` (from `@checkstack/common`) instead of `tone`: `ok` becomes `up`, `warn` `degraded`, `down` `down`, `unknown` `nodata`, `info` and `"neutral"` `neutral`. A `DataTableFacetOption` colours a pill with `status?: StatusKind` instead of `tone`.
- **Plugin** `PageHeader` / `PageLayout` no longer render `icon`. `confirmationVariantStyles` lost `iconBg` / `confirmClassName`, and `confirmButtonVariant("danger")` returns `"destructiveSolid"`. `Button` `outline` is an alias of `secondary`.
- **Plugin** Design tokens change globally: `--primary` is ink (no longer violet), `--ring` is cobalt, `--info` is neutral grey, the `aurora-*` colours and `.aurora-blob`, `.ambient-grid*`, `.aurora-icon-stroke`, `aurora-float-*` CSS are removed, resting shadows render nothing, the type scale and radius are clamped and density tokens use a 4px grid. `border-strong` is darker for 3:1 contrast. Every plugin built with `@checkstack/frontend/tailwind-preset` picks this up.
- **Plugin** `PerformanceProvider` no longer runs the automatic FPS probe, so devices are no longer switched to low-power mode automatically; motion is reduced only by the user's Reduce motion setting or the OS. It no longer needs a `ToastProvider`. `manualLowPower`, `toggleManualLowPower` and `setManualLowPower` are deprecated aliases of `reduceMotion` / `setReduceMotion`.
- **Plugin** A `Select` trigger without a visible label needs its own `aria-label`.

### @checkstack/backend-api

- **Plugin** `wrapInEmailLayout` renders a new layout (ink header, flat card, ink call-to-action button). Anything that matches the old HTML or colours must be updated.

## Operator checklist

- **Ops** The interface is redesigned in place with a new sidebar, top bar and breadcrumbs. There is no switch back. Every old page URL redirects with its query string (see [Navigation changes](/checkstack/user-guide/reference/navigation-changes/)), so bookmarks and links in stored notifications keep working, but anything that compares against the old path (scripted UI tests, wiki links you want to keep tidy) should use the new address.
- **Ops** Display text changed to sentence case across the UI and backend-registered names ("Create incident", "Avg response time", "Satellites" instead of "Fleet", "Log stream" for the log health-check strategy, "Sign out"). Ids, keys and stored values are unchanged; anything that matches the old text (e2e specs, scripted UI checks) must use the new text.
- **Ops** A system with no checks and no issues shows "No data" in its page header (it showed "Up"). A `minor` incident severity is shown as "Informational" everywhere; the stored and API value stays `minor`.
- **Ops** The favicon and document title change while the app is open when a system is degraded, down or in maintenance.
- **Ops** Emails use a new layout. The SMTP default button colour is ink; a stored button colour equal to the old blue default (`#3b82f6`) is treated as not customised and also becomes ink, a custom brand colour is kept. Slack attachment colours use the new status hexes. A status page's brand colour now colours links and the focus ring, not the primary button.
- **Ops** Plugin migrations build indexes on existing tables online automatically; there is nothing to run beforehand (see [Upgrading](/checkstack/user-guide/installation/upgrading/)).
- **Ops** The 1.0 release tightened limits on many configuration fields (authentication strategies such as LDAP, SAML and GitHub, integration connections, notification channels, queue and cache settings, health-check strategies). A configuration saved by 0.x that exceeds a new limit still loads after the upgrade, so nobody is locked out. Checkstack logs one warning per configuration naming the plugin, the config id and the field paths ("exceeds the 1.0 limit; save the config to fix"). Open the configuration and save it to bring it within the limit; a new value that exceeds the limit is rejected on save.
- **Ops** Settings are reorganized into Personal, Organization and Platform. GitOps secrets are managed on Settings > Secrets.

## Plugins

### ai

- **API** `listConversations` takes an optional `{ limit }` (default 100, maximum 200) and is bounded.
- **Plugin** `@checkstack/ai-backend`: removed `systemSignalsExtensionPoint`, `SystemSignalsExtensionPoint`, `SystemSignalsContributor`, `SystemSignalsContribution`, `createGatedSystemSignalsContributor`, `mergeSystemSignalsMaps`, `collectSystemSignals`, `createSystemIssuesTool`, `toSystemIssuesOutput`, `SystemIssuesInputSchema` and `SystemIssuesOutputSchema` (and their types). Contribute a `TriageIssueSource` to triage instead.
- **API** The `system_issues` AI tool keeps its name but is the projection of `triage.getIssues`: it returns `groups` per system with `issues`, plus `checkedSources`, `inaccessibleSources` and `failedSources`.
- **Plugin** `ai-frontend` no longer contributes to the catalog's system slots (slot extension ids changed from `ai.system-meta.memories` to `catalog.*`). It exports `loadSystemMemoryButton`; the "Assistant Memories" button takes `systemId` / `systemName`.
- **Ops** The Assistant is a right-hand panel (Ctrl+J / Cmd+J) and the full view `/assistant` is no longer a sidebar entry. `/api/ai/chat` accepts an optional `pageContext` on a user turn.

### anomaly

- **API** `listAnomaliesPage`: input fields `from` / `to` are renamed `startDate` / `endDate`; `states` accepts at most 10 entries and `cursor` at most 500 characters. `getAnomalies.limit` is an integer 1 to 500 (default 50).

### announcement

- **API** `dismissAnnouncement` takes `{ id }` instead of `{ announcementId }`. Titles are limited to 200 and messages to 5000 characters.

### api-docs

- **Plugin** `@checkstack/api-docs-frontend` no longer re-exports `apiDocsRoutes`; import it from `@checkstack/api-docs-common`.

### auth

- **API** `accessRules` is renamed `getMyAccessRules` (`/api/auth/v1/getMyAccessRules`).
- **API** `deleteUser`, `deleteRole`, `deleteApplication`, `regenerateApplicationSecret` and `deleteTeam` take `{ id }` instead of a bare string.
- **API** `getEnabledStrategies` no longer returns the legacy `type` field; use `clientFlow`.
- **API** Stricter input bounds: ids at most 200 characters, names 100, descriptions 500, passwords 1024, and relation and access-rule arrays are capped.
- **Plugin** `auth-frontend` no longer depends on the incident, maintenance, health check or catalog common packages. The slot extension ids changed from `auth.incident.access-meta`, `auth.maintenance.access-meta`, `auth.healthcheck.config-access-meta` and `auth.catalog.*` to `incident.access-meta`, `maintenance.access-meta`, `healthcheck.config-access-meta` and `catalog.*`. The owning plugins fill their own slots with auth's `ResourceManagedBy` and `ScopeToTeamAction`.
- **Ops** `/auth/settings?tab=*` redirects to the matching Settings section (Profile, API tokens, Teams and access, Sign-in).
- **Ops** The user menu no longer holds the theme, reduce motion and density toggles; they are on Settings > Personal > Appearance.

### automation

- **Plugin** The automation dispatch dependency `healthCheckClient` is now `healthStateProvider` (filled through `automationHealthStateExtensionPoint`).
- **Plugin** `automationRoutes.routes.create` moved from `/automations/new` to `/automations/templates` (the old URL redirects). `playground` is a child page of the Automations page, and `allRuns` is new.
- **Plugin** The automation `state` condition picker shows no catalog data unless a plugin contributes it through `AutomationOptionsResolverSlot` under `AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER`; `catalog-frontend` does. `automation-frontend` no longer contributes the system hub Automations tab (`catalog-frontend` does).
- **Ops** Automation trigger, action and event display names are sentence case ("Create incident", "System created").

### cache and queue

- **API** cache `listEntries`: default limit 50, maximum 200. queue `listJobs`: default limit 50.
- **Plugin** `@checkstack/infrastructure-frontend` and `@checkstack/infrastructure-common` are removed together with `InfrastructureTabsSlot`. Queue and cache pages register through settings descriptors; the cache plugin contributes a section of Settings > Queue and cache. `/infrastructure/config?tab=*` redirects.
- **Plugin** `queueRoutes.routes.config` is removed; use `queueRoutes.routes.settings` or `settingsSection`.

### catalog

- **API** Renamed procedures (same input and output unless noted): `getSystems` to `listSystems`, `getGroups` to `listGroups`, `getViews` to `listViews`, `getSystemContacts` to `listSystemContacts`, `getSystemLinks` to `listSystemLinks`, `getSystemGroups` to `listSystemGroups`, `getSystemEnvironments` to `listSystemEnvironments`. Example: `/api/catalog/getSystems` is now `/api/catalog/listSystems`. The AI tools `catalog.getSystemContacts`, `getSystemLinks`, `getSystemGroups` and `getSystemEnvironments` are renamed the same way.
- **API** Inputs are bounded: ids 1 to 200 characters; `description` on `createSystem`, `updateSystem` and `createEnvironment` at most 10000; `teamId` at most 200; `addSystemContact.label` at most 120 and `email` at most 320; `reorderGroups.orderedIds` at most 1000; `setSystemEnvironments.environmentIds` and `resolveEnvironments.environmentIds` at most 500.
- **API** The `Environment` output has a required `isDefault: boolean`; hand-built `Environment` objects (fixtures, mocks) must set it. `setDefaultEnvironment` is new.
- **Plugin** `@checkstack/catalog-common` no longer exports `SystemDetailsSlot`, `SystemDetailsTopSlot`, `SystemEditorSlot`, `SystemMetaSlot`, `SystemSignalsSlot` or `SystemSignalsSlotContext`. Move a full panel to `SystemTabsSlot` (or `SystemTabSectionsSlot` inside a container tab), a summary to `SystemOverviewCardsSlot`, an editor or read-only fact to `SystemSettingsSectionsSlot`, and contribute a `TriageIssueSource` from the backend instead of a signals filler.
- **Plugin** `catalogRoutes.routes.config` (`/systems/config`) is removed. Management is a mode of the landing page: use `catalogConfigureHref({ create })` (`/systems?configure=1`). Old URLs redirect through `catalogLegacyRedirects`.
- **Plugin** Incident and maintenance detail links carry the originating system as `?fromSystem=<id>` instead of `?from=<id>` (`from` belongs to the global time range); old `?from=<id>` links are still read.
- **Plugin** The status-page builder reads system, group and environment pickers from `StatusPageScopeSourceSlot`, which `catalog-frontend` fills.

### command

- **Plugin** `filterByAccessRules` takes an object (`{ items, userAccessRules, manageableTypes? }`) instead of positional arguments. `CommandSchema` and `Command` are removed.
- **API** `search.query` is limited to 200 characters. `command.search` results can have `type: "setting"`; code that switches exhaustively over the result type must handle it.

### dashboards

- **Plugin** `@checkstack/dashboards-common` removed its re-exports of the time grammar (`resolveTimeExpression`, `resolveTimeRange`, `isRelativeTimeRange`, `TIME_RANGE_PRESETS`, `REFRESH_INTERVALS`, `describeTimeRange`, `pickGrain`, `zoomOutTimeRange`, `ResolvedTimeRange`, `TimeRangePreset`, `TimeExpressionSchema`, `TimeRangeSchema`, `RefreshIntervalSchema`, `TimeRange`). Import them from `@checkstack/common`.
- **API** Dashboard, system and team ids in inputs are limited to 200 characters.
- **Plugin** `DashboardViewProps.variant` includes `"kiosk"`; exhaustive switches must handle it.
- **Ops** Dashboards use the shell's global time range; the dashboard page no longer renders its own time controls.

### dependency

- **API** Renamed procedures: `getDependencies` to `listSystemDependencies` (input `{ systemId, direction }` unchanged), `getAllDependencies` to `listDependencies` (AI tool `dependency.list` unchanged), `getWarnings` to `getBulkWarnings` (`systemIds` at most 500).
- **API** Inputs are bounded: ids 1 to 200 characters, `label` at most 500, `healthCheckRules` at most 100 cells, `saveNodePositions.positions` at most 5000 with finite `x` and `y`.
- **Plugin** `dependencyRoutes.routes.systemDependencies` is removed; link to the system's Dependencies tab (`catalogRoutes.routes.systemTab` with `SystemTabIds.dependencies`). The old `/dependency/system/:systemId` URL redirects.

### gitops

- **API** The deprecated secret proxies `listSecrets`, `createSecret`, `rotateSecret`, `deleteSecret` and `getSecretUsage` and the `gitops.secret.read` / `gitops.secret.manage` access rules are removed; use the `secrets` plugin. A migration copies existing role grants to `secrets.secret.read` / `secrets.secret.manage`. Rotating or changing a secret still re-syncs referencing entities.
- **Plugin** `@checkstack/gitops-common` removed the `secret-field` compatibility re-exports (`SECRET_NAME_REGEX`, `SECRET_TEMPLATE_REGEX`, `secretNameSchema`, `secretTemplateSchema`, `collectSecretNames`); import them from `@checkstack/secrets-common`.
- **Plugin** `gitopsRoutes.routes.providers`, `status` and `secrets` are removed; use `home` or `section` with `{ section: "providers" | "status" }`. The kind registry moved to `/settings/developer/kind-registry`. The GitOps page has no Secrets tab (`SecretList`, `SecretEditor` and `SecretRotateDialog` were removed). Old URLs redirect.
- **Ops** Applying a `Healthcheck` through GitOps goes through the same duplicate guard as the API; a duplicate fails the reconcile with the collector's message.

### healthcheck

- **API** Input field `configId` is renamed `configurationId` on `getConfigurationAssignments`, `resolveEnqueueEnvironments` and `disassociateSystem`.
- **API** `getBulkSystemHeartbeat`: input fields `from` / `to` are renamed `startDate` / `endDate`.
- **API** `getHistory` and `getDetailedHistory` require `limit` to be an integer 1 to 100 (default 10) and `offset` an integer 0 or more; `getRunsForAnalysis.limitPerAssignment` must be an integer 1 to 1000; `maxBuckets` and `targetPoints` must be integers; the bulk reads (`getBulkAssignedHealthCheckCounts`, `getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHealthMatrix`, `getBulkHealthState`) accept at most 1000 system ids (`MAX_BULK_SYSTEM_IDS`).
- **API** Create and update configuration bound `name` (200), `strategyId` (200), `collectors` (50), per-collector `assertions` (100), `satelliteIds` (100) and `environmentIds` (200).
- **API** `createConfiguration`, `updateConfiguration` and `createAndAssign` reject a duplicate with `CONFLICT` when the collector reports one (currently one alert per log pattern: same stream and pattern).
- **API** Removed procedures `getAssignmentsForSatellite` and `ingestSatelliteResult` (the satellite bridge replaces them).
- **Plugin** `@checkstack/healthcheck-common` removed the output field `bucketSize` of `AggregatedBucketBase` (use `bucketIntervalSeconds`) and the exports `GetHealthCheckHistoryQuerySchema`, `StoredHealthCheckResultSchema`, `StoredHealthCheckResult`, `healthcheckSecretFieldPath` and `deriveHealthcheckSignals`. `HealthCheckStatusSchema`, `RunTimingsSchema` and `HealthCheckRunResultSchema` are now the `satellite-common` schemas (same shape).
- **Plugin** `healthcheck-frontend` removed the `components/editor/IDEStatusBar` re-export (import `IDEStatusBar` from `@checkstack/ui`).
- **Plugin** Health-check issues are contributed to triage as one issue per failing check and environment instead of one system-level signal. `/healthcheck/*` pages redirect.
- **Ops** Strategy, collector and chart metric names are sentence case. The log, metric and trace stream strategies are named "Log stream", "Metric stream" and "Trace stream".

### incident

- **API** Removed procedures `createAutoIncident` and `resolveAutoIncident` (nothing called them); use `createIncident` / `resolveIncident`.
- **API** `listIncidents` always applies `limit` (1 to 500, default 500, newest first); bulk and create inputs bound `title` (200), `description` and `message` (10000), `systemIds` and `ids` (200).
- **API** Every incident payload has required `number` and `reference` (`INC-<n>`); clients that construct incident objects must include them. `incident.get` accepts the reference in place of the id.
- **Plugin** `incidentRoutes.routes.config` and `systemHistory` are removed (use `overview` and the system page's Incidents tab). `/incident/config`, `/incidents/config` and the per-system history URLs redirect.

### integration

- **API** `getConnection`, `deleteConnection` and `testConnection` take `{ id }`; `updateConnection` takes `id` instead of `connectionId`.
- **Plugin** Provider info no longer carries `supportedEvents` / `configSchema`. `@checkstack/integration-common` removed the webhook subscription, delivery log and event info schemas and types (`DeliveryStatusSchema`, `WebhookSubscriptionSchema`, `CreateSubscriptionInputSchema`, `UpdateSubscriptionInputSchema`, `DeliveryLogSchema`, `DeliveryLogQueryInputSchema`, `IntegrationEventInfoSchema`, `IntegrationDeliveryResultSchema`, `PayloadPropertySchema`, `EventPayloadSchemaOutputSchema`) and the signals `INTEGRATION_DELIVERY_COMPLETED` and `INTEGRATION_SUBSCRIPTION_CHANGED`.

### logstream, metricstream and tracestream

- **API** Request ids (`id`, `streamId`, `patternId`, `sourceId`, `systemId`, `systemIds`, `satelliteId`, `teamId`) are bounded to 1 to 255 characters (trace ids up to 128); the log search `text` to 1024 characters; `severityBands` / `bands` to the six bands; trace `serviceName` / `spanName` filters to 256 / 1024 characters. A request that used to pass with an oversized value now fails with `BAD_REQUEST`.
- **API** Streams have an optional `environmentId`; `LogStream`, `MetricStream` and `TraceStream` outputs carry a required `environmentId` (`string | null`), so hand-built stream objects must set it.
- **Plugin** `@checkstack/metricstream-common` removed `MAX_SCRAPE_INTERVAL_SECONDS` and `METRICSTREAM_TOKEN_DISPLAY_PREFIX_LENGTH`. `LogstreamService`, `MetricstreamService` and `TracestreamService` gain multi-stream and count methods and the trace storage port gains `searchSummariesInStreams` and `listForScope`; custom implementations and test doubles must add them. `PatternsTab` takes a required `streamName` prop.
- **Ops** "View trace" links open the trace in Explore > Signals instead of the trace stream's page. The stream plugins no longer add sidebar entries; streams are managed under Settings > Telemetry. Old `/logstream`, `/metricstream`, `/tracestream` URLs redirect.

### maintenance

- **API** `listMaintenances` always applies `limit` (1 to 500, default 500, latest start first); create, update and bulk inputs bound `title` (200), `description` and `message` (10000), `systemIds` and `ids` (200).
- **Plugin** `maintenanceRoutes.routes.config` and `systemHistory` are removed (use `overview` and the system page's Incidents tab). `/maintenance/config` and the per-system history URLs redirect.

### navigation, triage and theme

- **API** `navigation.clearFindabilityData` returns `deletedRows` as an integer 0 or more (shape unchanged); `star`, `unstar`, `reorderStarred` and `setPreferences` inputs gained descriptions only.
- **API** `triage.searchWallLinkSystems` defaults `limit` to 25 and `offset` to 0 and caps `offset` at 100000; system, environment, team and link ids are limited to 200 characters.
- **Plugin** `@checkstack/triage-backend`: the exported type `LegacySystemSignal` is renamed `SystemSignalInput` (`signalToDraft` is unchanged).

### notification

- **Plugin** Removed the unused service procedures `createGroup`, `deleteGroup`, `getGroupSubscribers` and `bulkSubscribe`, and the exports `CreateNotificationInputSchema`, `NotificationGroupInputSchema`, `ContactResolutionSchema`, `NotificationStrategyInfoSchema`, `UserNotificationPreferenceSchema`, `ExternalNotificationPayloadSchema`, `ExternalDeliveryResultSchema` and `TransactionalResultSchema` (and their types) from `@checkstack/notification-common`.
- **Plugin** `BulkSubscriptionStatusProvider` takes a generic `resources` prop instead of `systemIds` / `groupIds`.
- **Ops** `/notification/settings` is Settings > Personal > Notifications; channels, retention and delivery attempts are under Settings > Organization > Notification routing.

### pluginmanager

- **API** `events` is renamed `listEvents`.

### satellite

- **API** Satellite `name` and `region` are limited to 200 characters and `tags` to 50 entries of at most 200 characters.
- **Plugin** The satellite plugin no longer imports healthcheck packages: it owns `satelliteCheckBridgeExtensionPoint` and the result wire schema `SatelliteRunResultSchema`.

### script-packages

- **Ops** Script sandbox is a tab of Settings > Script packages (`/settings/script-packages/sandbox`), not a separate sidebar entry.

### secrets

- **API** `deleteSecret` takes `{ name, force? }` and rejects with `CONFLICT` a secret that is still referenced (including references the caller cannot see) unless `force: true`.
- **API** `setSecret` and `deleteSecret` authorize against the secret's team grants (`idParam: "name"`); callers without the global `secrets.secret.manage` rule need a grant on that secret. `listSecrets` items gain `rotateEveryDays`, `rotatedAt`, `rotationStatus` and `nextRotationAt`.

### slo

- **API** `SloDowntimeEvent.source` is always present (was optional). `getDowntimeEvents.limit` is 1 to 500, `getRecentMilestones.limit` 1 to 100, `getBulkObjectivesForSystems.systemIds` at most 1000, `getDailySnapshots` rejects a range longer than 3650 days and `excludedDependencyIds` accepts at most 200 ids.
- **Plugin** Removed the signals `SLO_STREAK_UPDATED` and `SLO_ACHIEVEMENT_UNLOCKED`. `sloRoutes.routes.config` and `configDetail` are removed (use `overview` and `detail`); `/slo`, `/slo/config` and `/slos/config` redirect to `/slos`.

### status-page

- **API** Public reads bound `slug` (200) and subscription tokens (500); `publishedEnvironmentIds`, subscription `categories` and `systemIds` are capped (200 / 20 / 500).

### telemetry

- **Plugin** `@checkstack/telemetry-backend`: `TelemetrySinkContribution.streamResourceType` is required (declare the qualified ReBAC type of your streams). `@checkstack/telemetry-common` removed `WIRE_RECORD_SCHEMAS` and `WireRecordMap`. `@checkstack/telemetry-frontend` removed `useLinkedStreamSignals`. `@checkstack/ingest-utils` no longer re-exports `@checkstack/otlp-wire`; import the OTLP wire codec (for example `encodeExportServiceResponse`) from `@checkstack/otlp-wire`.
- **API** `intervalSeconds` on telemetry sources is limited to 1 to 86400; the Kubernetes events `namespace` to 253 and selectors and `apiServerUrl` to 2048 characters.

### tips

- **API** `reset.tipIds` has at most 500 entries.

## Where to find the full list

Every package lists its breaking changes under a `BREAKING CHANGES:` heading in its changelog and in the GitHub release notes. For the policy that governs future changes, see [API versioning and stability](/checkstack/developer-guide/architecture/api-versioning/). For where each page moved, see [Navigation changes](/checkstack/user-guide/reference/navigation-changes/).
