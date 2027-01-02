# @checkstack/logstream-backend

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/ai-backend-api@1.0.1
  - @checkstack/auth-backend-api@1.0.1
  - @checkstack/auth-common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/cache-api@1.0.1
  - @checkstack/cache-utils@1.0.1
  - @checkstack/catalog-backend-api@1.0.1
  - @checkstack/catalog-common@3.0.1
  - @checkstack/command-backend-api@1.0.1
  - @checkstack/dashboards-backend-api@1.0.1
  - @checkstack/healthcheck-backend-api@1.0.1
  - @checkstack/healthcheck-common@2.0.1
  - @checkstack/ingest-utils@1.0.1
  - @checkstack/logstream-common@1.0.1
  - @checkstack/notification-backend-api@1.0.1
  - @checkstack/notification-common@2.0.1
  - @checkstack/problems-backend-api@1.0.1
  - @checkstack/problems-common@1.0.1
  - @checkstack/queue-api@1.0.1
  - @checkstack/satellite-backend-api@1.0.1
  - @checkstack/signal-common@1.0.1
  - @checkstack/telemetry-backend-api@1.0.1
  - @checkstack/telemetry-common@1.0.1
  - @checkstack/tips-backend-api@1.0.1
  - @checkstack/triage-backend-api@1.0.1
  - @checkstack/triage-common@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: Replace the two options-resolver slots with `field.resource` and the one `OptionsResolverSlot`. Config fields that hold the id of a system, health check, incident, maintenance, dependency or stream now render the caller-scoped resource picker, so a picker only offers what the signed-in user may read and keeps a selection that is no longer visible. User, trace service and span, log pattern and variable, metric name and label, and automation state lists are typed `defineOptionsResolver` references contributed once through `OptionsResolverSlot`; the health-check editor hands them the strategy config as form host values. Stored configs are unchanged.

  BREAKING CHANGES:

  - `AutomationOptionsResolverSlot` and `AutomationOptionsResolverContext` are removed from `@checkstack/automation-common`. Contribute options lists through `OptionsResolverSlot` (`@checkstack/frontend-api`); entity link builders take `AutomationEntityLinkContext`. `AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER` is now a `defineOptionsResolver` reference.
  - `HealthCheckConfigOptionsResolverSlot` and `ConfigOptionsResolverContext` are removed from `@checkstack/healthcheck-frontend`. Contribute through `OptionsResolverSlot` and read the strategy config from `hostValues`.
  - `CATALOG_SYSTEM_OPTIONS_RESOLVER`, `HEALTHCHECK_CONFIGURATION_OPTIONS_RESOLVER`, `INCIDENT_OPTIONS_RESOLVER`, `MAINTENANCE_OPTIONS_RESOLVER`, `DEPENDENCY_OPTIONS_RESOLVER` and the stream `*_STREAM_OPTIONS_RESOLVER` constants are removed. Declare the field as `field.resource({ type, action })` or `"x-resource": { type, action }` with the owner's resource type.
  - The other stream resolver constants (`TRACESTREAM_SERVICE_OPTIONS_RESOLVER`, `LOGSTREAM_PATTERN_OPTIONS_RESOLVER`, `METRICSTREAM_METRIC_NAME_OPTIONS_RESOLVER`, ...) are now `defineOptionsResolver` references; use `.id` in a raw `"x-options-resolver"` hint.
  - `STREAM_OPTIONS_RESOLVER` is no longer exported from `@checkstack/tracestream-backend` and `@checkstack/logstream-backend`, nor `PATTERN_OPTIONS_RESOLVER` from `@checkstack/logstream-backend`.

- fe5dedc: Problem stories for the metric anomaly, SLO breach, log error spike, trace error spike, metric scrape failing and telemetry source failing kinds: a plain-language headline naming the real subject, findings grouped by symptom, facts with units, and links resolved by the owning frontend plugins (catalog, anomaly, slo, logstream, tracestream, metricstream, telemetry), hidden when the viewer cannot read the target. The telemetry evidence shows the source type's display name (new `telemetrySourceType` display-name namespace), and the anomaly evidence shows the metric's name instead of its collector path.

  BREAKING CHANGES:

  - `@checkstack/logstream-backend`: `logSpikeProblemReport` requires `linkedSystemIds`; pass the ids of the systems the stream is linked to.
  - `@checkstack/tracestream-backend`: `traceSpikeProblemReport` requires `systemIds`; pass the ids of the systems the stream is linked to.
  - `@checkstack/metricstream-backend`: `scrapeProblemReport` requires `systemIds`; pass the ids of the systems the stream is linked to.
  - `@checkstack/telemetry-backend`: `TelemetrySourceProblemRow` requires `sourceTypeName`; pass the source type's display name, or null.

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

- fe5dedc: Extract the telemetry contract into `@checkstack/telemetry-backend-api` and close the contract-shape findings (TL1-TL6, X4, X7).

  BREAKING CHANGES:

  - Extension points (`telemetrySourceExtensionPoint`, `telemetrySinkExtensionPoint`, `telemetryDeriveTapExtensionPoint`), `defineTelemetrySourceType`, the definition and context types, `telemetryPushTokenInvalidatedHook`, `telemetryPushTokenVerifierRef`, `telemetrySourceLifecycleRef`, `createStreamBindAuthorizer` and `createEnvironmentValidator` move from `@checkstack/telemetry-backend` to `@checkstack/telemetry-backend-api`. `@checkstack/telemetry-backend` no longer exports anything but the plugin. Update imports; no compatibility re-exports remain. The internal `telemetry.source.reconcile-requested` hook stays unexported.
  - `TelemetrySourceTypeDefinition.description` is `Text` (was `string`), and `push.endpoints[].label` is `Text`. The wire descriptor still carries resolved strings.
  - A sink's `streamResourceType` must be qualified by the contributing plugin (`logstream.stream`); registration throws otherwise.
  - `telemetryDeriveTapExtensionPoint.register` returns a disconnect function; taps of an uninstalled plugin go quiet.
  - `pull.execute` may return `{ summary }`; `TelemetrySinkWriteResult` gains optional `retryable` and `reason`.
  - New `webhook.verify({ request, secret, rawBody })` escape hatch beside the declarative `webhook.signature` (declaring both is rejected at registration).

  Persisted data is unchanged: source type ids were already stored as `<pluginId>.<id>` and instance configs keep their version; no migration.

### Minor Changes

- fe5dedc: Declare capabilities for automation, integration, telemetry, logstream, metricstream, tracestream, satellite, gitops, script-packages, secrets and Jira (`src/capabilities.ts` in each `*-common`, registered with `env.registerCapabilities` in each backend), each with a test that validates the registry and checks every access rule is claimed.

  Scale and storage notes: no new state; capabilities are static declarations.

- fe5dedc: Add operate-level rules so a user can act without being able to edit:

  - `automation.automation.operate`: `manualRun` and `cancelRun`.
  - `integration.integration.read` / `.operate`: listing providers and connections (redacted) is read, `testConnection` is operate.
  - `telemetry.source.operate`: `testSourceConfig` and `testExistingSource`; `telemetry.source-credential.manage` (admin, global) for `rotatePushToken` and `rotateWebhookSecret`.
  - `gitops.provider.operate`: `triggerSync`.
  - `logstream.stream.operate`: `setPatternMuted` (the AI tool requires it too).

  Holders of the matching manage rule keep working because manage implies operate. Rotating an ingest credential now needs `telemetry.source-credential.manage`; a team that owns a source no longer rotates its credential by team grant alone.

- fe5dedc: Streams follow a team role on the systems they are linked to (configuration edge). Any role on a linked system reads the stream, changing it needs the Editor role on every linked system, and a stream linked only to private systems is hidden from callers without a team role. `setSystemLinks` requires manage on each system a caller without the global stream manage rule adds. Links are cleaned when a system is deleted. The linked-systems picker offers only systems the caller can change.
- fe5dedc: Each collector declares its result contract (assertable fields, default rules): sentence-case labels, kinds and units for every result field the rule editor and the AI tools offer, plus default rules for a new check where one makes sense (for example exit code equals 0 for SSH and scripts, gRPC status equals SERVING, and degraded-severity usage thresholds for hardware and container stats).
- fe5dedc: Dashboard wall links now show log panels, trace panels and the data widgets.

  - Logs and traces: `logstream.logs` and `tracestream.traces` contribute snapshot readers that serve SUMMARY data only (severity volume, ranked pattern volume without pattern text, throughput, errors, error rate, latency, and a trace list grouped by service and operation). A wall never receives a log line, an attribute, a span attribute, a trace id or pattern text. A summary tile carries a visible label, and a log-lines panel is drawn as a time series. The reader gates the stream with the link creator's `read` rule or team grant first.
  - Widgets: `dashboardWidgetSnapshotExtensionPoint` lets a plugin serve a widget panel as frames drawn by a built-in visualization. `dashboard.system-health` (dashboards), `maintenance.dashboard.upcoming` and `announcement.dashboard.cards` have readers; `dashboard.welcome` and `dashboard.recent-activity` stay "Not available on wall screens" with a specific reason.
  - Layout: the wall follows the stored grid (30 px rows), sizes auto-height widgets to the rows they were served, scales a tall dashboard to fit the screen and hides scrollbars.
  - The pure frame mapping of both data sources moved into `logstream-common` / `tracestream-common` (`dashboard-frames.ts`) so the signed-in panel and the wall share it.
  - Not breaking relative to 0.x (new in 1.0): `WallPanelSnapshot.widget` is now a union (`ok`, `unsupported`, `restricted`, `error`) instead of `{ status: "unsupported" }`, and an `ok` query state may carry `summary`. `DashboardWallViewDeps` gains `widgetSnapshotReader` and `widgetUnsupportedMessage`.

- fe5dedc: Resource deletion is one generic, typed foundation hook, and the platform-to-catalog dependency exception is gone.

  BREAKING CHANGES:

  - `catalogHooks` (`catalog.system.deleted`, `catalog.group.deleted`, `catalog.environment.deleted`) is removed from `@checkstack/catalog-backend-api`. Subscribe to `coreHooks.resourceDeleted` (`core.resource.deleted`) from `@checkstack/backend-api` instead: the payload is `{ resourceType, ids }` (a qualified resource type and at least one id, validated by zod). A domain plugin filters on the owner's exported constant (`catalogResourceTypes.system`, `.group`, `.environment` from `@checkstack/catalog-common`); a platform plugin removes what it stores for the ids and imports no catalog package. Deliveries queued under the old hook ids at upgrade time are not drained; the cleanups are idempotent and the existing dangling-reference migrations cover rows left behind.
  - `PLATFORM_ALLOWED_DOMAIN_CONTRACTS` is removed from `@checkstack/scripts`: `check:dependency-direction` now has no allow-list, and problems, triage, ai and status-page no longer depend on `@checkstack/catalog-backend-api`.

- fe5dedc: Every assertable collector result field now declares a required `symptom`: a short lower-case predicate ("stopped receiving samples") that the health-check problem story reads after the failing item's name. Every in-tree collector declares one.

  BREAKING CHANGES:

  - `AssertableField` (`defineCollectorResult`) and its DTO require `symptom`. A collector that does not set it no longer compiles.

- fe5dedc: Adopt the `instanceAccess` union and the `listFilter` read scope.

  Every list and search that used the `listKey` post-filter (34 endpoints) now applies the caller's read scope inside its query, so pages and totals count only readable rows. Health-check and dependency bulk reads keyed by system id (`getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHeartbeat`, `getBulkSystemHealthMatrix`, `getBulkWarnings`) now authorize on `catalog.system` read instead of a type nobody holds grants on, so team-scoped callers see their systems. Redundant `registerAccessRules` calls are gone (the router registers the rules its contract uses). The scaffold templates use the new API. Rule ids and persisted grants are unchanged.

- fe5dedc: Contribute triage issue sources instead of ai-backend system-signal contributors. SLOs (gated per objective), incidents (gated per incident; severity critical/major/minor maps to critical/error/info), maintenances (info, gated per window), anomalies (one per field), dependencies (one per affected upstream), log/metric/trace streams (spikes, scrape failures, series caps and error spikes, gated per stream) and failed automation runs (last hour, cleared by a later success, gated per automation) each report their own issues. Incidents, maintenances and automations also contribute "My tasks" for the people who can manage them: incidents without an update for an hour, maintenances starting within 24 hours, and automations that failed in the last 24 hours. `slo-common` now exports `deriveSloSignal`. The ai-backend dependency was removed from the slo, anomaly and dependency backends.

  State and scale: every source derives from the plugin's existing Postgres tables (no new tables or migrations) and triage caches the result on the shared platform cache. Automation issues are not change-notified, so they refresh within the 15 s cache TTL.

- fe5dedc: Add multi-stream reads for the Signals explorer. Each read takes a stream scope (`streamIds`, `systemIds`, or neither for every readable stream) instead of one stream id and returns the scope it covered (`streams`, `deniedStreamIds`, `truncated`):

  - logstream: `searchEventsAcrossStreams`, `getSeverityBucketsAcrossStreams`, `listPatternsAcrossStreams`
  - metricstream: `listMetricNamesAcrossStreams`
  - tracestream: `searchTracesAcrossStreams`, `listServicesAcrossStreams`

  Authorization is handler-enforced: `authorizeStreamScope` / `decideStreamReadScope` in `@checkstack/telemetry-common` keep only the caller's readable streams (global rule or team grant, via the `listKey` hook) before any data is read, cap the scope at 20 streams, and report denied explicit ids. Behavioral tests cover a global rule holder, a team grant holder, neither, and a service. Every procedure declares `meta.ai` and `accessNote`.

  State and scale: the reads are stateless queries over the plugins' existing Postgres tables; nothing is cached or held per pod, so every pod returns the same answer. Log search uses the existing `log_events_stream_ts_idx` index (no migration).

  Upgrade notes (not a breaking change to any package API):

  - `LogstreamService`, `MetricstreamService` and `TracestreamService` gain the multi-stream methods, and the tracestream storage port gains `searchSummariesInStreams`; custom implementations or test doubles of these interfaces must add them.

