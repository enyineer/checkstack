# @checkstack/anomaly-backend

## 2.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/automation-backend@1.0.1
  - @checkstack/ai-backend-api@1.0.1
  - @checkstack/anomaly-common@2.0.1
  - @checkstack/auth-common@1.0.1
  - @checkstack/automation-backend-api@1.0.1
  - @checkstack/automation-common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/cache-api@1.0.1
  - @checkstack/cache-utils@1.0.1
  - @checkstack/catalog-backend-api@1.0.1
  - @checkstack/catalog-common@3.0.1
  - @checkstack/embed-backend-api@1.0.1
  - @checkstack/gitops-backend-api@1.0.1
  - @checkstack/gitops-common@1.0.1
  - @checkstack/healthcheck-backend-api@1.0.1
  - @checkstack/healthcheck-common@2.0.1
  - @checkstack/notification-backend-api@1.0.1
  - @checkstack/notification-common@2.0.1
  - @checkstack/problems-backend-api@1.0.1
  - @checkstack/problems-common@1.0.1
  - @checkstack/signal-common@1.0.1
  - @checkstack/tips-backend-api@1.0.1
  - @checkstack/triage-backend-api@1.0.1
  - @checkstack/triage-common@1.0.1
  - @checkstack/updates-backend-api@1.0.1

## 2.0.0

### Major Changes

- fe5dedc: Anomaly field sensitivity is a labelled level, and the per-field overrides editor is built on the shared field system.

  - A field override's `sensitivity` is one of `very-high`, `high`, `normal`, `reduced`, `low`, `very-low`, `minimal` (most to fewest alerts) instead of a free multiplier. A number is still accepted on input (older API calls and GitOps files) and read as the nearest level.
  - Stored anomaly templates and assignments move to settings version 2: the `0010_sensitivity_levels` migration converts every stored numeric sensitivity to its level, and version 1 records are also migrated on read.
  - The per-field form is one definition, `anomalyFieldConfigForm` in `@checkstack/anomaly-common`, used by the editor, the AI tools and GitOps. The editor shows each field's effective values, writes only what you change, keeps the relative change floor as a percentage, and shows validation problems on the field instead of in a toast.
  - `x-anomaly-sensitivity` on a result schema is typed as `AnomalySensitivityMultiplier` (`@checkstack/common`), so a plugin default off the level scale is a compile error.

  BREAKING CHANGES:

  - `AnomalyFieldConfig.sensitivity` and `PartialAnomalySettings.sensitivity` are now `AnomalySensitivity` levels, not numbers. Use `sensitivityMultiplier(level)` for the band multiplier and `sensitivityFromMultiplier(n)` to convert an old number.

- fe5dedc: Automations are held to the access of their service account everywhere.

  The built-in steps for incidents, maintenances, health checks, dependencies, systems and problems now check that the service account may change the object they work on. An event only starts or resumes an automation when the account may read what the event is about, and conditions treat state it may not read as unknown. An automation whose service account was deleted no longer runs. The failed step, or **Check an event** on the automation, names the missing permission. When the access cannot be read for a moment, the event is tried again instead of being dropped.

  BREAKING CHANGES:

  - A step fails when the service account may not change the object. Give the account the matching permission, or give its team a role on the object. An object marked private needs the team role.
  - An event starts nothing when the service account may not read what it is about, for example one of the systems it names. Give the account read access to them.
  - The Jira issue triggers need `integration-jira.search_issues.read` on the service account. Add the permission to search Jira issues to one of its roles.
  - An automation whose service account was deleted stops. Pick another account under **Run as**.
  - The triggers for a failed health check and for a numeric threshold need read access to the health check as well as the system. The collected `result` is only part of the event when the account may manage the health check.
  - The SLO weekly digest trigger needs `slo.slo.read`, and lists only systems and objectives the account may read.
  - The on-call changed trigger needs read access to the schedule, and the on-call alert triggers need `oncall.page.read`.
  - The problem triggers need what reading the problem needs: the access rule of its kind or a team role on the object it is about, and read access to its system when it has one.
  - The triggers for the start and end of a maintenance window need read access to the maintenance as well as its systems.
  - The anomaly triggers, and conditions on the state of an anomaly, need `anomaly.anomaly_feed.read`.
  - The SLO achievement trigger needs `slo.slo.read`, or a team role on the system.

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

### Minor Changes

- fe5dedc: Access redesign wave 2: capabilities and operate rules for the domain plugins.

  - Each plugin now exports `<plugin>Capabilities` (catalog, healthcheck, dependency, anomaly, slo, triage) and registers them with `env.registerCapabilities`.
  - New operate rules: `healthcheck.healthcheck.operate` (pause and resume checks), `anomaly.anomaly_feed.operate` (suppress and unsuppress anomalies) and `triage.issues.operate` (acknowledge issues). The latter replaces `triage.acknowledgement.manage`.
  - Pause, resume, suppress, unsuppress, acknowledge and unacknowledge no longer need manage access to the system; read access to the system is enough.
  - `healthcheck.getSystemAssociations` and `getBulkAssignedHealthCheckCounts` need only the health status rule. Check configuration payloads still need configuration read.
  - `anomaly.getAnomalyConfig` and `getAnomalyAssignmentConfig` need health check configuration read.
  - `dependency.listDependencies` is public: the dependency map is part of "View dependencies" and works for guests that hold it. `dependency.map.read` is deprecated and no longer enforced.
  - `triage.getIssues` and `getIssueCount` are public: guests holding "View issues" see current issues of non-private systems, without detail text, owners, acknowledgements or snoozes.

- fe5dedc: Anomaly detection keeps watching, and follows its settings

  - A metric that recovered once is watched again. Before, a new jump or trend of the same value stayed unnoticed.
  - A metric that settled at a new level stays quiet at that level, and alerts again when it leaves it.
  - "Notify" and "Learn from the last" now take effect, for a check and for a single system. A baseline learns from runs spread over the whole period.
  - An exception for a system changes only what it sets. The rest follows the health check, field by field. Overrides keyed by the plain field name (as in the GitOps examples) now apply.
  - A check with several items of one type, such as two HTTP requests, learns each item on its own. Before, their values were mixed.
  - Turning detection off, unassigning or deleting a check, leaving an environment and removing a check item now end the open anomalies nothing measures anymore.
  - When a "Metric anomaly" problem cannot be closed because of a temporary error, Checkstack tries again. Before, it could stay open for good.
  - Your mute of a value now also shows as muted, and can be removed, when the check has several items of that type.
  - Recovered anomalies are deleted after 30 days, as documented.

  After the update, checks with several items of one type learn again for about 24 runs, and a metric that settled at a new level before the update may alert once more.

- fe5dedc: Contribute automation outcomes (purpose-specific triggers and conditions over a target of systems) from the owning plugins:

  - healthcheck: `system_becomes_unhealthy` (param `includeDegraded`), `system_becomes_degraded`, `system_recovers`, with the conditions "System is unhealthy / degraded / healthy". Environment targets match per-environment health slices.
  - incident: `incident_opened` (event, param `minSeverity`), the condition-only `incident_open` ("System has an open incident", param `minSeverity`), `incident_resolved`.
  - maintenance: `maintenance_starts` with the condition "System is in maintenance", `maintenance_ends`.
  - slo: `error_budget_below` (param `percent`, 0-100) with the condition "Error budget is below X%". Every downtime write (open, close, upstream split, orphan close) now runs through the `slo` entity's `handle.mutate`, and the entity now reports a PUBLISHED budget (new `slo_budget_evaluations` table) so a crossing is a real change. A new `open-downtime-budget` job re-evaluates every objective with ongoing downtime every 5 minutes, so a crossing during a long outage fires within 5 minutes. Publishes are serialized per objective with an advisory lock, so concurrent evaluations emit one transition.
  - anomaly: a new reactive `anomaly` entity over the `anomalies` table (system, environment, signal, state, active, severity); the detectors and suppression route their state-changing writes through it. New outcome `anomaly_detected` (param `minSeverity`) with the condition "System has an active anomaly".

- fe5dedc: SLO, anomaly, status page, automation run and GitOps changes now emit the system hub and triage change signal, so the system page and Home refresh live.

  - SLO and anomaly relay their domain signals through `withSystemSituationRelay`.
  - New platform hooks `statusPageHooks.systemReferencesChanged`, `automationHooks.runChanged` and `gitopsHooks.syncEventRecorded`; catalog adapts them in `createPlatformChangeContributors()` (catalog-backend now depends on status-page-backend).
  - Automation actions that write maintenance through the entity handle now invalidate the cache and broadcast `maintenance.updated` (`MaintenanceActionDeps.onChanged`).

- fe5dedc: Contribute the instance-scope embed widget(s): Active anomalies overview and entity section. They cover every system the viewer may read (read in bulk-sized chunks over the viewer's allowed systems, capped), for host overview pages such as the Backstage plugin.
- fe5dedc: Follow what you care about. Notification subscriptions are replaced by one
  Follow control: follow a system, a group, an incident, a maintenance window, a
  health check, a satellite, or everything, choose which alerts (incidents,
  maintenance, health status, anomalies, dependency impact, ...), a minimum
  importance, or mute one thing. A follow on a group covers its systems, a
  system covers its incidents and checks, and every row shows when it is
  covered ("Following via Production"). The Follow button sits wherever the
  thing is shown, and Settings > Notifications > Following lists everything you
  follow.

  Existing subscriptions are converted to follows once, on upgrade, so nobody
  gains or loses a notification.

  Plugins make their notifications followable with `defineNotificationTarget`,
  `createAlertTypeFactory(...).defineAlertType(...)`, the
  `notificationFollowExtensionPoint` (`registerTarget`, `registerAlertType`) and
  `notifyFollowers({ alertTypeId, about: [alertType.about(target, key, { parents })] })`.
  Frontends use `<FollowButton>`, `FollowStatesProvider` and `FollowDetailsSlot`
  from `@checkstack/notification-frontend`.

  BREAKING CHANGES:

  - Removed `getGroups`, `getSubscriptions`, `subscribe`, `unsubscribe`, `getMySubscriptionStatus`, `registerSubscriptionSpec`, `listSubscriptionSpecs`, `resolveSubscriptionInheritance` and `notifyForSubscription` from the notification contract. Use `listMyFollows`, `setFollow`, `unfollow`, `getFollowStates`, `registerAlertType` / the follow extension point, `listAlertTypes` and `notifyFollowers`.
  - Removed `createSubscriptionFactory` / `defineSubscription` and every `*SystemSubscription` / `*GroupSubscription` export. Use the plugin's alert type (`incidentAlertType`, `maintenanceAlertType`, `healthStatusAlertType`, `anomalyAlertType`, `dependencyAlertType`, `satelliteAlertType`, `sloDigestAlertType`).
  - Removed `legacy` / `legacyGroupIdTemplate` from notification targets.
  - Removed `NotificationSubscriptionsManager`, `SubscriptionRow`, `BulkSubscriptionStatusProvider` and `SubscriptionSubControlsSlot` from `@checkstack/notification-frontend`. Use `FollowButton`, `FollowStatesProvider` and `FollowDetailsSlot`.
  - `removeNotificationResource` returns `{ removedFollows }`.

- fe5dedc: GitOps manifests now use `apiVersion: checkstack.dev/v1`, and the part before the `/` is the **namespace** of a kind. Objects are identified by namespace, kind and `metadata.name`, so a plugin's kind can reuse a name such as `System` without colliding with Checkstack's. Every reference names the `apiVersion` of its target.

  The former spelling (`checkstack.io/v1`, `checkstack.io/v1alpha1`, or a reference without `apiVersion`) is deprecated. Objects that are already synced keep syncing without a change and show a warning that names each place and what to write. New objects written that way are rejected by the sync, **Validate YAML**, `gitops.validateManifest` and the AI tools. An object that has synced in the current form is held to it.

  Existing data is migrated automatically. A kind outside Checkstack's namespace shows its namespace in the UI and has its JSON Schema at `/api/gitops/v1/schemas/<namespace>/<Kind>.json`.

  BREAKING CHANGES:

  - A reference is `{ apiVersion, kind, name }`; `entityRefSchema` and `extractEntityRefs` require `apiVersion`.
  - `entityRefTo(kind)` is now `entityRefTo({ apiVersion?, kind })`.
  - `ReconcileContext.resolveEntityRef` requires `apiVersion`; pass the reference's own.
  - `CHECKSTACK_API_VERSION` is `checkstack.dev/v1`.
  - A third-party plugin cannot register a kind in `checkstack.dev`, `checkstack.io` or a subdomain of them. Use a domain of your own. Its kind names no longer have to differ from Checkstack's.

- fe5dedc: Home's problem data names things a person can act on.

  - Anomalies: an unconfirmed ("suspicious") anomaly is no longer a triage issue; `getIssues` counts the systems that have one as `earlySignals: { systemCount, href }` (a new optional `earlySignals` on `TriageIssueSource`, matching the silent notification policy). A confirmed anomaly is ONE issue per health check and environment, titled from the metric ("Response time above normal", "3 metrics unusual") with the detail "observed 412 ms vs normal 300 ms", and `since` is when it started. Anomaly problem titles and summaries use the same human label (the stored problem key is unchanged).
  - `problemHref` on `TriageIssueDraft` / `TriageIssue`: the open problem page of an anomaly or a failing health check, looked up with ONE batched `findActiveMany` per read (new on `ProblemKindHandle`). The link is gated on the problem kind's rule (the anomaly feed rule, the health status rule) instead of `healthcheck.configuration.manage`, so read-only responders get a link.
  - `parseFieldPath` moves from `@checkstack/anomaly-frontend` to `@checkstack/anomaly-common`, with new helpers for units, direction and headlines.
  - Health-check issues always carry `since` (the failing-streak reader is now required; the open problem's start fills a gap).
  - Groups fall back to an editor team when no team owns the system and report `ownerSource: "owner" | "editor" | null`, in one batched read (`auth.getObjectOwners` gains `fallbackToEditors`, and each owner reports its `relation`).
  - `getIssues.outsideScope: { down, degraded } | null` counts the readable systems that are Down or Degraded outside the requested scope.
  - Severity `info` is "Watch" in every description and doc.

- fe5dedc: One hook naming convention, generic resource lifecycle hooks and anomaly hooks.

  Every hook id is `<pluginId>.<noun>.<event>` (core hooks `core.<noun>.<event>`): lowercase, hyphens inside a segment, past-tense event, with a declared `version` and `description`. A public hook lives in its owner's `*-common` or `*-backend-api`; plumbing is marked `internal: true`. `scripts/hook-contract.test.ts` enforces it. Renamed hooks keep the old id in `legacyIds`, so deliveries queued across the upgrade are drained; no hook id is stored in a database table, so no data migration is needed.

  BREAKING CHANGES:

  - Hook ids renamed (old id kept in `legacyIds`): `core.accessRules.registered` -> `core.access-rules.registered`; `auth.user.deleted` -> `core.user.deleted`; `core.plugins.ready` -> `core.plugins.settled`; `core.plugin.deregistering` -> `core.plugin.deregistration-started`; `core.plugin.installing` -> `core.plugin.installation-started`; `core.platform.shutdown` -> `core.platform.shutdown-started`; `notification.delivered` / `notification.failed` -> `notification.delivery.succeeded` / `notification.delivery.failed`; `ai.toolCalled` -> `ai.tool.called`; `gitops.sync.eventRecorded` -> `gitops.sync.event-recorded`; `gitops.sync.providerCompleted` -> `gitops.sync.provider-completed`; `script-packages.changed` -> `script-packages.package.changed`; `script-sandbox.policy-changed` -> `script-packages.sandbox-policy.changed`; `satellite.removed` -> `satellite.satellite.removed`; `problems.problem.flapping` -> `problems.problem.flapped`. Persisted automation trigger ids are unchanged.
  - `satelliteHooks` moved from `@checkstack/satellite-backend` to `@checkstack/satellite-common`.
  - `Hook` gained the required `internal` field (set by `defineHook`).

  Added: `coreHooks.resourceCreated` / `coreHooks.resourceUpdated` (`core.resource.created|updated`) beside `resourceDeleted`, and `emitResourceLifecycle({ emitHook, event, resourceType, ids, changedFields? })`; `anomaly.anomaly.detected` and `anomaly.anomaly.cleared` (with the `anomaly.detected` / `anomaly.cleared` automation triggers); `scripts/resource-lifecycle-emission.test.ts` fails unless every team-scoped resource type emits all three lifecycle events. See the new Hooks reference page.

  Transactional outbox: a hook declared `outbox: true` (`core.resource.created|updated|deleted`, `incident.incident.*`, `maintenance.window.*`, `anomaly.anomaly.*`) is recorded in a new platform table `hook_outbox` (core backend migration 0006) by `emit` (inside the caller's transaction when `emitHook({ tx })` / `emitResourceLifecycle({ tx })` is given) and relayed to the bus with at-least-once retry, leased per row so each is relayed once per cluster. Emitters no longer throw after a committed write and the log-and-swallow wrappers are gone. `created` and `updated` are durable like `deleted`.

- fe5dedc: Adopt the `instanceAccess` union and the `listFilter` read scope.

  Every list and search that used the `listKey` post-filter (34 endpoints) now applies the caller's read scope inside its query, so pages and totals count only readable rows. Health-check and dependency bulk reads keyed by system id (`getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHeartbeat`, `getBulkSystemHealthMatrix`, `getBulkWarnings`) now authorize on `catalog.system` read instead of a type nobody holds grants on, so team-scoped callers see their systems. Redundant `registerAccessRules` calls are gone (the router registers the rules its contract uses). The scaffold templates use the new API. Rule ids and persisted grants are unchanged.

- fe5dedc: Contribute triage issue sources instead of ai-backend system-signal contributors. SLOs (gated per objective), incidents (gated per incident; severity critical/major/minor maps to critical/error/info), maintenances (info, gated per window), anomalies (one per field), dependencies (one per affected upstream), log/metric/trace streams (spikes, scrape failures, series caps and error spikes, gated per stream) and failed automation runs (last hour, cleared by a later success, gated per automation) each report their own issues. Incidents, maintenances and automations also contribute "My tasks" for the people who can manage them: incidents without an update for an hour, maintenances starting within 24 hours, and automations that failed in the last 24 hours. `slo-common` now exports `deriveSloSignal`. The ai-backend dependency was removed from the slo, anomaly and dependency backends.

  State and scale: every source derives from the plugin's existing Postgres tables (no new tables or migrations) and triage caches the result on the shared platform cache. Automation issues are not change-notified, so they refresh within the 15 s cache TTL.

- fe5dedc: Contribute to the system hub: scheduled and running maintenance (with the `maintenance` status while running) and maintenance activity, broadcasting `catalog.system.situation_changed` with every `maintenance.updated`; downstream reach (systems that depend on this one, up to three hops, unreadable ones only counted); breaching and at-risk SLOs; and confirmed, unsuppressed anomalies.
- fe5dedc: Add the Monitors > Anomalies page at `/anomalies` with Detected and Rules tabs and a landing count. New reads: `listAnomaliesPage` (keyset-paged feed), `getAnomalyCounts` and `listAnomalyRules`, each with `meta.ai`, plus anomaly tuning guidance for agents. A new index backs the paged feed.

  State and scale: all reads come from the existing anomaly tables in Postgres; no new state.

- fe5dedc: Sentence-case the backend-registered display names that users see: automation trigger, action and event names ("Create incident", "System created"), health-check strategy, collector and chart metric names ("Avg response time"), access-rule descriptions, notification group titles and email action labels. The fallback label for an unannotated collector field is sentence case too. The public status page hero and status rows show the status as glyph plus word instead of a coloured stripe or tinted fill. A new unit test (`scripts/check-display-name-case.test.ts`) fails when a backend registers a Title Case display name.

  Upgrade notes (not a breaking change to any package API):

  - display text only; ids, keys and stored values are unchanged. Anything that matches on the old display text (for example automation action names such as "Create Incident", collector names or chart labels) must use the sentence-case text.

- fe5dedc: Report monitoring trouble as problems, each with an evidence renderer and a per-kind read gate.

  - `anomaly.metric-anomaly`: one problem per system, environment, check, metric and anomaly kind. Readable with the anomaly feed rule AND read access to the system. Replaces the direct anomaly notifications; suppressing closes the problem and unsuppressing reopens it. Recovery 10 min.
  - `slo.breach`: one problem per objective, opened when the error budget is used up, recovery 1 h. New **SLO breached** alert type about the objective's system. Deleting an objective deletes its problems.
  - `satellite.offline`: one problem per satellite, recovery 2 min; satellite readers are told without a follow. Replaces the connect and disconnect notifications (a flapping link now sends one "flapping" message).
  - `logstream.error-spike` and `tracestream.error-spike` (quiet close after 15 min) and `metricstream.scrape-failing` (closes 5 min after a successful scrape), with new `<plugin>.stream-alerts` alert types about the stream's linked systems.

- fe5dedc: Problem stories for the metric anomaly, SLO breach, log error spike, trace error spike, metric scrape failing and telemetry source failing kinds: a plain-language headline naming the real subject, findings grouped by symptom, facts with units, and links resolved by the owning frontend plugins (catalog, anomaly, slo, logstream, tracestream, metricstream, telemetry), hidden when the viewer cannot read the target. The telemetry evidence shows the source type's display name (new `telemetrySourceType` display-name namespace), and the anomaly evidence shows the metric's name instead of its collector path.

  BREAKING CHANGES:

  - `@checkstack/logstream-backend`: `logSpikeProblemReport` requires `linkedSystemIds`; pass the ids of the systems the stream is linked to.
  - `@checkstack/tracestream-backend`: `traceSpikeProblemReport` requires `systemIds`; pass the ids of the systems the stream is linked to.
  - `@checkstack/metricstream-backend`: `scrapeProblemReport` requires `systemIds`; pass the ids of the systems the stream is linked to.
  - `@checkstack/telemetry-backend`: `TelemetrySourceProblemRow` requires `sourceTypeName`; pass the source type's display name, or null.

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

- fe5dedc: Anomalies show readable names for every measurement (for example "Response time" instead of `latencyMs`), state deviations in the measurement's own unit, use a table with phone cards, show the time picker, and say "Not set up yet" on the Monitors card when there are no health checks.
- fe5dedc: Migrate the `anomaly` entity (now a `defineEntityType`) and the "Anomaly detected" outcome to the typed automation registries (`defineOutcome`). Persisted ids are unchanged.
- fe5dedc: Anomalies look the same on the system page and on the Anomalies page, and say in words what is unusual.

  - The Anomalies tab of a system uses the table of the Anomalies page. Nothing overlaps on a phone, and "Mute" and "Ignore" are always visible instead of only on hover, which a touch screen does not have.
  - Values have a unit and stand next to the usual value: "Response time is unusual: 720 ms, usually about 300 ms". Stored field names such as `latencyMs` and standard deviations are gone from these texts.
  - The views are called Open, Possible, Ignored and History, each with one sentence that says what it lists. Open lists and counts confirmed anomalies only. Old links to a view still work.
  - "2 open" in the anomaly settings of a check counts what the list behind it shows. It counted unconfirmed values too.
  - "Suppress" is now "Ignore" in the app. The names in the API did not change.
  - The settings of a check use plain words, fit a phone, and the button that resets a value is no longer a button inside another button.

  BREAKING CHANGES:

  - `describeAnomalyObservation` is no longer exported from `@checkstack/anomaly-common`. Use the new `describeAnomalyReading`.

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

- fe5dedc: GitOps 1.0 contract freeze: a new `@checkstack/gitops-backend-api` package holds everything a contributor imports, and repository hosts become plugins.

  - New `@checkstack/gitops-backend-api`: `entityKindExtensionPoint` and its narrow handle `GitOpsKindExtensionPoint`, the definition types (`EntityKindDefinition`, `EntityKindExtensionDefinition`, `ReconcileContext`, `KindDocsInput`, ...), `gitopsProviderTypeExtensionPoint` with `GitOpsProviderType`, the `Scraper` types and `gitopsHooks`. Kinds' docs, label and descriptions take `Text`. `ReconcileContext.logger` is the platform `Logger`.
  - New plugins `gitops-github` and `gitops-gitlab` (`@checkstack/gitops-github-backend`, `@checkstack/gitops-gitlab-backend`) contribute the GitHub and GitLab provider types, their scrapers and their own source-link builders. The platform ships no built-in host.
  - A provider type declares its `icon` (any `IconName`, including the `Github`/`Gitlab` brand marks) and its own `sourceUrl`; the provider list returns `typeIcon`. `ProviderTypeIcon` no longer hardcodes hosts.
  - Provider type ids are plugin-qualified (`gitops-github.github`, `gitops-gitlab.gitlab`, `backstage.import`). The new gitops migration `0007` rewrites stored provider rows and adds `providers.config_version`; a provider type may declare `storedConfig` (a `Versioned`) and rows older than its version are migrated on read. A duplicate type throws naming both plugins and a type leaves with its plugin.
  - An extension namespace that shadows a field of the base kind's own spec now throws instead of silently replacing the field.

  BREAKING CHANGES:

  - `@checkstack/gitops-backend` exports no contract any more: `entityKindExtensionPoint`, `gitopsProviderTypeExtensionPoint`, `gitopsHooks`, `GitOpsProviderType`, `GitOpsProviderPreviewArgs` and the re-exported definition types moved to `@checkstack/gitops-backend-api`.
  - `EntityKindRegistry` (gitops-common) is replaced by `GitOpsKindExtensionPoint` in `@checkstack/gitops-backend-api`; `EntityKindDefinition`, `EntityKindExtensionDefinition`, `ReconcileContext`, `KindSpecIssue`, `KindDeleteFn`, `KindDeletion` and `SpecSchemaDocumentation*` left gitops-common.
  - `gitopsProviderTypeExtensionPoint.registerProviderType(type)` is now `register(type)`; the stored provider type id is `<pluginId>.<id>`. `GitOpsProviderType.secretFields` is removed (secret fields are read from the form's `secret` fields), `label` and `description` are `Text`, and `preview` returns a plan object.
  - `deriveSourceUrl`, `githubProviderForm` and `gitlabProviderForm` are removed from `@checkstack/gitops-common` (each host plugin owns its form and link builder). `providerTypeInfoSchema` gains `icon`; `listProviders` gains `typeIcon`.
  - The `Scraper` types left `@checkstack/gitops-backend`.

- fe5dedc: Status-page and embed 1.0 contract freeze: two new `*-backend-api` packages hold everything a contributor imports, and the closed vocabularies (binding kinds, subscriber categories, mention types) are declared by the contributing plugins.

  - New `@checkstack/status-page-backend-api`: `defineWidgetType`, `statusWidgetTypeExtensionPoint`, `WidgetTypeDefinition`, `WidgetResolveContext`, `NO_WIDGET_BINDING` and `statusPageHooks`. The registry and routes stay in `@checkstack/status-page-backend`.
  - New `@checkstack/embed-backend-api`: `defineEmbedWidget`, `widgetExtensionPoint`, `entityLinkProviderExtensionPoint`, the provider and widget types and `chunkIds`. The registries stay in `@checkstack/embed-backend`.
  - A widget binding is an open string (`"none"` or any kind the plugin defines). A subscriber category is declared by the widget (`subscriptionCategory: { id, label, defaultEnabled? }`), stored as `<pluginId>.<id>` and mapped to a notification by its source plugin, so there is no closed list and no source-to-category table. The public page returns the categories its own blocks feed (`subscriptionCategories`) and the builder shows their labels from `listWidgetTypes`.
  - A widget declares the public detail kind its mentions link to (`detailKind` next to `mentionType`); `resolvePublicMentions` echoes it, so the public frontend keeps no mention-type table.
  - `WidgetResolveContext.cache` takes `{ key, loader }` and the context gains `locale`, `now` and `signal`. Embed widgets resolve with `locale`, `signal` and `principal`. A widget's public DTO has a `dtoVersion` (default 1) that every resolved status-page block and every embed envelope carries.
  - The status-page access parent is one declared value (`statusPageParentResource` in status-page-common) read by the inheritance, the audience sink and the edit-time gate; `system-gate.ts` holds no literal. A widget id namespace other than the plugin's own is accepted only for the plugins on the declared alias list (`WIDGET_ID_NAMESPACE_ALIASES`), so a plugin can no longer squat `statuspage.*`. `rendererRemote` must be an npm package name.
  - Embed widgets: `title`/`description` take `Text`, `dataSource` is optional provenance whose procedure is validated as a qualified id owned by the contributing plugin. Entity-link providers answer with generic `subjects` (`{ type, id, name?, bound, readable }`) and build the "Open in Checkstack" link with the async `openUrl({ subject })`.
  - Data migration `0010_qualify_subscription_categories` rewrites stored subscriber categories (`incident` -> `incident.incident`, `maintenance` -> `maintenance.maintenance`, `health` -> `healthcheck.health`); idempotent, NULL ("every category") is untouched.

  State and scale: widget and entity-link registries are code-backed per-pod registries (every pod loads the same plugins); the stored values (page layouts, subscriber categories) live in Postgres, so a read returns the same answer on every pod.

  BREAKING CHANGES:

  - `@checkstack/status-page-backend` no longer exports `statusWidgetTypeExtensionPoint`, `defineWidgetType`, the widget types or `statusPageHooks`; import them from `@checkstack/status-page-backend-api`. `@checkstack/embed-backend` no longer exports `defineEmbedWidget`, `widgetExtensionPoint`, `entityLinkProviderExtensionPoint`, the provider/widget types or `chunkIds`; import them from `@checkstack/embed-backend-api`.
  - `WidgetTypeRegistry.register` and `WidgetRegistry.register` take one object (`{ definition, pluginMetadata }`, `{ registration, plugin }`).
  - `WidgetBindingKind`, `SubscriptionCategory` and `SubscriptionCategorySchema` are open strings; `SUBSCRIPTION_CATEGORIES`, `SUBSCRIPTION_CATEGORY_LABELS`, `DEFAULT_SUBSCRIPTION_CATEGORIES` and `sourcePluginIdToCategory` are removed; `clampSubscriptionCategories` takes `{ raw, available }`. A widget's `subscriptionCategory` is an object, not a string.
  - `WidgetResolveContext.cache(key, loader)` is `cache({ key, loader })`; the context requires `locale` and `now`. `EmbedWidgetResolveContext` requires `locale`.
  - `resolvePublicMentions` returns `detailKind` per reference; a widget with `mentionType` but no `detailKind` never links. The frontend `BuildDetailHref` takes `kind: string` and may return `undefined`.
  - `PublishedStatusPage` gains `subscriptionCategories`; resolved blocks and embed envelopes gain `dtoVersion`. The embed `dataSource` is optional.
  - `EntityLinkResolution` has `subjects` instead of `boundSystemIds`, `readableSystemIds` and `systemNames`; `EntityLinkProvider.urlFor` is replaced by the async `openUrl`.
  - A plugin registering a status-page widget under a foreign `idNamespace` that is not on the alias list, and an embed widget whose `dataSource.procedure` belongs to another plugin, now throw at registration.

### Patch Changes

- fe5dedc: Anomaly reads are scoped to the systems the caller can read, and suppress/unsuppress need manage on the system.
- fe5dedc: System hub sources now require the feature's own read rule (or a team grant on the system) in addition to system read. A source the caller may not read is reported in `coverage.inaccessibleSources`. Platform change contributors are marked `delegated`.
- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: Access checks over many items are complete, and bulk actions respect privacy.

  - A bulk delete, resolve or close leaves out private items the caller has no team role on, also for a holder of the global rule, exactly as the action on a single item does. They are reported as forbidden.
  - Lists of more than 500 items no longer come back empty: the access check asks in parts.
  - When the access check itself fails, the call now fails with `SERVICE_UNAVAILABLE` instead of answering as if nothing were there. This includes every list a team can see parts of. `context.auth.listAccessibleObjectIds` and `context.auth.resolveReadScope` throw in that case, and so do the shared helpers `filterReadableObjectIds` and `filterCatalogIdsForCaller`. Run history, SLOs, dashboards, anomalies, incidents and maintenances of a system therefore show an error instead of an empty list.
  - A request that names many systems is checked in one step instead of one call per system. Repeated ids count once, and a request that names more than 10,000 is refused.

- fe5dedc: Always clean up after a deleted system: its checks, SLOs, dependencies, dashboards, on-call attachments and stream links are removed even when the instance stops right after the delete. Plugins subscribe with the new `onCatalogResourceDeleted`.
- fe5dedc: GitOps manifests remove what they no longer list:

  - A `Healthcheck` without `collectors` now loses the collectors it had, together with their rules. Before, the old collectors kept running.
  - `healthchecks: []` on a `System` unassigns every check, as the reference already said. Leaving `healthchecks` out still keeps the assignments as they are.
  - `anomaly` on a `System` works the same way: exceptions that are no longer listed are removed, and `anomaly: []` removes them all. If you set an exception in the UI for a system whose manifest has an `anomaly` list, add it to that list.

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

- fe5dedc: Plugins can close a problem that nothing watches anymore.

  The problem handle has two new methods: `closeActive({ key, reason, story? })` closes the open problem of a key at once and keeps the reason, and `listActiveKeys()` returns the keys of all open problems of the kind.

  A problem closed this way does not count as recovered. When you pause a failing health check and it fails again after you resume it, a new problem opens, sends its "opened" message and pages on-call, instead of the old problem coming back as "On and off". The same is true when you turn anomaly detection off and on again: the problem now closes at once and the next anomaly is a new problem.

- fe5dedc: Embedded widgets still load when a system description, a problem title, a check name or the tags of a dashboard are long. The text is shortened. For plugin authors: `clipLabel` does this for any widget text.
- fe5dedc: Freeze the automation extension contract for 1.0.

  New package `@checkstack/automation-backend-api` holds every extension point, `define*` helper, definition type and hook; `@checkstack/automation-backend` is the plugin only (it exports just the template test harness) and re-exports nothing.

  BREAKING CHANGES:

  - Import the automation contract from `@checkstack/automation-backend-api` instead of `@checkstack/automation-backend`. `automationRegistriesRef`, `automationArtifactStoreRef` and the registry types are no longer exported.
  - Trigger callbacks take one object: `contextKey({ payload })`, `evaluateConfig({ payload, config })`, `projectPayload({ payload, config })`, and may be async. Entity trigger specs' `contextKey` follows.
  - The platform no longer ships `automation.numeric_state`. The health-check plugin contributes `healthcheck.numeric_state` (built with the new `defineNumericStateTrigger`); stored automations, runs, waits and dwell timers are rewritten by migration 0020 and GitOps files by a definition upgrade. The former id stays an alias (`TriggerDefinition.aliases`).
  - Template filters are qualified: `FilterDefinition` is `{ id, filter({ value, args }), ... }` and templates write `{{ x | <pluginId>.<id> }}`. The template engine parses dot-qualified and hyphenated filter names after a pipe.
  - `ArtifactTypeDefinition.label` / `description` are `Text`; its `schema` is a `Versioned` (a bare zod schema passed to `defineArtifactType` becomes version 1). Artifact rows record `schema_version` (migration 0020); older rows are migrated when consumed.
  - `TriggerDefinition.payloadSchema` accepts a `Versioned`; runs and dwell timers record the payload version (migration 0021) and old dwell snapshots are migrated before they fire. `defineEntityType` takes `stateVersion`, recorded on `entity_transitions`.
  - `ActionResult.error` is `string | { message, code?, retryable? }`; new `externalUrl`, `artifacts` (with `producedArtifact`) and `ActionDefinition.alsoProduces`, `effect`, `timeoutMs`, `idempotent`, `aliases`.
  - `TargetDimension` is an open id: the four built-ins keep their short ids, any other dimension is qualified by its plugin and its ids live under `target.extra`. `TARGET_DIMENSIONS` is now the built-in list; use `selectionIds` / `selectionDimensions`.
  - `EntityRefKind` is any qualified kind; the run subject kinds are declared as `RUN_SUBJECT_KINDS`. `OutcomeAnchor.subjects`, `OutcomeSpec.aliases` / `docsUrl` / `since`, `keywords` are `Text`.
  - An entity kind must name its owning plugin (`incident`, `catalog-system`, `<plugin>.<noun>`).
  - Hook `automation.run.announced` is now `automation.run.changed` (old id drained through `legacyIds`). `Hook` gained `version`, `description`, `legacyIds`.

- fe5dedc: Migrate to the typed-object foundation helpers (`emitHook`, `onHook`, `eventBus`, `signalService`, `notFound`, `withScopedTransaction`, `rpcClientAs`, `withConfigMeta`, worker `enqueue`/`handler`) and the bound `coreServices.eventBus`; integration frontends no longer read `hasConnectionSchema`.
- fe5dedc: Migrate to the 1.0 backend-api surface: import zod from `"zod"` (with `zod` as a runtime dependency), call the `env` and `rpc` registration methods with typed objects, take privileged services from `hostServices`, and use the new resource-resolver, extension-point and pinned-artifact shapes. No behaviour change.
- fe5dedc: The baseline analyzer reads stored run results with a schema instead of casting them, field by field, so a run with a malformed field still contributes its other fields.
- fe5dedc: The phone call assistant answers faster and tells the right time.

  - It reads the situation of the system, the problem and who is on call before it answers, so most questions take one model request. A read tool takes part by declaring `callAssistantFacts` in its `ai` metadata.
  - It is told the current time, and lookup results say how long ago something happened and the local time of the person called. Set your time zone in the phone channel settings.
  - It no longer adds "Anything else?" to an answer that ends with a question, and it says statuses in natural words.
  - A notification can carry `references` and a `timeZone` for channels that look things up.

- fe5dedc: Live updates sent to all signed-in browsers now carry only ids. Pages read the changed data through the API, which checks access.

  BREAKING CHANGES:

  - The anomaly `baseline_updated` and `trend_detected` signals no longer have `fieldPath`. Read the anomaly or baseline through the API.
  - The log, metric and trace stream `activity` signals carry only `streamId`; `linesDelta`, `worstBand`, `datapointsDelta` and `spansDelta` are removed.
  - The stream `important_event` signals no longer have `type`. Read the events through the API.
  - The queue lag signal no longer has `pending` or `severity`. Call `getLagStatus`.
  - The script package audit signal no longer has `lockfileHash` or `total`. Read the audit state.

- fe5dedc: Triage issue kinds are contributed by the owning plugins. Each source declares its kind with `defineTriageIssueKind` (label, verdict reason, primary action, and the kinds it `demotes` or `absorbs`), and triage applies maintenance demotion and incident folding from those relations. Served issues carry `kindLabel`, `kindReason` and `primaryActionLabel`.

  BREAKING CHANGES:

  - `TriageIssueKindSchema` is an open snake_case id instead of a closed enum. Existing kind values are unchanged.
  - `TriageIssueSource.kind` (and `createLinkedStreamTriageSource`'s `kind`) is a `TriageIssueKindDefinition` from `defineTriageIssueKind`, not a string.
  - `applyMaintenance` and `foldIntoIncidents` are replaced by `applyDemotions` and `applyFolding`, which take the declared kinds.
  - `TriageIssue` requires `kindLabel` and `kindReason`. `verdictReason` reads `kindReason`.

- fe5dedc: Dead-code cleanup with no public API change: drop package dependencies the package never imports (for example unused `zod`, `hono`, `@orpc/*`, `@checkstack/queue-api` and cross-plugin backend entries), remove internal helpers and type aliases with no caller, and wire previously duplicated literals to their named constants.
- fe5dedc: Register resources with `env.registerResource`: the access rules, the resource resolver and the inheritance edge are declared together, and the read rule id of a resolver is derived instead of repeated. No behaviour change; persisted rule ids, resource types and grants are identical. Catalog group and environment resolvers now also carry a read rule id.
- fe5dedc: Import the catalog, health check and dashboards contracts (`systemHubExtensionPoint`, `healthCheckHooks`, `dashboardBlockExtensionPoint`, the snapshot reader types, the entity kind ids) from the `*-backend-api` contract packages and drop the dependency on the catalog, health check and dashboards backends. Domain backends are now leaves, enforced by `bun run check:dependency-direction` and the `checkstack/no-cross-domain-backend-imports` ESLint rule.
- fe5dedc: Add an Early signals view to the Anomalies page (`?view=early`): unconfirmed, suspicious readings only, with a count and a short explanation. Home's "systems have early signals" link now opens it, filtered to the system when there is one.
- fe5dedc: Fix: the embed widgets of this plugin read record data with the service client, so a viewer of a readable system also saw records Checkstack's own UI hides from them (for example a team-private incident or maintenance window, or a problem of a kind they may not read). They read as the viewer now, so the plugin's own read filter applies.

  `anomaly.activeOverview` narrows to the request's environment. A viewer without the anomaly read rule is denied rather than shown an empty list.

- fe5dedc: "Check an event" works for every trigger when you pick a system.

  Incident and maintenance triggers always answered that the system "has nothing that this trigger could check", because the system's id was used as the id of the incident. The check now looks at the newest incident, maintenance window, anomaly or SLO of the system, and its messages name the system instead of showing an id. The editor also says "maintenance window", "anomaly" and "SLO" where it said "system".

  BREAKING CHANGES:

  - Every automation outcome must declare `latestInstanceFor({ systemId, environmentId })`. Return the entity id to check for a system, or `undefined` when there is none.

- fe5dedc: Document every GitOps kind and extension (summary, description, complete and minimal examples, references, apply semantics, per-field descriptions). Health check strategy and collector configs and system dependencies are now checked by the manifest validator with the same strict rules as a sync.
- fe5dedc: GitOps writes of satellites, system dependencies and anomaly settings use the same write path as the API. Deleting a satellite (either way) now removes its problems, emits `satellite.removed` so health checks drop the satellite, and broadcasts it offline; notification follow resources stay in sync. GitOps and automation dependency changes fire the dependency triggers and history, broadcast and release grants on delete. GitOps anomaly settings invalidate the anomaly and baseline caches.
- fe5dedc: Messages no longer show a record's id. Errors, dry-run summaries and confirm cards say the record's name where it is at hand, and else say it without the id ("This system no longer exists."). The id stays in the error's `data` or `cause` and in log lines.

  - `notFound({ what, id })` now reads "This <what> no longer exists." and carries `data: { id }`.
  - A dependency that would close a circle reports the systems as `data.systemIds` (`DependencyCycleErrorDataSchema`) instead of inside the message.
  - A maintenance window that an automation creates without a title is named after its system.
  - New: `noLongerExistsText({ thing })` in `@checkstack/common`.

- fe5dedc: Notifications say whether they report that something is over (`stage`), so a channel that leaves recoveries out can tell. Nothing else about these messages changed.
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

- fe5dedc: User-facing text uses American English throughout (canceled, color, behavior, labeled, catalog). Stored status values keep their spelling.
- fe5dedc: Migrate every call site to the one-object queue and cache signatures (`queue.enqueue({ data, options })`, `consume({ consumer, options })`, `scheduleRecurring({ data, options })`, `cancelRecurring({ jobId })`, `cache.get({ key })` / `set({ key, value, ttlMs })`, `CachedScope.wrap({ key, loader })`, `invalidate({ key })`, `invalidatePrefix({ prefix })`, `onError({ op, error })`) and the matching test fakes. No behaviour change.
- fe5dedc: Prepare the listeners and workers for a queue that retries and delivers to every pod.

  - An event that is delivered twice starts an automation once, and counts once in a trigger window.
  - Cron and interval triggers follow their automation as soon as it is saved, enabled, disabled or deleted, without a restart. A tick starts only the automation it belongs to (it started every enabled automation with the same kind of time trigger), and a pod that shuts down no longer cancels the schedules of the others. Existing schedules are kept.
  - One automation with an invalid time trigger no longer keeps the platform from starting.
  - A check result is evaluated for anomalies by one pod instead of all of them.
  - On-call: a failed problem lookup no longer drops the page, and a page whose pod died before anyone was notified is notified when the event is delivered again.
  - On-call: two people who press "escalate" at the same moment move the page on once. Before, both presses could count when the clocks of two pods differed.

  BREAKING CHANGES:

  - `onEntityChanged` requires `delivery`, and a work-queue handler that throws is retried. Name the mode, and make the handler idempotent.
  - The teardown a trigger's `setup` returns gets `{ reason }`. Leave shared state alone when it is `"shutdown"`, and release it when it is `"removed"`.
  - A trigger's `setup` runs again when its automation changes, and `fire` starts a run of that automation only. Make `setup` idempotent.

- fe5dedc: Nobody is told about the past after a downtime or an upgrade.

  Work that was due while no instance ran, or that an earlier release left in Redis, used to run whenever it was found. Now messages, on-call pages and automations about something more than an hour old are left out (a phone call after 15 minutes, "recovered" and held digests after a day). Cleanups and syncs always run. A problem that is still there is reported as soon as a check confirms it. Automation runs whose next step is that late end as failed and say why. The queue page shows what was left out in the last week.

  BREAKING CHANGES:

  - `staleAfterSeconds` is required on `registerWorker`, on `onHook` and `eventBus.subscribe` with `mode: "work-queue"`, and on `onEntityChanged` with work-queue delivery. Use `OUTWARD_STALE_AFTER_SECONDS` for work that tells somebody or starts something, `"never"` for cleanups.
  - A queue backend sets `dueAt` on `QueueJob` and `PendingJob`. Keep it across retries and moves.
  - Implementations of `QueueManager` add `recordSkippedJob` and `listSkippedJobs`.

- b70153d: The system page and the system preview now say when a source such as health
  checks could not be read, instead of looking as if nothing were wrong. Every
  source names itself: the situation and activity `coverage` carry
  `sourceLabels`, and `reach.failedSources` names the failed sources behind the
  "Used by" list. The AI tool `catalog.getSystemSituation` tells the assistant to
  say the same.
- fe5dedc: A rolling update from 0.149.0 no longer disturbs the replicas that still run the old version. State thresholds and anomaly settings stay stored in the form those replicas read, so they keep running checks with their own thresholds, and they no longer detect anomalies with the default settings for checks where you changed or switched off detection.
- fe5dedc: Fix: deleting a catalog system left it behind in other plugins. Maintenance windows kept the deleted system id as a target (the window now drops it, like an incident does, and a forward-only migration removes ids that already dangle), and anomaly detection kept the system's anomalies, baselines, per-assignment overrides and notification mutes (all removed now). A guard test lists every plugin that stores system ids and requires each to handle the deletion or say why it does not.
- fe5dedc: Scripts, pipelines and SDK clients written for Checkstack 0.x keep working. The unversioned paths (`/api/<plugin>/...`, `/rest/<plugin>/...`) answer the way 0.x did: a renamed procedure is still found, a renamed input field is still understood and a response still holds the fields it had. A procedure whose feature is gone answers `410` with what to use instead. The versioned paths (`/api/<plugin>/v1/...`) are unchanged.

  - New in `@checkstack/backend-api`: the `LegacyApi` type with `legacyRename`, `legacyInputFields`, `legacyBareId`, `legacyOutput`, `legacyWholeList` and `legacyGone`, passed as `rpc.registerRouter({ router, contract, legacyApi })`.
  - A test compares the recorded 0.149.0 contracts with the current ones, so a difference cannot ship without a translation.

- fe5dedc: Administrators are told in the app what an upgrade changed for their instance. A single line appears once after the upgrade and leads to the list under Settings > Platform > Updates, section "What changed". Each administrator dismisses it for themselves. Only what affects the instance is listed, and an entry that needs a change in another system, such as an identity provider that sends a new identity at every SAML sign-in, says exactly which.

  - New package `@checkstack/updates-backend-api` with `upgradeNoticeExtensionPoint`: a plugin contributes an entry with the release that made the change, a title, a text, a link and an optional condition.
  - New procedure `updates.getUpgradeSummary` (platform administrators).
  - An instance that was installed on a 1.0 candidate is told only what needs an action, not how 0.x behaved. The new service procedure `auth.hasPeopleFromBeforeAccessModel` tells the two apart.

- fe5dedc: Limit two lists to what the caller can read.

  - `anomaly.listAnomalyRules` lists per-system exceptions and open anomaly counts only for systems the caller can read; a check listed only because of an unreadable system is omitted.
  - `listStreamsForPicker` (log, metric and trace streams) lists only the streams the caller can read; team-private streams no longer appear for a global reader without a team role, and a creator-only caller gets an empty list.

  `@checkstack/backend-api` adds `resolveCallerReadScope({ context, rule })`, the `listFilter` read scope for handlers gated another way (e.g. `{ by: "type" }`).

- fe5dedc: Hide team-private objects from every per-system read. `maintenance.getMaintenanceWindowsForRange` returned team-private maintenances (with title and description, completed history included) to any reader of the system and to anonymous callers; it now filters them like its sibling reads. The same leak is fixed in `slo.getObjectivesForSystem`, `slo.getBulkObjectivesForSystems`, the SLO system hub panel (team-private SLOs), `healthcheck.listSystemChecks` (`getSystemConfigurations`, team-private checks) and `anomaly.getAnomalyAssignmentConfig` (the override of a team-private check now reads as `null`). `slo.getAchievements` follows the system's readability like `getRecentMilestones`.
- fe5dedc: Labels and descriptions on plugin definitions (routes and IA, settings pages and sections, slots, registry definitions, access resources, rules and capabilities, tour chapters, dashboard blocks, GitOps spec docs) are now `Text`: a plain string or a `MessageRef` made with the new plugin-scoped `defineMessages`. Adds `resolveText`, `resolveOptionalText` and `isMessageRef` to `@checkstack/common` and `useText` / `TextResolverProvider` to `@checkstack/frontend-api`. Consumers (sidebar, breadcrumbs, command palette, settings search, tour, API and AI output) resolve Text; persisted ids and API output stay unchanged. The incident, maintenance, catalog and navigation plugins declare their labels with `defineMessages`. The docs index is regenerated for the new Translatable labels sections.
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

- fe5dedc: The story of a problem carries typed values. A time follows the clock of the reader, and a problem says "getting worse" only when a value says so. The steps of the timeline read as sentences ("Again, 3 times so far", "From warning to critical", "Ada is handling it"). `listProblems` takes `search`, which looks at the title and at the name of the system. A run explanation says which way a measured value breaks its rule (`measured`).

  Problems that are already stored stay readable: a value that was saved as text shows as it is.

  BREAKING CHANGES:

  - A reporter sends a fact as `StoryFactInput`, whose `value` is a `MeasuredValue` or text. A stored `StoryFact` keeps the text in `value` and has the typed value in the new, optional `measured`; `storyFactValue` returns the better one. The values in `StoryDiff` are a `MeasuredValue` or text: show them with `formatMeasuredValue` from `@checkstack/ui`.
  - `StoryDiff.trend` is absent when nothing measured tells whether a problem got worse or better. It was "same" before. Set `worseWhen` on a fact to give it a trend.
  - The `note` of the problem events has new texts. Automations that compare `trigger.payload.note` with an old text need the new one, or better `trigger.payload.severity` and `trigger.payload.flapCount`.
  - The state `flapping` is called "On and off" on screen. The value in the API is the same.

- fe5dedc: A check's run history lives under Monitors > Health checks (`/health-checks/:configId/systems/:systemId`). The old `/systems/:systemId/health-checks/:configurationId` and `/healthcheck/history/...` links redirect.
- fe5dedc: One run-verdict vocabulary everywhere: Passed, Degraded, Failed and Transport failure for runs, Up and Down for status, and "On track" for SLOs.
- fe5dedc: Automation outcomes take optional `keywords` (synonyms users search for), served on `OutcomeInfo` and shown to the assistant as "Also called"; outcome descriptions are one plain sentence. The automation editor leads with General, keeps execution and concurrency under a collapsed Advanced card, and shows definition issues only after a save attempt on a new automation.
- fe5dedc: Times, durations, file sizes and names read the same on every page: "5 min ago", "1 min 30 s", "12.4 MB", the 12 or 24 hour clock of the viewer. Every background job of the platform has a readable name in the job table, and every kind of thing has a proper plural.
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

- fe5dedc: The anomaly and health status triage sources gate team-only callers on READ access to the system, so a team role on a system reveals its anomalies and status issues. Contract comments describe the Responder role for suppress and acknowledge.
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

- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/backend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/anomaly-common@2.0.0
  - @checkstack/triage-common@1.0.0
  - @checkstack/catalog-common@3.0.0
  - @checkstack/automation-backend@1.0.0
  - @checkstack/auth-common@1.0.0
  - @checkstack/automation-common@1.0.0
  - @checkstack/gitops-common@1.0.0
  - @checkstack/healthcheck-common@2.0.0
  - @checkstack/notification-common@2.0.0
  - @checkstack/ai-backend-api@1.0.0
  - @checkstack/signal-common@1.0.0
  - @checkstack/updates-backend-api@1.0.0
  - @checkstack/notification-backend-api@1.0.0
  - @checkstack/problems-common@1.0.0
  - @checkstack/embed-backend-api@1.0.0
  - @checkstack/automation-backend-api@1.0.0
  - @checkstack/catalog-backend-api@1.0.0
  - @checkstack/gitops-backend-api@1.0.0
  - @checkstack/healthcheck-backend-api@1.0.0
  - @checkstack/problems-backend-api@1.0.0
  - @checkstack/tips-backend-api@1.0.0
  - @checkstack/triage-backend-api@1.0.0
  - @checkstack/cache-utils@1.0.0
  - @checkstack/cache-api@1.0.0

## 1.6.4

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
  - @checkstack/healthcheck-backend@1.26.0
  - @checkstack/backend-api@0.38.0
  - @checkstack/catalog-backend@1.12.4
  - @checkstack/catalog-common@2.10.2
  - @checkstack/gitops-backend@0.5.36
  - @checkstack/anomaly-common@1.9.2
  - @checkstack/healthcheck-common@1.22.1

## 1.6.3

### Patch Changes

- Updated dependencies [d82df87]
  - @checkstack/ai-backend@0.12.2
  - @checkstack/catalog-backend@1.12.3
  - @checkstack/healthcheck-backend@1.25.1

## 1.6.2

### Patch Changes

- Updated dependencies [4df3788]
- Updated dependencies [e70475a]
- Updated dependencies [422a2c4]
- Updated dependencies [f47e471]
- Updated dependencies [422a2c4]
- Updated dependencies [4df3788]
- Updated dependencies [54bff58]
  - @checkstack/ai-backend@0.12.1
  - @checkstack/healthcheck-common@1.22.0
  - @checkstack/healthcheck-backend@1.25.0
  - @checkstack/catalog-backend@1.12.2
  - @checkstack/anomaly-common@1.9.1
  - @checkstack/backend-api@0.37.1
  - @checkstack/catalog-common@2.10.1
  - @checkstack/gitops-backend@0.5.35

## 1.6.1

### Patch Changes

- @checkstack/catalog-backend@1.12.1
- @checkstack/healthcheck-backend@1.24.1

## 1.6.0

### Minor Changes

- 49cf0c7: The 24 existing AI read-tool projections move into their contracts' `ai` metadata (same tool names, calmer descriptions with `{{tool:...}}` placeholders, no "Read-only." suffix). `catalog.listSystems`, `incident.list`, `healthcheck.status`, `slo.listObjectives`, `anomaly.list` and `maintenance.list` are marked `core`. The lean result projections (`projectRunHistoryForModel`, `projectLogEventsForModel`, `projectStreamListForModel`, `projectSearchTracesForModel`, `projectGetTraceForModel`) move from the backend packages into the matching `*-common` packages and are exported from there.

  BREAKING CHANGES: the backends no longer call `aiToolProjectionExtensionPoint.expose(...)`; `@checkstack/tracestream-backend` no longer exports `registerTracestreamAiProjections`, and the logstream, metricstream and tracestream backends drop their `@checkstack/ai-backend` dependency.

### Patch Changes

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
- Updated dependencies [114acf5]
- Updated dependencies [49cf0c7]
- Updated dependencies [4a4dce4]
- Updated dependencies [9a881b7]
  - @checkstack/ai-backend@0.12.0
  - @checkstack/common@0.25.0
  - @checkstack/backend-api@0.37.0
  - @checkstack/catalog-common@2.10.0
  - @checkstack/anomaly-common@1.9.0
  - @checkstack/healthcheck-common@1.21.0
  - @checkstack/catalog-backend@1.12.0
  - @checkstack/healthcheck-backend@1.24.0
  - @checkstack/gitops-common@0.8.0
  - @checkstack/notification-common@1.10.0
  - @checkstack/cache-api@0.3.23
  - @checkstack/gitops-backend@0.5.34
  - @checkstack/queue-api@0.4.3
  - @checkstack/signal-common@0.3.4
  - @checkstack/cache-utils@0.3.4

## 1.5.13

### Patch Changes

- b946952: Remediate fixable dependency vulnerabilities and two CodeQL findings.

  - Bump `better-auth` and `@better-auth/*` to the 1.7.x line containing the fix for GHSA-r4xp-prcw-77qf, plus `react-router`, `hono`, `fast-xml-parser`, `tar` (v8), `happy-dom` (v21) and `minimatch` (v11). New or raised security overrides: `cross-spawn`, `glob`, `ws`, `minimatch`.
  - Better Auth 1.7.3+ reverted the 1.7.0-1.7.2 account `issuer` schema. `auth-backend` migration `0013` follows the upstream upgrade guide: it drops the `(issuer, account_id)` unique index, makes `issuer` nullable (kept for rolling-deploy safety), and adds a `(provider_id, account_id)` unique index. No user action is needed; the migration runs automatically on startup.
  - The plugin tarball reader moved to the tar 8 `entries()` API, which also caps the decompression ratio of uploaded tarballs.
  - The OAuth `state` signing key is now derived from the deployment secret with HKDF. OAuth connect flows that are in flight during the upgrade (10 minute window) must be restarted.
  - Auth settings change detection compares the serialized settings directly instead of hashing them.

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
  - @checkstack/catalog-common@2.9.0
  - @checkstack/healthcheck-backend@1.23.6
  - @checkstack/healthcheck-common@1.20.0
  - @checkstack/catalog-backend@1.11.0
  - @checkstack/gitops-backend@0.5.33
  - @checkstack/ai-backend@0.11.11
  - @checkstack/common@0.24.1
  - @checkstack/notification-common@1.9.1
  - @checkstack/anomaly-common@1.8.7
  - @checkstack/cache-api@0.3.22
  - @checkstack/cache-utils@0.3.3
  - @checkstack/gitops-common@0.7.6
  - @checkstack/queue-api@0.4.2
  - @checkstack/signal-common@0.3.3

## 1.5.12

### Patch Changes

- 34f82c1: Security: remediate all fixable vulnerabilities flagged by the daily scan (#519).

  Lock-file refresh within existing curated ranges clears most findings (vite, undici, sharp, dompurify, fast-uri, brace-expansion, smol-toml, source-map-js, postcss-selector-parser, shell-quote, handlebars, @grpc/grpc-js, hono, storybook, sanitize-html). One curated range change: `nodemailer` 9 → 10 in `@checkstack/notification-smtp-backend` (all fixes for its 5 advisories live on the 10.x line; the plugin only uses `createTransport`/`Transporter`, verified against 10.1.7). Range floors re-pinned to the resolved minimums by `bun update -r`. Trivy fs scan now reports zero fixable findings.

- Updated dependencies [34f82c1]
  - @checkstack/backend-api@0.35.4
  - @checkstack/catalog-backend@1.10.7
  - @checkstack/healthcheck-backend@1.23.5
  - @checkstack/ai-backend@0.11.10
  - @checkstack/gitops-backend@0.5.32

## 1.5.11

### Patch Changes

- b8a00da: Security: auto-remediated fixable vulnerabilities flagged by the daily scan.

  - `hono` 4.13.3 → 4.13.5 (CVE-2026-84363, CVE-2026-84364, CVE-2026-84365)
  - `js-yaml` 4.3.1 → 4.3.2 (CVE-2026-84375)
  - `nodemailer` 9.0.5 → 9.1.1 (GHSA-2x7j-588g-ccc2, GHSA-8m3c-c648-2xjj, GHSA-cc9r-2j5m-2m83, GHSA-wmmp-3585-3rmp)
  - `adm-zip` 0.6.0 → 0.6.1 (CVE-2026-77301)
  - `astro` 7.2.4 → 7.2.8 (GHSA-26w7-cxv4-gfx2)
  - `devalue` 5.9.1 → 5.9.2 (CVE-2026-81176)
  - `sharp` 0.35.3 → 0.35.4 (GHSA-rgj7-g3m4-5g8c)
  - `svgo` 4.0.2 → 4.1.0 (CVE-2026-84369, CVE-2026-84370)

- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
  - @checkstack/ai-backend@0.11.9
  - @checkstack/backend-api@0.35.3
  - @checkstack/catalog-backend@1.10.6
  - @checkstack/healthcheck-backend@1.23.4
  - @checkstack/gitops-backend@0.5.31

## 1.5.10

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

- Updated dependencies [68ef4b2]
- Updated dependencies [c972254]
  - @checkstack/backend-api@0.35.2
  - @checkstack/catalog-backend@1.10.5
  - @checkstack/healthcheck-backend@1.23.3
  - @checkstack/ai-backend@0.11.8
  - @checkstack/gitops-backend@0.5.30
  - @checkstack/catalog-common@2.8.4
  - @checkstack/anomaly-common@1.8.6
  - @checkstack/healthcheck-common@1.19.3

## 1.5.9

### Patch Changes

- Updated dependencies [c83d0d1]
  - @checkstack/ai-backend@0.11.7
  - @checkstack/catalog-backend@1.10.4
  - @checkstack/healthcheck-backend@1.23.2

## 1.5.8

### Patch Changes

- Updated dependencies [c38551f]
  - @checkstack/ai-backend@0.11.6
  - @checkstack/catalog-backend@1.10.3
  - @checkstack/healthcheck-backend@1.23.1
  - @checkstack/catalog-common@2.8.3
  - @checkstack/healthcheck-common@1.19.2
  - @checkstack/anomaly-common@1.8.5
  - @checkstack/backend-api@0.35.1
  - @checkstack/gitops-backend@0.5.29

## 1.5.7

### Patch Changes

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [56e5375]
- Updated dependencies [88f4333]
  - @checkstack/common@0.24.0
  - @checkstack/healthcheck-common@1.19.1
  - @checkstack/notification-common@1.9.0
  - @checkstack/ai-backend@0.11.5
  - @checkstack/backend-api@0.35.0
  - @checkstack/healthcheck-backend@1.23.0
  - @checkstack/anomaly-common@1.8.4
  - @checkstack/cache-api@0.3.21
  - @checkstack/catalog-backend@1.10.2
  - @checkstack/catalog-common@2.8.2
  - @checkstack/gitops-backend@0.5.28
  - @checkstack/gitops-common@0.7.5
  - @checkstack/queue-api@0.4.1
  - @checkstack/signal-common@0.3.2
  - @checkstack/cache-utils@0.3.2

## 1.5.6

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
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
  - @checkstack/ai-backend@0.11.4
  - @checkstack/notification-common@1.8.0
  - @checkstack/healthcheck-common@1.19.0
  - @checkstack/healthcheck-backend@1.22.0
  - @checkstack/catalog-backend@1.10.1
  - @checkstack/anomaly-common@1.8.3
  - @checkstack/catalog-common@2.8.1
  - @checkstack/backend-api@0.34.1
  - @checkstack/gitops-backend@0.5.27

## 1.5.5

### Patch Changes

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
  - @checkstack/ai-backend@0.11.3
  - @checkstack/backend-api@0.34.0
  - @checkstack/healthcheck-common@1.18.0
  - @checkstack/healthcheck-backend@1.21.3
  - @checkstack/catalog-common@2.8.0
  - @checkstack/queue-api@0.4.0
  - @checkstack/common@0.23.0
  - @checkstack/catalog-backend@1.10.0
  - @checkstack/gitops-backend@0.5.26
  - @checkstack/anomaly-common@1.8.2
  - @checkstack/cache-api@0.3.20
  - @checkstack/gitops-common@0.7.4
  - @checkstack/notification-common@1.7.2
  - @checkstack/signal-common@0.3.1
  - @checkstack/cache-utils@0.3.1

## 1.5.4

### Patch Changes

- Updated dependencies [56af572]
- Updated dependencies [56af572]
  - @checkstack/ai-backend@0.11.2
  - @checkstack/catalog-backend@1.9.2
  - @checkstack/healthcheck-backend@1.21.2
  - @checkstack/anomaly-common@1.8.1
  - @checkstack/backend-api@0.33.0
  - @checkstack/cache-api@0.3.19
  - @checkstack/cache-utils@0.3.0
  - @checkstack/catalog-common@2.7.3
  - @checkstack/common@0.22.0
  - @checkstack/gitops-backend@0.5.25
  - @checkstack/gitops-common@0.7.3
  - @checkstack/healthcheck-common@1.17.0
  - @checkstack/notification-common@1.7.1
  - @checkstack/queue-api@0.3.19
  - @checkstack/signal-common@0.3.0

## 1.5.3

### Patch Changes

- Updated dependencies [6540703]
- Updated dependencies [099045f]
  - @checkstack/ai-backend@0.11.1
  - @checkstack/catalog-backend@1.9.1
  - @checkstack/healthcheck-backend@1.21.1

## 1.5.2

### Patch Changes

- Updated dependencies [4568dcc]
- Updated dependencies [a74fa01]
- Updated dependencies [a74fa01]
- Updated dependencies [d9f2771]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [a74fa01]
- Updated dependencies [d00e099]
  - @checkstack/ai-backend@0.11.0
  - @checkstack/healthcheck-common@1.17.0
  - @checkstack/healthcheck-backend@1.21.0
  - @checkstack/signal-common@0.3.0
  - @checkstack/catalog-common@2.7.3
  - @checkstack/backend-api@0.33.0
  - @checkstack/catalog-backend@1.9.0
  - @checkstack/anomaly-common@1.8.1
  - @checkstack/cache-api@0.3.19
  - @checkstack/cache-utils@0.3.0
  - @checkstack/common@0.22.0
  - @checkstack/gitops-backend@0.5.25
  - @checkstack/gitops-common@0.7.3
  - @checkstack/notification-common@1.7.1
  - @checkstack/queue-api@0.3.19

## 1.5.1

### Patch Changes

- 1f20b5a: fix(anomaly): clear a suspicious anomaly from the dashboard when it resolves

  A `suspicious` anomaly row that never reached its confirmation threshold is
  DELETED rather than moved to `recovered`. Both delete paths - the inline spike
  detector and the hourly drift evaluator - performed that delete silently: no
  `invalidateAnomalies()` on the router-level cache and no `ANOMALY_STATE_CHANGED`
  broadcast, unlike every other transition around them. Because the frontend drops
  stale dashboard state exclusively via the signal bus (`SignalAutoInvalidator`
  invalidates `[[pluginId]]` on any incoming signal), nothing ever told the
  dashboard to refetch. The "Suspicious behaviour" badge, the system-detail widget
  and the aggregated system signal therefore stayed on screen until an incidental
  refetch (remount or window refocus) happened to fire - the suspicion showed up
  correctly but never went away when it turned out to be nothing.

  Both delete branches now drop the cache and broadcast, so the badge disappears
  as soon as the metric returns to normal.

  The drift evaluator additionally never invalidated the router cache on ANY of
  its writes (create / confirm / self-resolve / recover), so a forced refetch could
  still read a stale anomaly list back out of the 15s server-side cache. It now
  invalidates on every row write, matching the spike detector. To make this
  possible the router cache is constructed before the baseline-analyzer job is
  scheduled and threaded into `evaluateDrift`.

  BREAKING CHANGE: `ANOMALY_STATE_CHANGED`'s `newState` is now typed by the new
  `AnomalyStateChangeSchema` (`suspicious` | `anomaly` | `recovered` | `cleared`)
  rather than the persisted `AnomalyStateSchema`. The added `cleared` value marks
  "an unconfirmed suspicious row was deleted", which has no persisted state to
  report. It is deliberately distinct from `recovered`: a suspicious row never
  produced a "confirmed" notification, so clearing it must not look like a
  recovery to a subscriber that alerts on one. Consumers that exhaustively switch
  on `newState` must handle `cleared`; consumers that only invalidate caches (the
  platform default) need no change.

- Updated dependencies [1f20b5a]
- Updated dependencies [5e704cd]
- Updated dependencies [1f20b5a]
  - @checkstack/ai-backend@0.10.12
  - @checkstack/anomaly-common@1.8.0
  - @checkstack/catalog-backend@1.8.1
  - @checkstack/healthcheck-backend@1.20.1
  - @checkstack/catalog-common@2.7.2
  - @checkstack/healthcheck-common@1.16.2
  - @checkstack/backend-api@0.32.1
  - @checkstack/gitops-backend@0.5.24

## 1.5.0

### Minor Changes

- bd41130: perf(anomaly): add two Postgres indexes to the `anomalies` table for its hottest read paths.

  - `anomalies_open_lookup_idx` on (system_id, configuration_id, environment_id, kind): serves the inline detector's per-run open-row lookup, which runs once per health-check run and is the hottest anomaly path.
  - `anomalies_active_started_idx`, a partial index on (started_at DESC) WHERE suppressed_at IS NULL: serves the dashboard active-signal scan, which previously full-scanned the table.

### Patch Changes

- Updated dependencies [bd41130]
- Updated dependencies [bd41130]
- Updated dependencies [bd41130]
- Updated dependencies [bd41130]
- Updated dependencies [bd41130]
- Updated dependencies [bd41130]
- Updated dependencies [bd41130]
- Updated dependencies [bd41130]
- Updated dependencies [bd41130]
- Updated dependencies [bd41130]
  - @checkstack/backend-api@0.32.0
  - @checkstack/cache-utils@0.3.0
  - @checkstack/catalog-backend@1.8.0
  - @checkstack/ai-backend@0.10.11
  - @checkstack/healthcheck-backend@1.20.0
  - @checkstack/notification-common@1.7.0
  - @checkstack/gitops-backend@0.5.23
  - @checkstack/catalog-common@2.7.1
  - @checkstack/healthcheck-common@1.16.1
  - @checkstack/anomaly-common@1.7.2

## 1.4.8

### Patch Changes

- 43e4484: Kill the N+1 query loops that made anomaly-backend the hottest ongoing scoped-db
  load. Behavior unchanged; performance-only: the same anomaly rows, baselines,
  state transitions, notifications, and signals are produced — only the query
  shape and connection churn change.

  - The inline spike detector (`processCheckCompleted`, runs on EVERY
    `checkCompleted`) now pre-loads ALL existing `spike` anomaly rows for the
    `(system, config, env)` slice in ONE set-based `SELECT` before the field loop
    and looks each field up in memory, instead of issuing one `SELECT` per field
    (an N+1 on the hottest path). A run carrying K fields now costs 1 anomalies
    read instead of K.
  - The drift evaluator (`evaluateDrift`) accepts an optional batch-preloaded map
    of existing `drift` rows (`existingDriftRows`, built by the new
    `loadExistingDriftRows`). When supplied it reads the row from memory instead
    of issuing its own per-field `SELECT`; standalone callers/tests still resolve
    the row themselves.
  - The hourly baseline analyzer:
    - Preloads BOTH per-assignment config reads (`getAnomalyConfigsByIds` +
      `getAnomalyAssignmentConfigsByKeys`) set-based for ALL assignments under a
      single `withScopedTransaction`, replacing `2 * N` standalone `SELECT`s with 2. The `getRunsForAnalysis` RPC stays OUTSIDE the transaction.
    - Collapses the per-field baseline upsert into ONE multi-row
      `INSERT ... ON CONFLICT DO UPDATE` per environment (values taken from
      `excluded.*`), instead of one upsert per field.
    - Preloads existing `drift` rows once per environment via
      `loadExistingDriftRows` and threads the map into `evaluateDrift`, so drift
      evaluation no longer issues one `SELECT` per field.

  State & scale: all reads still resolve from the shared Postgres tables, so every
  pod returns the same answer; no process-local or duplicated state is introduced.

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
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
  - @checkstack/ai-backend@0.10.10
  - @checkstack/catalog-common@2.7.0
  - @checkstack/catalog-backend@1.7.0
  - @checkstack/healthcheck-backend@1.19.0
  - @checkstack/healthcheck-common@1.16.0
  - @checkstack/backend-api@0.31.1
  - @checkstack/notification-common@1.6.0
  - @checkstack/gitops-backend@0.5.22
  - @checkstack/anomaly-common@1.7.1

## 1.4.7

### Patch Changes

- Updated dependencies [8aae4e2]
- Updated dependencies [8aae4e2]
- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [8aae4e2]
- Updated dependencies [d0eddc9]
- Updated dependencies [d0eddc9]
- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [d0eddc9]
- Updated dependencies [d0eddc9]
- Updated dependencies [d0eddc9]
- Updated dependencies [8aae4e2]
- Updated dependencies [d0eddc9]
- Updated dependencies [f93ee7a]
  - @checkstack/healthcheck-common@1.15.0
  - @checkstack/healthcheck-backend@1.18.0
  - @checkstack/common@0.22.0
  - @checkstack/catalog-common@2.6.3
  - @checkstack/ai-backend@0.10.9
  - @checkstack/backend-api@0.31.0
  - @checkstack/anomaly-common@1.7.0
  - @checkstack/cache-api@0.3.19
  - @checkstack/catalog-backend@1.6.9
  - @checkstack/gitops-backend@0.5.21
  - @checkstack/gitops-common@0.7.3
  - @checkstack/notification-common@1.5.3
  - @checkstack/queue-api@0.3.19
  - @checkstack/signal-common@0.2.17
  - @checkstack/cache-utils@0.2.24

## 1.4.6

### Patch Changes

- Updated dependencies [390d9cf]
- Updated dependencies [390d9cf]
- Updated dependencies [fc64fad]
- Updated dependencies [fc64fad]
- Updated dependencies [9d30324]
- Updated dependencies [9d30324]
- Updated dependencies [b218e3e]
  - @checkstack/ai-backend@0.10.8
  - @checkstack/backend-api@0.30.0
  - @checkstack/healthcheck-common@1.14.0
  - @checkstack/healthcheck-backend@1.17.0
  - @checkstack/catalog-backend@1.6.8
  - @checkstack/gitops-backend@0.5.20

## 1.4.5

### Patch Changes

- Updated dependencies [c55d7c6]
- Updated dependencies [c55d7c6]
- Updated dependencies [a83bcc2]
- Updated dependencies [c55d7c6]
  - @checkstack/ai-backend@0.10.7
  - @checkstack/healthcheck-backend@1.16.0
  - @checkstack/healthcheck-common@1.13.0
  - @checkstack/common@0.21.0
  - @checkstack/catalog-backend@1.6.7
  - @checkstack/backend-api@0.29.1
  - @checkstack/anomaly-common@1.6.2
  - @checkstack/cache-api@0.3.18
  - @checkstack/catalog-common@2.6.2
  - @checkstack/gitops-backend@0.5.19
  - @checkstack/gitops-common@0.7.2
  - @checkstack/notification-common@1.5.2
  - @checkstack/queue-api@0.3.18
  - @checkstack/signal-common@0.2.16
  - @checkstack/cache-utils@0.2.23

## 1.4.4

### Patch Changes

- Updated dependencies [faf98f5]
- Updated dependencies [faf98f5]
  - @checkstack/ai-backend@0.10.6
  - @checkstack/backend-api@0.29.0
  - @checkstack/common@0.20.0
  - @checkstack/healthcheck-backend@1.15.0
  - @checkstack/healthcheck-common@1.12.0
  - @checkstack/catalog-backend@1.6.6
  - @checkstack/gitops-backend@0.5.18
  - @checkstack/gitops-common@0.7.1
  - @checkstack/anomaly-common@1.6.1
  - @checkstack/cache-api@0.3.17
  - @checkstack/catalog-common@2.6.1
  - @checkstack/notification-common@1.5.1
  - @checkstack/queue-api@0.3.17
  - @checkstack/signal-common@0.2.15
  - @checkstack/cache-utils@0.2.22

## 1.4.3

### Patch Changes

- Updated dependencies [e819276]
- Updated dependencies [e819276]
  - @checkstack/ai-backend@0.10.5
  - @checkstack/healthcheck-backend@1.14.0
  - @checkstack/backend-api@0.28.0
  - @checkstack/catalog-backend@1.6.5
  - @checkstack/gitops-backend@0.5.17

## 1.4.2

### Patch Changes

- Updated dependencies [b4e0832]
  - @checkstack/ai-backend@0.10.4
  - @checkstack/catalog-backend@1.6.4
  - @checkstack/healthcheck-backend@1.13.1

## 1.4.1

### Patch Changes

- Updated dependencies [0cac684]
- Updated dependencies [0cac684]
- Updated dependencies [0cac684]
  - @checkstack/ai-backend@0.10.3
  - @checkstack/gitops-common@0.7.0
  - @checkstack/healthcheck-common@1.11.0
  - @checkstack/healthcheck-backend@1.13.0
  - @checkstack/catalog-backend@1.6.3
  - @checkstack/gitops-backend@0.5.16
  - @checkstack/backend-api@0.27.1

## 1.4.0

### Minor Changes

- 52c55bf: Anomaly baselines are now per-environment, so the env-scoped
  `HealthCheckDrawer` shows the clicked env's baseline (not a cross-env
  one). Closes the follow-up noted in `healthcheck-per-env-rollup`.

  ## What changed

  - **`anomaly_baselines`** now carries a nullable `environment_id`
    column, and its unique constraint grew to
    `(systemId, configurationId, environmentId, fieldPath)` with
    `NULLS NOT DISTINCT` — so there is exactly one baseline per
    `(system, config, env, path)` tuple, and the env-less slice (`NULL`)
    stays a single row (the pre-feature cross-env baseline, preserved as
    the env-less row until the next analyzer tick rewrites per-env rows).
    Existing rows backfill to `environment_id = NULL` with no data work.
  - **Baseline analyzer** (`jobs/baseline-analyzer.ts`) now fans out per
    environment within each assignment: runs are grouped by
    `environmentId` (null = env-less), stats are computed per env, and
    the upsert targets the 4-tuple. The cache key gained an env segment
    (`baseline:${config}:${system}:${env ?? "<none>"}:${path}`) and the
    `ANOMALY_BASELINE_UPDATED` signal payload now carries `environmentId`.
    Previously the analyzer computed one cross-env batch per assignment.
  - **Inline detector** (`detector.ts`) resolves the per-env baseline:
    the lookup matches `environmentId` when present or `IS NULL` for the
    env-less slice, and the cache key matches the analyzer's env segment.
    `environmentId` is threaded from the `checkCompleted` hook (see
    below); it defaults to `null` (env-less) so a caller that omits it
    resolves the env-less baseline rather than failing.
  - **`getAnomalyBaselines` RPC** now accepts an optional
    `environmentId: string | null` filter and surfaces `environmentId` on
    every `AnomalyBaselineDto`. Tristate semantics, mirroring
    `getHistory`: `undefined` → all envs (no predicate), `null` → env-less
    slice (`IS NULL`), a string → that env. The service predicate is at
    the DB layer.
  - **`HealthCheckDrawer`** threads `item.environmentId` (already on its
    props) into the baselines query, so the drawer's anomaly overlay
    resolves server-side to the clicked env's baseline only — matching the
    env-scoping already applied to its history table and charts. The
    latency chart tolerates the new field (it picks the single
    `"latencyMs"` baseline, which the env filter guarantees is unique).
  - **`getRunsForAnalysis`** (healthcheck) now returns `environmentId`
    on each run so the analyzer can group by env. Additive optional
    field; only the analyzer consumes it.
  - **`checkCompleted` / `checkFailed` hooks** (healthcheck) now carry
    `environmentId: string | null` on their payloads, sourced from the
    per-env execution loop. Only the anomaly detector subscribes to
    `checkCompleted` (it was updated); the failure-path emit (rollup
    error) passes `null`.

  ## Notes

  - Anomaly _rows_ (`anomalies` table) remain cross-env by design in this
    step — only baselines are env-scoped, matching the scoped task. A
    detector run for env A and env B's normal value still share one
    `(system, config, path)` anomaly row; env-scoping the anomalies table
    is tracked as a separate follow-up so this change stays focused on
    the drawer's baseline overlay.
  - The `checkCompleted` / `checkFailed` payload change is technically
    breaking for hook subscribers that destructure the payload, but the
    only in-tree subscriber (the anomaly plugin) was updated in lockstep.
    External webhook subscribers receive an additional field and are not
    affected unless they reject unknown keys (uncommon).
  - Migration `0006_sad_retro_girl.sql` drops + recreates the unique
    constraint with `NULLS NOT DISTINCT` and adds the column. It applies
    cleanly to fresh and already-populated DBs (existing NULL-env rows
    remain unique under the new key).

- 5236e41: Scope anomaly rows by (check, environment), completing the deferred follow-up
  from the per-environment work in #375 (which env-scoped only baselines).

  Previously the `anomalies` table was cross-environment: the inline spike
  detector and the drift evaluator located and created the open row by
  `(systemId, configurationId, fieldPath, kind)` with no environment predicate.
  When a `(system, configuration)` assignment fanned out to multiple environments,
  a healthy value in environment A shared one row with an anomaly in environment B,
  so one env could mask (or merge with) another.

  - **Schema.** New nullable `anomalies.environment_id` column (migration
    `0007_uneven_trauma.sql`, a single `ADD COLUMN`). No unique constraint is
    added: the table intentionally allows multiple rows per identity tuple (a
    `recovered` historical row plus a fresh active row), so uniqueness would break
    the state machine.
  - **Detection.** The spike detector (from the `checkCompleted` hook) and the
    drift evaluator (from the analyzer's per-environment loop) now locate/create
    the open row by `(systemId, configurationId, environmentId, fieldPath, kind)`,
    matching `environment_id = <id>` when present or `IS NULL` for the env-less
    slice - mirroring the per-environment baseline lookup.
  - **Reads.** `getAnomalies` gains an optional `environmentId` tristate filter
    (`undefined` = all envs, `null` = env-less slice, string = that env), and both
    `AnomalyDto` and `getActiveSignalAnomalies` surface `environmentId`. The
    system-detail widget renders an environment pill on env-scoped anomaly rows.
  - **Notifications.** An env-scoped anomaly appends its environment id to the
    collapse key, so two failing environments render as two independent cards
    instead of collapsing into one. The env-less slice keeps the pre-feature
    two-segment key. Mutes stay env-agnostic (per system / per field).

  BREAKING (semantics, not types; BETA so minor only):

  - **Anomaly row identity now includes `environmentId`.** For a fanned-out check,
    an anomaly in one environment is a distinct row from another environment. Any
    code that assumed a single anomaly row per `(system, config, field, kind)`
    must account for the environment dimension.
  - **`AnomalyDto` and `getActiveSignalAnomalies` rows carry a new
    `environmentId: string | null` field**, and `getAnomalies` accepts a new
    optional `environmentId` filter. Additive on the wire; consumers that reject
    unknown fields should be updated.
  - **Upgrade behaviour.** Existing rows backfill to `null` (the env-less slice)
    and stay until they recover; the next detection tick opens fresh
    per-environment rows for fanned-out checks. This mirrors how #375 handled
    baselines.

  State and scale: the anomaly state lives entirely in the shared `anomalies`
  Postgres table. `environmentId` is just another column on the row, so every pod
  reads the same per-`(system, config, env, field, kind)` state - no pod-local
  state, and reads return the same answer on every pod. The baseline cache key
  already carries the env segment (#375), so there is no cross-env cache shadowing.

### Patch Changes

- Updated dependencies [52c55bf]
- Updated dependencies [5236e41]
- Updated dependencies [d1b71b6]
- Updated dependencies [7c18b25]
- Updated dependencies [d9f4654]
- Updated dependencies [21e0d88]
- Updated dependencies [52c55bf]
- Updated dependencies [e430fbe]
- Updated dependencies [eab80e3]
- Updated dependencies [53666a7]
- Updated dependencies [d2d49cf]
- Updated dependencies [0d912a3]
  - @checkstack/anomaly-common@1.6.0
  - @checkstack/healthcheck-backend@1.12.0
  - @checkstack/healthcheck-common@1.10.0
  - @checkstack/notification-common@1.5.0
  - @checkstack/ai-backend@0.10.2
  - @checkstack/common@0.19.0
  - @checkstack/backend-api@0.27.0
  - @checkstack/catalog-common@2.6.0
  - @checkstack/catalog-backend@1.6.2
  - @checkstack/cache-api@0.3.16
  - @checkstack/cache-utils@0.2.21
  - @checkstack/gitops-backend@0.5.15
  - @checkstack/gitops-common@0.6.8
  - @checkstack/queue-api@0.3.16
  - @checkstack/signal-common@0.2.14

## 1.3.12

### Patch Changes

- Updated dependencies [baf9b6e]
  - @checkstack/ai-backend@0.10.1
  - @checkstack/catalog-backend@1.6.1
  - @checkstack/healthcheck-backend@1.11.1

## 1.3.11

### Patch Changes

- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
  - @checkstack/ai-backend@0.10.0
  - @checkstack/catalog-backend@1.6.0
  - @checkstack/catalog-common@2.5.0
  - @checkstack/common@0.18.0
  - @checkstack/healthcheck-common@1.9.0
  - @checkstack/healthcheck-backend@1.11.0
  - @checkstack/anomaly-common@1.5.4
  - @checkstack/backend-api@0.26.1
  - @checkstack/cache-api@0.3.15
  - @checkstack/gitops-backend@0.5.14
  - @checkstack/gitops-common@0.6.7
  - @checkstack/notification-common@1.4.2
  - @checkstack/queue-api@0.3.15
  - @checkstack/signal-common@0.2.13
  - @checkstack/cache-utils@0.2.20

## 1.3.10

### Patch Changes

- Updated dependencies [2e20792]
- Updated dependencies [2e20792]
- Updated dependencies [2e20792]
  - @checkstack/ai-backend@0.9.1
  - @checkstack/backend-api@0.26.0
  - @checkstack/anomaly-common@1.5.3
  - @checkstack/catalog-common@2.4.3
  - @checkstack/gitops-common@0.6.6
  - @checkstack/healthcheck-common@1.8.1
  - @checkstack/notification-common@1.4.1
  - @checkstack/signal-common@0.2.12
  - @checkstack/cache-api@0.3.14
  - @checkstack/cache-utils@0.2.19
  - @checkstack/catalog-backend@1.5.5
  - @checkstack/common@0.17.0
  - @checkstack/gitops-backend@0.5.13
  - @checkstack/healthcheck-backend@1.10.2
  - @checkstack/queue-api@0.3.14

## 1.3.9

### Patch Changes

- Updated dependencies [748dc50]
  - @checkstack/ai-backend@0.9.0
  - @checkstack/catalog-backend@1.5.4
  - @checkstack/healthcheck-backend@1.10.1

## 1.3.8

### Patch Changes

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
  - @checkstack/ai-backend@0.8.0
  - @checkstack/gitops-backend@0.5.12
  - @checkstack/backend-api@0.25.0
  - @checkstack/healthcheck-backend@1.10.0
  - @checkstack/notification-common@1.4.0
  - @checkstack/healthcheck-common@1.8.0
  - @checkstack/common@0.17.0
  - @checkstack/catalog-backend@1.5.3
  - @checkstack/anomaly-common@1.5.2
  - @checkstack/catalog-common@2.4.2
  - @checkstack/cache-api@0.3.14
  - @checkstack/gitops-common@0.6.5
  - @checkstack/queue-api@0.3.14
  - @checkstack/signal-common@0.2.11
  - @checkstack/cache-utils@0.2.19

## 1.3.7

### Patch Changes

- 2ec8f64: Security: auto-remediated fixable vulnerabilities flagged by the daily scan.

  - `hono` 4.12.23 → 4.12.25 (CVE-2026-54286, CVE-2026-54287, CVE-2026-54288, CVE-2026-54289, CVE-2026-54290)
  - `nodemailer` 9.0.0 → 9.0.1 (GHSA-p6gq-j5cr-w38f)
  - `dompurify` 3.4.3 → 3.4.11 (CVE-2026-49458, CVE-2026-49459, CVE-2026-49978, GHSA-76mc-f452-cxcm, GHSA-cmwh-pvxp-8882)
  - `protobufjs` 7.5.8 → 7.6.3 (CVE-2026-48712, CVE-2026-54269)
  - `undici` 7.24.7 → 7.28.0 (CVE-2026-9678, CVE-2026-9697)

- Updated dependencies [2ec8f64]
  - @checkstack/backend-api@0.24.1
  - @checkstack/catalog-backend@1.5.2
  - @checkstack/healthcheck-backend@1.9.2
  - @checkstack/ai-backend@0.7.2
  - @checkstack/gitops-backend@0.5.11

## 1.3.6

### Patch Changes

- Updated dependencies [b1a5f3c]
  - @checkstack/backend-api@0.24.0
  - @checkstack/ai-backend@0.7.1
  - @checkstack/catalog-backend@1.5.1
  - @checkstack/gitops-backend@0.5.10
  - @checkstack/healthcheck-backend@1.9.1
  - @checkstack/catalog-common@2.4.1
  - @checkstack/healthcheck-common@1.7.1
  - @checkstack/anomaly-common@1.5.1

## 1.3.5

### Patch Changes

- Updated dependencies [551eaa9]
- Updated dependencies [d2077bd]
- Updated dependencies [5c6393f]
  - @checkstack/ai-backend@0.7.0
  - @checkstack/healthcheck-backend@1.9.0
  - @checkstack/healthcheck-common@1.7.0
  - @checkstack/backend-api@0.23.0
  - @checkstack/common@0.16.0
  - @checkstack/anomaly-common@1.5.0
  - @checkstack/catalog-backend@1.5.0
  - @checkstack/catalog-common@2.4.0
  - @checkstack/gitops-backend@0.5.9
  - @checkstack/cache-api@0.3.13
  - @checkstack/gitops-common@0.6.4
  - @checkstack/notification-common@1.3.4
  - @checkstack/queue-api@0.3.13
  - @checkstack/signal-common@0.2.10
  - @checkstack/cache-utils@0.2.18

## 1.3.4

### Patch Changes

- Updated dependencies [bb6f0fe]
  - @checkstack/ai-backend@0.6.1
  - @checkstack/healthcheck-backend@1.8.1
  - @checkstack/catalog-backend@1.4.12

## 1.3.3

### Patch Changes

- Updated dependencies [079369a]
- Updated dependencies [4134ed9]
- Updated dependencies [6005271]
- Updated dependencies [4134ed9]
- Updated dependencies [4134ed9]
- Updated dependencies [079369a]
  - @checkstack/ai-backend@0.6.0
  - @checkstack/backend-api@0.22.0
  - @checkstack/healthcheck-backend@1.8.0
  - @checkstack/catalog-backend@1.4.11
  - @checkstack/gitops-backend@0.5.8
  - @checkstack/catalog-common@2.3.6
  - @checkstack/anomaly-common@1.4.2
  - @checkstack/healthcheck-common@1.6.2

## 1.3.2

### Patch Changes

- Updated dependencies [ebef442]
  - @checkstack/ai-backend@0.5.0
  - @checkstack/catalog-backend@1.4.10
  - @checkstack/healthcheck-backend@1.7.2
  - @checkstack/catalog-common@2.3.5
  - @checkstack/anomaly-common@1.4.1
  - @checkstack/healthcheck-common@1.6.1
  - @checkstack/backend-api@0.21.7
  - @checkstack/gitops-backend@0.5.7

## 1.3.1

### Patch Changes

- Updated dependencies [c4bebbb]
- Updated dependencies [c4bebbb]
- Updated dependencies [0ffe357]
- Updated dependencies [c4bebbb]
- Updated dependencies [c4bebbb]
- Updated dependencies [c4bebbb]
  - @checkstack/ai-backend@0.4.0
  - @checkstack/catalog-backend@1.4.9
  - @checkstack/healthcheck-backend@1.7.1

## 1.3.0

### Minor Changes

- dbb76a2: fix(ai): guide the assistant to find all issues and fix the anomaly tool

  Two assistant problems reported in production:

  1. Asked "are there any issues?", the model answered from a single source (an
     SLO breach) and missed a system with a failing health check. The chat
     system prompt now instructs the model to check ALL issue sources before
     answering - failing health checks (`healthcheck_status`), breaching/at-risk
     SLOs (`slo_listObjectives`), active anomalies (`anomaly_list`), and open
     incidents (`incident_list`) - and not to stop after the first source. It
     also tells the model that `systemId` must be a real system UUID (resolve a
     name via the catalog tool first) and to never invent ids or filter values.

  2. The anomaly tool was named `anomaly.explain` but actually LISTS anomalies
     with optional filters. The misleading name led the model to pass a
     non-existent filter value ("Type validation failed") and a system
     name/anomaly id as `systemId` ("a value was malformed"). Renamed to
     `anomaly.list` with a description that spells out the optional filters and
     their valid enum values (state: suspicious|anomaly|recovered, kind:
     spike|drift, suppression: active|suppressed|all) and that `systemId` is a
     system UUID.

  Also sharpened the `healthcheck.status` and `slo.listObjectives` tool
  descriptions to be use-case oriented ("use when asked what is failing /
  breaching").

  BREAKING: the anomaly read tool's name changes from `anomaly_explain` to
  `anomaly_list` over the MCP `tools/list` surface. MCP clients referencing it by
  the old name must update.

- 0b6f01b: feat(anomaly): contribute anomaly signals to the backend system.issues aggregator

  The anomaly plugin now registers a `system.issues` contributor (sourceId
  `anomaly`) from its backend `init`, so the AI assistant surfaces confirmed
  anomalies and suspicious states alongside incidents, SLOs, health checks, and
  dependency problems.

  The contributor enforces its own `anomaly_feed.read` access gate (returning an
  empty map - never throwing - when the principal lacks access; service users are
  trusted), then reads the current problem rows for every system from the shared,
  durable `anomalies` table via a new global `getActiveSignalAnomalies` service
  method (state = anomaly | suspicious, suppressed rows excluded). The answer is
  therefore identical on every pod, and only systems with a current problem appear
  in the result.

  The row->signal mapping (source/tone/label/detail/href/accessRule/iconName) is
  extracted into a new pure `deriveAnomalySignals` deriver in
  `@checkstack/anomaly-common`, shared by both the backend contributor and the
  frontend `AnomalySignalsFiller` so the two surfaces stay in lockstep. The
  frontend filler now delegates to that deriver with unchanged behavior.

### Patch Changes

- Updated dependencies [dbb76a2]
- Updated dependencies [0b6f01b]
- Updated dependencies [0b6f01b]
- Updated dependencies [0b6f01b]
  - @checkstack/ai-backend@0.3.0
  - @checkstack/healthcheck-backend@1.7.0
  - @checkstack/anomaly-common@1.4.0
  - @checkstack/healthcheck-common@1.6.0
  - @checkstack/catalog-backend@1.4.8
  - @checkstack/backend-api@0.21.6
  - @checkstack/gitops-backend@0.5.6

## 1.2.7

### Patch Changes

- Updated dependencies [2428bfc]
  - @checkstack/ai-backend@0.2.0
  - @checkstack/catalog-backend@1.4.7
  - @checkstack/healthcheck-backend@1.6.7

## 1.2.6

### Patch Changes

- Updated dependencies [f9cfdae]
  - @checkstack/ai-backend@0.1.6
  - @checkstack/catalog-backend@1.4.6
  - @checkstack/healthcheck-backend@1.6.6

## 1.2.5

### Patch Changes

- Updated dependencies [0626782]
- Updated dependencies [56e7c75]
- Updated dependencies [56e7c75]
  - @checkstack/backend-api@0.21.5
  - @checkstack/catalog-common@2.3.4
  - @checkstack/ai-backend@0.1.5
  - @checkstack/common@0.15.0
  - @checkstack/anomaly-common@1.3.4
  - @checkstack/gitops-common@0.6.3
  - @checkstack/healthcheck-common@1.5.4
  - @checkstack/notification-common@1.3.3
  - @checkstack/catalog-backend@1.4.5
  - @checkstack/gitops-backend@0.5.5
  - @checkstack/healthcheck-backend@1.6.5
  - @checkstack/cache-api@0.3.12
  - @checkstack/queue-api@0.3.12
  - @checkstack/signal-common@0.2.9
  - @checkstack/cache-utils@0.2.17

## 1.2.4

### Patch Changes

- Updated dependencies [b50916d]
  - @checkstack/backend-api@0.21.4
  - @checkstack/ai-backend@0.1.4
  - @checkstack/catalog-backend@1.4.4
  - @checkstack/gitops-backend@0.5.4
  - @checkstack/healthcheck-backend@1.6.4

## 1.2.3

### Patch Changes

- Updated dependencies [00b9367]
  - @checkstack/ai-backend@0.1.3
  - @checkstack/catalog-backend@1.4.3
  - @checkstack/healthcheck-backend@1.6.3
  - @checkstack/catalog-common@2.3.3
  - @checkstack/anomaly-common@1.3.3
  - @checkstack/backend-api@0.21.3
  - @checkstack/cache-api@0.3.11
  - @checkstack/cache-utils@0.2.16
  - @checkstack/common@0.14.1
  - @checkstack/gitops-backend@0.5.3
  - @checkstack/gitops-common@0.6.2
  - @checkstack/healthcheck-common@1.5.3
  - @checkstack/notification-common@1.3.2
  - @checkstack/queue-api@0.3.11
  - @checkstack/signal-common@0.2.8

## 1.2.2

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1
  - @checkstack/ai-backend@0.1.2
  - @checkstack/anomaly-common@1.3.2
  - @checkstack/backend-api@0.21.2
  - @checkstack/cache-api@0.3.11
  - @checkstack/catalog-backend@1.4.2
  - @checkstack/catalog-common@2.3.2
  - @checkstack/gitops-backend@0.5.2
  - @checkstack/gitops-common@0.6.2
  - @checkstack/healthcheck-backend@1.6.2
  - @checkstack/healthcheck-common@1.5.2
  - @checkstack/notification-common@1.3.2
  - @checkstack/queue-api@0.3.11
  - @checkstack/signal-common@0.2.8
  - @checkstack/cache-utils@0.2.16

## 1.2.1

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0
  - @checkstack/backend-api@0.21.1
  - @checkstack/cache-api@0.3.10
  - @checkstack/queue-api@0.3.10
  - @checkstack/ai-backend@0.1.1
  - @checkstack/anomaly-common@1.3.1
  - @checkstack/catalog-backend@1.4.1
  - @checkstack/catalog-common@2.3.1
  - @checkstack/gitops-backend@0.5.1
  - @checkstack/gitops-common@0.6.1
  - @checkstack/healthcheck-backend@1.6.1
  - @checkstack/healthcheck-common@1.5.1
  - @checkstack/notification-common@1.3.1
  - @checkstack/signal-common@0.2.7
  - @checkstack/cache-utils@0.2.15

## 1.2.0

### Minor Changes

- 9dcc848: Plugin-owned AI tools: every domain plugin contributes its own AI tools (chat assistant + automation AI action), and `ai-backend` is platform-only.

  Every plugin-specific AI tool is owned by the plugin whose domain it acts on, registered via that plugin's own `aiToolExtensionPoint` / `aiToolProjectionExtensionPoint` from its init - the same path an external plugin author uses. `ai-backend` no longer imports or depends on any capability plugin's `*-common`; the dependency direction is strictly plugin -> ai-platform. Pure helpers (`computeFieldDiff`, capability-summary, `ScriptContextKind`) live in `@checkstack/ai-common`.

  Tools shipped:

  - Health checks and automations: full CRUD - `healthcheck.propose` / `automation.propose` and `*.update` (`mutate`, deep-validated) and `*.delete` (`destructive`, always confirm-gated). `healthcheck.propose`'s dry-run calls the new deep `validateConfiguration` so propose-time validation matches apply-time. Assertions are validated against the collector's result schema and the canonical operator vocabulary. Capability-catalog tools (`ai.listCapabilities`, `ai.getCapabilitySchema`), script context tools (`ai.getScriptContext`, `ai.testScript`), and notify-subscriber tools (`healthcheck.notifySystemSubscribers` / `...GroupSubscribers`).
  - Catalog: `catalog.createSystem` / `updateSystem` / `createGroup` / `updateGroup` (`mutate`), `catalog.deleteSystem` / `deleteGroup` (`destructive`), membership tools (`mutate`), plus `catalog.listSystems` / `listGroups` read projections.
  - Incident: `incident.create` / `update` / `addUpdate` / `resolve` / `addLink` (`mutate`), `incident.delete` / `removeLink` (`destructive`), and `incident.get` / `incident.list` read projections.
  - Maintenance: `maintenance.create` / `update` / `addUpdate` / `close` / `addLink` (`mutate`), `maintenance.delete` / `removeLink` (`destructive`), and `maintenance.list` / `get` read projections.
  - Read projections for SLO (`slo.listObjectives`), dependency (`dependency.list`), incident (`incident.list`), healthcheck (`healthcheck.status`), and anomaly (`anomaly.explain`), each gated by the source procedure's own access rule and routed as the principal.
  - Documentation grounding: `ai.searchDocs` / `ai.getDoc` over a build-time bundled docs index (BM25-ish ranking), so the assistant grounds how-to answers in Checkstack's own docs offline.
  - URL introspection: `ai.probeUrl`, an SSRF-guarded read tool the assistant uses to inspect a real endpoint before drafting a health check. Update tools compute a before -> after field diff rendered on the confirm card (approve mode) or an "Applied" card (auto mode), so a change is never silent.

  `ai_analyze` automation action (automation-backend, with an editor connection picker + audited tool calls): runs a bounded AI agent on the run context as the automation's `runAs` service account, so it can never exceed that identity's permissions; destructive tools are never offered; mutating tools auto-apply through the service account's client. Produces an `automation.analysis` artifact downstream actions can branch on. The agent loop is exposed as a headless `aiAgentRunnerRef` service so automation-backend can drive it without depending on ai-backend.

  `notification.notifyForSubscription` is now callable by user / application principals holding `notification.send` (previously service-only). Every tool routes through the user-scoped client, so handler-side authorization is enforced exactly as a direct UI/RPC action; the resolver gate plus the propose/apply re-check at propose AND apply are the additional authority. A systemic authz regression test asserts every registered tool falls into exactly one safe authorization category.

  A new `ai_transport` enum value `automation` records the AI action's tool calls in the `ai_tool_calls` audit log. No new durable state beyond that; each tool is a thin, deterministic wrapper over an existing RPC, so every pod behaves identically.

  This is a beta minor.

- 9dcc848: Auto-resolve anomalies that settle at a new normal, and add global suppression.

  Part A (bug fix): a confirmed anomaly used to stay stuck in `anomaly` indefinitely when the metric settled at a new stable level. Both detectors now carry a baseline-independent self-resolution path - spike: after `STABLE_RESOLUTION_RUN_COUNT` (5) consecutive healthy samples within `STABLE_RESOLUTION_RELATIVE_BAND` (10%) the row self-resolves to `recovered`; drift: when the projected change goes flat relative to the new mean for `STABLE_DRIFT_RESOLUTION_RUN_COUNT` (2) analyzer runs. The original baseline-relative recovery path is unchanged.

  Part B (feature): global (per-row) suppression. New `suppressedAt` / `suppressedValue` / `suppressedBaseline` columns (Drizzle migration `0005`), `suppressAnomaly` / `unsuppressAnomaly` RPCs gated by `anomaly_feed.manage`, and a `suppression` filter on `getAnomalies` (default `active` hides suppressed rows). Suppressed rows drop out of the dashboard badge/widget active count; the widget exposes an eye-off suppress affordance. Suppression auto-clears once the observed value moves more than `SUPPRESSION_REACTIVATION_DELTA` (25%) from the value it was suppressed at. All suppression state lives on the shared `anomalies` row, so every pod reads the same active/suppressed set. Distinct from the existing per-user notification mute.

  This is a beta minor.

- 9dcc848: Harden config-versioning so stored configs always migrate-then-validate and broken migration chains fail fast at boot.

  - `@checkstack/backend-api` `Versioned<T>` gains `parseAssumingV1` (migrate-from-v1 then validate leniently, runtime path), `parseStrictAssumingV1` (migrate then validate strictly, editor path), and `validateMigrationChainFromV1()`. A standalone pure helper `assertMigrationChainFromV1({ version, migrations })` is the single shared implementation behind the constructor guard and `validateMigrationChainFromV1`.
  - `Versioned` now validates its own v1 -> `version` chain in the constructor, which runs at module import / plugin registration. A new `no-restricted-syntax` ESLint rule bans calling `parse` / `safeParse` / `parseAsync` / `strict` directly on a `Versioned`'s `.schema` member.
  - Auth strategy migration chains are validated at the `betterAuthExtensionPoint.addStrategy` chokepoint (`@checkstack/auth-backend`).
  - Automation action AND trigger configs migrate-then-validate (lenient at dispatch, strict in the editor validator, recursing into `choose`/`parallel`/`repeat`/`sequence` blocks). The `run_script` / `run_shell` action configs bump to `version: 2` dropping the removed `sandbox` key, fixing the editor's `Unrecognized key: sandbox` error.
  - Anomaly read path now validates: `getAnomalyConfig` / `getAnomalyAssignmentConfig` run stored records through `Versioned.parseRecord`; `PartialAnomalySettingsSchema` moved to `@checkstack/anomaly-common`. Notification ConfigService reads thread the migrations argument, and per-strategy `userConfig` is migrate-then-validated before `send()`.
  - gitops-apply migrate-then-validates authored health-check config; integration connection validation routes through `safeValidate`. The latent HTTP health-check `result` schema (at `version: 3` with no migrations) now ships a pass-through v1 -> v2 -> v3 chain.

  BREAKING CHANGES (fail-fast at boot, intended):

  - Any `Versioned` config with `version > 1` and an incomplete or non-contiguous migration chain now throws at construction (boot) instead of failing lazily on first read. This covers every `Versioned` instance repo-wide, including future plugin types. Out-of-tree plugins shipping such a config must add the missing migration step(s); all in-repo strategies already have complete chains.
  - An auth strategy declaring `configVersion > 1` without a complete chain throws at registration.
  - A trigger's per-automation config is now a versioned `config: Versioned<TConfig>` instead of a bare `configSchema?`. Plugins registering triggers with `configSchema:` must wrap it: `config: new Versioned({ version: 1, schema })`. The underlying schema stays reachable via `config.schema`; triggers without per-automation config are unaffected.

  State and scale: all affected reads resolve from shared Postgres / in-process registries, so every pod sees the same migrated answer. No new framework-owned current-state store.

  This is a beta minor.

- 9dcc848: Align workspace dependency versions and migrate React Router to v7.

  BREAKING CHANGES (React Router v7): All frontend packages now depend on `react-router-dom@^7.16.0`. Previously the workspace declared four divergent ranges (`^6.20.0`, `^6.22.0`, `^7.1.1`, `^7.14.2`), which resolved both `react-router@6` and `react-router@7` into a single bundle. Everything is now unified on v7. The public imports the app uses (`BrowserRouter`, `Routes`, `Route`, `Link`, `NavLink`, `MemoryRouter`, `useNavigate`, `useParams`, `useSearchParams`, `useLocation`) are unchanged between v6 and v7, so no source rewrites were required - but any out-of-tree plugin still on react-router v6 should upgrade to v7 (see the React Router v6 -> v7 upgrade guide) to share the host's single router instance via the import map.

  Other unified ranges (no API change): `react` -> `^18.3.1`, the `@orpc/*` family (`contract`, `server`, `client`, `tanstack-query`, `openapi`, `zod`) -> `^1.14.4`, and `better-auth` -> `^1.6.13`.

  Removed the pre-rename `@orpc/react-query` leftover from `@checkstack/frontend-api`; its `createRouterUtils` / `RouterUtils` / `ProcedureUtils` now come from `@orpc/tanstack-query` (the package already in use).

  Stale in-range runtime deps pulled up to current published versions: `hono` `^4.12.23`, `@tanstack/react-query` (+devtools) `^5.100.14`, `date-fns` `^4.4.0`, `jose` `^6.2.3`, `tar` `^7.5.16`, `semver` `^7.8.1`, `@xyflow/react` `^12.11.0`.

### Patch Changes

- 9dcc848: Assorted bug fixes and small hardening across the platform.

  - announcement-backend: `updateAnnouncement` now invalidates the active-announcements and admin-list caches (it was missing the `invalidateAllActive` / `invalidateListAll` calls), so an edited announcement no longer stays stale up to the 45s TTL.
  - anomaly-backend: anomaly/drift state transitions (confirmations, recoveries, self-resolutions) now log at `debug` instead of info/warn - they are already surfaced via the `ANOMALY_STATE_CHANGED` signal, so logging them louder just added noise; genuine failure paths stay `warn`.
  - backend: the `/api/:pluginId/*` dispatcher now populates `requestHeaders` on the per-request RPC context, so a handler that re-enters the router as the originating user (e.g. an AI tool's user-scoped client) can forward the caller's session cookie / bearer - previously the loopback failed with "Authentication required". Guarded by a real end-to-end integration test. The HTTP server idle timeout is also raised (default 255s, configurable via `CHECKSTACK_SERVER_IDLE_TIMEOUT_SECONDS`, clamped 0-255, reset on each streamed chunk) so long AI chat SSE turns are not severed mid-stream.
  - backend: a request for an unknown plugin id (`/api/<unknown>/...`) now returns `404 Not Found` instead of `500` (and logs at warn, not error, since it is a client request) - an unknown _procedure_ on a known plugin already 404'd. The in-app docs namespace `/checkstack/*` now serves Starlight's own `404.html` with a real 404 status for a missing doc, instead of falling through to the SPA catch-all and 200-ing the app shell. Both guarded by tests.
  - automation-common: remove polynomial-time backtracking from `toShellEnvKey`'s underscore-trim (CodeQL `js/polynomial-redos`); a negative look-behind anchors the trailing run, keeping the trim linear.
  - common + script-packages-common: the pure transport-safe sandbox-policy schema (`sandboxPolicySchema` and its sub-schemas + inferred types) moved to `@checkstack/common` (the neutral base), removing two inverted deps that existed only to reach the shape; `@checkstack/backend-api` continues to re-export it. The schema is no longer exported from `@checkstack/script-packages-common`. Pure refactor, no behavior change.
  - catalog-backend: reject duplicate system names (a `CONFLICT` on create/rename, enforced by a pre-write check AND a new DB unique index on `systems.name`, migration 0004 which first resolves pre-existing duplicates by suffixing).
  - catalog-frontend: detail-page cleanups (use `<NotFound />` not `<AccessDenied />` on the not-found branch, a readable key/value metadata list via `normalizeMetadata`, runtime locale via `formatDate`); and stop the browse view re-rendering on every health report (adopt a new statuses report only when a value actually changed, via `healthStatusesEqual`, so rows stay stable and interactive).
  - healthcheck-backend: fix the daily-rollup retention step failing with an `ON CONFLICT` mismatch (SQLSTATE 42P10) after `environmentId` joined the `health_check_aggregates` unique constraint - the rollup now groups by (day, environmentId, sourceId) and uses a single exported conflict-target constant (`DAILY_AGGREGATE_CONFLICT_TARGET`) kept in lock-step with the schema by a unit test.
  - automation-frontend: the service-account picker's "Learn more" links are now absolute URLs to the deployed Astro docs site (they 404ed as in-app relative paths). The Monaco script editor double-init crash is fixed (serialized cold init, a guarded `monacoGuard` accessor, theme/type effects gated on `apiReady`).
  - auth-frontend: bound the desktop user-menu popover height (`max-h-[var(--radix-popover-content-available-height)]` + `overflow-y-auto`) so it no longer clips on short viewports, and fold the standalone `Account > Profile` item into a focusable name/email header (`profileHref` on `UserMenu`); the now-empty `Account` group no longer renders.
  - satellite-frontend: picked up via the sidebar-nav migration (account-only user menu).

  (Related UI fixes - the Monaco editor following the app theme, the `DynamicOptionsField` no-flash fix, the shared `Spinner`, GFM tables, and the user-menu popover bound - land their `@checkstack/ui` bump in the UI/perf changesets where `@checkstack/ui` is already minored.)

  This is a beta patch.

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
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
  - @checkstack/ai-backend@0.1.0
  - @checkstack/backend-api@0.21.0
  - @checkstack/healthcheck-backend@1.6.0
  - @checkstack/healthcheck-common@1.5.0
  - @checkstack/catalog-backend@1.4.0
  - @checkstack/notification-common@1.3.0
  - @checkstack/anomaly-common@1.3.0
  - @checkstack/catalog-common@2.3.0
  - @checkstack/common@0.13.0
  - @checkstack/gitops-backend@0.5.0
  - @checkstack/gitops-common@0.6.0
  - @checkstack/cache-api@0.3.9
  - @checkstack/queue-api@0.3.9
  - @checkstack/signal-common@0.2.6
  - @checkstack/cache-utils@0.2.14

## 1.1.9

### Patch Changes

- Updated dependencies [a57f7db]
- Updated dependencies [0d9e5d8]
  - @checkstack/backend-api@0.20.0
  - @checkstack/healthcheck-backend@1.5.0
  - @checkstack/cache-api@0.3.8
  - @checkstack/catalog-backend@1.3.1
  - @checkstack/gitops-backend@0.4.1
  - @checkstack/queue-api@0.3.8
  - @checkstack/cache-utils@0.2.13

## 1.1.8

### Patch Changes

- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
  - @checkstack/backend-api@0.19.0
  - @checkstack/gitops-common@0.5.0
  - @checkstack/gitops-backend@0.4.0
  - @checkstack/healthcheck-backend@1.4.0
  - @checkstack/healthcheck-common@1.4.0
  - @checkstack/catalog-backend@1.3.0
  - @checkstack/cache-api@0.3.7
  - @checkstack/queue-api@0.3.7
  - @checkstack/cache-utils@0.2.12

## 1.1.7

### Patch Changes

- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [6d52276]
- Updated dependencies [35bc682]
  - @checkstack/healthcheck-backend@1.3.0
  - @checkstack/catalog-backend@1.2.0
  - @checkstack/common@0.12.0
  - @checkstack/backend-api@0.18.0
  - @checkstack/healthcheck-common@1.3.0
  - @checkstack/catalog-common@2.2.3
  - @checkstack/anomaly-common@1.2.3
  - @checkstack/gitops-backend@0.3.7
  - @checkstack/gitops-common@0.4.2
  - @checkstack/notification-common@1.2.1
  - @checkstack/signal-common@0.2.5
  - @checkstack/cache-api@0.3.6
  - @checkstack/queue-api@0.3.6
  - @checkstack/cache-utils@0.2.11

## 1.1.6

### Patch Changes

- Updated dependencies [ba07ae2]
  - @checkstack/healthcheck-common@1.2.0
  - @checkstack/healthcheck-backend@1.2.0
  - @checkstack/backend-api@0.17.1
  - @checkstack/cache-api@0.3.5
  - @checkstack/catalog-backend@1.1.6
  - @checkstack/gitops-backend@0.3.6
  - @checkstack/queue-api@0.3.5
  - @checkstack/cache-utils@0.2.10

## 1.1.5

### Patch Changes

- f23f3c9: Add `correlationMiddleware` to `@checkstack/backend-api` and apply it
  to every plugin/core router so each request carries a stable
  `x-correlation-id` (read from the inbound header, or freshly minted
  via `crypto.randomUUID()` when absent) and an auto-injected child
  logger bound with `{ correlationId, pluginId, userId? }`. The ID is
  echoed back on the response header so the caller can correlate their
  client-side trace to the server logs.

  The `Logger` interface in `@checkstack/backend-api` now formally
  documents the structured-metadata convention (`logger.info("msg",
{ ...meta })`) alongside the long-standing varargs shape. Winston's
  splat handling already routes both shapes through the same vararg
  slot, so existing call sites are unaffected. A new optional
  `Logger.child(meta)` method captures the metadata-binding contract the
  new middleware relies on; production loggers always implement it,
  minimal test mocks may omit it (the middleware falls back gracefully).

  `RpcContext` grew two optional `Headers` bags, `requestHeaders` and
  `responseHeaders`, populated by the outer Hono `/api/*` and `/rest/*`
  handlers in `@checkstack/backend`. They are write-through observation
  points for middleware; an `RpcContext` constructed without them (S2S
  clients, tests) keeps working — the echo is a silent no-op and the ID
  is still bound onto the child logger for server-side correlation.

  The scaffolding template in `@checkstack/scripts` was updated so any
  new plugin generated via `bun run create` wires the middleware in the
  expected `.use(correlationMiddleware).use(autoAuthMiddleware)` order
  out of the box.

- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
  - @checkstack/common@0.11.0
  - @checkstack/backend-api@0.17.0
  - @checkstack/catalog-backend@1.1.5
  - @checkstack/gitops-backend@0.3.5
  - @checkstack/healthcheck-backend@1.1.4
  - @checkstack/notification-common@1.2.0
  - @checkstack/anomaly-common@1.2.2
  - @checkstack/catalog-common@2.2.2
  - @checkstack/gitops-common@0.4.1
  - @checkstack/healthcheck-common@1.1.2
  - @checkstack/signal-common@0.2.4
  - @checkstack/cache-api@0.3.4
  - @checkstack/queue-api@0.3.4
  - @checkstack/cache-utils@0.2.9

## 1.1.4

### Patch Changes

- Updated dependencies [a06b899]
- Updated dependencies [a06b899]
  - @checkstack/backend-api@0.16.0
  - @checkstack/notification-common@1.1.1
  - @checkstack/cache-api@0.3.3
  - @checkstack/catalog-backend@1.1.4
  - @checkstack/gitops-backend@0.3.4
  - @checkstack/healthcheck-backend@1.1.3
  - @checkstack/queue-api@0.3.3
  - @checkstack/anomaly-common@1.2.1
  - @checkstack/catalog-common@2.2.1
  - @checkstack/healthcheck-common@1.1.1
  - @checkstack/cache-utils@0.2.8

## 1.1.3

### Patch Changes

- b33fb4d: Refresh `bun.lock` to clear MEDIUM-severity Trivy advisories on transitive
  runtime dependencies. No public API change — bumping every workspace
  package that lists `@orpc/server` as a direct dep so consumers re-resolve
  the optional `ws` peer to the patched release on their next install.

  - `ws` `8.20.0` → `8.20.1` (CVE-2026-45736). Pulled into the install tree
    as `@orpc/server`'s optional WebSocket peer; Bun auto-installs it into
    every backend package that depends on `@orpc/server`, so a stale 8.20.0
    ships in the consumer's `node_modules` until the parent package
    re-resolves.
  - `brace-expansion` `5.0.5` → `5.0.6` (CVE-2026-45149). Pulled in only
    through dev tooling (`minimatch@10` via `@typescript-eslint` and
    `storybook`'s `glob@13`), so it does not ship to consumers and no
    workspace `package.json` lists it; the lockfile bump alone clears the
    finding for the Docker image and the local dev tree. No version bump
    is attributed to this advisory.

  The fix lives entirely in `bun.lock` — no `package.json`, `overrides`, or
  `resolutions` change is needed because both parent ranges (`minimatch@10
→ brace-expansion@^5.0.5`, `@orpc/server / storybook / happy-dom →
ws@>=8.18.x`) already accept the patched releases, and `bun install`
  keeps the resolved versions sticky after the initial `bun update`.

- Updated dependencies [1909a61]
- Updated dependencies [b33fb4d]
  - @checkstack/backend-api@0.15.3
  - @checkstack/catalog-backend@1.1.3
  - @checkstack/gitops-backend@0.3.3
  - @checkstack/healthcheck-backend@1.1.2
  - @checkstack/cache-api@0.3.2
  - @checkstack/queue-api@0.3.2
  - @checkstack/cache-utils@0.2.7

## 1.1.2

### Patch Changes

- Updated dependencies [b627562]
  - @checkstack/catalog-backend@1.1.2
  - @checkstack/gitops-backend@0.3.2
  - @checkstack/healthcheck-backend@1.1.1

## 1.1.1

### Patch Changes

- Updated dependencies [7c97b43]
- Updated dependencies [9016526]
  - @checkstack/healthcheck-backend@1.1.0
  - @checkstack/common@0.10.0
  - @checkstack/catalog-common@2.2.0
  - @checkstack/healthcheck-common@1.1.0
  - @checkstack/notification-common@1.1.0
  - @checkstack/anomaly-common@1.2.0
  - @checkstack/gitops-common@0.4.0
  - @checkstack/backend-api@0.15.2
  - @checkstack/catalog-backend@1.1.1
  - @checkstack/gitops-backend@0.3.1
  - @checkstack/signal-common@0.2.3
  - @checkstack/cache-api@0.3.1
  - @checkstack/queue-api@0.3.1
  - @checkstack/cache-utils@0.2.6

## 1.1.0

### Minor Changes

- 42abfff: Remove global anomaly settings — configuration is now field-only.

  `AnomalySettings` (template- and assignment-level) no longer carries
  `sensitivity`, `confirmationWindow`, `driftEnabled`, or `driftThreshold`.
  These were duplicating the per-field configuration path with awkward
  cascade semantics, and a single global multiplier was meaningless across
  fields with different units (ms, %, counts).

  The schema retains only the truly global concerns:

  - `enabled` — master kill switch for the assignment
  - `baselineWindow` — there is one history per system, not per field
  - `notify` — one notification preference per assignment
  - `fieldOverrides` — per-field configuration (where everything else now lives)

  `resolveEffectiveConfig` collapses to two layers: field override → schema
  default → engine fallback constant. The plugin-author defaults set via
  `x-anomaly-*` annotations now drive sensitivity/window/drift across the
  detector and drift evaluator (previously only floors were threaded
  through the schema layer).

  **Breaking changes:**

  - Any global `sensitivity`/`confirmationWindow`/`driftEnabled`/
    `driftThreshold` values previously stored in `anomaly_configurations`
    or `anomaly_assignments` are silently stripped on parse. Users who
    customized these globals will revert to the plugin's tuned per-field
    defaults; if they want to keep those values they must re-apply them
    per field in the new UI.
  - `AnomalySettingsForm` no longer renders the global sliders. The form
    now shows: enable toggle, baseline window selector, notify toggle,
    field overrides editor.
  - `AnomalyFieldOverridesEditor` props `defaultSensitivity`,
    `defaultConfirmationWindow`, `defaultDriftEnabled`, `defaultDriftThreshold`
    are removed. Engine fallbacks (1.0, 3, true, 2) are now hard-coded
    internal constants used only when neither field override nor schema
    default is set.
  - The GitOps `System.anomaly` entry schema (in `anomaly-gitops-kinds`)
    drops `sensitivity`, `confirmationWindow`, `driftEnabled`, and
    `driftThreshold` to match the new `AnomalySettings` shape. YAML files
    declaring those fields will be rejected at parse time — operators
    must move per-field tuning into `fieldOverrides`.

  This change makes the override model trivial to explain ("plugin defaults,
  overridden per field") and removes a class of confusing "where did this
  threshold come from?" questions.

- 42abfff: Add practical-significance floors to anomaly detection.

  Two new schema annotations — `x-anomaly-min-absolute-delta` and `x-anomaly-min-relative-delta` — let plugin authors and operators suppress alerts whose statistical deviation is large but practical impact is negligible. Both floors must clear in addition to the existing μ ± Nσ trigger; defaults are 0 (disabled) so existing behaviour is unchanged.

  This is the fix for cases like a 6 ms latency baseline whose σ ≈ 1 ms causes routine 20 ms blips to fire as anomalies despite Δ=14 ms being operationally irrelevant. With `min-absolute-delta: 50` and `min-relative-delta: 0.5`, those blips stay silent while a 6 ms → 200 ms spike still fires.

  Built-in plugins ship with sensible defaults applied to every per-run field: 50 ms + 50 % for ms-unit fields, 5 percentage points for `%`-unit fields, 1 + 25 % for counter fields, 1 GB + 5 % for disk fields, 50 MB + 10 % for memory fields, 1 day for TLS expiry, 0.5 + 25 % for load average, 1 + 5 % for Minecraft TPS. Operators can override per-system or per-field via the assignment UI.

- f6f9a5c: Add GitOps extensions for declarative anomaly configuration.

  Two extensions are now registered against the kind registry:

  - `Healthcheck.anomaly` — accepts the full `AnomalySettings` shape and
    applies it to the healthcheck's anomaly template via
    `updateAnomalyConfig` on reconcile.
  - `System.anomaly` — accepts an array of per-healthcheck overrides,
    each scoped via `healthcheckRef: { kind: Healthcheck, name: ... }`,
    and applies them with `updateAnomalyAssignmentConfig`. The
    healthcheck reference is the GitOps source of truth; UI edits to
    managed entries are blocked by the existing assignment-level lock.

  Spec schema documentation for `Healthcheck.anomaly.fieldOverrides` is
  registered **per collector field**, conditioned on the selected
  `collectors[].config` variant — same pattern the `collectors[].assertions`
  docs use, so the kind-registry browser pre-populates the available
  result fields once a collector is chosen. The System extension's
  `fieldOverrides` falls back to a generic variant since the relevant
  collector lives on the referenced Healthcheck rather than a sibling.

### Patch Changes

- Updated dependencies [42abfff]
- Updated dependencies [42abfff]
- Updated dependencies [f6f9a5c]
- Updated dependencies [1ef2e79]
- Updated dependencies [aa89bc5]
  - @checkstack/anomaly-common@1.1.0
  - @checkstack/common@0.9.0
  - @checkstack/gitops-common@0.3.0
  - @checkstack/gitops-backend@0.3.0
  - @checkstack/catalog-common@2.1.0
  - @checkstack/catalog-backend@1.1.0
  - @checkstack/queue-api@0.3.0
  - @checkstack/cache-api@0.3.0
  - @checkstack/backend-api@0.15.1
  - @checkstack/healthcheck-backend@1.0.4
  - @checkstack/healthcheck-common@1.0.2
  - @checkstack/notification-common@1.0.2
  - @checkstack/signal-common@0.2.2
  - @checkstack/cache-utils@0.2.5

## 1.0.3

### Patch Changes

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

- Updated dependencies [50e5f5f]
  - @checkstack/backend-api@0.15.0
  - @checkstack/catalog-backend@1.0.2
  - @checkstack/catalog-common@2.0.1
  - @checkstack/common@0.8.0
  - @checkstack/healthcheck-backend@1.0.3
  - @checkstack/queue-api@0.2.18
  - @checkstack/anomaly-common@1.0.1
  - @checkstack/cache-api@0.2.4
  - @checkstack/cache-utils@0.2.4
  - @checkstack/healthcheck-common@1.0.1
  - @checkstack/notification-common@1.0.1
  - @checkstack/signal-common@0.2.1

## 1.0.2

### Patch Changes

- Updated dependencies [302cd3f]
  - @checkstack/backend-api@0.14.1
  - @checkstack/cache-api@0.2.3
  - @checkstack/catalog-backend@1.0.1
  - @checkstack/healthcheck-backend@1.0.2
  - @checkstack/queue-api@0.2.17
  - @checkstack/anomaly-common@1.0.0
  - @checkstack/cache-utils@0.2.3
  - @checkstack/catalog-common@2.0.0
  - @checkstack/common@0.7.0
  - @checkstack/healthcheck-common@1.0.0
  - @checkstack/notification-common@1.0.0
  - @checkstack/signal-common@0.2.0

## 1.0.1

### Patch Changes

- Updated dependencies [2a749d3]
  - @checkstack/healthcheck-backend@1.0.1

## 1.0.0

### Major Changes

- 32d52c6: feat: notification target pattern + per-spec subscriptions

  Replaces the all-or-nothing catalog system/group notification model with a
  platform-level target pattern. Each notification-emitting plugin declares
  _subscription specs_ against typed _target_ objects exported from the
  target's owning plugin (catalog ships `catalogSystemTarget` and
  `catalogGroupTarget`). Notification-backend handles every per-resource
  group lifecycle, parent-edge inheritance, and legacy-subscription seeding
  — plugins never author groupId helpers, lifecycle hooks, or migration
  code again.

  **Plugin-author surface area is now ~12 lines per emitter:**

  ```ts
  // <plugin>-common
  const { defineSubscription } = createSubscriptionFactory(pluginMetadata);
  export const fooSystemSubscription = defineSubscription({
    localId: "system",
    target: catalogSystemTarget,
    display: { title: "Foo Alerts", description: "...", iconName: "Bell" },
  });

  // <plugin>-backend register()
  env.registerSubscriptionSpecs([fooSystemSubscription]);
  //   ^ feeds the plugin loader's dependency sorter — each spec's
  //     target.ownerPlugin becomes an implicit init-order dep, so this
  //     plugin automatically waits for catalog (the target owner) to
  //     finish init + afterPluginsReady before its own runs.

  // <plugin>-backend afterPluginsReady
  await notificationClient.registerSubscriptionSpec(
    specToRegistration(fooSystemSubscription)
  );
  // dispatch
  await notificationClient.notifyForSubscription({
    specId: fooSystemSubscription.specId,
    resourceKeys: [systemId],
    title,
    body,
    importance,
    action,
    collapseKey,
    subjects,
  });

  // <plugin>-frontend
  createNotificationSubscriptionExtension({ spec: fooSystemSubscription });
  ```

  **Migrated plugins**: anomaly, incident, maintenance, healthcheck,
  dependency. Each lost its bespoke `notification-groups.ts`,
  `bootstrap*NotificationGroups`, `ensure*Group`, and inheritance walk —
  all of that is now centralized in notification-backend's
  `subscription-engine`.

  **Plugin loader change** (`@checkstack/backend-api`,
  `@checkstack/backend`): the register-time API gains
  `env.registerSubscriptionSpecs([...specs])`. The dependency sorter
  walks `spec.target.ownerPlugin` for every declared spec and adds the
  target owner as an init-order dependency of the emitting plugin. This
  guarantees that catalog (the owner of the platform's `system` and
  `group` targets) completes init + afterPluginsReady before any
  emitting plugin tries to register its specs against the notification
  service — no string-prefix heuristics, no manual `dependsOnPlugins`
  list, no stub rows. Plugins that fail to declare their specs at
  register time get a clear `Target type X is not registered. Did the
emitting plugin declare this spec via env.registerSubscriptionSpecs?`
  error from the dispatcher.

  **Removed** (no backwards compat):

  - `catalogClient.notifySystemSubscribers` and
    `catalogClient.notifyManySystemSubscribers`
  - `notificationClient.notifyUsers` and `notificationClient.notifyGroups`
    as direct dispatch primitives — replaced by spec-bound
    `notifyForSubscription`
  - catalog's `bootstrapNotificationGroups` (replaced by
    `bootstrapNotificationTargets`)

  **Enforcement**: the dispatcher rejects calls referencing unregistered
  specIds, specs owned by other plugins, or resourceKeys that haven't been
  pushed via `upsertNotificationResource`. Display metadata for any
  groupId is recoverable via the spec registry, so audit lists render
  correct labels even when an emitter's frontend isn't loaded.

  **Per-field anomaly mute** keeps working — it now lives inside the
  generic SubscriptionRow's optional `SubControls` panel
  (`AnomalyFieldMuteList`), exposed through the catalog system detail
  page's notifications card.

  The catalog system detail page renders a "Notifications" card hosting
  `SystemNotificationSubscriptionsSlot`. The matching group surface is
  not yet rendered — group-level subscriptions are wired end-to-end on
  the backend; a follow-up will add the host UI.

  **Migration of existing subscribers**: target types declare a
  `legacyGroupIdTemplate`; on first registration of each spec,
  notification-backend reads subscribers from the legacy
  `catalog.system.<id>` / `catalog.group.<id>` groups and seeds the new
  spec groups exactly once per (spec × resource) pair, tracked in
  `subscription_migrations`. Anomaly stays opt-in (its target also
  declares the template, but the user-explicit nature of the original
  opt-in flow means the seeding produces the same set of subscribers
  they already had).

### Minor Changes

- 32d52c6: feat(anomaly): per-system and per-field notification mute

  Anomaly notifications now flow through their own subscription group
  (`anomaly.system.<systemId>`) instead of the shared catalog system group, so
  users can opt out of anomaly noise without losing incident or healthcheck
  alerts for the same system. On first deploy, existing subscribers of each
  `catalog.system.<id>` group are seeded onto the new anomaly group so no one
  silently stops getting alerts.

  A new mute table (`anomaly_notification_mutes`) backs two granularities:

  - **Per-field**: silence a single noisy metric on one system.
  - **Per-system**: silence every anomaly for one system in one click.

  The system anomaly widget now exposes a bell icon on each anomaly row plus a
  `Mute all` toggle in the card header. Mutes are user-scoped and persist
  across sessions.

  Catalog gains a `systemCreated` hook so anomaly (and any future plugin) can
  provision per-system state on creation rather than waiting for a restart.
  The notification service gains a `bulkSubscribe` service-RPC used by the
  one-time migration described above.

### Patch Changes

- 32d52c6: Bulk notifications affecting multiple systems and collapse lifecycle events into a single card.

  Notifications now carry an optional `subjects` array (the entities they affect) and an optional `collapseKey` (so related notifications collapse into one row per recipient). Incidents, maintenances, anomalies, healthchecks, and dependency-impact events route through these new fields, so an incident affecting three systems produces one in-app notification + one external send per subscriber instead of three. Lifecycle updates for the same entity (created → updated → resolved) also collapse, with an expandable "+N updates" timeline.

  Subject kinds are namespaced as `<pluginId>.<localKind>` and built via type-safe helpers exported from each domain's common package (`createSystemSubject`, `incidentCollapseKey`, etc.). The frontend kind registry (`registerSubjectKind`) lets plugins bind icon + label for their kinds; unknown kinds fall back to a generic chip.

  All notification strategies (SMTP, Slack, Discord, Teams, Telegram, Pushover, Gotify, Webex, Backstage) render the affected subjects natively in their format (HTML cards, Slack blocks, Discord embed fields, adaptive cards, markdown lists, etc.).

- 32d52c6: Add missing workspace/runtime deps that were only resolving locally via stale `node_modules` symlinks: `@checkstack/signal-common` in `anomaly-backend` and `@orpc/contract` in `frontend-api`. Both were imported as `import type` and went unflagged by the `no-extraneous-runtime-deps` rule, but failed `tsc` on clean CI installs.
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
  - @checkstack/anomaly-common@1.0.0
  - @checkstack/notification-common@1.0.0
  - @checkstack/catalog-backend@1.0.0
  - @checkstack/catalog-common@2.0.0
  - @checkstack/healthcheck-common@1.0.0
  - @checkstack/healthcheck-backend@1.0.0
  - @checkstack/backend-api@0.14.0
  - @checkstack/cache-api@0.2.2
  - @checkstack/queue-api@0.2.16
  - @checkstack/cache-utils@0.2.2

## 0.2.1

### Patch Changes

- Updated dependencies [208ad71]
  - @checkstack/anomaly-common@0.3.0
  - @checkstack/healthcheck-common@0.13.0
  - @checkstack/backend-api@0.13.1
  - @checkstack/healthcheck-backend@0.18.1
  - @checkstack/catalog-common@1.5.3
  - @checkstack/cache-api@0.2.1
  - @checkstack/queue-api@0.2.15
  - @checkstack/cache-utils@0.2.1

## 0.2.0

### Minor Changes

- 8d1ef12: ## Anomaly Detection & UI Improvements

  ### Anomaly Detection Enhancements (Phase 2)

  - **`@checkstack/anomaly-backend`**: Implemented background baseline analyzer jobs and anomaly trend deviation detection mechanics.
  - **`@checkstack/anomaly-common`**: Added new baseline statistical logic and inference rules.
  - **`@checkstack/anomaly-frontend`**: Added new Anomaly Widget and refactored system detail rendering to be more human-readable.
  - **`@checkstack/dashboard-frontend`**: Refined the global anomaly widget and fixed hardcoded access gating to render appropriately.
  - **`@checkstack/healthcheck-backend`**: Connected executor telemetry to the anomaly pipeline.
  - **`@checkstack/healthcheck-frontend`**: Reconciled baseline display consistency in Drawer and charts.

  ### Notification Identifiers

  - **`@checkstack/incident-backend`**: Resolved system IDs to human-readable System Names within Incident notifications to eliminate ID-only alert content.
  - **`@checkstack/maintenance-backend`**: Adopted the same resolution strategy for Maintenance notifications to keep parity.

  ### UI Experience

  - **`@checkstack/incident-frontend`**: Fixed the "Back to X" BackLink to properly use `react-router` hook `useNavigate` instead of doing a full application reload.
  - **`@checkstack/healthcheck-frontend`**: Implemented `useNavigate` for seamless SPA back-linking.
  - **`@checkstack/integration-frontend`**: Updated connections and delivery logs links to navigate without hard reloads.

- 8d1ef12: Phase 2 of anomaly detection: trend drift detection.

  The background baseline analyzer now computes a linear regression slope across each field's chronologically-ordered history and runs a `detectDrift` evaluator that catches gradual "creeping degradation" never reaching the 3σ spike threshold. Drifts share the same `anomalies` table as spike anomalies via a new `kind` column (`spike` | `drift`, default `spike`); the existing suspicious → anomaly → recovered lifecycle is reused, ticking at the analyzer's hourly cadence with a default 2-run confirmation window.

  User-facing additions: a Trend Drift toggle and threshold slider on both the template and assignment anomaly settings panels (with per-field overrides), drift rows in the System Anomaly widget, dashed regression-line overlays on the auto-generated line charts, and a new `ANOMALY_TREND_DETECTED` signal for live UI updates. Plugin authors can disable drift per chartable field via `x-anomaly-drift-enabled: false` or tighten/loosen it via `x-anomaly-drift-threshold`.

- 8d1ef12: ## Per-entity caching with single-flight + safe invalidation across the dashboard hot paths

  ### `@checkstack/cache-api`

  - **Breaking** for backend implementors: `CacheProvider` now requires `deleteByPrefix(prefix: string): Promise<number>` for family-level invalidation. The in-memory provider implements it; downstream providers (Redis, etc.) must add it before upgrading.
  - `createScopedCache` forwards `deleteByPrefix` and keeps prefixes scoped to the calling plugin.

  ### `@checkstack/cache-utils` (new package)

  High-level read-through caching helpers built on `CacheProvider`:

  - `createCachedScope({ cacheManager, pluginId })` returns a scope with `wrap`, `wrapMany`, `invalidate`, and `invalidatePrefix`.
  - **Single-flight**: concurrent cache misses for the same key share one loader.
  - **Per-entity bulk caching** via `wrapMany` so list/bulk RPCs cache by id rather than by the full input shape — overlapping callers share entries and invalidation stays exact.
  - **Race-safe invalidation** via per-key epoch counters: a loader started before a mutation cannot repopulate the cache with stale data after the mutation invalidates it. The mutation invariant is `db.write → cache.invalidate (await) → signals.emit`.
  - Cache failures fall through to the loader so a cache outage cannot break reads.

  ### `@checkstack/backend`

  - The internal null `CacheProvider` (used when no cache backend is configured) now implements the new `deleteByPrefix` method as a no-op. Patch bump only — no behavior change for existing callers.

  ### `@checkstack/healthcheck-backend`

  - `getSystemHealthStatus` and `getBulkSystemHealthStatus` now read through a per-system cache (`healthcheck:status:<systemId>`), eliminating N database queries per dashboard refresh for unchanged systems.
  - Mutation paths (configuration CRUD, system associations, satellite ingest, queue-driven check runs, system/satellite removal hooks) invalidate affected keys before broadcasting their signals so frontend refetches always observe fresh data.

  ### `@checkstack/incident-backend`

  - `listIncidents`, `getIncident`, `getIncidentsForSystem`, and `getBulkIncidentsForSystems` now read through a scoped cache:
    - per-incident at `incident:<id>`
    - per-system at `system:<systemId>`
    - per-filter-shape at `list:<stable-stringify(filters)>` for the few list shapes the dashboard polls
  - Mutations (`createIncident`, `updateIncident`, `addUpdate`, `resolveIncident`, `deleteIncident`) invalidate the incident, every affected system, and every cached list before broadcasting `INCIDENT_UPDATED`.
  - The catalog `systemDeleted` cleanup hook drops that system's cached entries.

  ### `@checkstack/maintenance-backend`

  - `listMaintenances`, `getMaintenance`, `getMaintenancesForSystem`, and `getBulkMaintenancesForSystems` use the same per-entity / per-system / per-filter-shape pattern as incidents.
  - Mutations (`createMaintenance`, `updateMaintenance`, `addUpdate`, `closeMaintenance`, `deleteMaintenance`) invalidate before broadcasting `MAINTENANCE_UPDATED`.

  ### `@checkstack/catalog-backend`

  - Topology reads (`getEntities`, `getSystems`, `getSystem`, `getGroups`, `getSystemGroupIds`) cache under the `entity:` family (25s TTL).
  - Views (`getViews`) and per-system contacts (`getSystemContacts`) cache in their own families.
  - System / group / membership mutations drop the entire `entity:` family (every reader joins the same tables); view and contact mutations drop only their respective scopes.

  ### `@checkstack/slo-backend`

  - `listObjectives`, `getObjective`, `getObjectivesForSystem`, and `getBulkObjectivesForSystems` cache results including the expensive `engine.computeStatus` output.
  - Per-entity caching for the bulk handler so dashboards with overlapping system sets share entries.
  - Mutations (`createObjective`, `updateObjective`, `deleteObjective`) invalidate before broadcasting `SLO_STATUS_CHANGED`.

  ### `@checkstack/anomaly-backend`

  - New `router-cache.ts` adds a cache scope distinct from the existing detector baseline cache, keyed by stable filter hash.
  - `getAnomalies` and `getAnomalyBaselines` cache through this scope (15s TTL).
  - The detector invalidates the router cache before broadcasting `ANOMALY_STATE_CHANGED` on every state transition (suspicious/anomaly/recovered).
  - Config mutations also invalidate.

  ### `@checkstack/notification-backend`

  - `getUnreadCount`, `getNotifications`, and `getSubscriptions` cache per-user.
  - `markAsRead`, `deleteNotification`, `notifyUsers`, and `notifyGroups` invalidate every affected user's cache before sending realtime signals to that user.
  - `subscribe` and `unsubscribe` invalidate the user's subscription cache.

  ### `@checkstack/announcement-backend`

  - `getActiveAnnouncements` caches per-user (or anonymous) and per-`includeDismissed` flag (45s TTL — admin-driven, slowly changing).
  - `listAllAnnouncements` caches under a single key.
  - `dismissAnnouncement` only drops that user's cache; `createAnnouncement`, `updateAnnouncement`, `deleteAnnouncement` drop every user's cache before broadcasting `ANNOUNCEMENT_UPDATED`.
  - The auth `userDeleted` cleanup hook drops that user's cached entries.

- 8d1ef12: Added Categorical Anomaly Detection (Dominance Drift) support for non-numeric healthcheck values, and introduced Slider UI components for sensitivity and confirmation window anomaly settings.

### Patch Changes

- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
  - @checkstack/healthcheck-common@0.12.0
  - @checkstack/anomaly-common@0.2.0
  - @checkstack/healthcheck-backend@0.18.0
  - @checkstack/common@0.7.0
  - @checkstack/cache-api@0.2.0
  - @checkstack/cache-utils@0.2.0
  - @checkstack/backend-api@0.13.0
  - @checkstack/catalog-common@1.5.2
  - @checkstack/queue-api@0.2.14