- fe5dedc: Signals explorer follow-ups and Porcelain stream pages.

  - Logs tab: selecting a pattern opens a "Linked to the selected pattern" panel (a sample trace and its other log lines, the stream's linked systems, a link to their metrics), using one read per kind for the selected pattern.
  - Signals tabs show counts (readable streams, red when some had errors or dropped series in the last 24 hours) from the batched stream summaries. `SignalsExplorerTabMetadata.useTabCount` is new and optional.
  - Tabs no longer load the full stream list and catalog system list up front: `SignalsExplorerTabContext.pickerKey`, `needsFilterOptions` and `mergeStreamOptions` load them while a stream or system is being picked (or when the URL already filters on one).
  - logstream-backend: `getSeverityBucketsAcrossStreams` runs a constant number of grouped queries (`readSeverityBucketsForStreams`, planned by `planSeverityReads`) instead of one read per stream.
  - Stream detail pages and the stream settings sections (all three plugins) use the Porcelain page chrome: breadcrumb label instead of a back link, no page or tab icons, `SettingsSection` instead of cards.

  Not breaking relative to 0.x (new in 1.0): `createLogMultiStreamReads` takes `storage` instead of `getSeverityBuckets`.

- fe5dedc: Queue and cache, Notifications, Notification routing and Telemetry settings pages.

  - Queue and cache (`/settings/queue-and-cache`) is owned by the queue plugin; the cache plugin contributes its section. `/infrastructure/config?tab=*` redirects to the matching section.
  - Notifications (Personal: channels, subscriptions) and Notification routing (Organization: channels, retention, delivery attempts at `/settings/notification-routing/attempts`).
  - Telemetry (`/settings/telemetry`): sources plus the log, metric and trace stream lists as sections (`/settings/telemetry/<kind>-streams`). Old `/<plugin>`, `/signals/<kind>/streams` and `/settings/telemetry-sources` URLs redirect. Stream detail pages stay under `/signals`.

  Upgrade notes (not a breaking change to any package API):

  - the `@checkstack/infrastructure-frontend` and `@checkstack/infrastructure-common` packages were removed together with `InfrastructureTabsSlot`; queue and cache pages register through settings descriptors instead. The stream plugins no longer add their own sidebar entries.

- fe5dedc: Sentence-case the backend-registered display names that users see: automation trigger, action and event names ("Create incident", "System created"), health-check strategy, collector and chart metric names ("Avg response time"), access-rule descriptions, notification group titles and email action labels. The fallback label for an unannotated collector field is sentence case too. The public status page hero and status rows show the status as glyph plus word instead of a coloured stripe or tinted fill. A new unit test (`scripts/check-display-name-case.test.ts`) fails when a backend registers a Title Case display name.

  Upgrade notes (not a breaking change to any package API):

  - display text only; ids, keys and stored values are unchanged. Anything that matches on the old display text (for example automation action names such as "Create Incident", collector names or chart labels) must use the sentence-case text.

- fe5dedc: Sentence-case the remaining Title Case UI labels (dialog titles, buttons, form labels, card titles, assertion operators, command palette titles, notification action labels, health-check strategy names for log, metric and trace streams) and update the docs, e2e specs and unit tests that match on them. The Satellites settings section is titled "Satellites" instead of "Fleet". Check-location wording is consistent ("location", not "vantage point"). The status-model docs list the values that stay neutral (plugin runtime and core, queue pending, audit moderate and low, announcement scheduled and expired, info and monitoring). The leftover grey-stripe comments are removed.

  BREAKING CHANGES:

  - `@checkstack/ui` no longer exports `neutralToneStyle` (it was unused and carried the grey `bg-border` accent stripe class). The health-check strategy display names are now "Log stream", "Metric stream" and "Trace stream".

- fe5dedc: Report monitoring trouble as problems, each with an evidence renderer and a per-kind read gate.

  - `anomaly.metric-anomaly`: one problem per system, environment, check, metric and anomaly kind. Readable with the anomaly feed rule AND read access to the system. Replaces the direct anomaly notifications; suppressing closes the problem and unsuppressing reopens it. Recovery 10 min.
  - `slo.breach`: one problem per objective, opened when the error budget is used up, recovery 1 h. New **SLO breached** alert type about the objective's system. Deleting an objective deletes its problems.
  - `satellite.offline`: one problem per satellite, recovery 2 min; satellite readers are told without a follow. Replaces the connect and disconnect notifications (a flapping link now sends one "flapping" message).
  - `logstream.error-spike` and `tracestream.error-spike` (quiet close after 15 min) and `metricstream.scrape-failing` (closes 5 min after a successful scrape), with new `<plugin>.stream-alerts` alert types about the stream's linked systems.

- fe5dedc: Adopts the required plugin titles, access rule labels, automation categories, collector instance nouns and required problem stories (see the BREAKING CHANGES changeset `problem-story-required-names`): every plugin declares a title, a resource label and (where it contributes problems) a story on each bad report, and health-check stories name their entries in the collector's own noun. Stream health checks link to their stream from the problem story.
- fe5dedc: Problems contract frozen for 1.0: object arguments, versioned stored shapes, one verb per extension point and a durable system-deleted hook.

  BREAKING CHANGES:

  - New package `@checkstack/problems-backend-api` carries the contributor contract; `@checkstack/problems-backend` no longer exports `problemsExtensionPoint`, the handle and notify types or `deferProblemKind` (no re-export). Import them from `@checkstack/problems-backend-api`. `problems-backend` keeps only its `/testing` harness.
  - `problemsExtensionPoint` (four verbs) is split into `problemKindExtensionPoint`, `problemLinkTypeExtensionPoint` and `problemMuteSourceExtensionPoint`, each with the single verb `register`: `register({ kind, notify })`, `register({ linkType, onProblemEvent })`, `register({ source })`.
  - `provideSystemDeletions` and the registry seam behind it are removed. Problems subscribes to the new durable `catalogHooks.systemDeleted` hook.
  - `defineProblemKind({ plugin, ... })` and `defineProblemLinkType({ plugin, ... })` take one object (the plugin metadata was positional). `key` and `evidence` are `Versioned` (wrap the old zod schema in `new Versioned({ version: 1, schema })`); `label`, `description` and the link type label and mute source `noun` are `Text`. New optional `dedupeKey(key)` override documented as stable for the life of a kind; the default stays the canonical JSON of the key, so stored dedupe keys are unchanged.
  - `ProblemKindHandle.findActiveMany` returns a `Map` keyed by dedupe key instead of an index-aligned array, and the handle gains `dedupeKeyOf({ key })`.
  - `deferProblemKind({ kind, notify, limits })` and `registerOn({ extensionPoint, logger })` take objects. The test harness: `createInMemoryProblems({ kind, notify, now?, defaultFollowerUserIds? })` and `createProblemsTestEnv(...).extensionPointsFor({ pluginId })` returning `{ kinds, linkTypes, muteSources }` (was `extensionPointFor`).
  - `ProblemKind.key` / `.evidence` are `Versioned` objects: use `kind.key.schema` to parse a current-version value; `ErasedProblemKind` gains `keyVersion`, `evidenceVersion`, `readKey`, `readEvidence` and `migrateEvidence`.

  Also: `catalogHooks.systemDeleted` (`catalog.system.deleted`) and `groupDeleted` (`catalog.group.deleted`) are emitted once per cluster from the entity tombstones; `catalogHooks.environmentDeleted` has the id `catalog.environment.deleted` (the old `catalog.environment.removed` queue is drained too through the new `Hook.legacyIds`); `Hook` gains `version`, `description` and `legacyIds`; `core.plugins.ready` and `core.accessRules.registered` payloads are real serializable schemas.

  Stored data survives: a new migration adds `problems.key_version` and `problems.evidence_version` (default 1, matching every existing kind). A stored key or evidence of an older version is migrated when it is read (notify, the problem page, the trigger payload) and evidence is migrated forward when a report at a newer version arrives.

- fe5dedc: Signals and sources: source types have distinct, plain names and descriptions without markdown, source types are grouped by signal, the traces table no longer overlaps on phones, rates fall to zero when a stream goes quiet, empty Signals pages point to adding a source, and log pattern placeholders read as "changes from line to line".
- fe5dedc: Every AI tool now has a REQUIRED, plugin-written human title, and the platform no longer guesses a tool's name from its id.

  `ai.title` is required on every contract `ai` exposure (`AiReadTool` and `AiWriteTool`), `AiTool.title` and `AiToolDescriptor.title` are required, and every shipped tool (638 projected from contracts, 33 hand-authored) now names itself ("List systems", "Search documentation", "Propose a health check"). The chat status line, the confirm and applied cards and the MCP `title` show it. The chat resolves titles through the new `getToolTitles` read, and a tool the registry no longer knows (an old stored conversation) shows as "Unknown tool", never its id. Stored conversations still render.

  `bun run check:ai-surface` and `scripts/display-name-required.test.ts` now fail on a tool with an empty title, a title that is just the id (or the id read as words), an identifier-looking title, or a title another tool already uses.

  BREAKING CHANGES:

  - `title` is required on `ai: { effect, ... }` (read, mutate and destructive tools) in every contract, on `AiTool` / `RegisteredAiTool`, and on `AiToolDescriptor`.
  - `defineSettings({ ai })` takes `{ get: { title, description }, update: { title, description } }` instead of two description strings.
  - ai-backend: `humanizeToolName` is removed; `describeMcpTool` uses the tool's own title.
  - ai-frontend: the id-to-label tables (`toolActivityLabel`, `KNOWN_LABELS`, `ACTION_VERBS`) are removed; `ConfirmCardView` and `AppliedCardView` take a required `toolTitle`.
  - ai-common: new `getToolTitles` RPC (`ai.chat.use`).

- fe5dedc: A failed health-check run now explains itself.

  - Each check item has its own name. `CollectorStrategy.describeInstance` names one instance from its config and result (`GET https://api/health`, `“Player <*> joined the game” pattern`, `A example.com`, a script's first comment), implemented by every multi-instance collector. Items that would still read alike are numbered. Tabs, rule groups, the headline and the AI run tools use these names.
  - Rules are said in field labels, attributed to their item: `“Player <*> was kicked from the game” pattern: occurrences 1, expected less than 1`. New `explainRun` (healthcheck-common) builds the headline, item names and rule texts; `getRunById` and `getDetailedHistory` return it as the optional `explanation` field, and the run list rows and the rule filter use it.
  - The run detail groups rules under their check item when a check has several; a click on the item or a rule selects that item's tab. The headline wraps instead of being cut off.
  - The pattern-occurrence collector records the evidence: `pattern`, `lastMatchedLine` (credentials redacted, at most 500 characters) and `lastMatchedAt`. The pattern-metric collector records `pattern`. Older runs still parse and render.
  - Run-list rows no longer show a bare "None" for a run without an environment.
  - The result viewer's filter box appears only for a large or nested result.
  - New helpers: `ruleFailureClause` and `expectedPhrase` (common), `quoteInstanceValue`, `firstScriptLine` and `urlForInstanceName` (backend-api).

- fe5dedc: Log, metric and trace streams and telemetry sources announce their lifecycle through the generic `core.resource.created`, `core.resource.updated` and `core.resource.deleted` hooks.

  - Every stream write path emits after it commits: `createStream`, `updateStream` (with the changed body fields as `changedFields`), `deleteStream` (only when a stream was actually removed), stream system links (`changedFields: ["systemLinks"]`, only when the set changed), logstream pattern writes (`changedFields: ["patterns"]`), the environment cleanup after a catalog environment is deleted (`["environmentId"]`) and the link cleanup after a catalog system is deleted (`["systemLinks"]`).
  - Every telemetry source write path emits through one function: create, update, delete, webhook-secret and push-token rotation, and the stream-deletion cascade (`deleted` for purged sources, `updated` with `["bindings"]` for the rest). Run bookkeeping (`lastRunAt`, failure counters) does not emit.
  - `logstream.patterns.changed` and `telemetry.source.reconcile-requested` are declared `internal: true` (plumbing inside one plugin); all four hooks of these packages now carry `version` and `description`.

- fe5dedc: Log, metric and trace streams can belong to one catalog environment, and the Signals explorer shows real counts for the selected time range.

  - Each stream has an optional `environmentId` (new nullable `environment_id` column, one migration per stream backend). It is set on `createStream` / `updateStream` (`null` clears it), shown in the stream editor through the shared `StreamEnvironmentField` (exported from `@checkstack/catalog-frontend`), and part of the stream schemas and AI tool descriptions. A stream without an environment is shown under every environment.
  - `StreamScopeInputSchema` takes `environmentId`: every multi-stream read keeps the streams of that environment plus the streams with no environment, so the top-bar environment now filters the Signals tabs, the stream picker and the Explore landing counts.
  - New count reads, one set-based query each over every readable stream in scope (up to 500): `logstream.countLogsAcrossStreams` (log lines, error and fatal as problems), `metricstream.countSeriesAcrossStreams` (series seen in the range) and `tracestream.countTracesAcrossStreams` (traces started, traces with an error as problems). They carry `meta.ai`, handler-enforced RLAC (`MULTI_STREAM_COUNT_ACCESS_NOTE`) and tests.
  - The Signals tab counts show those numbers instead of the number of streams; they follow the time range, environment and the system and stream chips, load lazily per tab and count only the active tab on low-power devices.
  - Not breaking relative to 0.x: `SignalsExplorerTabMetadata.useTabCount` (the Signals explorer is new in 1.0).

  BREAKING CHANGES:

  - `LogStream`, `MetricStream` and `TraceStream` (in `@checkstack/logstream-common`, `@checkstack/metricstream-common`, `@checkstack/tracestream-common`) gain a required `environmentId` (`string | null`); fixtures and mocks that build stream objects by hand must set it.
  - `TracestreamService`, `LogstreamService` and `MetricstreamService` gain count methods, and the trace `StreamStore` port gains `listForScope`; custom implementations or test doubles must add them.

- fe5dedc: Stream environments are validated and cleaned up, and the stream management lists show them.

  - `createStream` / `updateStream` on log, metric and trace streams reject an `environmentId` the catalog does not know (BAD_REQUEST with a clear message). (`environmentId` on streams is new in 1.0, so this is not a break relative to 0.x.) The check is `createEnvironmentValidator` (new in `@checkstack/telemetry-backend`) over the catalog `getEnvironment` read.
  - Catalog emits a new `catalogHooks.environmentDeleted` hook (`catalog.environment.removed`) when an environment is deleted, from the admin API and from GitOps. The three stream backends subscribe (work-queue) and set `environment_id` to null on affected streams. The stream backends now depend on `@checkstack/catalog-backend` for the hook.
  - The log, metric and trace stream lists under Settings gain an **Environment** column and an Environment filter (`useStreamEnvironmentColumn` from `@checkstack/catalog-frontend`). The filter starts on all environments and does not follow the top-bar environment.

- fe5dedc: Every health-check strategy now extends `HealthCheckStrategyBase` and declares its transport ref with `defineTransportPlugin`; every collector lists those refs in `supportedPlugins` and types its aggregate from its declared fields. The shared transports export `sshTransportPlugin`, `rconTransportPlugin` and `containerTransportPlugin` from their `*-common` packages.

  The script strategy now validates its stored config before it runs, like every other strategy. Stored checks and their ids are unchanged.

- fe5dedc: Check types explain themselves without technical words: every setting says what it is for and shows an example, and a type is called the same in the picker, in its check items and in the docs. Each type says what a check without a check item does. "Multi-step HTTP request" is a type of its own on the first screen, and templates are listed in the group they belong to. A browser check and a multi-step request warn when their steps may take longer than the whole check.
- fe5dedc: The collector duplicate guard now also covers `updateConfiguration` (excluding the check being edited) and is atomic: collectors may implement `duplicateKey`, and create/update hold a transaction-scoped Postgres advisory lock per key around "check, then write", so two concurrent creates yield one `CONFLICT`. The `pattern-occurrence` collector keys on stream + pattern. No schema change.

  BREAKING CHANGES:

  - `healthcheck.updateConfiguration` now runs the same duplicate guard as create (excluding the check being edited): an update that would make a check duplicate another (log pattern alerts: same stream and pattern) fails with `CONFLICT`. Create and update are serialized per key, so two concurrent creates yield exactly one `CONFLICT`.

- fe5dedc: One alert per log pattern. Collectors may implement `checkDuplicate`; `validateConfiguration` reports it and `createConfiguration` / `createAndAssign` reject a duplicate with `CONFLICT` (editing is only covered by `validateConfiguration`). The new `logstream.listPatternAlerts` procedure looks up a pattern's alerts on the server as the caller, replacing the browser-side filter. The "Alert when this pattern appears" dialog shows and links an existing alert instead of the form, and the bell is hidden for users who cannot create a health check and manage a system. The guidance `logstream.log-pattern-alerts` mentions the duplicate check.

  BREAKING CHANGES:

  - `healthcheck.createConfiguration` and `healthcheck.createAndAssign` now reject a duplicate with `CONFLICT` when the collector reports one (for the log-pattern occurrence collector: a second alert on the same stream and pattern). API clients and scripts that created several identical alerts must handle the error or update the existing check.

- fe5dedc: Add the welcome tour: a per-person side panel of short chapters that say what the signed-in user can do, with a Home welcome card, a "new for you" prompt for features that became usable for them, a Help menu entry and assistant support (`tour.listMyChapters`). Every verdict (chapters, steps, actions) is derived from the contract and includes team-scoped access (team grants, creator grants, system inheritance), not just global rules. Each plugin contributes its own chapter; `check:tour` fails CI when a listed route has none. Replaces the Getting started checklist on Home with a First steps chapter.
- fe5dedc: Health-check and satellite extension contracts frozen for 1.0.

  BREAKING CHANGES:

  - The health-check contracts moved from `@checkstack/backend-api` to `@checkstack/healthcheck-backend-api` (no re-export): `HealthCheckStrategy`, `HealthCheckStrategyBase`, the collector contract and registry types, `VersionedAggregated` and the aggregation helpers, `baseStrategyConfigSchema`, both extension points. `backend-api` no longer depends on `healthcheck-common`; the dependency-direction guard now models a foundation layer (backend-api, frontend-api, common, ui) that may not depend on domain packages.
  - `coreServices.healthCheckRegistry`, `coreServices.collectorRegistry` and the matching `RpcContext` fields are gone. The health-check plugin owns the registries: use `healthcheckServices.healthCheckRegistry` / `healthcheckServices.collectorRegistry`. The registry service resolves qualified ids only. The plugin manager has no health-check uninstall special case; the owned-registry sweep removes contributions.
  - Object arguments: `createClient({ config, signal })`, `connect({ config, signal })`, `mergeResult({ existing, run })`, `mergeAverage|Rate|Counter|MinMax({ existing, ... })`, `merge*States({ a, b })`, `mergeAggregatedStates({ a, b })`, `getCollectorsForPlugin({ pluginId })`. `ConnectedClient.close()` is async (awaited within a 5 s window). `HealthCheckClientOptions` and `HealthCheckResult` are removed.
  - `CollectorResult.error` is `string | CollectorFailure`. `HealthCheckStrategy.category` is an open string with `categoryLabel`; the strategy DTO carries `category`, `categoryLabel`, `categoryOrder` (no closed enum). `setupInstructions` is `Text`. Strategy and collector DTOs carry registry metadata; collectors may declare `requiresCapabilities`. Extension-point `register()` returns `{ dispose() }`.
  - Satellite: plugins are discovered through `checkstack.satellite: true` in `package.json` (not by directory name); capability kinds are qualified (`logstream.forward`, `metricstream.forward`, `tracestream.forward`, `telemetry.pull`) and handlers declare `payloadVersion`; the wire carries optional protocol and payload versions; the check bridge is a single-owner extension point. The advertised satellite capability `telemetry-pull` (stored on the satellite row) is unchanged, so no data migration is needed.
  - `healthcheck.check.completed` / `.failed` hook `timestamp` is an ISO-8601 UTC string.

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

- fe5dedc: AI 1.0 contract freeze: a new `@checkstack/ai-backend-api` package holds everything a contributor imports, the call assistant stops using a hard-coded plugin allowlist, and script contexts, skills and memory scopes become open and owner-checked.

  BREAKING CHANGES:

  - New `@checkstack/ai-backend-api`: `aiToolExtensionPoint`, `aiGuidanceExtensionPoint`, `aiSkillExtensionPoint`, `aiSystemScopeExtensionPoint`, the new `aiScriptContextExtensionPoint`, `RegisteredAiTool`, `AiGuidanceSection`, `ToolValidationError`, `aiHooks`, `aiAgentRunnerRef`, `aiSkillResolverRef` and `resolveScriptContext`. They are removed from `@checkstack/ai-backend` with no re-export; import them from the new package.
  - `aiToolExtensionPoint.register(tool)` is now `register({ tool, aliases? })`. A plugin cannot register a tool whose dotted name is in another plugin's namespace (it throws); `aliases` keep a renamed tool resolving. `AiTool` gains `title`, `category` and `icon` (`Text`/icon, carried on the tool descriptor and used as the MCP title).
  - Call assistant (X8): the namespace allowlist (`CALL_ASSISTANT_NAMESPACES`) and the `test`/`probe`/`ask` name heuristic are gone. A read tool opts in with `callAssistant: true` (the contract `ai` block of a projected tool, or the tool itself). Every procedure the old allowlist reached now declares it, so behaviour is unchanged; a third-party read tool can opt in the same way. `healthcheck.listCapabilities`, `healthcheck.getCapabilitySchema` and `healthcheck.getScriptContext` were reachable through the namespace and are no longer offered on a call (authoring tools, not operational reads).
  - Script contexts: `ScriptContextKind` in `@checkstack/ai-common` is an open string (was a four-member enum) and the context table moved out of ai-backend. `healthcheck` and `automation` contribute their contexts through `aiScriptContextExtensionPoint`; `resolveScriptContext({ context, bundle })` is now `resolveScriptContext({ definition, bundle })`, `HEALTHCHECK_SHELL_ENV` and `AUTOMATION_SHELL_ENV` live in their plugins, and `aiScriptContextCatalogRef` lists every contributed context.
  - Skills: `AiSkillTarget` is an open id with no two-target cap (was `chat | ai_analyze`, `.max(2)`); `name` and `description` of a contributed skill are `Text`; `version` is added. The skill registry throws on a duplicate id naming both plugins, rejects a dotted id outside the contributing plugin's namespace, and drops a plugin's skills on uninstall. `AiSkillRegistry.register` takes `{ skill, plugin }`. Builtin skill ids were already `<pluginId>.<id>` and user skills are uuids, so no stored id changes and no data migration is needed.
  - Guidance: `AiGuidanceSection.title` is `Text` and `order` (default 1000) sorts sections before the id tiebreak. A dotted section id outside the contributing plugin's namespace throws.
  - System scope: `aiSystemScopeExtensionPoint.register(scope)` is now `register({ scopes: { system: { read, manage } } })`; a scope kind has one owning plugin and a second claim throws. `AiSystemScopeRegistry.ruleFor` takes `{ kind, action }`. `provideSystemDeletions` is unchanged (replaced by a catalog hook in a separate change).
  - `configRegistryValidatorExtensionPoint` validators are now verified: the validated registry id must be in the contributing plugin's namespace.
  - `principalGrantedRuleIds` is no longer exported from `@checkstack/ai-backend`.

- fe5dedc: The platform frontends stop naming the plugins that contribute to them.

  BREAKING CHANGES:

  - `@checkstack/satellite-frontend`: `KNOWN_SATELLITE_CAPABILITIES` is removed and `toCapabilityBadges` takes `{ capabilities, described }`. Labels and explainers of advertised agent capabilities now come from the handlers that serve them.
  - `@checkstack/satellite-backend`: `SatelliteCapabilityRouter` gains `listAdvertisedCapabilities()`.
  - `@checkstack/status-page-frontend`: `PublicIncidentDetailView` and `PublicMaintenanceDetailView` are no longer exported; use `PublicEventDetailHost` (`kind` + `id`).

  Additive: `SatelliteCapabilityHandler.advertises` and the `satellite.listCapabilityDescriptions` procedure; the outcome `noun` (`defineOutcome`, `TriggerOutcomeInfo.noun`) replaces the editor's `entityKind.includes("incident")` branch (the incident outcomes declare `noun: "incident"`); `PublicEventDetailSlot` lets a plugin contribute a public detail page for its own item kind. api-snapshots (automation, satellite) were regenerated (additive).

### Patch Changes

- fe5dedc: Triage issues, counts and tasks are intersected with the systems the caller can read, names come only from readable systems, and the healthy count is honest (null when a source failed or a hidden problem cannot be attributed). Sources can declare a human `title`; `getIssues` and `getMyTasks` return `sourceLabels`.
- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: A regular expression or JSONPath in a check rule, an HTTP flow step or a log stream's trace-id rule can no longer slow down the server.

  - Patterns run in a matcher whose work grows with the length of the text, so an ordinary rule such as `error.*code.*timeout` is decided at once on any response. It finds the same matches and capture groups as before, also with inline flags such as `(?i:error)`.
  - Patterns with nested repeats, such as `(a+)+`, are now accepted. Backreferences (`\1`) are still refused in new rules, and so are patterns that repeat too much, such as `(a{1000}){1000}`.
  - A pattern or JSONPath that would need too much work on a response is reported as a rule error.
  - When a log stream's trace-id pattern is too slow, the remaining lines of that flush are stored without an extracted id and the server logs a warning. Other streams are not affected.
  - For plugin authors: `compileUserPattern` and `createPatternRunner` in `@checkstack/common` run a pattern that a user typed.

- fe5dedc: Requests are held to a size limit that fits what they carry.

  - Every path accepts a request body of up to 5 MiB unless it declares another limit. Before, `/api` accepted 128 MiB and `/rest` up to the upload ceiling. A larger body gets `413 Payload Too Large`.
  - Plugin uploads, speech uploads and telemetry ingestion keep their higher limits. The LDAP sign-in form accepts 64 KiB, chat platform callbacks 256 KiB and Twilio webhooks 64 KiB.
  - The MCP server answers a request without a valid token before it reads the body, so that answer carries no request id.
  - `/rest` responses carry the same security headers as `/api` responses.

  BREAKING CHANGES:

  - A raw handler registered with `rpc.registerHttpHandler` accepts 5 MiB instead of 128 MiB. Pass `maxBodyBytes` for a route that takes more.

- fe5dedc: Deleting a private system no longer makes what was attached to it visible. An incident, a maintenance, a health check or anything else that was private only through the system becomes private itself, and the teams of the system keep the role they had on it. If that cannot be stored, the system is not deleted.

  The same now happens when an edit takes something off its last system: a health check that is unassigned, a log, metric or trace stream that is unlinked, or a status page that stops showing any system stays private and keeps its teams. Switch off **Private** in its **Access** section to make it visible.

  A plugin that deletes an object other things are attached to calls the new service procedure `auth.keepChildrenPrivate` first. A plugin whose objects inherit access from a system calls `registration.beforeLinksChange({ id, parentIds })` before an edit that can remove a link.

- fe5dedc: Always clean up after a deleted system: its checks, SLOs, dependencies, dashboards, on-call attachments and stream links are removed even when the instance stops right after the delete. Plugins subscribe with the new `onCatalogResourceDeleted`.
- fe5dedc: Live updates now say only which object changed, by id. They reach every signed-in browser, so names, results, states, event titles and measured values are no longer part of them. The dashboard's Recent activity reads names and status through the API and lists only the checks you may see. A check that runs again moves up instead of taking another line, and the line shows its current status; the response time is no longer shown.

  BREAKING CHANGES:

  - `HEALTH_CHECK_RUN_COMPLETED` no longer carries `systemName`, `configurationName`, `environmentName`, `status` and `latencyMs`. Read them with `getBulkSystemHealthStatus` or `getHistory`.
  - `ENVIRONMENT_RESOLUTION_FAILED` no longer carries `error`. The message is in the server log.
  - `SYSTEM_STATUS_CHANGED` no longer carries `previousStatus` and `newStatus`. Read the status with `getBulkSystemHealthStatus`.
  - `SATELLITE_STATUS_CHANGED` no longer carries `name`, `region` and `status`. Read them with `listSatellites`.
  - `ANOMALY_BASELINE_UPDATED` no longer carries `mean`, `stdDev` and `sampleCount`. Read them with `getAnomalyBaselines`.
  - `ANOMALY_STATE_CHANGED` no longer carries `newState`, and `AnomalyStateChangeSchema` is removed. Read the state with `getAnomalies`.
  - `LOGSTREAM_IMPORTANT_EVENT`, `METRICSTREAM_IMPORTANT_EVENT` and `TRACESTREAM_IMPORTANT_EVENT` no longer carry `title`. Read the events of the stream.
  - `SLO_STATUS_CHANGED` no longer carries `budgetRemainingPercent` and `isBreaching`. Read them with `getObjective`.
  - `AUTOMATION_RUN_COMPLETED` no longer carries `status` and no longer declares `errorMessage`, which was never sent. Read the run.

- fe5dedc: Log health checks count the whole window.

  A check whose window reaches further back than the per-minute counts are kept now reads the older part from the hourly counts. It saw only the newer part before. A log stream check with such a window can report higher counts than it did.

- fe5dedc: A sender with a wrong token no longer blocks others behind the same address.

  Logs, metrics, traces and webhook deliveries with a valid token or secret are accepted whatever else comes from their address. Only requests that fail the check count against the address, and only those get `429` once there are too many. The address follows `CHECKSTACK_TRUSTED_PROXY_HOPS`, like the sign-in limits. Many wrong tokens at once use a few database connections at most, and a token the server has accepted before is checked ahead of them. When very many unknown tokens wait, further ones get `429` and the sender tries again. A satellite that forwards for several streams sends its batch again as a whole then, and nothing of it is stored twice.

  `@checkstack/ingest-utils` exports `refuseUnauthenticated` and `TooManyLookupsError`, which `verify` throws when a token cannot be checked now.

- fe5dedc: One bad log line no longer costs other lines.

  - Text the database cannot store (such as a NUL character) is cleaned up on arrival. Should a write still fail because of one value, only the refused line is dropped and counted on the stream. The error and pattern counts of the other lines are kept.
  - Numeric levels of the pino and bunyan loggers are understood: 30 is info, 40 warn, 50 error and 60 fatal. They were stored as fatal. Any other number outside the OpenTelemetry range counts as "no severity". Levels 10 and 20 are OpenTelemetry numbers too and are still read as info and error; send level names or map them in the stream's value mapping if your logger writes debug lines.
  - A batch from a satellite is read line by line. A line that cannot be read is counted as dropped in transit, and the rest of the batch is stored.
  - A full satellite buffer no longer loses track of a quiet stream's newest line.
  - A syslog connection that sends an endless length prefix is reset instead of being buffered.
  - Lines with a very large number of attributes are capped quickly.

  `@checkstack/logstream-common` exports `readSatelliteLogLine` and `ReceivedSatelliteLogBatchSchema`.

- fe5dedc: A log search ends after 5 seconds.

  A search for a rare text in a very large stream asks you to choose a shorter time range instead of running on and slowing down other requests.

- fe5dedc: Migrate to the typed-object foundation helpers (`emitHook`, `onHook`, `eventBus`, `signalService`, `notFound`, `withScopedTransaction`, `rpcClientAs`, `withConfigMeta`, worker `enqueue`/`handler`) and the bound `coreServices.eventBus`; integration frontends no longer read `hasConnectionSchema`.
- fe5dedc: Migrate to the 1.0 backend-api surface: import zod from `"zod"` (with `zod` as a runtime dependency), call the `env` and `rpc` registration methods with typed objects, take privileged services from `hostServices`, and use the new resource-resolver, extension-point and pinned-artifact shapes. No behaviour change.
- fe5dedc: Live updates sent to all signed-in browsers now carry only ids. Pages read the changed data through the API, which checks access.

  BREAKING CHANGES:

  - The anomaly `baseline_updated` and `trend_detected` signals no longer have `fieldPath`. Read the anomaly or baseline through the API.
  - The log, metric and trace stream `activity` signals carry only `streamId`; `linesDelta`, `worstBand`, `datapointsDelta` and `spansDelta` are removed.
  - The stream `important_event` signals no longer have `type`. Read the events through the API.
  - The queue lag signal no longer has `pending` or `severity`. Call `getLagStatus`.
  - The script package audit signal no longer has `lockfileHash` or `total`. Read the audit state.

- fe5dedc: Confirm cards of hand-written assistant tools no longer show ids either. "Unknown <thing>" now only means that a record does not exist or you may not see it: records on later pages of a list are found, and a lookup that failed says that the name could not be loaded.

  Additive: `getTeamChannel` reads one team channel, `listPatterns` and `listAccountLinkRequests` accept `ids`, and `ai.names` supports `paging`, `partial` and `$ids`.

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

- fe5dedc: One copy of every shared module: `VisibilityBadge` moves to `@checkstack/ui`, the ingest response builders (`jsonResponse`, `badRequest`, ...) to `@checkstack/ingest-utils`, the stream environment check to `catalogEnvironmentExists` in `@checkstack/catalog-common`, and the late-bound hook pattern to `createLateBoundHook` in `@checkstack/backend-api`.
- fe5dedc: Triage issue kinds are contributed by the owning plugins. Each source declares its kind with `defineTriageIssueKind` (label, verdict reason, primary action, and the kinds it `demotes` or `absorbs`), and triage applies maintenance demotion and incident folding from those relations. Served issues carry `kindLabel`, `kindReason` and `primaryActionLabel`.

  BREAKING CHANGES:

  - `TriageIssueKindSchema` is an open snake_case id instead of a closed enum. Existing kind values are unchanged.
  - `TriageIssueSource.kind` (and `createLinkedStreamTriageSource`'s `kind`) is a `TriageIssueKindDefinition` from `defineTriageIssueKind`, not a string.
  - `applyMaintenance` and `foldIntoIncidents` are replaced by `applyDemotions` and `applyFolding`, which take the declared kinds.
  - `TriageIssue` requires `kindLabel` and `kindReason`. `verdictReason` reads `kindReason`.

- fe5dedc: Dead-code cleanup with no public API change: drop package dependencies the package never imports (for example unused `zod`, `hono`, `@orpc/*`, `@checkstack/queue-api` and cross-plugin backend entries), remove internal helpers and type aliases with no caller, and wire previously duplicated literals to their named constants.
- fe5dedc: Register resources with `env.registerResource`: the access rules, the resource resolver and the inheritance edge are declared together, and the read rule id of a resolver is derived instead of repeated. No behaviour change; persisted rule ids, resource types and grants are identical. Catalog group and environment resolvers now also carry a read rule id.
- fe5dedc: Import the catalog, health check and dashboards contracts (`systemHubExtensionPoint`, `healthCheckHooks`, `dashboardBlockExtensionPoint`, the snapshot reader types, the entity kind ids) from the `*-backend-api` contract packages and drop the dependency on the catalog, health check and dashboards backends. Domain backends are now leaves, enforced by `bun run check:dependency-direction` and the `checkstack/no-cross-domain-backend-imports` ESLint rule.
- fe5dedc: Every link from the app to the docs is built by one helper, and a guard checks that its page and heading exist. The links behave the same for operators: the docs are served by every instance at `/checkstack/`, on the operator's own domain, and the "Which image do I need?" and "Learn more" links of the satellite dialog, the custom-domain link of the status page builder and the field-help "Learn more" links now open that same-origin copy (the docs of the running version) instead of the public site. Nothing needs to be done when upgrading.

  Plugin authors: `docsPath({ slug, anchor? })` takes an object and a slug from `APP_DOC_SLUGS` (it took the slug as a plain argument); `docsUrl({ slug, anchor? })` is the absolute address on the public docs site, for text read outside the app (also available as `@checkstack/common/docs-links`). A field help `docsPath` (`x-help`) now holds the value of `docsPath(...)` (a same-origin `/checkstack/...` path) instead of a path below the docs root, and the field-help link no longer opens the public site. `bun run check:docs-links` fails when a docs link is written by hand or points at a page or heading that does not exist.

- fe5dedc: Searches match `_` and `%` literally. Name searches in the command palette,
  pickers and lists treated them as wildcards (a search for `a_b` also found
  `aXb`). `@checkstack/backend-api` now exports `escapeLikePattern`,
  `containsPattern` and `prefixPattern`, and every LIKE search uses them.
- fe5dedc: Systems and checks are up, degraded or down in every text. Triggers, conditions, activities, SLO texts, templates and the descriptions of check types no longer say "healthy" or "unhealthy". Stored values and ids are unchanged.

  The menu, the tabs and the links all say "Logs, metrics and traces".

- fe5dedc: Make the triage source testable through injected readers and add tests.
- fe5dedc: Stream settings and telemetry sources render from their schemas.

  - Each stream kind declares its settings and create forms once in its `*-common` (`logStreamSettingsForm`, `metricStreamSettingsForm`, `traceStreamSettingsForm` and the matching create forms). The config schemas carry field hints: retention as durations in the stored unit, sample rates as percentages (`telemetry.sample-rate` field kind), caps with units, labelled enums, sections and advanced fields. The three hand-built settings forms and create dialogs are replaced by the shared `StreamSettingsSchemaForm` and `CreateStreamForm` from `@checkstack/telemetry-frontend`, with inline errors and a caller-scoped environment picker. The stored config shape is unchanged.
  - The trace sampling policy is the `tracestream.sampling-policy` field kind with its own renderer (rule toggles, the slow-trace threshold as a duration, a plain-language summary).
  - The log-to-metric and log-to-trace derive configs carry field hints, including a caller-scoped `field.resource` picker of the input log stream, so the generic source dialog renders them. The source dialogs show every problem at its field, and the poll interval is a duration input.
  - Health-check collector windows (`windowSeconds`), the k8s events `lookbackSeconds` and the Prometheus scrape `timeoutMs` are durations in their stored unit; the metric-window ratio operands have labels.
  - Trace search min/max duration filters, the logs and traces query editor limits and the pattern alert threshold and window use the shared duration and number inputs.

  BREAKING CHANGES:

  - `SourceConfigSlot` is removed from `@checkstack/telemetry-common`. Put field hints on the source type's config schema; for a field that needs its own control, define a field kind and contribute a renderer through `FieldRendererSlot`.

- fe5dedc: The single-procedure AI write tools of catalog, incident, maintenance, healthcheck and automation (create/update/delete system, group, environment, incident, maintenance, health check, automation and so on) are now generated from each procedure's `ai` declaration instead of hand-written. Tool names and effects are unchanged (guarded by `scripts/fixtures/ai-tool-names.json`); the generated tools return the procedure's own output and take their access rules from the contract. Hand-written tools remain for the cross-procedure workflows (`healthcheck.propose`, `automation.propose`, `dashboards.propose`, ...). The workflow tools' names come from new typed `AiToolRef`s exported from `*-common` (`healthcheckAiTools`, `automationAiTools`, `dashboardsAiTools`, `logstreamAiTools`, `aiMemoryTools`). The scaffolded contract no longer sets `operationType`.
- fe5dedc: Flush the buffered log lines on a graceful backend shutdown with its own time budget (shutdown hook), not only when the plugin is removed. Only this pod's buffer is written.
- fe5dedc: Plain-language copy and type names across health checks.

  - Health check types use sentence-case names without "health check": "HTTP or HTTPS", "Script", "TLS certificate", "TCP port", "Game server (RCON)", "DNS", "SSH" and so on, with plain descriptions. The list's "Strategy" column and "All strategies" filter are now "Type" and "All types". The review summary reads "runs a script check every minute" (not "a Script check every 1 minute"); `everyInterval` is exported from `@checkstack/healthcheck-common`.
  - Config fields carry plain titles and descriptions (also served to AI agents as JSON Schema): "Blocked IP ranges", "Proxy URL", "Send a trace header", "Working directory", "Environment variables", "Secret environment variables", "Server name (SNI)", "Reject untrusted certificates" and more. Timeouts are titled by scope: the inherited strategy timeout is "Check timeout", item timeouts "Request timeout", "Script timeout", "Ping timeout", "Greeting timeout". No "collector", "assertable" or "whitelist" in UI copy.
  - Code fields: "Start from a template..." always shows its placeholder, is offered on a script you wrote too, and replacing that script shows an inline Undo (`applyStarterChoice`). The trigger text truncates. A script field's long how-to description folds under a collapsed "How scripts work", rendered as markdown.
  - `ResourcePicker` renders its list in a portal anchored to the search field, so a dialog's scroll area no longer clips it (the quick start's system picker).
  - The result tree leads a labelled field with its label ("Status code (statusCode)").
  - Anomaly per-metric settings name each metric by its label and check item ("Status code (HTTP request)") with the stored path secondary, and the copy no longer says "template" or "assignment".
  - The owning-team picker's no-team choice is "No team (access by role)" and says who can see and edit such an item, instead of "created as a global resource".
  - Settings > Health checks shows the built-in status thresholds (2/5) and run history retention (7/30/365) read-only with where a check sets its own (`builtInHealthCheckDefaults`, `describeRetention`), and says "every check uses these unless it sets its own".
  - Quick start: "Create check" is the one primary entry; Quick start is the quieter shorter path. "Create and start" is always shown, disabled with a hint until a system is picked (`createAndStartBlocker`). The empty state offers the quick start and the full editor.

- fe5dedc: Add "Alert when this pattern appears" to the Signals Logs tab (the Top patterns table and the "Linked to the selected pattern" panel) and to each row of a stream's Patterns tab. The dialog prefills the pattern, stream and a threshold and window suggested from the pattern's severity, validates the draft with `healthcheck.validateConfiguration` (the same validation `healthcheck.propose` uses), shows a summary for you to confirm, then creates the health check (logstream strategy plus pattern-occurrence collector) with `healthcheck.createAndAssign` and links to it. The panel also lists the alerts that already watch the selected pattern. The action is gated on the health-check create capability and on managing the target system. `PATTERN_OCCURRENCE_COLLECTOR_ID` now lives in `@checkstack/logstream-common` (still re-exported by the backend). `PatternsTab` takes a new required `streamName` prop.
- fe5dedc: Shutting down no longer logs the ingest workers as crashed or respawns them: a worker that exits while the pool is stopping is ending as asked.
- fe5dedc: Messages, lists, exports, automation templates and assistant answers no longer show a record's id when its name cannot be read; they say "Unknown system" (user, team, stream and so on) instead.
- fe5dedc: Messages no longer show a record's id. Errors, dry-run summaries and confirm cards say the record's name where it is at hand, and else say it without the id ("This system no longer exists."). The id stays in the error's `data` or `cause` and in log lines.

  - `notFound({ what, id })` now reads "This <what> no longer exists." and carries `data: { id }`.
  - A dependency that would close a circle reports the systems as `data.systemIds` (`DependencyCycleErrorDataSchema`) instead of inside the message.
  - A maintenance window that an automation creates without a title is named after its system.
  - New: `noLongerExistsText({ thing })` in `@checkstack/common`.

- fe5dedc: Notifications say whether they report that something is over (`stage`), so a channel that leaves recoveries out can tell. Nothing else about these messages changed.
- fe5dedc: A health-check run recorded before the run-explanation feature now reads by its real log pattern, not "Pattern occurrence #1".

  A pattern-occurrence or pattern-metric result that predates the `pattern` evidence field is named from the check's CURRENT config: `CollectorStrategy.describeInstance` falls back to a config-resolved text (`instanceText`), and the platform resolves it in ONE batched lookup per collector (`CollectorStrategy.resolveInstanceText`) for the whole run page, so an old run is never an N+1. A configured instance that was since removed keeps its numbered name.

- fe5dedc: Migrated to `defineHook`, branded artifact and entity ids, entity-driven triggers, and `meta.gitops`. gitops-backend provides the lock service the RPC pipeline enforces. No persisted id, trigger, tool name or migration changed.
- fe5dedc: Migrated to the unified `ConfigService` object signature, the `secret()` marker and the `{ id, label, config }` registry definition shape. Stored configs, secrets and registry ids are unchanged.
- fe5dedc: Migrate to the one-phase init, scoped extension-point handles and `implementContract`. Registered ids are unchanged.
- fe5dedc: Register on the unified registry shape (`label`, `config: Versioned`, one `register` verb) and fix config schemas that the registration-time bounds audit caught (missing descriptions and bounds). Registered ids and stored configs are unchanged.
- fe5dedc: Migrate scheduled jobs, queue workers, user cleanup, cross-plugin clients, not-found errors and signal scope to the new plugin helpers. Persisted queue, group, job and signal ids are unchanged.
- fe5dedc: An update changes only the fields it receives.

  Changing one setting of a log, metric or trace stream, an SLO, an anomaly rule, a health-check assignment, a status page theme, the script sandbox policy and several other settings through the API, the assistant or a form could reset fields the caller had not sent to their defaults. Every update now leaves an omitted field as it is, at every depth. Stored data is unchanged.

  For plugin authors: `partialUpdate(schema)`, `mergePartialUpdate({ schema, current, update })` and `wholeValue(schema)` in `@checkstack/common` build and apply an update input.

  BREAKING CHANGES:

  - `defineSettings` has no `update` mode any more: the update procedure always merges the fields it receives. Remove `update: "merge"` or `update: "replace"`.

- fe5dedc: Migrate every call site to the one-object queue and cache signatures (`queue.enqueue({ data, options })`, `consume({ consumer, options })`, `scheduleRecurring({ data, options })`, `cancelRecurring({ jobId })`, `cache.get({ key })` / `set({ key, value, ttlMs })`, `CachedScope.wrap({ key, loader })`, `invalidate({ key })`, `invalidatePrefix({ prefix })`, `onError({ op, error })`) and the matching test fakes. No behaviour change.
- fe5dedc: Nobody is told about the past after a downtime or an upgrade.

  Work that was due while no instance ran, or that an earlier release left in Redis, used to run whenever it was found. Now messages, on-call pages and automations about something more than an hour old are left out (a phone call after 15 minutes, "recovered" and held digests after a day). Cleanups and syncs always run. A problem that is still there is reported as soon as a check confirms it. Automation runs whose next step is that late end as failed and say why. The queue page shows what was left out in the last week.

  BREAKING CHANGES:

  - `staleAfterSeconds` is required on `registerWorker`, on `onHook` and `eventBus.subscribe` with `mode: "work-queue"`, and on `onEntityChanged` with work-queue delivery. Use `OUTWARD_STALE_AFTER_SECONDS` for work that tells somebody or starts something, `"never"` for cleanups.
  - A queue backend sets `dueAt` on `QueueJob` and `PendingJob`. Keep it across retries and moves.
  - Implementations of `QueueManager` add `recordSkippedJob` and `listSkippedJobs`.

- fe5dedc: Harden regular expressions against polynomial ReDoS (CodeQL js/polynomial-redos). Every regex that could backtrack super-linearly on long user or external input (chat titles, template spans, filter expressions, markdown links and tags, email checks, GitHub `Link` headers, YAML comment lines, syslog and log-number parsing, update messages, stack frames, RCON status lines, Telegram markdown, base64 padding and slugs) is rewritten as an equivalent linear regex or a small scanner. Results are unchanged for the input each call site receives; each rewrite is pinned against the original regex by differential tests and guarded by a timing test on a long adversarial input.

  `@checkstack/common` adds `trimChars`, `trimCharsStart`, `trimCharsEnd` (linear trimming of a character set) and `replaceMarkdownLinks` (a linear `[label](target)` replacer). `@checkstack/usage-reporting-common` adds linear stack-frame helpers (`lineColumnTailStart`, `lastLineTerminatorBefore`, `isRegexWhitespace`, `isLineTerminator`).

- fe5dedc: The `core.resource.deleted` listener of each consumer is extracted into a testable `createResourceDeletedListener` (behaviour unchanged) and covered by unit tests for exact removal, type filtering and idempotent redelivery.
- fe5dedc: Satellites and the core can be updated in any order. A satellite on 0.x names its log, metric, trace and scrape channels differently, and an updated core dropped what it sent. The core now understands an old satellite and answers in its terms, and an updated satellite does the same with an old core.

  A capability handler declares the old name with `preVersioningKind`. A capability that is new in 1.0 needs none.

- fe5dedc: Limit two lists to what the caller can read.

  - `anomaly.listAnomalyRules` lists per-system exceptions and open anomaly counts only for systems the caller can read; a check listed only because of an unreadable system is omitted.
  - `listStreamsForPicker` (log, metric and trace streams) lists only the streams the caller can read; team-private streams no longer appear for a global reader without a team role, and a creator-only caller gets an empty list.

  `@checkstack/backend-api` adds `resolveCallerReadScope({ context, rule })`, the `listFilter` read scope for handlers gated another way (e.g. `{ by: "type" }`).

- fe5dedc: Charts, overviews and health checks no longer show a gap where older data was
  rolled up into hourly buckets. A window that reaches past the minute retention
  is answered in hours. A log pattern created by hand counts as new only once a
  line matched it. `backend-api` adds `withReadSnapshot`.
- fe5dedc: Data that arrives while older buckets are rolled up into hourly ones is no longer
  lost.
- fe5dedc: Credentials are redacted from the sample line of a log pattern and of a "new
  pattern" event before they are stored. Samples stored earlier are redacted
  automatically after the upgrade. Masking a very long line now takes linear time.
- fe5dedc: Data that arrives while a flush is running is no longer lost on shutdown, and a
  source that is enabled again accepts data at once. `createFlushLoop` now takes
  `hasPending` and offers `drain()`.
- fe5dedc: Deleting a log stream removes everything it owns, also the pattern variable
  numbers and data that another pod was still writing. Data left behind by earlier
  deletions is removed automatically. `backend-api` adds `lockParentRow`,
  `writeWhileParentExists` and `findOrphanedParentIds`.
- fe5dedc: The story of a problem carries typed values. A time follows the clock of the reader, and a problem says "getting worse" only when a value says so. The steps of the timeline read as sentences ("Again, 3 times so far", "From warning to critical", "Ada is handling it"). `listProblems` takes `search`, which looks at the title and at the name of the system. A run explanation says which way a measured value breaks its rule (`measured`).

  Problems that are already stored stay readable: a value that was saved as text shows as it is.

  BREAKING CHANGES:

  - A reporter sends a fact as `StoryFactInput`, whose `value` is a `MeasuredValue` or text. A stored `StoryFact` keeps the text in `value` and has the typed value in the new, optional `measured`; `storyFactValue` returns the better one. The values in `StoryDiff` are a `MeasuredValue` or text: show them with `formatMeasuredValue` from `@checkstack/ui`.
  - `StoryDiff.trend` is absent when nothing measured tells whether a problem got worse or better. It was "same" before. Set `worseWhen` on a fact to give it a trend.
  - The `note` of the problem events has new texts. Automations that compare `trigger.payload.note` with an old text need the new one, or better `trigger.payload.severity` and `trigger.payload.flapCount`.
  - The state `flapping` is called "On and off" on screen. The value in the API is the same.

- fe5dedc: New procedure and assistant tool `metricstream.countMetricsAcrossStreams`: how many metrics reported in a time range, by name. `countSeriesAcrossStreams` stays and counts series.

  Events and problems about logs, metrics and traces are described in plain words: "recorded 320 failed steps in one minute, far more than its usual 12 a minute".

  The lines, values and steps per minute of a stream are now what arrived in about the last minute. Before, one delivery was multiplied by the number of flushes in a minute, so 60 lines received at once showed as 7,200 per minute. Three automatic migrations let the stored rate hold fractions.

  "Turn logs into a metric" (before: "Logs to metric") explains its fields in plain words, and the error shown for a source that does not work no longer starts with "Error:".

- fe5dedc: Drop `@checkstack/*` dependencies the package never imports (evidence renderers now use `FactList` from `@checkstack/ui` instead of `@checkstack/problems-frontend`). A repo-wide guard keeps unused workspace dependencies from coming back.
- fe5dedc: Times, durations, file sizes and names read the same on every page: "5 min ago", "1 min 30 s", "12.4 MB", the 12 or 24 hour clock of the viewer. Every background job of the platform has a readable name in the job table, and every kind of thing has a proper plural.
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

- fe5dedc: Auth 1.0 contract freeze: a sign-in method is a registry definition, and a new OAuth or OIDC provider needs no core edit.

  - New `@checkstack/auth-backend-api` holds everything a strategy plugin imports: `AuthStrategy`, `authStrategyExtensionPoint`, `linkCodeChannelExtensionPoint` and its provider types, `runStrategyTest`, `oauthCallbackUrl`, and the helpers `linkPendingResponse`, `redirectToAuthError`, `resolveClientIp`, `trustedProxyHopsFromEnv`. Strategy plugins and notification-backend and triage-backend depend on it instead of `@checkstack/auth-backend`.
  - `AuthStrategy` extends `RegistryDefinition`: `label`, `description`, `icon`, `order`, `category`, `docsUrl`, `keywords`, `deprecated` and a versioned `config`. Behaviour is declared, never decided by id: `kind` (`local-credential`, `oauth`, `external`), `defaultEnabled`, `requiresManualRegistration`, `supportsLinkIntent`. The platform has no `=== "credential"` branch left; `scripts/auth-strategy-contract.test.ts` guards it.
  - Generic OAuth/OIDC: `oauth: { protocol: "generic", describe({ config }) }` describes any provider and the platform wires better-auth's generic OAuth plugin for it (sign-in, callback and Connect included).
  - The client flow and its form fields are declared once in `@checkstack/auth-common` (`AuthClientFlow`, `AuthFormField`, labels are `Text`), served unchanged, and open: a field `type` is a string, a `custom` flow is rendered by a `SignInMethodSlot` filler of the strategy's frontend plugin, and the login page shows a flow it does not know as unavailable.
  - `setup({ baseUrl })` replaces `setupUrls` (async, returns `{ urls, instructions? }`); new `onConfigChanged` and `dispose`; the strategy registry is an owned registry (a duplicate id throws naming both plugins, an uninstalled plugin's strategy leaves and is disposed). A new strategy id must be qualified `<pluginId>.<id>`; the persisted built-in ids `credential`, `github`, `ldap` and `saml` are unchanged and reserved for their own plugins, so stored configs, accounts and identity-provider callback URLs keep working. Stored configs are read through the strategy's `Versioned` config (the AI dry run now serves `configOf`).
  - `upsertExternalUser` refuses a `providerId` the calling plugin did not register as an external strategy; `getOwnStrategyConfig` resolves the caller's strategy from the registry (new optional `strategyId`) instead of guessing it from the plugin id.
  - Link-code delivery: providers have an `id`, channels declare `requiresVerifiedEmail` (the platform no longer special-cases `kind: "email"`), `kind` is an open string, failures are `{ ok: false, code, message? }`, message text is `Text`.
  - `ResourceResolver.search` returns `{ items, total? }` (every resolver updated) and `auth.searchResources` serves `subtitle`, `icon`, `url`, `archived` and `total`; `ResourceResolver.readAccessRuleId` is `readAccess` (the `AccessRule`).
  - Better-auth's password account provider id is the constant `PASSWORD_ACCOUNT_PROVIDER_ID` with `isPasswordAccountProvider` in `@checkstack/auth-common`; the platform no longer compares account provider ids to a literal.
  - Settings search keywords for the sign-in pages are derived from the registered strategies; the static page definitions name no vendor.
  - `AuthenticationStrategy` is `RequestAuthenticator` and `hostServices.authenticationStrategy` is the typed `hostServices.requestAuthenticator`.

  BREAKING CHANGES:

  - `@checkstack/auth-backend` no longer exports `authStrategyExtensionPoint`, `AuthStrategyExtensionPoint`, `linkCodeChannelExtensionPoint`, the link-code types, `linkPendingResponse`, `redirectToAuthError`, `buildAuthErrorUrl`, `encodeAuthError`, `resolveClientIp`, `trustedProxyHopsFromEnv`, `parseTrustedProxyHops`, `TRUSTED_PROXY_HOPS_ENV` or `authHooks`. Import them from `@checkstack/auth-backend-api` (`authAuditHooks.personalAccessTokenChanged` moved to `@checkstack/auth-common`; `auth.config.reload-requested` is internal). `redirectToAuthError`, `buildAuthErrorUrl` and `encodeAuthError` take one object argument.
  - `AuthStrategy`, `AuthStrategySetupUrl`, `AuthStrategyRegistry`, `AuthStrategyMigrationChain` and `AuthClientFlow` left `@checkstack/backend-api`. `displayName` is `label`; `configVersion`, `configSchema` and `migrations` are `config: Versioned`; `requiresManualRegistration` is optional (default by `kind`); `kind` is required; the `credential` client flow is removed (a password method is `kind: "local-credential"`); `setupUrls` is `setup`; `adminInstructions` and labels are `Text`.
  - `auth.getStrategies` and `auth.getEnabledStrategies` serve the shared registry fields: `displayName` is `label`, and every entry has `kind`. The client flow `oauth` carries no `credential` variant; form fields gained `description`, `autocomplete`, `required` and an open `type`. `auth.getOwnStrategyConfig` takes an optional input. `LinkCodeChannel.kind` is an open string.
  - `LinkCodeChannelProvider` requires an `id`; `LinkCodeDeliveryResult` failures are `{ ok: false, code, message? }`; a channel that must be backed by the verified email declares `requiresVerifiedEmail`.
  - A third-party strategy id must be `<pluginId>.<id>`; `upsertExternalUser` fails with `FORBIDDEN` for a provider the caller did not register. With no `local-credential` strategy installed, password sign-in is off (it used to default to on).
  - `ResourceResolver.search` resolves `{ items, total? }` instead of an array; `ResourceResolver.readAccessRuleId` is `readAccess: AccessRule`. `AuthenticationStrategy` and `hostServices.authenticationStrategy` are renamed `RequestAuthenticator` and `hostServices.requestAuthenticator`.
  - `auth.searchResources` and `auth.searchShareableResources` output items carry optional `subtitle`, `icon`, `url`, `archived` and the response an optional `total` (additive on the wire; accepted with `--accept-breaking` for the renamed strategy DTO fields).

  Stored data is unchanged: strategy ids, config rows, `account.providerId` and identity-provider callback URLs are the same, so no migration is needed.

- fe5dedc: Freeze the notification channel contract for 1.0. The contract moves into the new `@checkstack/notification-backend-api` package: a channel (or any plugin contributing to notifications) depends on it instead of on the whole `@checkstack/notification-backend` plugin, which now exports only its plugin.

  BREAKING CHANGES:

  - `@checkstack/notification-backend` no longer exports anything but its default plugin. `notificationStrategyExtensionPoint`, `notificationAudienceExtensionPoint`, `notificationFollowExtensionPoint`, `notificationResourceAccessExtensionPoint`, `directAcknowledgeServiceRef`, `notificationHooks`, the rich-message helpers (`toRichNotification`, `truncateText`, ...), `postJson`, the webhook egress guards and the markdown converters now come from `@checkstack/notification-backend-api`. The notification types, `defineNotificationStrategy` and the acknowledge and resource-access extension points are removed from `@checkstack/backend-api`.
  - `NotificationStrategy.contactResolution` is open: the closed variant `auth-provider` (which silently behaved like `auth-email`) is removed, and `{ type: "custom", resolve({ user, preference }) }` lets a channel supply the resolution itself. The requirement is part of the type: `oauth-link` requires `oauth`, `identity` requires `personal`.
  - A strategy declares `messageFormat` (required): the open `NotificationMessageFormat` contract (`markdownMessageFormat`, `plainTextMessageFormat`, `htmlMessageFormat`, or its own). `renderSubjectsAsMarkdown({ linkStyle })` and `SubjectLinkStyle` are replaced by `renderSubjectsAsMarkup({ syntax })` in `@checkstack/notification-common`; `markdownToSlackMrkdwn`, `escapeSlackText`, `escapeDiscordText` and `DISCORD_NO_MENTIONS` move into the Slack and Discord plugins. `markdownToHtml`, `markdownToPlainText` and `sanitizeEmailHtml` take an object argument.
  - Capabilities are declared, not inferred from which optional members exist: `capabilities: { digest, interactions, connectionTest, team, personal, oauth, threads, images, urgentPage, requiresPublicBaseUrl, maxBodyLength }`. `defineNotificationStrategy` rejects a flag with no member and a member with no flag. `ErasedNotificationStrategy.definition` is removed.
  - `StrategyOAuthConfig` takes typed objects and may be async: `client({ config })`, `endpoints({ config })`, `parseTokenResponse({ response })` (returns `{ externalId, displayName?, accessToken?, refreshToken?, expiresInSeconds? }`) replace `clientId`, `clientSecret`, `authorizationUrl`, `tokenUrl` and the four `extract*` functions. The unused `encodeState`, `decodeState`, `buildAuthUrl` and `refreshToken` options are removed, as is `createOAuthHandler` and its config types from `@checkstack/backend-api` (the signed-state helpers stay).
  - `NotificationStrategyRegistry.register(strategy, pluginMetadata)` is replaced by `forPlugin({ plugin }).register({ strategy })`; `getStrategy`, `getStrategiesForUser` take an object. A strategy may declare `access: { description, unrestricted }` for its synthesized access rule.
  - `adminInstructions`, `userInstructions`, a team destination's `instructions` and `label`, and `NotificationAcknowledgeAction.label` and its result `message` are `Text` (instructions may be a function of the public base URL).
  - `NotificationAcknowledgeAction.paramsSchema` becomes `params: Versioned<TParams>`: the params are stored with the button for up to a week, so they carry a schema version (new column `notification_interaction_actions.params_version`, default 1; existing handles keep working).
  - `NotificationAudienceSink` gains a required `id` (qualified with the plugin id; claims and logs are keyed by it) and `deliver({ event, signal })` returns an optional `{ delivered }`. Audience dispatch claims move from the sink's resource type to its qualified id (a data migration carries the status-page sink's pending claims over). `AudienceSinkDeliveryError.failedResourceTypes` is now `failedSinkIds`.
  - A resource-access resolver declares `principalKinds` (default `user` and `team`); the platform never hands it a principal of an undeclared kind and treats it as able to read nothing, so a new principal kind cannot break an older resolver.
  - The wire contract drops `auth-provider` from `contactResolution.type` and gains `custom`.

  Added:

  - `testConnection({ config, logger, signal })` (a no-send check returning `ConnectionTestOutcome`, run first by the setup page's test button), `onConfigChanged({ config, logger })` (called on every pod after a save, through the broadcast hook `notification.strategy.config-changed`) and `dispose()` (called when the plugin is uninstalled).
  - `NotificationDeliveryResult.failure`: `"retryable"`, `"permanent"` or `"recipient-gone"`. `NotificationDigestReason` and `NotificationThreadEvent` are open (a channel must not switch on them without a `default`).
  - Every built-in channel declares its `messageFormat` and capabilities; `scripts/notification-channel-contract.test.ts` checks each one.

- fe5dedc: Extensibility 1.0, dashboards / command / usage-reporting / tips contracts.

  BREAKING CHANGES:

  - Contracts moved out of the implementation packages. `searchProviderExtensionPoint`, `CommandDefinition`, `createFilterAccessibleIds` and `FilterAccessibleIds` now come from `@checkstack/command-backend-api`; `usageMetricsExtensionPoint` and its definition types from `@checkstack/usage-reporting-backend-api`; `tourChapterExtensionPoint` from `@checkstack/tips-backend-api`. The old exports of `@checkstack/command-backend`, `@checkstack/usage-reporting-backend` and `@checkstack/tips-backend` are removed (no re-exports); depend on the `-api` package.
  - Command palette: `register({ provider })` is now `register({ providers: [...] })` (a plugin may contribute several; a duplicate id throws naming both plugins). A provider's `search(query, context)` is now `search({ query, context })` with `context = { principal, locale, limit, signal, userAccessRules, filterAccessibleIds }`; results gain `score`. `BackendSearchProvider` is now `SearchProviderDefinition`. Titles, subtitles, categories and the provider `name` are `Text`; `COMMAND_CATEGORY` is a `Text` message ref exported from `@checkstack/command-common`. Result `requiredAccessRules` are `AccessRule` objects and are served unchanged (no plugin prefix is added), so a plugin may require another plugin's rule. A dotted result id must start with the contributing plugin id (or a declared `aliasNamespaces` entry). The provider registry is instance-owned instead of module-global.
  - Usage reporting: every metric declares `label` and `description` (`Text`), optional `unit` and `level` (`size` defaults to `basic`; gauges and counters are `usage`), and gauges/counters accept a `labels` allow-list (list or pattern). `size` uses `name` instead of `key`. `collect` takes `{ signal }`. `getStatus` returns `contributedMetrics`, shown under the report preview.
  - Tips: `TourContribution` is branded and can only be built with `defineTourContribution`. `defineTourChapter` accepts `after` / `before` anchors; ordering is done by `orderChapters` on the backend and in the browser.
  - Dashboards: `dashboardBlockExtensionPoint.register` takes an explicit `kind: "dataSource" | "widget"` (no property sniffing) and an optional `aliasNamespaces`. `defineDashboardWidgetSpec` qualifies widget ids; ids are verified against the registering plugin. Stored panel queries and visualization options are versioned: `queryVersion` / `queryMigrations` on `defineDashboardDataSourceSpec`, `optionsVersion` / `optionsMigrations` on visualization specs; the version lives in a reserved `$v` key and an unstamped stored document is version 1 (no data migration needed, existing dashboards keep working). The starter templates no longer name `healthcheck.*` / `slo.*` data sources: plugins contribute template panels through `DashboardTemplatePanelsSlot`; the AI building-blocks example panel is built from the first registered time-series data source.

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

- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
- Updated dependencies [bbd7a96]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/backend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/triage-common@1.0.0
  - @checkstack/catalog-common@3.0.0
  - @checkstack/auth-common@1.0.0
  - @checkstack/healthcheck-common@2.0.0
  - @checkstack/logstream-common@1.0.0
  - @checkstack/notification-common@2.0.0
  - @checkstack/telemetry-common@1.0.0
  - @checkstack/ai-backend-api@1.0.0
  - @checkstack/signal-common@1.0.0
  - @checkstack/notification-backend-api@1.0.0
  - @checkstack/problems-common@1.0.0
  - @checkstack/dashboards-backend-api@1.0.0
  - @checkstack/auth-backend-api@1.0.0
  - @checkstack/catalog-backend-api@1.0.0
  - @checkstack/command-backend-api@1.0.0
  - @checkstack/healthcheck-backend-api@1.0.0
  - @checkstack/problems-backend-api@1.0.0
  - @checkstack/satellite-backend-api@1.0.0
  - @checkstack/telemetry-backend-api@1.0.0
  - @checkstack/tips-backend-api@1.0.0
  - @checkstack/triage-backend-api@1.0.0
  - @checkstack/cache-utils@1.0.0
  - @checkstack/cache-api@1.0.0
  - @checkstack/queue-api@1.0.0
  - @checkstack/ingest-utils@1.0.0

## 0.7.0

### Minor Changes

- 8b8bc53: Make it easy to build a `pattern-occurrence` health check for a log message that has never occurred yet (for example a circuit-breaker or out-of-memory line).

  A custom pattern created with **New pattern** on the Patterns tab (or `logstream.createPattern`) already exists before any line matches it; this release makes that path discoverable:

  - The `pattern-occurrence` collector's `patternId` field explains how to define a pattern up front and which assertion to use (`occurrenceCount` equals `0` turns the check unhealthy when the message appears).
  - The editor's pattern picker labels custom patterns, and marks one that has never matched as "(custom, not seen yet)".
  - The `logstream.createPattern`, `logstream.testPattern` and `logstream.maskLine` AI tool descriptions say they work for a message that has not happened yet.
  - A new `log-pattern-alerts` AI guidance section walks the assistant and MCP clients through `maskLine` -> `testPattern` -> `createPattern` -> `healthcheck.propose`.

### Patch Changes

- Updated dependencies [8b8bc53]
- Updated dependencies [8b8bc53]
- Updated dependencies [8b8bc53]
- Updated dependencies [8b8bc53]
- Updated dependencies [8b8bc53]
- Updated dependencies [664bcd2]
- Updated dependencies [664bcd2]
- Updated dependencies [8b8bc53]
  - @checkstack/ai-backend@0.13.0
  - @checkstack/logstream-common@0.6.1
  - @checkstack/auth-common@0.21.0
  - @checkstack/backend-api@0.38.0
  - @checkstack/dashboards-backend@0.1.2
  - @checkstack/satellite-backend@0.10.11
  - @checkstack/catalog-common@2.10.2
  - @checkstack/telemetry-backend@0.2.11
  - @checkstack/healthcheck-common@1.22.1

## 0.6.1

### Patch Changes

- Updated dependencies [d82df87]
  - @checkstack/ai-backend@0.12.2
  - @checkstack/dashboards-backend@0.1.1
  - @checkstack/satellite-backend@0.10.10
  - @checkstack/telemetry-backend@0.2.10

## 0.6.0

### Minor Changes

- 4df3788: AI agents (the chat assistant and MCP clients) can now build and edit dashboards. `dashboards.getBuildingBlocks` describes the grid, every visualization with its options schema, every registered data source with its query schema, an example query and the tools that find its ids, and the widgets. `dashboards.propose` validates a whole draft (panel types, options, queries, widget ids, grid bounds and overlaps), shows a layout picture and a per-panel diff for review, and creates or updates the dashboard through the contract on approval. A "Building dashboards" guidance section teaches the discover, draft, propose flow and layout conventions.

  Each dashboard data source's query schema now lives in its plugin's `*-common` package as a `DashboardDataSourceSpec` (`defineDashboardDataSourceSpec`), shared by the frontend and registered by the backend through the new `dashboardBuildingBlocksExtensionPoint`. Built-in visualization option schemas moved to `@checkstack/dashboards-common`.

  BREAKING CHANGES: `defineDashboardDataSource` now takes `{ spec, icon, defaultQuery, describeQuery, useQueryData, editor | loadEditor }`; move `pluginMetadata`, `id`, `label`, `description`, `produces` and `querySchema` into a spec in your `*-common` package. `createDashboard` and `updateDashboard` are no longer projected as AI tools; agents use `dashboards.propose`.

- 422a2c4: Improve log pattern mining (Drain) on real-world data.

  - **Stable pattern ids through refinement (bug fix).** A pattern's id is now fixed when its cluster is born and kept when the template generalizes. Previously the id was re-derived from the refined template, so e.g. `tRPC BAD_REQUEST partyRouter.getHistory` (count 1) and `tRPC BAD_REQUEST <*>` (count 1) existed side by side after two lines: the old row was orphaned with its counts, and mutes, hides, severity overrides and health checks pinned to it stopped matching. Hydration also folds such legacy orphan rows into their generalization so they stop winning exact matches.
  - **Multi-line bodies mine their first line.** New per-stream setting `patternMiningScope` (`firstLine` | `fullBody`, default `firstLine`, under Settings > Pattern mining). Stack traces and `console.error(obj)` dumps no longer fan out into one pattern per stack depth; the full body is still stored and sampled. A body whose first line is only an opening bracket (pretty-printed JSON) is mined in full. `maskLine` and `testPattern` previews honour the setting.
  - **Identifier-like quoted strings stay literal** (`'partyRouter.getHistory'`, `"user.created"`), so they can discriminate patterns. Quoted values with whitespace or a digit after a separator are still masked.
  - **Generated ids are masked** (Prisma cuid/cuid2, nanoid-style keys), including behind a prefix: `party:cmx8strqu01nlnm01462pr2ph` becomes `party:<*>`.

  Existing streams switch to `firstLine` mining and the new masking rules on upgrade: lines whose masked form changes (multi-line bodies, quoted identifiers, generated ids) start new patterns, and the previous ones age out under retention.

### Patch Changes

- Updated dependencies [4df3788]
- Updated dependencies [e70475a]
- Updated dependencies [422a2c4]
- Updated dependencies [f47e471]
- Updated dependencies [422a2c4]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [422a2c4]
- Updated dependencies [54bff58]
- Updated dependencies [4df3788]
  - @checkstack/ai-backend@0.12.1
  - @checkstack/dashboards-backend@0.1.0
  - @checkstack/healthcheck-common@1.22.0
  - @checkstack/logstream-common@0.6.0
  - @checkstack/auth-common@0.20.0
  - @checkstack/backend-api@0.37.1
  - @checkstack/satellite-backend@0.10.9
  - @checkstack/catalog-common@2.10.1
  - @checkstack/telemetry-backend@0.2.9
  - @checkstack/telemetry-common@0.3.1

## 0.5.1

### Patch Changes

- @checkstack/satellite-backend@0.10.8
- @checkstack/telemetry-backend@0.2.8

## 0.5.0

### Minor Changes

- 49cf0c7: The 24 existing AI read-tool projections move into their contracts' `ai` metadata (same tool names, calmer descriptions with `{{tool:...}}` placeholders, no "Read-only." suffix). `catalog.listSystems`, `incident.list`, `healthcheck.status`, `slo.listObjectives`, `anomaly.list` and `maintenance.list` are marked `core`. The lean result projections (`projectRunHistoryForModel`, `projectLogEventsForModel`, `projectStreamListForModel`, `projectSearchTracesForModel`, `projectGetTraceForModel`) move from the backend packages into the matching `*-common` packages and are exported from there.

  BREAKING CHANGES: the backends no longer call `aiToolProjectionExtensionPoint.expose(...)`; `@checkstack/tracestream-backend` no longer exports `registerTracestreamAiProjections`, and the logstream, metricstream and tracestream backends drop their `@checkstack/ai-backend` dependency.

- 712a51d: Mute a log pattern from alerting while still storing it.

  A muted pattern (mined or user-authored) keeps its raw lines stored and searchable, keeps counting in volume, charts and its own pattern counters, and stays listed with a **Muted** badge. Its lines stop counting toward alerting: the `window-metrics` collector's severity counts and `errorRatePerMinute` (and therefore assertions and anomaly detection on them), error-spike important events, and the error-triggered health fast-path. A mute records who muted it, when, an optional reason and an optional expiry ("mute for 7 days"); it is reversible and forward-only (unmuting restores alerting from that moment; no recorded count is rewritten). Health checks pinned to the exact pattern (`pattern-occurrence`, `pattern-metric`) keep evaluating and alerting; the mute response names them and the UI warns.

  - New contract procedure `setPatternMuted` (`manage` on the stream, `idParam: "streamId"`, the same gate as `setPatternHidden`) returning `{ patternId, mute, referencingChecks }`.
  - `LogPattern` gains `mute: { mutedAt, mutedBy, reason, until } | null` (active mutes only).
  - Patterns tab: mute/unmute action, mute dialog (reason + duration), Muted badge with details.
  - AI: `logstream.listPatterns` (read projection) and `logstream.setPatternMuted` (`mutate`, propose/apply).
  - Migration `0007` is additive only: nullable `muted_*` columns on `log_patterns` and `muted_count bigint DEFAULT 0` on `log_severity_buckets` / `log_severity_hourly`. No data is rewritten.

  BREAKING CHANGES (TypeScript only, no wire break): `LogPattern` has a new required `mute` field, so code that constructs `LogPattern` objects (fakes, fixtures) must add `mute: null`. Inside logstream-backend, `DrainEngine` / `FlushExecutor` gain `setPatternMute`, `DrainClassification` gains `muted`, and `FlushPlan` gains `alertWorstBand`.

  State and scale:

  1. **Where does the state live?** The mute record is on the `log_patterns` row (Postgres). The alerting exclusion is the `muted_count` column of the shared severity bucket tables, tallied at ingest. Each pod's Drain engine holds a pod-local copy of the active mutes (seeded from `log_patterns` at hydration, updated by the `logstream.patterns.changed` broadcast), used only to classify lines; it is never read as the source of truth.
  2. **Does a read return the same answer on every pod?** Yes. `LogPattern.mute` and every alerting read (`count - muted_count`) resolve from shared tables. Expiry is evaluated against the clock at read/classify time, so it needs no cross-pod event. A pod that misses a broadcast classifies a few lines with the stale mute state until its next hydration, the same at-least-once convergence the existing hide toggle uses; the durable row wins.
  3. **Is anything duplicated?** Only the per-pod engine copy described above (bookkeeping for classification, same pattern as hidden ids). `muted_count` is not derivable after the fact (which lines were muted at ingest is not recoverable), so it is stored, not recomputed.

### Patch Changes

- 49cf0c7: Rewrite hand-authored AI tool descriptions transport-neutrally: they no longer say "a person must approve" or "never deletes directly" (true only in the in-app chat; over MCP a write applies directly once the client's own approval passes). Descriptions now state the effect plainly.
- 49cf0c7: Hardening of the AI tool surface.

  - Every contract-projected tool answers to `<pluginId>.<procedureKey>` (kept as an alias when `ai.name` overrides the name), and the `<pluginId>.<procedureKey>` of a `coveredBy` procedure is an alias of its hand-authored tool, so `{{tool:...}}` placeholders resolve in either form. `resolveName` now prefers a real tool name over an alias. The registry gained `addAlias`, `removeAlias` and `listAliases`.
  - A procedure whose input is a bare value (`deleteRole(id)`) or `z.void()` is exposed with an object schema (`{ value }` / `{}`) and unwrapped before the call, so every tool input is a JSON object schema as providers and MCP require. This fixes the `auth` delete tools and `pluginmanager.list`.
  - `projectResult` now applies to mutate and destructive results as well (executor, headless runner, MCP mutator and the chat auto-apply result the model sees), so a write result can redact one-time secrets. The UI and audit keep the raw result. New exported `shapeResultForModel`.
  - New `bun run check:ai-surface` drift guard (also in the PR checks) that builds the real tool set and fails on unresolved placeholders, dangling `coveredBy`, unsafe or duplicate names and non-object input schemas.
  - `logstream.setPatternMuted` and `system.issues` no longer name tools in plain text or placeholders inside schema field descriptions.

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [114acf5]
- Updated dependencies [16015f0]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [4a4dce4]
- Updated dependencies [49cf0c7]
- Updated dependencies [712a51d]
- Updated dependencies [712a51d]
- Updated dependencies [114acf5]
- Updated dependencies [49cf0c7]
- Updated dependencies [4a4dce4]
- Updated dependencies [9a881b7]
- Updated dependencies [9a881b7]
  - @checkstack/auth-common@0.19.0
  - @checkstack/ai-backend@0.12.0
  - @checkstack/common@0.25.0
  - @checkstack/backend-api@0.37.0
  - @checkstack/catalog-common@2.10.0
  - @checkstack/healthcheck-common@1.21.0
  - @checkstack/logstream-common@0.5.0
  - @checkstack/telemetry-common@0.3.0
  - @checkstack/telemetry-backend@0.2.7
  - @checkstack/cache-api@0.3.23
  - @checkstack/queue-api@0.4.3
  - @checkstack/satellite-backend@0.10.7
  - @checkstack/signal-common@0.3.4
  - @checkstack/cache-utils@0.3.4
  - @checkstack/ingest-utils@0.2.3

## 0.4.8

### Patch Changes

- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [e05cf0f]
- Updated dependencies [e05cf0f]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [f99ca21]
  - @checkstack/backend-api@0.36.0
  - @checkstack/auth-common@0.18.0
  - @checkstack/catalog-common@2.9.0
  - @checkstack/healthcheck-common@1.20.0
  - @checkstack/ai-backend@0.11.11
  - @checkstack/common@0.24.1
  - @checkstack/satellite-backend@0.10.6
  - @checkstack/telemetry-backend@0.2.6
  - @checkstack/cache-api@0.3.22
  - @checkstack/cache-utils@0.3.3
  - @checkstack/ingest-utils@0.2.2
  - @checkstack/logstream-common@0.4.4
  - @checkstack/queue-api@0.4.2
  - @checkstack/signal-common@0.3.3
  - @checkstack/telemetry-common@0.2.2

## 0.4.7

### Patch Changes

- Updated dependencies [34f82c1]
  - @checkstack/backend-api@0.35.4
  - @checkstack/telemetry-backend@0.2.5
  - @checkstack/ai-backend@0.11.10
  - @checkstack/satellite-backend@0.10.5

## 0.4.6

### Patch Changes

- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
  - @checkstack/ai-backend@0.11.9
  - @checkstack/backend-api@0.35.3
  - @checkstack/telemetry-backend@0.2.4
  - @checkstack/satellite-backend@0.10.4

## 0.4.5

### Patch Changes

- Updated dependencies [68ef4b2]
- Updated dependencies [c972254]
  - @checkstack/backend-api@0.35.2
  - @checkstack/ai-backend@0.11.8
  - @checkstack/auth-common@0.17.1
  - @checkstack/telemetry-backend@0.2.3
  - @checkstack/satellite-backend@0.10.3
  - @checkstack/catalog-common@2.8.4
  - @checkstack/healthcheck-common@1.19.3

## 0.4.4

### Patch Changes

- Updated dependencies [c83d0d1]
  - @checkstack/ai-backend@0.11.7
  - @checkstack/satellite-backend@0.10.2
  - @checkstack/telemetry-backend@0.2.2

## 0.4.3

### Patch Changes

- Updated dependencies [c38551f]
  - @checkstack/ai-backend@0.11.6
  - @checkstack/catalog-common@2.8.3
  - @checkstack/healthcheck-common@1.19.2
  - @checkstack/logstream-common@0.4.3
  - @checkstack/telemetry-common@0.2.1
  - @checkstack/satellite-backend@0.10.1
  - @checkstack/backend-api@0.35.1
  - @checkstack/telemetry-backend@0.2.1

## 0.4.2

### Patch Changes

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [56e5375]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0
  - @checkstack/healthcheck-common@1.19.1
  - @checkstack/auth-common@0.17.0
  - @checkstack/logstream-common@0.4.2
  - @checkstack/satellite-backend@0.10.0
  - @checkstack/ai-backend@0.11.5
  - @checkstack/backend-api@0.35.0
  - @checkstack/telemetry-common@0.2.0
  - @checkstack/telemetry-backend@0.2.0
  - @checkstack/cache-api@0.3.21
  - @checkstack/catalog-common@2.8.2
  - @checkstack/queue-api@0.4.1
  - @checkstack/signal-common@0.3.2
  - @checkstack/cache-utils@0.3.2
  - @checkstack/ingest-utils@0.2.1

## 0.4.1

### Patch Changes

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
  - @checkstack/ai-backend@0.11.4
  - @checkstack/healthcheck-common@1.19.0
  - @checkstack/satellite-backend@0.9.4
  - @checkstack/auth-common@0.16.0
  - @checkstack/telemetry-backend@0.1.1
  - @checkstack/catalog-common@2.8.1
  - @checkstack/backend-api@0.34.1
  - @checkstack/logstream-common@0.4.1
  - @checkstack/telemetry-common@0.1.1

## 0.4.0

### Minor Changes

- 6c8b36b: Signal-to-signal DERIVE sources: the telemetry platform gains a fourth
  source mode - a derive source consumes one signal's already-ingested
  records from a configured input stream and emits another signal. Two
  built-in types ship: `log-to-metric` (count matching lines per flush as a
  delta counter, or extract a numeric attribute as a gauge; substring +
  severity filters only - no user regex on the ingest hot path) and
  `log-to-trace` (logs already carrying full W3C trace context become
  spans; span ids are never synthesized). Sink-owning plugins feed the
  dispatcher through a buffered record tap; logstream connects its
  post-flush batches (best-effort and error-isolated - a deriver can never
  fail or slow ingest: the dispatch is detached from the flush cycle, and
  the tap passes records as a lazy thunk the dispatcher only materializes
  when a derive instance actually matches the stream, so streams without
  derive sources pay zero conversion cost). The dispatcher's pod-local
  source cache is generation-guarded so an invalidation during an
  in-flight rebuild can never wedge a pod on a stale derive set, and
  `log-to-metric` caps distinct label tuples per batch (100) so a
  high-cardinality attribute path cannot mint unbounded series. The
  source editor gets bespoke config forms with a proper input-stream
  picker.
- 6c8b36b: Push ingestion becomes a first-class telemetry PUSH source mode: a stream's
  OTLP/native push access is now a "Push (OTLP / native)" source instance on
  the stream's Sources tab - one instance per token, created with the token
  shown once, rotatable from the source row, revoked by disabling or deleting
  the instance, with "last received" liveness on the list. The seam is a
  generic platform surface any plugin can adopt for its own inbound endpoint:
  declare `push: { tokenPrefix, endpoints }` on the source type, and verify
  presented bearers with `createPushTokenLookup` (scoped to the source type -
  a token minted for one push type never authenticates another) composed with
  the shared ingest authenticator; cache convergence rides the new
  `telemetry.push-token.invalidated` cross-pod hook, which also fixes
  tracestream's previous mint-vs-negative-cache race.

  EXISTING SHIPPER TOKENS KEEP WORKING: every non-revoked stream token is
  promoted in place to a push source instance (same id, same sha256 hash,
  same `ckls_`/`ckms_`/`cktr_` prefixes), so nothing needs re-minting. A
  one-shot grant backfill mirrors each bound stream's team relations (and
  public visibility) onto the promoted instances, so team-scoped users who
  managed a stream's tokens keep managing its migrated push and scrape
  sources.

  Lifecycle correctness that shipped with the review round: deleting a
  stream now CASCADES through the platform (`handleStreamDeleted`) - bound
  sources lose that binding, sources left binding-less are fully deleted
  (secrets, schedule, team grants, push token revoked), so a deleted
  stream's shippers get 401s instead of black-holing data; a push
  instance's cached ingest verdict is evicted cluster-wide on any binding
  change, not only on disable/rotate.

  BREAKING CHANGES (platform is BETA): the per-plugin token CRUD procedures
  (`listTokens`/`mintToken`/`revokeToken`), their schemas, and the bespoke
  token UI (TokensSection, MintTokenDialog, PushEndpointsCard, ship-snippet
  components) are REMOVED from logstream, metricstream, and tracestream -
  manage push access as telemetry sources instead. The legacy
  `log_stream_tokens`/`metric_stream_tokens`/`trace_stream_tokens` tables are
  DROPPED (safe: plugin migrations run in dependency order, so the platform's
  promotion always precedes the owner's drop). All three stream detail pages
  now have a dedicated Sources tab.

- 6c8b36b: Explicit stream-to-system links and AI tool projections for all three
  observability streams:

  - Every stream plugin declares the same four link procedures over its own
    junction table (shared schemas in `@checkstack/telemetry-common`):
    list/replace a stream's linked systems - the write verifies the caller
    can READ every NEWLY ADDED system (one user-scoped catalog `getSystems`
    membership pass before anything persists; retained or removed links need
    no readability, so a manager is never dead-locked by a link a
    broader-privileged user authorized) - plus two read-filtered reverse
    lookups powering the catalog system page and the dashboard (chunked
    client-side, so deployments beyond the 500-system lookup cap keep their
    signals).
  - catalog-frontend ships the shared `StreamSystemLinksEditor`: a
    controlled system picker with "suggested from observed service names"
    chips that a human explicitly applies - suggestions are never
    auto-linked. Suggestion sources: tracestream's service catalog,
    metricstream label values, and logstream's new bounded
    `listServiceNames` scan.
  - The catalog system page gains self-hiding Logs/Metrics/Traces cards
    (SystemDetailsSlot) and the dashboard gains conservative per-stream
    signals (SystemSignalsSlot, one bulk query per plugin).
  - AI tool projections: logstream (`searchLogs` slimmed, `severityStats`,
    `listStreams`), metricstream (`listStreams`, `listMetricNames`,
    `metricBuckets` - the unbounded raw-series read is deliberately not
    projected), tracestream (`searchTraces`, `getTraceSummary` with spans
    reduced to seven scalar fields, `serviceStats`, `listServices`). All
    read-only, RLAC-enforced by routed re-entry as the caller.

- 6c8b36b: Syslog ingestion becomes the platform's first LISTENER source type
  (`logstream.syslog`): create a syslog source instance with port/TLS
  config and a log-stream binding instead of setting
  `CHECKSTACK_LOGSTREAM_SYSLOG_PORT`. The instance binding is the
  authorization and routing - no in-message `ckls_` tokens. A TLS
  listener validates its cert/key paths at start (a bad path surfaces as
  the instance's lastError instead of a silently-dead intake), and a
  deployment still setting the removed env var gets an explicit startup
  warning pointing at the new source flow.

  BREAKING CHANGES (BETA): the env-var syslog listener and its per-message
  token resolution are REMOVED from the core (the satellite's edge syslog
  receiver keeps the token-prefix protocol unchanged). Recreate any
  env-configured syslog intake as a syslog source instance bound to the
  target stream.

- 6c8b36b: Add the multi-signal binding editor and a global Sources management page.

  - The telemetry sink contract gains an optional `listBindableStreams({ user })`
    method: the owning plugin lists its streams and FILTERS them to the ones the
    caller may manage, so the binding editor only offers streams a bind will
    accept. logstream and metricstream implement it through the shared
    `createStreamBindAuthorizer` factory (service bypass, global rule, then a
    per-resource team-grant filter via `auth.listAccessibleObjectIds`), keeping
    the authorization rule in one place. A sink without the method yields an empty
    picker, so adoption is incremental.
  - The frontend add/edit dialogs route each emitted signal through a per-signal
    stream picker: at most one stream per signal, at least one binding overall, a
    signal may be left unrouted, and a bound-but-no-longer-listable stream stays
    visible as a synthetic option. The single-signal fast path (opened from a
    stream section) collapses to the embedding-stream preset with no extra
    interaction.
  - A new global Sources page (Reliability nav group) lists every source instance
    the caller may read with per-row enable/edit/rotate/delete gating, and "Add
    source" opens the full catalog with no preset binding.

- 6c8b36b: Integrate the log and metric streams with the new telemetry platform.

  - The backends contribute telemetry SINKS: normalized platform records enter
    the exact same ingest pipelines (severity rules, banding, clamping, caps) as
    the plugins' own push endpoints, and bind-time authorization is answered by
    each plugin's own stream access rules.
  - The frontends embed the platform's `StreamSourcesSection` (metricstream on
    the Sources tab, logstream on the Settings tab), so configured telemetry
    sources bound to a stream are managed next to the stream's other ingestion
    settings. The section self-hides while no source types are installed.

- 6c8b36b: Cross-signal trace correlation. Log events, traces, and health-check runs
  now link to each other:

  - logstream: `searchEvents` accepts an exact `traceId` filter (Explore gets
    a matching, deep-linkable filter input backed by a new partial
    `(trace_id, ts)` index), and the new cross-stream `findEventsByTraceId`
    returns per-stream match groups post-filtered by the caller's read grants.
    Streams can declare `config.traceExtraction` rules (attribute paths and a
    capture-group body regex, validated at save) that populate trace/span ids
    for non-OTLP sources at the ingest flush seam - OTLP and native reserved
    keys always win.
  - Correlation slots: `LogEventDetailSlot` (logstream-common, expanded event
    row), `TraceCorrelationsSlot` (tracestream-common, trace detail view), and
    `RunDetailExtrasSlot` (healthcheck-common, run detail panel) with
    `extractRunTraceIds` owning the run-result trace-id shape.
  - Fills: the trace view shows the trace's correlated log events grouped per
    readable stream; log events and health-check runs with a known trace id
    get a "View trace" jump resolved through `findTraceById`.

### Patch Changes

- 6c8b36b: Promote the health-check run-queue contract and the observability window
  math into `@checkstack/healthcheck-common`: `HEALTH_CHECK_QUEUE`,
  `HealthCheckJobPayload`, `fastPathJobId` (per-plugin prefix) and
  `computeWindowBounds`/`computeSecondsSinceLast` now have ONE definition
  that the queue owner (healthcheck-backend) and every observability
  strategy plugin import, replacing the per-plugin mirror copies that had
  to be kept in lock-step by convention. Enqueued job ids and window
  semantics are byte-identical; this is a drift-proofing refactor, not a
  behavior change.
- 6c8b36b: Fix important-events pagination losing same-millisecond events at page
  boundaries. The timeline paged on `ts` alone (`before`/`nextBefore`), so when a
  page boundary fell inside a cluster of events sharing a millisecond (cap / rate
  / throttle / pattern events fire in bursts at the same `ts`), rows were skipped
  or served twice. Both plugins now use a tuple keyset cursor `{ ts, id }` with
  `(ts DESC, id DESC)` ordering and a strict tuple comparison, matching
  tracestream.

  BREAKING CHANGE: the `listImportantEvents` contract shape changes -
  `before` -> `cursor: { ts, id }` on input and `nextBefore` -> `nextCursor:
{ ts, id }` on output (no back-compat alias). Timeline UIs that only read the
  first page are unaffected; any paginating caller must pass and read the new
  cursor.

- 6c8b36b: Satellite forwarding hardening:

  - tracestream now persists per-stream satellite in-transit drop counts at
    parity with logstream/metricstream: a `dropped_in_transit_count` column
    on the activity table (additive migration) incremented durably by the
    capability handler (best-effort; an accounting failure can never change
    a batch's ack).
  - The satellite receivers' batch chunking and byte-budget estimation now
    live once in `@checkstack/ingest-utils` (`chunkTelemetryBatchItems`,
    `estimateTelemetryItemBytes`); the log/metric/trace receivers keep only
    their per-signal item shapes and caps. Behavior is pinned unchanged by
    the receivers' existing tests.

- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
  - @checkstack/auth-common@0.15.0
  - @checkstack/telemetry-common@0.1.0
  - @checkstack/telemetry-backend@0.1.0
  - @checkstack/ai-backend@0.11.3
  - @checkstack/backend-api@0.34.0
  - @checkstack/healthcheck-common@1.18.0
  - @checkstack/catalog-common@2.8.0
  - @checkstack/logstream-common@0.4.0
  - @checkstack/queue-api@0.4.0
  - @checkstack/ingest-utils@0.2.0
  - @checkstack/common@0.23.0
  - @checkstack/satellite-backend@0.9.3
  - @checkstack/cache-api@0.3.20
  - @checkstack/signal-common@0.3.1
  - @checkstack/cache-utils@0.3.1

## 0.3.0

### Minor Changes

- 56af572: Hideable log patterns and a severity filter for the Top patterns card.

  - A pattern (mined or user-authored) can now be hidden (`setPatternHidden`,
    manage-gated on the stream). A hidden pattern leaves every default listing
    (Top patterns card, explorer pattern picker, Patterns tab default view) and
    its matched lines are NO LONGER stored as raw log lines - while every
    aggregate keeps counting them (severity totals, pattern/variable buckets,
    spike detection, health checks pinned to the pattern), so hiding noise like
    fully-wildcarded access logs never falsifies stream volume or breaks a
    check. The hide flag propagates to every pod's in-memory Drain engine
    (including worker-hosted trees) via the existing patterns-changed broadcast,
    with hydration as the convergence backstop.
  - The Patterns tab shows a "Show hidden (N)" toggle revealing hidden patterns
    (dimmed, badged) with a per-row hide/unhide action; unhiding resumes raw
    line storage immediately.
  - `listPatterns` accepts `includeHidden` (default false), `bands` (filter by
    the pattern's derived severity band, computed in SQL exactly like the DTO's
    `bandFromSeverityNumber`) and `orderBy: "lastSeenAt" | "totalCount"`.
  - The overview's Top patterns card is now severity-filterable via the same
    band pills the explorer uses (extracted into a shared `SeverityBandPills`
    component) and queries `listPatterns` ordered by volume.

- 56af572: Stop masking digits that are part of an identifier in the Drain
  preprocessor. The number rule masked every digit run as a substring, so
  constant names like `S3`, `utf8`, `sha256`, or `TLSv1.2` were wildcarded
  ("TechDocs S3 router failed" mined as "TechDocs S<_> router failed"). The
  rule now only fires after a non-alphanumeric separator (`key=42` -> `key=<_>`,
`db-9`->`db-<_>`, `took 250ms`->`took <_>ms`all keep working): a digit
run attached to a preceding letter, or continuing an identifier across a dot,
stays literal. A letter-attached token that genuinely varies across lines
(worker ids, version tags) is still generalized to`<\*>` by the Drain tree's
  own clustering, which is exactly what it exists for.

  BREAKING CHANGES: pattern identity is `sha256(streamId + template)`, so
  templates that previously contained a letter-attached wildcard change under
  the new masking and are re-mined under a NEW pattern id. The old mined
  patterns stop matching and age out normally. User-authored patterns whose
  templates contain such a wildcard produced by the old masking (e.g. `S<*>`)
  no longer match incoming lines and should be re-authored from a current
  line. Health checks referencing an affected pattern will read zero new
  occurrences until they are pointed at the re-mined pattern.

### Patch Changes

- Updated dependencies [56af572]
  - @checkstack/logstream-common@0.3.0
  - @checkstack/auth-common@0.14.0
  - @checkstack/backend-api@0.33.0
  - @checkstack/cache-api@0.3.19
  - @checkstack/cache-utils@0.3.0
  - @checkstack/common@0.22.0
  - @checkstack/healthcheck-common@1.17.0
  - @checkstack/ingest-utils@0.1.0
  - @checkstack/queue-api@0.3.19
  - @checkstack/satellite-backend@0.9.2
  - @checkstack/signal-common@0.3.0

## 0.2.0

### Minor Changes

- 099045f: Make the pattern-metric VariableIndex picker self-explanatory:

  - Each variable option now shows its TEMPLATE CONTEXT (one token each side,
    `…`-elided), e.g. `Variable 0 (… after <*> retries) - samples: 3`. This
    disambiguates which `<*>` a variable is when the template also contains
    embedded wildcards (`db-<*>`) - those keep their static text during masking,
    their values are never captured, and they are NOT variables. The
    `variableIndex` field description now explains this too.
  - A position with no numeric buckets in the summary window now reads
    `no samples in the last 24h` (using the backend-reported
    `summaryWindowSeconds`, not a hardcoded claim) instead of the misleading
    `no recent samples (not numeric)` - an empty window says nothing about
    whether the values are numeric.
  - Contract: `PatternVariableSample` gains `context`, and
    `listPatternVariables` returns `summaryWindowSeconds`.
  - Docs: the logstream developer guide now documents the standalone-vs-embedded
    wildcard rule (docs index regenerated).

### Patch Changes

- 6540703: Fix the log-stream pattern-metric collector's VariableIndex picker, which
  stayed at "No options available" even after a pattern with `<*>` variables was
  selected. Two defects combined:

  - The `variableIndex` config field did not declare
    `x-depends-on: ["patternId"]`, so the editor fetched the variable options
    exactly once at mount (before a pattern was chosen) and never re-fetched.
    The schema now declares the dependency, and the picker reloads whenever the
    sibling pattern selection changes.
  - `DynamicOptionsField` assumed resolver-backed fields hold string values.
    `variableIndex` is the first `number`/`integer` field with an
    `x-options-resolver`, and picking an option would have stored the string
    `"0"` (rejected by the backend's `z.number().int()`), while a stored numeric
    `0` never matched its option and rendered as unselected. The field now
    receives the schema value type from `FormField` and coerces in both
    directions: picked options emit real numbers, and stored numbers are
    stringified for option matching.

  Regression tests cover the number/string round-trip, the sibling-driven
  refetch, and the schema annotation.

- Updated dependencies [099045f]
  - @checkstack/logstream-common@0.2.0
  - @checkstack/satellite-backend@0.9.1

## 0.1.0

### Minor Changes

- 4568dcc: Extract the source-agnostic ingest primitives into a new foundation-layer
  package `@checkstack/ingest-utils`, and refactor log-stream ingest to consume
  them. This is an internal refactor: log-stream behavior is unchanged (token
  format `ckls_`, cache-key strings, HTTP status semantics, buffer/flush timing,
  worker offload, ids, and migrations are all byte-identical), and
  `@checkstack/logstream-common`'s public exports are untouched.

  `@checkstack/ingest-utils` (BACKEND-ONLY - it imports `node:crypto` /
  `node:zlib`, so it must never be imported by a browser bundle) provides:

  - `createSourceTokenKit({ prefix })` - the node:crypto side of a source-token
    scheme (generate/hash + the format helpers), parameterized by prefix so each
    ingest plugin mints its own tokens. The browser-safe FORMAT half stays in each
    plugin's `*-common`.
  - `createIngestAuthenticator` + `NegativeTokenCache` + the coordinated
    `ingest-token:` / `ingest-token-miss:` cache-key builders and the
    plugin-scoped `createIngestTokenCache`.
  - `RateLimiter` (per-key soft limit) and `PreAuthRateLimiter` (per-IP pre-auth
    abuse limiter).
  - `readCappedBody` (size-capped body reader with async gunzip + inflated cap).
  - A generic bounded line+byte `IngestBuffer<T>` with per-key fair share.
  - `createFlushLoop` (the timer + single-inflight flush skeleton).
  - The OTLP wire codec (`ProtoReader` / `ProtoWriter`) and the signal-agnostic
    OTLP structure readers (`AnyValue` / `KeyValue` / `Resource`, the recursion
    depth guard) plus `encodeExportServiceResponse`.

  `@checkstack/logstream-backend` now delegates to these: its `token-crypto`,
  `ingest/auth`, `api/token-cache`, `ingest/buffer`, `ingest/rate-limit`,
  `ingest/http/body`, and `ingest/protobuf/wire` become thin re-export/adapter
  shims that preserve their existing names and shapes; the OTLP logs decoder keeps
  only its logs-specific message decoding; and the ingest pipeline consumes
  `createFlushLoop` for its timer/inflight mechanism while keeping its
  drain/worker-specific orchestration. The full log-stream backend suite (unit +
  integration + the load guard) passes unchanged.

- 4568dcc: Add log streams: push high-volume application and infrastructure logs to
  Checkstack and monitor them as health checks. Operators create a stream, mint a
  per-stream source token (`ckls_...`, shown once, sha256 at rest), and ship logs
  over OTLP/HTTP (`/api/logstream/v1/logs`, JSON + protobuf + gzip), a native
  NDJSON/JSON endpoint (`/api/logstream/ingest`), or RFC 5424 syslog over TCP/TLS
  (enabled with `CHECKSTACK_LOGSTREAM_SYSLOG_PORT`).

  Ingestion is event-driven and cheap: a bounded per-pod write buffer flushes each
  stream in one transaction, folding every line into complete per-minute severity
  and pattern aggregates while keeping a capped, sampled subset of raw lines
  (WARN+ always, INFO/DEBUG sampled) for the log explorer. The Drain engine groups
  lines into message patterns whose ids are deterministic hashes of the template,
  so per-pod parse trees converge across a horizontally-scaled deployment without
  coordination.

  Per-stream `severityRules.valueMap` remapping is honored by every protocol,
  keyed on the source's native severity value: OTLP `severityText`, the native
  `level`/`severity` field, and (for syslog) the RFC 5424 severity keyword derived
  from the PRI (`err`, `warning`, ...), so `{ "err": "fatal" }` re-bands syslog
  error lines.

  A `logstream` health-check strategy exposes the stream to the existing pipeline.
  Its `window-metrics` collector surfaces assertable windowed metrics
  (`errorCount`, `errorRatePerMinute`, `secondsSinceLastLog`, pattern counts, and
  more) and a `pattern-occurrence` collector counts a single pattern. Health is a
  periodic read of pre-aggregated buckets that emits one run per tick, with a
  debounced error fast-path for near-real-time reaction to bursts and absence
  asserted via `secondsSinceLastLog`. Streams are a team-scopable RLAC resource;
  retention and minute-to-hour rollup run as recurring maintenance jobs. The
  frontend adds a Log Streams area under Reliability with stream list, overview,
  explorer, patterns, and settings (token minting plus copy-paste shipper
  snippets).

- 4568dcc: Add the `pattern-metric` health collector, custom-pattern API handlers, and
  referenced-pattern protection to the log-stream backend (v2 health + API).

  - **`pattern-metric` collector**: assert on the numeric `<*>` wildcard values
    of one Drain pattern (`avgValue` / `minValue` / `maxValue` / `sampleCount`)
    over the same complete-minute window as `window-metrics`. Values carry no
    unit (the logged number's domain is unknown) and a zero-sample window reports
    zeroed values, so pair a value threshold with `sampleCount > 0`. Follows the
    collector rule (only a DB read failure throws). A collector-DTO conformance
    test (mirroring the strategy-DTO guard) covers all three collectors so an
    enum-ish registration value can never 500 the collector picker.

  - **`maskLine` proc** (read-gated on the stream): mask a raw log line into its
    Drain template so the pattern builder can seed its chips from a pasted line in
    the exact backend mask space, instead of re-implementing the masker in the
    browser (which would drift from ingest classification).

  - **Custom-pattern handlers** (`createPattern` / `deletePattern` /
    `testPattern` / `listPatternVariables`): create a user-authored pattern
    (`origin: 'user'`, drain-consistent `sha256(streamId + ' ' + template)` id,
    all-wildcard templates rejected). Creating a template that Drain has ALREADY
    mined PROMOTES the mined row in place to `origin: 'user'` (keeping its counts
    and first/last-seen) rather than dead-ending, so "Create pattern from this
    line" always works; a second create of an existing USER template still 409s.
    User patterns are capped per stream (`MAX_USER_PATTERNS_PER_STREAM = 200`,
    enforced atomically inside the create transaction) since each is a protected,
    never-evicted cluster on every pod - past the cap the create returns a
    friendly, actionable 4xx. Delete only user patterns (mined patterns are
    refused, and a delete is refused with a 409 naming the health checks that
    still reference the pattern), dry-run a template against the newest raw lines
    with the drain-consistent matcher, and summarize each wildcard position's
    recent numeric samples + numeric share for the pattern-metric variable picker
    (reading BOTH the minute and hourly tiers so a pattern quiet past
    `minuteRetentionHours` keeps its sample hints). `listPatterns` orders
    user-authored patterns first (then by recency) so a quiet-but-pinned user
    pattern never sinks below the picker's page of chatty mined ones. Pattern
    templates are length-bounded to the ingest line ceiling, and a stream's
    `severityRules` (`valueMap` entries, `patternOverrides`) are count-bounded.

  - **Referenced-pattern protection**: retention no longer deletes a quiet
    pattern that is `origin: 'user'` OR referenced by a `pattern-occurrence` /
    `pattern-metric` collector, and the daily cleanup resolves the referenced set
    per stream (skipping the stale-pattern sweep for a stream when that lookup
    fails, rather than risk deleting a referenced pattern). Pattern-variable
    minute buckets now roll up to hourly and expire with the pattern buckets.

  - **Assertable-field label clarity**: every assertable result field across the
    three collectors now reads unambiguously in the assertion builder
    (`Since Last Seen` → `Minutes since last seen`, `Since Last Log` →
    `Seconds since last log`, band counts as `... lines`) with zod `.describe()`
    text stating each field's unit and never-seen fallback. Field keys are
    unchanged, so existing assertions and stored results round-trip as-is.

- 4568dcc: Relocate the pure log/metric parsing and normalization code into the correct
  layers so it can be shared beyond the backends (e.g. by a satellite telemetry
  agent). This is an internal refactor: log-stream and metric-stream behavior is
  unchanged (token formats, HTTP status semantics, buffer/flush timing, parser
  output, ids, and migrations are all byte-identical). The full backend suites -
  unit, integration, and both load guards - pass unchanged, and the `*-common`
  browser-safety guards still pass.

  `@checkstack/otlp-wire` (new foundation leaf, ZERO node builtins so it is safe
  to import from browser-shipped `*-common` packages - enforced by a guard test)
  now owns the dependency-free protobuf wire codec (`ProtoReader` / `ProtoWriter`
  / `WireType`, the depth guard) and the signal-agnostic OTLP structure readers
  (`AnyValue` / `KeyValue` / `Attribute` / `Resource`, `encodeExportServiceResponse`,
  `bytesToHex`), moved out of `@checkstack/ingest-utils`.

  `@checkstack/ingest-utils` (still BACKEND-ONLY) re-exports everything it
  previously exported from `@checkstack/otlp-wire`, so its consumers keep
  compiling unchanged; it now depends on `@checkstack/otlp-wire`.

  `@checkstack/metricstream-common` gains the pure ingest halves, moved from the
  backend and kept browser-safe: the Prometheus text parser, the per-scrape
  max-series shaping (`capScrapeSeries`), OTLP metrics decode (over the
  `@checkstack/otlp-wire` readers), native metrics JSON parse, the OTLP-metrics
  datapoint normalization, and the datapoint timestamp-clamp helper.

  `@checkstack/logstream-common` gains the equivalent pure halves: OTLP logs
  decode/encode, the OTLP-logs and native NDJSON/JSON normalization, the RFC 5424
  syslog parser and the RFC 6587 framer, and the shared severity/attribute/clamp
  normalization helpers.

  `@checkstack/metricstream-backend` and `@checkstack/logstream-backend` now
  import those parsers/normalizers from their `*-common` package instead of
  owning them; the backends keep the endpoints, auth, gzip/body handling,
  buffers/flush, SSRF-guarded scrape fetch executor, and syslog listeners.

- 4568dcc: Satellite telemetry forwarding, agent side + the logstream core handler.

  `@checkstack/satellite` gains the local telemetry receivers and the metric
  scraper, each behind its capability env flag and forwarding into the ONE
  credit-window telemetry client (nothing touches the health-result path):

  - HTTP receivers on one port (`CHECKSTACK_SATELLITE_RECEIVER_PORT`, default 4318) when `CHECKSTACK_SATELLITE_LOG_RECEIVERS=1`: OTLP logs `/v1/logs`,
    native logs `/ingest`, OTLP metrics `/v1/metrics`, native metrics
    `/ingest/metrics`. The agent parses with the shared parsers, requires a
    `ckls_`/`ckms_`-SHAPED token (401 otherwise) and answers 202 after buffering;
    it does not (cannot) verify the token - the core handler does, so a
    core-rejected token is a documented "202-then-drop" surfaced as a counted
    drop.
  - A TCP/TLS syslog listener when `CHECKSTACK_SATELLITE_SYSLOG=1`
    (`CHECKSTACK_SATELLITE_SYSLOG_PORT` + `_TLS_CERT`/`_TLS_KEY`/`_HOST`), reusing
    the shared RFC 6587 framer + RFC 5424 parser and forwarding lines grouped by
    the token each message carried.
  - A metric-scrape scheduler when `CHECKSTACK_SATELLITE_SCRAPE=1`: consumes the
    `metric-scrape` capability config the core pushes (the targets bound to this
    satellite), reconciles one interval timer per target, and runs an SSRF-guarded
    scrape executor (same `resolveAndValidateHost` egress guard, timeout, size cap,
    and `capScrapeSeries` shaping as the core reconciler), forwarding datapoints
    and per-target status. Concurrent scrapes are capped (default 4); a transport
    failure is reported as `lastError` (never a metric).

  `@checkstack/logstream-backend` registers the "logstream" satellite capability
  handler against `satelliteCapabilityExtensionPoint`: it verifies each forwarded
  group's `ckls_` token with the existing ingest authenticator (revocation
  intact), re-clamps timestamps against the core clock, re-applies the stream's
  severity `valueMap`, and feeds the SAME ingest pipeline the HTTP endpoints use.
  Ack semantics mirror HTTP - a token rejection is terminal (dropped + counted);
  a whole-batch saturation that wrote nothing is retryable (safe, nothing was
  buffered); any partial accept is terminal so a resend never double-writes.

  `@checkstack/logstream-common` gains the shared `satellite-relay` wire contract
  (`SatelliteLogLine`/`SatelliteLogBatch` + `toWireLogLine`) used by both the
  agent receivers and the core handler.

### Patch Changes

- 4568dcc: Surface satellite in-transit log drops on the log stream overview, mirroring
  metricstream. When a satellite forwards logs and its bounded in-memory buffer
  drops lines during a disconnect / slow-consumer episode, the agent reports the
  per-stream counts as `droppedByGroup` on the telemetry batch (keyed by stream
  token). The logstream satellite handler previously ignored it, so operators got
  no signal that forwarded logs were lost.

  - `log_stream_activity` gains a `dropped_in_transit_count` column (additive
    forward-only migration; safe on populated tables).
  - The satellite telemetry handler resolves each `droppedByGroup` token to its
    stream and records the loss against THAT stream via a best-effort
    `addInTransitDrops` upsert (atomic, cross-pod safe; a bookkeeping write never
    fails an accepted batch). A token that no longer resolves to a stream is left
    unattributed rather than charged to another stream.
  - The stream overview read model exposes `droppedInTransitCount`, and the
    overview tab renders a "Dropped in transit" tile (warn tone when > 0).

- 4568dcc: Harden log-stream ingest protection durability and memory bounds under the
  Phase-D worker pool:

  - **Referenced-pattern protection now survives a worker reset.** The ingest
    pipeline only re-pushed a stream's healthcheck-referenced protected set when
    the set CHANGED, so a respawned worker (fresh, empty tree) or a dead worker's
    streams handed to the in-process fallback lost that protection indefinitely -
    the referenced mined patterns became evictable and re-minable under fresh
    ids. The flush executor now exposes a per-stream `protectionEpoch` that the
    worker pool bumps on respawn AND on the dead->fallback transition; the
    pipeline folds that epoch into its re-push key, so the next flush re-pushes
    the last-known set to the fresh tree WITHOUT re-resolving (the in-process
    executor is trivially epoch-0, unchanged). User-origin patterns already
    self-healed via hydration; this closes the gap for referenced mined patterns.
  - **The global 50k-cluster cap is enforceable again for protected-holding
    streams.** Whole-tree eviction skips any stream holding a protected cluster,
    so a pod with many such streams grew unboundedly past `maxTotalClusters`.
    Eviction now runs in two phases: whole non-protected trees first (as before),
    then - when only protected-holding streams remain - it sheds their
    NON-protected clusters (globally least-recently-updated first) down to their
    protected cores. Protected clusters are never dropped, so the bound becomes
    `maxTotalClusters + (resident protected clusters)` and converges instead of
    growing without limit.
  - **Hydration is bounded to avoid OOM on a pathological table.** Seeding a
    stream's parse tree loaded its pattern rows with no limit. It now loads the
    `HYDRATION_ROW_LIMIT` (10,000) most-recently-seen rows
    (`lastSeenAt DESC`, served by `log_patterns_stream_last_seen_idx`) and
    warn-logs on truncation; the dropped tail is the coldest patterns, which
    re-mine on their next line and converge.

  Behavior for the common single-tree/in-process path is unchanged. Added
  regression tests: worker respawn / dead-fallback re-push (pool + pipeline),
  the global-cap bound with protected-holding streams present, the hydration
  truncation warning, worker/in-process FlushPlan parity over a real Bun worker,
  and the `patterns.changed` consumer's effect on classification.

- 4568dcc: Attribute satellite in-transit telemetry drops PER STREAM instead of a single
  connection-level count. Previously a satellite reported one aggregate
  `droppedSinceLast` per batch, and each core handler charged that full count to
  every stream the batch touched - so a multi-stream batch over-counted the loss
  on every stream, and a drop that belonged to one stream was smeared across the
  others.

  - Wire: `telemetry_batch.droppedSinceLast` (a single number) is replaced by
    `droppedByGroup` - a map of per-group drop counts, keyed by an opaque domain
    group string the capability handler interprets (the stream token for the
    forward paths, the scrape target id for `metric-scrape`). The whole satellite
    telemetry feature is unreleased, so this is a clean replacement, not a
    breaking change to any shipped agent.
  - Agent (`@checkstack/satellite`): the telemetry client buckets buffered items
    by a caller-supplied `groupKeyOf`, so drop-oldest eviction is naturally
    per-group; the loss rides the next batch's `droppedByGroup`. A terminal ack's
    `rejected` is no longer folded back into the agent's drop counter - that is a
    core-side outcome the core attributes itself, and folding it double-counted
    the loss and (for a bad token) misattributed it to unrelated streams.
  - `@checkstack/ingest-utils`: `IngestBuffer` (drop-oldest mode) now reports
    `droppedByKey` alongside the aggregate `dropped`, so a caller can attribute
    each eviction to the key it belonged to.
  - Core handlers (logstream forward, metricstream forward + scrape) resolve each
    `droppedByGroup` key to its stream - reusing the same token-verdict / target
    -binding lookups the payload uses - and record the loss against that stream
    alone. A key that no longer resolves to a stream (unknown/revoked token,
    unbound target) is left unattributed rather than charged elsewhere.

- Updated dependencies [a74fa01]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [d00e099]
  - @checkstack/healthcheck-common@1.17.0
  - @checkstack/ingest-utils@0.1.0
  - @checkstack/logstream-common@0.1.0
  - @checkstack/satellite-backend@0.9.0
  - @checkstack/signal-common@0.3.0
  - @checkstack/backend-api@0.33.0
  - @checkstack/auth-common@0.14.0
  - @checkstack/cache-api@0.3.19
  - @checkstack/cache-utils@0.3.0
  - @checkstack/common@0.22.0
  - @checkstack/queue-api@0.3.19
