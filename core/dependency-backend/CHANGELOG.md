# @checkstack/dependency-backend

## 2.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/automation-backend-api@1.0.1
  - @checkstack/automation-common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/catalog-backend-api@1.0.1
  - @checkstack/catalog-common@3.0.1
  - @checkstack/command-backend-api@1.0.1
  - @checkstack/dependency-common@2.0.1
  - @checkstack/gitops-backend-api@1.0.1
  - @checkstack/gitops-common@1.0.1
  - @checkstack/healthcheck-backend-api@1.0.1
  - @checkstack/healthcheck-common@2.0.1
  - @checkstack/incident-common@2.0.1
  - @checkstack/maintenance-common@2.0.1
  - @checkstack/notification-backend-api@1.0.1
  - @checkstack/notification-common@2.0.1
  - @checkstack/signal-common@1.0.1
  - @checkstack/tips-backend-api@1.0.1
  - @checkstack/triage-backend-api@1.0.1
  - @checkstack/triage-common@1.0.1

## 2.0.0

### Major Changes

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

- fe5dedc: Catalog systems, groups and environments, dependencies, dashboards and embed widgets announce their full lifecycle through the generic `core.resource.created`, `core.resource.updated` and `core.resource.deleted` hooks (`emitResourceLifecycle`), from every write path (RPC, GitOps, automation actions, AI propose, cascades), after the write committed and only for what changed.

  Catalog: the single write service emits created, updated and deleted (one emission per delete, environments included, replacing the entity-tombstone emitter); a system gains an `updated` with `changedFields: ["groups"]` or `["environments"]` when its memberships change; reordering groups and changing the default environment announce `updated` too. Dependencies: edge create, update, delete and the system-deletion cascade. Dashboards: create, update, delete, the system-deletion cascade and the boot-time role rewrite. Embed: widget registration (`created`), plugin uninstall (`deleted`) and surface-toggle changes (`updated`).

  The dependency hook `dependency.impact_propagated` is renamed `dependency.impact.propagated` (the old id stays a `legacyIds` entry, so queued deliveries drain into the same consumers) and is now declared in `@checkstack/dependency-common` as `dependencyHooks.impactPropagated`.

  BREAKING CHANGES:

  - `dependencyHooks` is no longer exported from `@checkstack/dependency-backend`; import it from `@checkstack/dependency-common`. The hook id is now `dependency.impact.propagated`. The automation trigger keeps its persisted id `dependency.impact_propagated`.
  - `createDeletionHookHandlers` (`@checkstack/catalog-backend` internal `deletion-hooks`) is removed: deletions are announced by the catalog write service.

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

- fe5dedc: Dependencies follow the team roles on BOTH of their systems (configuration edge with two parents). Reading needs a role on either system; creating, editing or deleting an edge needs the Editor role on both. `updateDependency` and `deleteDependency` authorize by dependency id (the `systemId` input stays, additive); `createDependency` also requires manage on the target system. Edges of private systems are hidden from callers without a team role. The editor and the map offer only systems you can change, and edges you cannot change on both ends are read-only. Adds `dependencyResourceTypes`.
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

- fe5dedc: Adopt the `instanceAccess` union and the `listFilter` read scope.

  Every list and search that used the `listKey` post-filter (34 endpoints) now applies the caller's read scope inside its query, so pages and totals count only readable rows. Health-check and dependency bulk reads keyed by system id (`getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHeartbeat`, `getBulkSystemHealthMatrix`, `getBulkWarnings`) now authorize on `catalog.system` read instead of a type nobody holds grants on, so team-scoped callers see their systems. Redundant `registerAccessRules` calls are gone (the router registers the rules its contract uses). The scaffold templates use the new API. Rule ids and persisted grants are unchanged.

- fe5dedc: Contribute triage issue sources instead of ai-backend system-signal contributors. SLOs (gated per objective), incidents (gated per incident; severity critical/major/minor maps to critical/error/info), maintenances (info, gated per window), anomalies (one per field), dependencies (one per affected upstream), log/metric/trace streams (spikes, scrape failures, series caps and error spikes, gated per stream) and failed automation runs (last hour, cleared by a later success, gated per automation) each report their own issues. Incidents, maintenances and automations also contribute "My tasks" for the people who can manage them: incidents without an update for an hour, maintenances starting within 24 hours, and automations that failed in the last 24 hours. `slo-common` now exports `deriveSloSignal`. The ai-backend dependency was removed from the slo, anomaly and dependency backends.

  State and scale: every source derives from the plugin's existing Postgres tables (no new tables or migrations) and triage caches the result on the shared platform cache. Automation issues are not change-notified, so they refresh within the 15 s cache TTL.

- fe5dedc: Contribute to the system hub: scheduled and running maintenance (with the `maintenance` status while running) and maintenance activity, broadcasting `catalog.system.situation_changed` with every `maintenance.updated`; downstream reach (systems that depend on this one, up to three hops, unreadable ones only counted); breaching and at-risk SLOs; and confirmed, unsuppressed anomalies.
- fe5dedc: Sentence-case the backend-registered display names that users see: automation trigger, action and event names ("Create incident", "System created"), health-check strategy, collector and chart metric names ("Avg response time"), access-rule descriptions, notification group titles and email action labels. The fallback label for an unannotated collector field is sentence case too. The public status page hero and status rows show the status as glyph plus word instead of a coloured stripe or tinted fill. A new unit test (`scripts/check-display-name-case.test.ts`) fails when a backend registers a Title Case display name.

  Upgrade notes (not a breaking change to any package API):

  - display text only; ids, keys and stored values are unchanged. Anything that matches on the old display text (for example automation action names such as "Create Incident", collector names or chart labels) must use the sentence-case text.

- fe5dedc: Sentence-case the remaining Title Case UI labels (dialog titles, buttons, form labels, card titles, assertion operators, command palette titles, notification action labels, health-check strategy names for log, metric and trace streams) and update the docs, e2e specs and unit tests that match on them. The Satellites settings section is titled "Satellites" instead of "Fleet". Check-location wording is consistent ("location", not "vantage point"). The status-model docs list the values that stay neutral (plugin runtime and core, queue pending, audit moderate and low, announcement scheduled and expired, info and monitoring). The leftover grey-stripe comments are removed.

  BREAKING CHANGES:

  - `@checkstack/ui` no longer exports `neutralToneStyle` (it was unused and carried the grey `bg-border` accent stripe class). The health-check strategy display names are now "Log stream", "Metric stream" and "Trace stream".

- fe5dedc: Adopts the required plugin titles, access rule labels, automation categories, collector instance nouns and required problem stories (see the BREAKING CHANGES changeset `problem-story-required-names`): every plugin declares a title, a resource label and (where it contributes problems) a story on each bad report, and health-check stories name their entries in the collector's own noun. Stream health checks link to their stream from the problem story.
- fe5dedc: Nobody is told about the past after a downtime or an upgrade.

  Work that was due while no instance ran, or that an earlier release left in Redis, used to run whenever it was found. Now messages, on-call pages and automations about something more than an hour old are left out (a phone call after 15 minutes, "recovered" and held digests after a day). Cleanups and syncs always run. A problem that is still there is reported as soon as a check confirms it. Automation runs whose next step is that late end as failed and say why. The queue page shows what was left out in the last week.

  BREAKING CHANGES:

  - `staleAfterSeconds` is required on `registerWorker`, on `onHook` and `eventBus.subscribe` with `mode: "work-queue"`, and on `onEntityChanged` with work-queue delivery. Use `OUTWARD_STALE_AFTER_SECONDS` for work that tells somebody or starts something, `"never"` for cleanups.
  - A queue backend sets `dueAt` on `QueueJob` and `PendingJob`. Keep it across retries and moves.
  - Implementations of `QueueManager` add `recordSkippedJob` and `listSkippedJobs`.

- fe5dedc: Migrate the `dependency-edge` entity (now a `defineEntityType`), its triggers, `impact_propagated` and the dependency actions to the typed automation registries (`defineAction` / `defineTrigger` / `defineEntityTrigger`), removing every widening cast. Persisted ids and payloads are unchanged.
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

- fe5dedc: Add the welcome tour: a per-person side panel of short chapters that say what the signed-in user can do, with a Home welcome card, a "new for you" prompt for features that became usable for them, a Help menu entry and assistant support (`tour.listMyChapters`). Every verdict (chapters, steps, actions) is derived from the contract and includes team-scoped access (team grants, creator grants, system inheritance), not just global rules. Each plugin contributes its own chapter; `check:tour` fails CI when a listed route has none. Replaces the Getting started checklist on Home with a First steps chapter.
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

### Patch Changes

- fe5dedc: Triage issues, counts and tasks are intersected with the systems the caller can read, names come only from readable systems, and the healthy count is honest (null when a source failed or a hidden problem cannot be attributed). Sources can declare a human `title`; `getIssues` and `getMyTasks` return `sourceLabels`.
- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: Always clean up after a deleted system: its checks, SLOs, dependencies, dashboards, on-call attachments and stream links are removed even when the instance stops right after the delete. Plugins subscribe with the new `onCatalogResourceDeleted`.
- fe5dedc: Dependency alerts tell the truth, and reach people

  - Followers of a system now hear when a dependency goes from degraded to down. Before, only the first change and the recovery were announced, so the critical "Down because a dependency is down" message never came with the default settings.
  - A dependency message is no longer lost after a temporary error, and it is not sent twice when two dependencies fail together.
  - When the health of the dependencies cannot be read, Checkstack no longer says that all dependencies have recovered. The dependency warnings then show an error instead of nothing. Installations with more than 1000 connected systems get dependency warnings again.
  - During a large outage, working out who is affected no longer slows down health updates. It reads only the systems that matter, and uses the dependencies as they are at that moment.
  - Home shows dependency problems that count only in one environment.
  - Home, the assistant and notifications no longer name a system that the reader may not see as the cause of a problem.
  - The automation step "Create dependency" explained source and target the wrong way round. The source is the system that depends on the target. Please check automations that use this step: what they store has not changed.

- fe5dedc: Add contextual help to the config fields of every built-in automation action.

  - Each action field that needs more than its label now carries `x-help` (what it does, an example, how `{{ }}` templates apply, a common mistake). The automation editor shows it behind the "i" button and AI agents read the same text from `automation.getCapabilitySchema`.
  - `DynamicForm` now renders the help button for every field kind: pickers (with or without the template toggle), multi-type editors, secrets, booleans, arrays and JSON records, not only plain text, enum and number fields.
  - `getConfigMeta` merges metadata registered on an `.optional()` / `.default()` wrapper over the inner schema's metadata, so `withConfigMeta(requestTimeoutMs(), { ... })` no longer drops it.
  - The docs index reflects the extended `x-help` section of the config schema guide.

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

- fe5dedc: Automation actions of the dependency plugin now support a dry run in the editor's "Test this step" panel. It validates the target against live state and reports the exact change or job that would happen, without writing or enqueuing anything.
- fe5dedc: Mark the system, environment and group ids in automation trigger payloads and artifact types as entity references, so these triggers provide "this run's system" and `set_subject` can read the systems of an incident, maintenance, dependency or system artifact. Incident and maintenance outcomes declare that a run may be about several systems.

  The incident templates _Open an incident when a system stays down_ and _Open an incident when a system flaps_ now skip a run when this run's system is in maintenance (an outcome condition on `maintenance.maintenance_starts` with target `subject: true`), instead of reading `health.system.in_maintenance`.

- fe5dedc: Migrate to the typed-object foundation helpers (`emitHook`, `onHook`, `eventBus`, `signalService`, `notFound`, `withScopedTransaction`, `rpcClientAs`, `withConfigMeta`, worker `enqueue`/`handler`) and the bound `coreServices.eventBus`; integration frontends no longer read `hasConnectionSchema`.
- fe5dedc: Migrate to the 1.0 backend-api surface: import zod from `"zod"` (with `zod` as a runtime dependency), call the `env` and `rpc` registration methods with typed objects, take privileged services from `hostServices`, and use the new resource-resolver, extension-point and pinned-artifact shapes. No behaviour change.
- fe5dedc: Triage issue kinds are contributed by the owning plugins. Each source declares its kind with `defineTriageIssueKind` (label, verdict reason, primary action, and the kinds it `demotes` or `absorbs`), and triage applies maintenance demotion and incident folding from those relations. Served issues carry `kindLabel`, `kindReason` and `primaryActionLabel`.

  BREAKING CHANGES:

  - `TriageIssueKindSchema` is an open snake_case id instead of a closed enum. Existing kind values are unchanged.
  - `TriageIssueSource.kind` (and `createLinkedStreamTriageSource`'s `kind`) is a `TriageIssueKindDefinition` from `defineTriageIssueKind`, not a string.
  - `applyMaintenance` and `foldIntoIncidents` are replaced by `applyDemotions` and `applyFolding`, which take the declared kinds.
  - `TriageIssue` requires `kindLabel` and `kindReason`. `verdictReason` reads `kindReason`.

- fe5dedc: Dead-code cleanup with no public API change: drop package dependencies the package never imports (for example unused `zod`, `hono`, `@orpc/*`, `@checkstack/queue-api` and cross-plugin backend entries), remove internal helpers and type aliases with no caller, and wire previously duplicated literals to their named constants.
- fe5dedc: Register resources with `env.registerResource`: the access rules, the resource resolver and the inheritance edge are declared together, and the read rule id of a resolver is derived instead of repeated. No behaviour change; persisted rule ids, resource types and grants are identical. Catalog group and environment resolvers now also carry a read rule id.
- fe5dedc: Register the dependency cascade notification subscriptions (per system and per group). The backend sent cascade notifications against them but never declared the specs, so the notification service rejected them and subscribers received nothing.
- fe5dedc: Import the catalog, health check and dashboards contracts (`systemHubExtensionPoint`, `healthCheckHooks`, `dashboardBlockExtensionPoint`, the snapshot reader types, the entity kind ids) from the `*-backend-api` contract packages and drop the dependency on the catalog, health check and dashboards backends. Domain backends are now leaves, enforced by `bun run check:dependency-direction` and the `checkstack/no-cross-domain-backend-imports` ESLint rule.
- fe5dedc: `catalog.getSystemSituation` now reads the downstream systems' check health for the situation's environment (the environment slice, else the rollup), so downstream rows agree with the triage verdict overlay in an environment-scoped view. dependency-backend still never reads triage.
- fe5dedc: Every link from the app to the docs is built by one helper, and a guard checks that its page and heading exist. The links behave the same for operators: the docs are served by every instance at `/checkstack/`, on the operator's own domain, and the "Which image do I need?" and "Learn more" links of the satellite dialog, the custom-domain link of the status page builder and the field-help "Learn more" links now open that same-origin copy (the docs of the running version) instead of the public site. Nothing needs to be done when upgrading.

  Plugin authors: `docsPath({ slug, anchor? })` takes an object and a slug from `APP_DOC_SLUGS` (it took the slug as a plain argument); `docsUrl({ slug, anchor? })` is the absolute address on the public docs site, for text read outside the app (also available as `@checkstack/common/docs-links`). A field help `docsPath` (`x-help`) now holds the value of `docsPath(...)` (a same-origin `/checkstack/...` path) instead of a path below the docs root, and the field-help link no longer opens the public site. `bun run check:docs-links` fails when a docs link is written by hand or points at a page or heading that does not exist.

- fe5dedc: Replace the two options-resolver slots with `field.resource` and the one `OptionsResolverSlot`. Config fields that hold the id of a system, health check, incident, maintenance, dependency or stream now render the caller-scoped resource picker, so a picker only offers what the signed-in user may read and keeps a selection that is no longer visible. User, trace service and span, log pattern and variable, metric name and label, and automation state lists are typed `defineOptionsResolver` references contributed once through `OptionsResolverSlot`; the health-check editor hands them the strategy config as form host values. Stored configs are unchanged.

  BREAKING CHANGES:

  - `AutomationOptionsResolverSlot` and `AutomationOptionsResolverContext` are removed from `@checkstack/automation-common`. Contribute options lists through `OptionsResolverSlot` (`@checkstack/frontend-api`); entity link builders take `AutomationEntityLinkContext`. `AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER` is now a `defineOptionsResolver` reference.
  - `HealthCheckConfigOptionsResolverSlot` and `ConfigOptionsResolverContext` are removed from `@checkstack/healthcheck-frontend`. Contribute through `OptionsResolverSlot` and read the strategy config from `hostValues`.
  - `CATALOG_SYSTEM_OPTIONS_RESOLVER`, `HEALTHCHECK_CONFIGURATION_OPTIONS_RESOLVER`, `INCIDENT_OPTIONS_RESOLVER`, `MAINTENANCE_OPTIONS_RESOLVER`, `DEPENDENCY_OPTIONS_RESOLVER` and the stream `*_STREAM_OPTIONS_RESOLVER` constants are removed. Declare the field as `field.resource({ type, action })` or `"x-resource": { type, action }` with the owner's resource type.
  - The other stream resolver constants (`TRACESTREAM_SERVICE_OPTIONS_RESOLVER`, `LOGSTREAM_PATTERN_OPTIONS_RESOLVER`, `METRICSTREAM_METRIC_NAME_OPTIONS_RESOLVER`, ...) are now `defineOptionsResolver` references; use `.id` in a raw `"x-options-resolver"` hint.
  - `STREAM_OPTIONS_RESOLVER` is no longer exported from `@checkstack/tracestream-backend` and `@checkstack/logstream-backend`, nor `PATTERN_OPTIONS_RESOLVER` from `@checkstack/logstream-backend`.

- fe5dedc: Finish the form refactor wave. The `maintenance.add_update` status change, `dependency.create` impact, `catalog.update_metadata` strategy and `notification.send` importance automation configs now carry enum labels, and `maintenance.set_system` edits its window length with the duration input (stored in minutes as before). `@checkstack/maintenance-common` exports `MAINTENANCE_STATUS_LABELS`. The form guards are strict (no baseline) and also audit actions registered after plugins are ready. The AI docs index reflects the updated forms and fields guide (settings pages, hand-built forms, GitOps specs derived from forms, and the guard list).
- fe5dedc: Document every GitOps kind and extension (summary, description, complete and minimal examples, references, apply semantics, per-field descriptions). Health check strategy and collector configs and system dependencies are now checked by the manifest validator with the same strict rules as a sync.
- fe5dedc: GitOps writes of satellites, system dependencies and anomaly settings use the same write path as the API. Deleting a satellite (either way) now removes its problems, emits `satellite.removed` so health checks drop the satellite, and broadcasts it offline; notification follow resources stay in sync. GitOps and automation dependency changes fire the dependency triggers and history, broadcast and release grants on delete. GitOps anomaly settings invalidate the anomaly and baseline caches.
- fe5dedc: - Two dependencies added at the same time can no longer form a cycle.
  - Evaluating transitive dependency warnings takes time in proportion to the number of dependencies, also in layered graphs.
  - Deleting a dependency or a system takes back the stored impact, so a later outage is announced again.
- fe5dedc: A missed SLO no longer changes what visitors see on a public status page. An SLO is an internal target: the service may work fine while the month's target is already missed. Public pages now show checks, incidents, maintenance and the dependencies behind them; missed SLOs, anomalies, stream alerts and failed automations stay on the signed-in pages.

  A problem kind says so itself with the new `countsForVisitors` of `defineTriageIssueKind`. A kind that leaves it out stays internal.

- fe5dedc: Messages no longer show a record's id. Errors, dry-run summaries and confirm cards say the record's name where it is at hand, and else say it without the id ("This system no longer exists."). The id stays in the error's `data` or `cause` and in log lines.

  - `notFound({ what, id })` now reads "This <what> no longer exists." and carries `data: { id }`.
  - A dependency that would close a circle reports the systems as `data.systemIds` (`DependencyCycleErrorDataSchema`) instead of inside the message.
  - A maintenance window that an automation creates without a title is named after its system.
  - New: `noLongerExistsText({ thing })` in `@checkstack/common`.

- fe5dedc: Notifications say whether they report that something is over (`stage`), so a channel that leaves recoveries out can tell. Nothing else about these messages changed.
- fe5dedc: Migrated to `defineHook`, branded artifact and entity ids, entity-driven triggers, and `meta.gitops`. gitops-backend provides the lock service the RPC pipeline enforces. No persisted id, trigger, tool name or migration changed.
- fe5dedc: The built-in trigger consumer, the health-check executor, the rollup consumer and the telemetry pull worker and reconcile job are registered through `env.registerWorker` / `env.registerJob` with their historic queue and group names pinned. `backend-api` exports `WorkerRegistrar`; `test-utils-backend` adds `createWorkerRegistrar`, `stubRpcClient` and call capture on `createMockRpcClient`. Dependency mutations declare `meta.emits`.
- fe5dedc: Migrate to the one-phase init, scoped extension-point handles and `implementContract`. Registered ids are unchanged.
- fe5dedc: Register on the unified registry shape (`label`, `config: Versioned`, one `register` verb) and fix config schemas that the registration-time bounds audit caught (missing descriptions and bounds). Registered ids and stored configs are unchanged.
- fe5dedc: Migrate scheduled jobs, queue workers, user cleanup, cross-plugin clients, not-found errors and signal scope to the new plugin helpers. Persisted queue, group, job and signal ids are unchanged.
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

- b70153d: The system page and the system preview now say when a source such as health
  checks could not be read, instead of looking as if nothing were wrong. Every
  source names itself: the situation and activity `coverage` carry
  `sourceLabels`, and `reach.failedSources` names the failed sources behind the
  "Used by" list. The AI tool `catalog.getSystemSituation` tells the assistant to
  say the same.
- fe5dedc: Scripts, pipelines and SDK clients written for Checkstack 0.x keep working. The unversioned paths (`/api/<plugin>/...`, `/rest/<plugin>/...`) answer the way 0.x did: a renamed procedure is still found, a renamed input field is still understood and a response still holds the fields it had. A procedure whose feature is gone answers `410` with what to use instead. The versioned paths (`/api/<plugin>/v1/...`) are unchanged.

  - New in `@checkstack/backend-api`: the `LegacyApi` type with `legacyRename`, `legacyInputFields`, `legacyBareId`, `legacyOutput`, `legacyWholeList` and `legacyGone`, passed as `rpc.registerRouter({ router, contract, legacyApi })`.
  - A test compares the recorded 0.149.0 contracts with the current ones, so a difference cannot ship without a translation.

- fe5dedc: Authorize the per-system dependency reads on the system they are keyed by.

  `listSystemDependencies` and `getWarningsForSystem` were gated `{ by: "id" }` on the dependency type with a system id, so a team member of the system got a 403 and a global dependency reader could read a team-private system's edges. They are now `parent` on `catalog.system`. Warnings (`getWarningsForSystem`, `getBulkWarnings`) are derived only from edges whose systems the caller can read, so an unreadable upstream's name never appears.

  BREAKING CHANGES:

  - `SystemHubSourceAccess` no longer has the `{ kind: "rule", rule }` variant (it checked a system id against the feature's own type, the same bug). Use `{ kind: "system", rule }`.

- fe5dedc: GitOps kind definitions are typed honestly.

  - `EntityKindDefinition<TSpec>` types `TSpec` as the INPUT of `specSchema` (`z.ZodType<unknown, TSpec>`): `reconcile` gets the spec as authored, once the registry checked it against the schema, and a kind parses it when it needs defaults. The registry erases kinds and extensions through one helper each instead of casts.
  - An extension's `reconcile` now gets its namespace value PARSED with its `specSchema`, so schema defaults apply (the reconciler used to pass `System.dependencies` entries without their `impactType` and `transitive` defaults).
  - `validate` hooks get the unvalidated spec (`EntityEnvelope` / `extensionSpec: unknown`), because the manifest validator also runs them on specs the schema rejected. `readLenient`, `readLenientRecord` and `readLenientArray` narrow it. The Healthcheck and dependency hooks use them; a malformed entry no longer crashes the dependency check.
  - The `SLO` kind parses its spec before writing, so partial `burnRateThresholds` get their defaults instead of reaching the service half-filled.

  BREAKING CHANGES:

  - `EntityKindDefinition.specSchema` is `z.ZodType<unknown, TSpec>`, with `TSpec` the authored (input) shape. Type a definition as `EntityKindDefinition<z.input<typeof schema>>` and parse the spec in `reconcile` when you need defaults.
  - `validate` receives `entity: EntityEnvelope` (kinds) and `extensionSpec: unknown` (extensions). Narrow what you read.

- fe5dedc: Triggers and steps of automations are described in plain words, and their events and results name the systems, incidents and health checks they are about, so runs show names instead of ids. A system counts an automation as failing when its last run finished with errors.
- fe5dedc: Forms and editors say what they need and leave your data alone.

  - After a failed save every empty field says what to enter or choose, and the save bar names the first one and goes there. Before that nothing is red.
  - Opening a record no longer shows it as changed, and nothing is written until you save. This also covers records that were saved before a setting existed.
  - A field that may stay empty shows "Optional" after its label, once, in the same way everywhere.
  - Sign-in, registration, password and profile forms report a missing or wrong value in red text under the field, not in the browser's own message.

- fe5dedc: The dependency map opens on failing systems at a size you can read. Systems without dependencies are in a closed list under the map. You can switch to a list, which is what a phone opens. The legend sits under the map, and lines no longer cross the notes on them.

  New systems on the map are placed by their dependencies. Before, some were placed before the dependencies had loaded, so lines ran backwards. A box says the same status as the list and the page of the system. Texts and notifications say "dependency", not "upstream".

  Dependencies answer "How bad is it when this fails?" with "It stops working", "It works worse" or "Only for information". The Dependencies tab has edit and delete buttons per row, and deleting asks first.

- fe5dedc: A system that is down only because a dependency is down now says "Down" everywhere. Before, the Systems list, the sidebar and the public status page could say "No data" while the page of the system said "Down".

  The page of such a system names the reason ("payments-service is down"), and its overview no longer says that there is no status to show.

  The dependency map and its list show "Maintenance" for a system in maintenance, like every other page.

  BREAKING CHANGES:

  - `verdictsFromGroups` and `sinceFromGroups` need the new field `downstream` of a group (each affected system with its `systemId`, `status` and `since`) and include those systems.
  - In the answer of `triage.getIssues` it replaces `downstreamSystemIds`.
  - The titles of dependency issues are shorter: "payments-service is down" instead of "Dependency payments-service is down".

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
  - @checkstack/backend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/triage-common@1.0.0
  - @checkstack/catalog-common@3.0.0
  - @checkstack/incident-common@2.0.0
  - @checkstack/maintenance-common@2.0.0
  - @checkstack/dependency-common@2.0.0
  - @checkstack/automation-common@1.0.0
  - @checkstack/gitops-common@1.0.0
  - @checkstack/healthcheck-common@2.0.0
  - @checkstack/notification-common@2.0.0
  - @checkstack/signal-common@1.0.0
  - @checkstack/notification-backend-api@1.0.0
  - @checkstack/automation-backend-api@1.0.0
  - @checkstack/catalog-backend-api@1.0.0
  - @checkstack/command-backend-api@1.0.0
  - @checkstack/gitops-backend-api@1.0.0
  - @checkstack/healthcheck-backend-api@1.0.0
  - @checkstack/tips-backend-api@1.0.0
  - @checkstack/triage-backend-api@1.0.0

## 1.8.4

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
  - @checkstack/automation-backend@0.13.3
  - @checkstack/catalog-backend@1.12.4
  - @checkstack/catalog-common@2.10.2
  - @checkstack/command-backend@0.3.8
  - @checkstack/gitops-backend@0.5.36
  - @checkstack/dependency-common@1.9.2
  - @checkstack/healthcheck-common@1.22.1
  - @checkstack/incident-common@1.13.2
  - @checkstack/maintenance-common@1.13.2

## 1.8.3

### Patch Changes

- Updated dependencies [d82df87]
  - @checkstack/ai-backend@0.12.2
  - @checkstack/automation-backend@0.13.2
  - @checkstack/catalog-backend@1.12.3
  - @checkstack/healthcheck-backend@1.25.1

## 1.8.2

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
  - @checkstack/automation-backend@0.13.1
  - @checkstack/catalog-backend@1.12.2
  - @checkstack/backend-api@0.37.1
  - @checkstack/catalog-common@2.10.1
  - @checkstack/dependency-common@1.9.1
  - @checkstack/incident-common@1.13.1
  - @checkstack/maintenance-common@1.13.1
  - @checkstack/command-backend@0.3.7
  - @checkstack/gitops-backend@0.5.35

## 1.8.1

### Patch Changes

- @checkstack/catalog-backend@1.12.1
- @checkstack/healthcheck-backend@1.24.1

## 1.8.0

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
  - @checkstack/incident-common@1.13.0
  - @checkstack/maintenance-common@1.13.0
  - @checkstack/dependency-common@1.9.0
  - @checkstack/healthcheck-common@1.21.0
  - @checkstack/catalog-backend@1.12.0
  - @checkstack/healthcheck-backend@1.24.0
  - @checkstack/automation-backend@0.13.0
  - @checkstack/gitops-common@0.8.0
  - @checkstack/notification-common@1.10.0
  - @checkstack/command-backend@0.3.6
  - @checkstack/gitops-backend@0.5.34
  - @checkstack/signal-common@0.3.4

## 1.7.13

### Patch Changes

- adeafe0: Remove friction from the automation editor.

  - **Pickers instead of typed ids.** Every automation config field that holds a system, incident, maintenance, user, health-check configuration or dependency id (24 fields across incident, maintenance, health-check, dependency, catalog, notification and the built-in notify action) now renders as a searchable picker. Owning frontends contribute the resolvers through the new `AutomationOptionsResolverSlot` (`@checkstack/automation-common`), and each `*-common` exports its resolver name (e.g. `CATALOG_SYSTEM_OPTIONS_RESOLVER`). The automation editor imports no domain plugin.
  - **Pick or template.** In templating forms, resolver fields have a **Use a template** switch for values such as `{{ trigger.payload.systemId }}`. Templates, ids not among the options, and lists that fail to load (no permission) open in template mode, so the stored value is always visible (`PickOrTemplateField` in `@checkstack/ui`).
  - **Readable forms.** Fields without a `title` get a humanized label (`connectionId` becomes "Connection ID"), core action fields gained titles and descriptions, defaulted fields no longer show a required `*`, and the webhook action shows only the auth fields for the chosen method. `toJsonSchema` now carries config metadata onto primitive array items.
  - **Escape** in an autocomplete closes only the suggestion list. Before, it closed the surrounding sheet or dialog, and Escape's key-up reopened the list. Template inputs expose `role="combobox"` / `aria-expanded`.
  - **Save blockers in plain words**, e.g. "Add at least one trigger." or "Trigger 1: Project key: Replace the template placeholder REPLACE_PROJECT with a real value." Unfilled template placeholders now block Save and badge their card.
  - **Readable runs.** Runs are labelled with the trigger's name and their subject ("Jira Issue Lifecycle · OPS-42 · closed"), and steps with their action name and position ("Resolve Incident · Step 1 › branch 3 › step 1").
  - **Last run on the list.** `listAutomations` items carry `lastRun` (status, start, error), loaded in one `DISTINCT ON` query. The Automations list shows it, so failing automations stand out, and triggers show their display names.
  - **Run now** opens a dialog: choose the trigger and edit the event payload, pre-filled from that trigger's most recent run or a skeleton from its payload schema. Before, it always ran with an empty payload.

- b946952: Close several authorization gaps around catalog systems. Global-rule holders and existing team workflows keep working; only access the caller was never entitled to is removed. No configuration changes are needed.

  - `command-backend`: search providers now receive a caller-bound `filterAccessibleIds` helper on their `SearchContext` (same semantics as a `listKey` list endpoint: global rule or team grant, team-private objects hidden, anonymous callers via the anonymous role, fails closed). Providers returning entity results must filter through it.
  - `catalog-backend`: the command palette's system search only returns systems the caller can read (it previously listed every system, including team-private ones, to anyone). `getGroups` / `getEntities` / `getSystemGroups` strip member ids of systems the caller cannot read from `systemIds` (new optional `hiddenSystemCount`), and `addSystemToGroup` additionally requires the caller can read the target group.
  - `catalog-common`: new `filterCatalogIdsForCaller`, `findUnattachableSystems`, `callerHasGlobalRule`, `linkUrlSchema` and `safeLinkHref` helpers. `assertCatalogResourcesReadable` refuses groups with members hidden from the caller. System link URLs reject `javascript:`, `data:` and `vbscript:` schemes (other schemes such as `https:` and `mailto:` are still accepted).
  - `dependency-backend`: `updateDependency` / `deleteDependency` now require the dependency's source system to match the authorized `systemId` (closes an IDOR where any edge id could be paired with a system the caller manages). `createDependency` requires the caller can read the target system. `getDependencies` / `getAllDependencies` omit edges to systems the caller cannot read.
  - `dependency-frontend`: the "Depended By" rows pass the edge's source system when editing or deleting.
  - `incident-backend` / `maintenance-backend`: `updateIncident` / `updateMaintenance` require manage access on each system newly added to `systemIds` (the same rule as creating one), unless the caller holds the global incident / maintenance manage rule.
  - `incident-common` / `maintenance-common`: link URLs reject `javascript:`, `data:` and `vbscript:` schemes.
  - `catalog-frontend` / `incident-frontend` / `maintenance-frontend`: link hrefs on detail pages are sanitized, so a previously stored dangerous URL renders inert.
  - `slo-backend`: `listObjectives`, `getStreaks` and `getRecentMilestones` only return SLOs and systems the caller can read; public SLOs are unchanged.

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
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [f99ca21]
  - @checkstack/automation-backend@0.12.0
  - @checkstack/backend-api@0.36.0
  - @checkstack/catalog-common@2.9.0
  - @checkstack/command-backend@0.3.5
  - @checkstack/healthcheck-backend@1.23.6
  - @checkstack/incident-common@1.12.0
  - @checkstack/maintenance-common@1.12.0
  - @checkstack/healthcheck-common@1.20.0
  - @checkstack/dependency-common@1.8.0
  - @checkstack/catalog-backend@1.11.0
  - @checkstack/gitops-backend@0.5.33
  - @checkstack/ai-backend@0.11.11
  - @checkstack/common@0.24.1
  - @checkstack/notification-common@1.9.1
  - @checkstack/gitops-common@0.7.6
  - @checkstack/signal-common@0.3.3

## 1.7.12

### Patch Changes

- Updated dependencies [34f82c1]
  - @checkstack/backend-api@0.35.4
  - @checkstack/catalog-backend@1.10.7
  - @checkstack/healthcheck-backend@1.23.5
  - @checkstack/automation-backend@0.11.14
  - @checkstack/ai-backend@0.11.10
  - @checkstack/command-backend@0.3.4
  - @checkstack/gitops-backend@0.5.32

## 1.7.11

### Patch Changes

- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
  - @checkstack/ai-backend@0.11.9
  - @checkstack/backend-api@0.35.3
  - @checkstack/catalog-backend@1.10.6
  - @checkstack/healthcheck-backend@1.23.4
  - @checkstack/automation-backend@0.11.13
  - @checkstack/command-backend@0.3.3
  - @checkstack/gitops-backend@0.5.31

## 1.7.10

### Patch Changes

- Updated dependencies [68ef4b2]
- Updated dependencies [c972254]
  - @checkstack/backend-api@0.35.2
  - @checkstack/catalog-backend@1.10.5
  - @checkstack/healthcheck-backend@1.23.3
  - @checkstack/ai-backend@0.11.8
  - @checkstack/automation-backend@0.11.12
  - @checkstack/command-backend@0.3.2
  - @checkstack/gitops-backend@0.5.30
  - @checkstack/catalog-common@2.8.4
  - @checkstack/dependency-common@1.7.10
  - @checkstack/healthcheck-common@1.19.3
  - @checkstack/incident-common@1.11.2
  - @checkstack/maintenance-common@1.11.2

## 1.7.9

### Patch Changes

- Updated dependencies [c83d0d1]
  - @checkstack/ai-backend@0.11.7
  - @checkstack/automation-backend@0.11.11
  - @checkstack/catalog-backend@1.10.4
  - @checkstack/healthcheck-backend@1.23.2

## 1.7.8

### Patch Changes

- Updated dependencies [c38551f]
  - @checkstack/ai-backend@0.11.6
  - @checkstack/automation-backend@0.11.10
  - @checkstack/catalog-backend@1.10.3
  - @checkstack/healthcheck-backend@1.23.1
  - @checkstack/catalog-common@2.8.3
  - @checkstack/dependency-common@1.7.9
  - @checkstack/healthcheck-common@1.19.2
  - @checkstack/incident-common@1.11.1
  - @checkstack/maintenance-common@1.11.1
  - @checkstack/backend-api@0.35.1
  - @checkstack/command-backend@0.3.1
  - @checkstack/gitops-backend@0.5.29

## 1.7.7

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
  - @checkstack/common@0.24.0
  - @checkstack/healthcheck-common@1.19.1
  - @checkstack/incident-common@1.11.0
  - @checkstack/maintenance-common@1.11.0
  - @checkstack/command-backend@0.3.0
  - @checkstack/notification-common@1.9.0
  - @checkstack/ai-backend@0.11.5
  - @checkstack/backend-api@0.35.0
  - @checkstack/healthcheck-backend@1.23.0
  - @checkstack/automation-backend@0.11.9
  - @checkstack/catalog-backend@1.10.2
  - @checkstack/catalog-common@2.8.2
  - @checkstack/dependency-common@1.7.8
  - @checkstack/gitops-backend@0.5.28
  - @checkstack/gitops-common@0.7.5
  - @checkstack/signal-common@0.3.2

## 1.7.6

### Patch Changes

- be74b01: Stop reporting systems as healthy when nothing has measured them

  A system whose health check had never produced a run reported `healthy` - so it
  showed green in the catalog, kept its group green, and read "operational" on the
  public status page. A system with no checks at all did the same. For a
  monitoring product that is the worst possible default: the one state you must
  never invent is the reassuring one.

  `getSystemHealthStatus` began each check at `healthy` and each system's
  aggregate at `healthy`, then only ever downgraded. With no runs to examine,
  nothing downgraded them. `HealthCheckStatus` had no way to say "not measured".

  A new `SystemHealthStatus` adds `unknown` for systems and their checks. It is
  deliberately NOT a run status - a run that happened is always healthy, degraded
  or unhealthy, and the database enum stays three-valued. Now:

  - A check with no runs is `unknown`, not `healthy`.
  - A system reports `unknown` when no check contributed a signal. A system with
    one healthy check and one never-run check still reads `healthy`: it has
    positive evidence, and the unmeasured check is visible on its own page.
  - The catalog reports `unknown` by OMISSION, which its group rollup already
    treats as "no signal" - so a group with an unmeasured member stops claiming to
    be healthy. That is the reported bug.
  - The public status page maps it to its existing `unknown`, which is ignored for
    the overall banner unless everything is unknown. One unmeasured system no
    longer claims "operational" for itself, and does not panic the whole page.
  - A first measurement records a transition with a NULL `fromStatus` - the column
    was already nullable for exactly this case - instead of pretending the system
    was healthy beforehand.
  - Automations matching on `unhealthy` do not fire for a merely unmeasured
    system, which is correct: an unmeasured system is not a detected outage.

  Dependency warnings deliberately keep their current behaviour: an unmeasured
  upstream raises no warning, and a never-run check is dropped from the evaluation
  rather than counted as passing.

  Note that pausing a system's only check now leaves it `unknown` rather than
  `healthy`. Paused failures still do not keep a system degraded - that behaviour
  is unchanged - but with nothing running, the system is genuinely unmeasured.

  Thanks to [@stuajnht](https://github.com/stuajnht) for the valuable feedback.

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
  - @checkstack/automation-backend@0.11.8
  - @checkstack/catalog-backend@1.10.1
  - @checkstack/catalog-common@2.8.1
  - @checkstack/dependency-common@1.7.7
  - @checkstack/incident-common@1.10.5
  - @checkstack/maintenance-common@1.10.5
  - @checkstack/backend-api@0.34.1
  - @checkstack/command-backend@0.2.27
  - @checkstack/gitops-backend@0.5.27

## 1.7.5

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
  - @checkstack/ai-backend@0.11.3
  - @checkstack/backend-api@0.34.0
  - @checkstack/healthcheck-common@1.18.0
  - @checkstack/healthcheck-backend@1.21.3
  - @checkstack/catalog-common@2.8.0
  - @checkstack/common@0.23.0
  - @checkstack/catalog-backend@1.10.0
  - @checkstack/automation-backend@0.11.7
  - @checkstack/command-backend@0.2.26
  - @checkstack/gitops-backend@0.5.26
  - @checkstack/dependency-common@1.7.6
  - @checkstack/incident-common@1.10.4
  - @checkstack/maintenance-common@1.10.4
  - @checkstack/gitops-common@0.7.4
  - @checkstack/notification-common@1.7.2
  - @checkstack/signal-common@0.3.1

## 1.7.4

### Patch Changes

- Updated dependencies [56af572]
- Updated dependencies [56af572]
  - @checkstack/ai-backend@0.11.2
  - @checkstack/automation-backend@0.11.6
  - @checkstack/catalog-backend@1.9.2
  - @checkstack/healthcheck-backend@1.21.2
  - @checkstack/backend-api@0.33.0
  - @checkstack/catalog-common@2.7.3
  - @checkstack/command-backend@0.2.25
  - @checkstack/common@0.22.0
  - @checkstack/dependency-common@1.7.5
  - @checkstack/gitops-backend@0.5.25
  - @checkstack/gitops-common@0.7.3
  - @checkstack/healthcheck-common@1.17.0
  - @checkstack/incident-common@1.10.3
  - @checkstack/maintenance-common@1.10.3
  - @checkstack/notification-common@1.7.1
  - @checkstack/signal-common@0.3.0

## 1.7.3

### Patch Changes

- Updated dependencies [6540703]
- Updated dependencies [099045f]
  - @checkstack/ai-backend@0.11.1
  - @checkstack/automation-backend@0.11.5
  - @checkstack/catalog-backend@1.9.1
  - @checkstack/healthcheck-backend@1.21.1

## 1.7.2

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
  - @checkstack/automation-backend@0.11.4
  - @checkstack/command-backend@0.2.25
  - @checkstack/common@0.22.0
  - @checkstack/dependency-common@1.7.5
  - @checkstack/gitops-backend@0.5.25
  - @checkstack/gitops-common@0.7.3
  - @checkstack/incident-common@1.10.3
  - @checkstack/maintenance-common@1.10.3
  - @checkstack/notification-common@1.7.1

## 1.7.1

### Patch Changes

- Updated dependencies [1f20b5a]
- Updated dependencies [5e704cd]
  - @checkstack/ai-backend@0.10.12
  - @checkstack/automation-backend@0.11.3
  - @checkstack/catalog-backend@1.8.1
  - @checkstack/healthcheck-backend@1.20.1
  - @checkstack/catalog-common@2.7.2
  - @checkstack/dependency-common@1.7.4
  - @checkstack/healthcheck-common@1.16.2
  - @checkstack/incident-common@1.10.2
  - @checkstack/maintenance-common@1.10.2
  - @checkstack/backend-api@0.32.1
  - @checkstack/command-backend@0.2.24
  - @checkstack/gitops-backend@0.5.24

## 1.7.0

### Minor Changes

- bd41130: perf(dependency): add indexes on dependency edge and rule lookups

  Add two Postgres indexes to speed up hot dependency-graph queries fired on
  every health-state change:

  - `dependency_health_check_rules_dependency_idx` on
    `dependency_health_check_rules(dependency_id)` - serves the
    `inArray(dependency_id, ids)` FK filter behind every getDependencies /
    getAllDependencies (topology and warning builds).
  - `dependencies_target_system_idx` on `dependencies(target_system_id)` -
    serves the downstream branch `eq(target_system_id, systemId)`
    (getDownstreamSystemIds on every degrade/recover). The existing
    `uq_dependency_edge` unique only covers the source_system_id direction, so
    this plain index is added alongside it.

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
  - @checkstack/backend-api@0.32.0
  - @checkstack/catalog-backend@1.8.0
  - @checkstack/ai-backend@0.10.11
  - @checkstack/healthcheck-backend@1.20.0
  - @checkstack/notification-common@1.7.0
  - @checkstack/automation-backend@0.11.2
  - @checkstack/command-backend@0.2.23
  - @checkstack/gitops-backend@0.5.23
  - @checkstack/catalog-common@2.7.1
  - @checkstack/dependency-common@1.7.3
  - @checkstack/healthcheck-common@1.16.1
  - @checkstack/incident-common@1.10.1
  - @checkstack/maintenance-common@1.10.1

## 1.6.2

### Patch Changes

- 43e4484: Batch scoped-db query round-trips on hot write/store paths. Each standalone
  scoped-db query pays its own `BEGIN → SET LOCAL search_path → COMMIT`; these
  sites now run their sequential queries under a single `withScopedTransaction`
  (or fold a reload into `.returning()`, or collapse an N-row insert loop into
  one multi-row insert), cutting connection churn and round-trips with identical
  persisted results:

  - slo-backend: `openDowntimeEvent` (insert+reload → `INSERT ... RETURNING`),
    `closeDowntimeEvent` and `updateObjective` (select+update+reload → one
    transaction with `UPDATE ... RETURNING`).
  - automation-backend: `WindowStore.recordAndCount` (insert+count) and
    `DwellStore.arm` (select+insert+reselect) each wrapped in one transaction;
    `resolveConsumedArtifacts` N+1 artifact lookups collapsed into a single
    `inArray` query via a new `ArtifactStore.findLatestByTypes`.
  - dependency-backend: `createDependency` / `updateDependency` wrapped (cycle
    detection and the reload threaded through the transaction) with the per-rule
    insert loop collapsed into one multi-row insert; `saveNodePositions`
    delete+N-inserts collapsed into one wrapped delete + multi-row insert;
    `getDependencyById` and `deleteDependency` wrapped.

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
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
  - @checkstack/ai-backend@0.10.10
  - @checkstack/automation-backend@0.11.1
  - @checkstack/catalog-common@2.7.0
  - @checkstack/catalog-backend@1.7.0
  - @checkstack/healthcheck-backend@1.19.0
  - @checkstack/healthcheck-common@1.16.0
  - @checkstack/backend-api@0.31.1
  - @checkstack/incident-common@1.10.0
  - @checkstack/maintenance-common@1.10.0
  - @checkstack/notification-common@1.6.0
  - @checkstack/gitops-backend@0.5.22
  - @checkstack/dependency-common@1.7.2
  - @checkstack/command-backend@0.2.22

## 1.6.1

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
  - @checkstack/automation-backend@0.11.0
  - @checkstack/incident-common@1.9.0
  - @checkstack/maintenance-common@1.9.0
  - @checkstack/catalog-backend@1.6.9
  - @checkstack/command-backend@0.2.21
  - @checkstack/dependency-common@1.7.1
  - @checkstack/gitops-backend@0.5.21
  - @checkstack/gitops-common@0.7.3
  - @checkstack/notification-common@1.5.3
  - @checkstack/signal-common@0.2.17

## 1.6.0

### Minor Changes

- fc64fad: Dependencies can now be scoped to a specific environment and/or health check of
  the upstream system, each with its own severity - a "matrix" of scope cells.

  Previously a dependency watched the upstream's overall health (any check, any
  environment) at the edge's impact type, with optional per-check rules. That
  default is unchanged: with no scope cells configured, the dependency behaves
  exactly as before. Now each cell pins a check (a specific configuration, or
  "any"), an environment (a specific environment, or "any"), and a severity
  (informational / degraded / critical). When a dependency has any cells, only
  those slices are watched (they replace the whole-system watch) and the worst
  result across cells wins. This lets you express, e.g., "System A depends on
  System B only in `prod`", or "only when B's TLS check in `prod` fails", and lets
  different cells carry different severities.

  Because each environment is evaluated on its own slice, a scoped dependency
  catches an environment-specific outage that the upstream's overall status
  (worst-wins across environments) would otherwise hide. The dependency evaluator
  now reads per-(check, environment) health via a new
  `@checkstack/healthcheck-common` bulk contract `getBulkSystemHealthMatrix` (and
  its `@checkstack/healthcheck-backend` implementation), which returns each
  system's cross-environment rollup plus a per-environment slice. Incident
  overrides still fold into the overall rollup, so incident-forced statuses keep
  propagating through dependencies.

  The scope-cell store gains a nullable `environment_id` column and makes
  `health_check_id` nullable (forward-only migration; existing rows keep working
  as "any check, any environment"). The dependency editor's per-check panel
  becomes a scope-matrix editor with check + environment + severity rows.

  Transitive (multi-hop) dependencies still cascade using the upstream's overall
  status; per-environment cascades across multiple hops are not yet propagated.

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
  - @checkstack/dependency-common@1.7.0
  - @checkstack/incident-common@1.8.0
  - @checkstack/automation-backend@0.10.10
  - @checkstack/catalog-backend@1.6.8
  - @checkstack/command-backend@0.2.20
  - @checkstack/gitops-backend@0.5.20

## 1.5.18

### Patch Changes

- Updated dependencies [c55d7c6]
- Updated dependencies [c55d7c6]
- Updated dependencies [a83bcc2]
- Updated dependencies [c55d7c6]
  - @checkstack/ai-backend@0.10.7
  - @checkstack/healthcheck-backend@1.16.0
  - @checkstack/healthcheck-common@1.13.0
  - @checkstack/common@0.21.0
  - @checkstack/automation-backend@0.10.9
  - @checkstack/catalog-backend@1.6.7
  - @checkstack/backend-api@0.29.1
  - @checkstack/catalog-common@2.6.2
  - @checkstack/command-backend@0.2.19
  - @checkstack/dependency-common@1.6.2
  - @checkstack/gitops-backend@0.5.19
  - @checkstack/gitops-common@0.7.2
  - @checkstack/incident-common@1.7.2
  - @checkstack/maintenance-common@1.8.2
  - @checkstack/notification-common@1.5.2
  - @checkstack/signal-common@0.2.16

## 1.5.17

### Patch Changes

- Updated dependencies [faf98f5]
- Updated dependencies [faf98f5]
  - @checkstack/ai-backend@0.10.6
  - @checkstack/backend-api@0.29.0
  - @checkstack/common@0.20.0
  - @checkstack/healthcheck-backend@1.15.0
  - @checkstack/healthcheck-common@1.12.0
  - @checkstack/automation-backend@0.10.8
  - @checkstack/catalog-backend@1.6.6
  - @checkstack/command-backend@0.2.18
  - @checkstack/gitops-backend@0.5.18
  - @checkstack/gitops-common@0.7.1
  - @checkstack/catalog-common@2.6.1
  - @checkstack/dependency-common@1.6.1
  - @checkstack/incident-common@1.7.1
  - @checkstack/maintenance-common@1.8.1
  - @checkstack/notification-common@1.5.1
  - @checkstack/signal-common@0.2.15

## 1.5.16

### Patch Changes

- Updated dependencies [e819276]
- Updated dependencies [e819276]
  - @checkstack/ai-backend@0.10.5
  - @checkstack/healthcheck-backend@1.14.0
  - @checkstack/backend-api@0.28.0
  - @checkstack/automation-backend@0.10.7
  - @checkstack/catalog-backend@1.6.5
  - @checkstack/command-backend@0.2.17
  - @checkstack/gitops-backend@0.5.17

## 1.5.15

### Patch Changes

- Updated dependencies [b4e0832]
  - @checkstack/ai-backend@0.10.4
  - @checkstack/automation-backend@0.10.6
  - @checkstack/catalog-backend@1.6.4
  - @checkstack/healthcheck-backend@1.13.1

## 1.5.14

### Patch Changes

- Updated dependencies [0cac684]
- Updated dependencies [0cac684]
- Updated dependencies [0cac684]
- Updated dependencies [0cac684]
  - @checkstack/ai-backend@0.10.3
  - @checkstack/dependency-common@1.6.0
  - @checkstack/gitops-common@0.7.0
  - @checkstack/healthcheck-common@1.11.0
  - @checkstack/healthcheck-backend@1.13.0
  - @checkstack/automation-backend@0.10.5
  - @checkstack/catalog-backend@1.6.3
  - @checkstack/gitops-backend@0.5.16
  - @checkstack/backend-api@0.27.1
  - @checkstack/command-backend@0.2.16

## 1.5.13

### Patch Changes

- Updated dependencies [52c55bf]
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
  - @checkstack/healthcheck-backend@1.12.0
  - @checkstack/healthcheck-common@1.10.0
  - @checkstack/notification-common@1.5.0
  - @checkstack/ai-backend@0.10.2
  - @checkstack/common@0.19.0
  - @checkstack/backend-api@0.27.0
  - @checkstack/incident-common@1.7.0
  - @checkstack/maintenance-common@1.8.0
  - @checkstack/catalog-common@2.6.0
  - @checkstack/dependency-common@1.5.0
  - @checkstack/catalog-backend@1.6.2
  - @checkstack/automation-backend@0.10.4
  - @checkstack/command-backend@0.2.15
  - @checkstack/gitops-backend@0.5.15
  - @checkstack/gitops-common@0.6.8
  - @checkstack/signal-common@0.2.14

## 1.5.12

### Patch Changes

- Updated dependencies [baf9b6e]
  - @checkstack/ai-backend@0.10.1
  - @checkstack/automation-backend@0.10.3
  - @checkstack/catalog-backend@1.6.1
  - @checkstack/healthcheck-backend@1.11.1

## 1.5.11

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
  - @checkstack/automation-backend@0.10.2
  - @checkstack/dependency-common@1.4.4
  - @checkstack/incident-common@1.6.4
  - @checkstack/maintenance-common@1.7.4
  - @checkstack/backend-api@0.26.1
  - @checkstack/command-backend@0.2.14
  - @checkstack/gitops-backend@0.5.14
  - @checkstack/gitops-common@0.6.7
  - @checkstack/notification-common@1.4.2
  - @checkstack/signal-common@0.2.13

## 1.5.10

### Patch Changes

- Updated dependencies [2e20792]
- Updated dependencies [2e20792]
- Updated dependencies [2e20792]
  - @checkstack/ai-backend@0.9.1
  - @checkstack/backend-api@0.26.0
  - @checkstack/catalog-common@2.4.3
  - @checkstack/dependency-common@1.4.3
  - @checkstack/gitops-common@0.6.6
  - @checkstack/healthcheck-common@1.8.1
  - @checkstack/incident-common@1.6.3
  - @checkstack/maintenance-common@1.7.3
  - @checkstack/notification-common@1.4.1
  - @checkstack/signal-common@0.2.12
  - @checkstack/automation-backend@0.10.1
  - @checkstack/catalog-backend@1.5.5
  - @checkstack/command-backend@0.2.13
  - @checkstack/common@0.17.0
  - @checkstack/gitops-backend@0.5.13
  - @checkstack/healthcheck-backend@1.10.2

## 1.5.9

### Patch Changes

- Updated dependencies [748dc50]
  - @checkstack/automation-backend@0.10.0
  - @checkstack/ai-backend@0.9.0
  - @checkstack/catalog-backend@1.5.4
  - @checkstack/healthcheck-backend@1.10.1

## 1.5.8

### Patch Changes

- 8cad340: Widen Cmd+K command-palette coverage to every top-level sidebar destination.

  The command palette previously only surfaced commands from a handful of plugins,
  so large feature areas were silently unreachable from search. Each of these
  plugins now registers a "navigate to <feature>" command per top-level route via
  `registerSearchProvider`, so every sidebar destination they own is reachable
  from Cmd+K (entity search can come later):

  - dependency: "Dependency Map"
  - status-page: "Status pages"
  - satellite: "Satellites"
  - gitops: "GitOps", "Kind Registry"
  - secrets: "Secrets"
  - notification: "Notification Settings"
  - script-packages: "Script Packages", "Script Sandbox"

  Each command reuses the plugin's own route helper (`resolveRoute`) for its href
  and carries the same access rule that gates its sidebar nav entry, so palette
  visibility matches sidebar visibility. The notification command carries no
  access rule, matching its authenticated-only nav entry.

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
  - @checkstack/ai-backend@0.8.0
  - @checkstack/automation-backend@0.9.3
  - @checkstack/gitops-backend@0.5.12
  - @checkstack/backend-api@0.25.0
  - @checkstack/healthcheck-backend@1.10.0
  - @checkstack/notification-common@1.4.0
  - @checkstack/healthcheck-common@1.8.0
  - @checkstack/common@0.17.0
  - @checkstack/command-backend@0.2.12
  - @checkstack/catalog-backend@1.5.3
  - @checkstack/catalog-common@2.4.2
  - @checkstack/dependency-common@1.4.2
  - @checkstack/incident-common@1.6.2
  - @checkstack/maintenance-common@1.7.2
  - @checkstack/gitops-common@0.6.5
  - @checkstack/signal-common@0.2.11

## 1.5.7

### Patch Changes

- Updated dependencies [2ec8f64]
  - @checkstack/backend-api@0.24.1
  - @checkstack/catalog-backend@1.5.2
  - @checkstack/healthcheck-backend@1.9.2
  - @checkstack/automation-backend@0.9.2
  - @checkstack/ai-backend@0.7.2
  - @checkstack/gitops-backend@0.5.11

## 1.5.6

### Patch Changes

- Updated dependencies [b1a5f3c]
  - @checkstack/backend-api@0.24.0
  - @checkstack/ai-backend@0.7.1
  - @checkstack/automation-backend@0.9.1
  - @checkstack/catalog-backend@1.5.1
  - @checkstack/gitops-backend@0.5.10
  - @checkstack/healthcheck-backend@1.9.1
  - @checkstack/catalog-common@2.4.1
  - @checkstack/dependency-common@1.4.1
  - @checkstack/healthcheck-common@1.7.1
  - @checkstack/incident-common@1.6.1
  - @checkstack/maintenance-common@1.7.1

## 1.5.5

### Patch Changes

- Updated dependencies [551eaa9]
- Updated dependencies [d2077bd]
- Updated dependencies [5c6393f]
  - @checkstack/ai-backend@0.7.0
  - @checkstack/healthcheck-backend@1.9.0
  - @checkstack/healthcheck-common@1.7.0
  - @checkstack/backend-api@0.23.0
  - @checkstack/common@0.16.0
  - @checkstack/automation-backend@0.9.0
  - @checkstack/catalog-backend@1.5.0
  - @checkstack/catalog-common@2.4.0
  - @checkstack/dependency-common@1.4.0
  - @checkstack/incident-common@1.6.0
  - @checkstack/maintenance-common@1.7.0
  - @checkstack/gitops-backend@0.5.9
  - @checkstack/gitops-common@0.6.4
  - @checkstack/notification-common@1.3.4
  - @checkstack/signal-common@0.2.10

## 1.5.4

### Patch Changes

- Updated dependencies [bb6f0fe]
- Updated dependencies [bb6f0fe]
  - @checkstack/maintenance-common@1.6.0
  - @checkstack/ai-backend@0.6.1
  - @checkstack/healthcheck-backend@1.8.1
  - @checkstack/automation-backend@0.8.1
  - @checkstack/catalog-backend@1.4.12

## 1.5.3

### Patch Changes

- 079369a: Fix producing automation actions that double-prefixed their artifact type. The
  action registry qualifies `produces` with the owning plugin id, but several
  actions set `produces` to an already-qualified id, so it became
  `plugin.plugin.type` (e.g. `automation.automation.analysis`,
  `maintenance.maintenance.window`). This stored artifacts under a type that
  matched no registered artifact type, and — because the run scope exposes a
  produced artifact under its type's local name — broke the documented downstream
  reference `artifacts.<actionId>.<name>.<field>` (a `choose`/condition/template
  referencing the analysis output, a created incident/maintenance/etc. silently
  saw `undefined` and took the wrong branch).

  Fixed in `ai_analyze` (`analysis`), the built-in `notify_user`
  (`notify_user_result`), and the catalog (`system_record`), maintenance
  (`window`), notification (`send_result`), dependency (`edge`), and healthcheck
  (`assignment`) actions — each now uses the unqualified local id matching its
  artifact-type definition.

  BREAKING (beta): any automation that referenced one of these artifacts via the
  old double-prefixed scope key (e.g. `artifacts.x['automation.analysis']`) must
  switch to the documented form (`artifacts.x.analysis.<field>`). The
  double-prefixed key was never the intended/documented path.

- Updated dependencies [079369a]
- Updated dependencies [4134ed9]
- Updated dependencies [6005271]
- Updated dependencies [748268c]
- Updated dependencies [4134ed9]
- Updated dependencies [4134ed9]
- Updated dependencies [4134ed9]
- Updated dependencies [079369a]
- Updated dependencies [079369a]
  - @checkstack/ai-backend@0.6.0
  - @checkstack/automation-backend@0.8.0
  - @checkstack/backend-api@0.22.0
  - @checkstack/healthcheck-backend@1.8.0
  - @checkstack/catalog-backend@1.4.11
  - @checkstack/gitops-backend@0.5.8
  - @checkstack/catalog-common@2.3.6
  - @checkstack/dependency-common@1.3.2
  - @checkstack/healthcheck-common@1.6.2
  - @checkstack/incident-common@1.5.2
  - @checkstack/maintenance-common@1.5.2

## 1.5.2

### Patch Changes

- Updated dependencies [ebef442]
- Updated dependencies [ebef442]
  - @checkstack/automation-backend@0.7.0
  - @checkstack/ai-backend@0.5.0
  - @checkstack/catalog-backend@1.4.10
  - @checkstack/healthcheck-backend@1.7.2
  - @checkstack/catalog-common@2.3.5
  - @checkstack/dependency-common@1.3.1
  - @checkstack/healthcheck-common@1.6.1
  - @checkstack/incident-common@1.5.1
  - @checkstack/maintenance-common@1.5.1
  - @checkstack/backend-api@0.21.7
  - @checkstack/gitops-backend@0.5.7

## 1.5.1

### Patch Changes

- Updated dependencies [c4bebbb]
- Updated dependencies [c4bebbb]
- Updated dependencies [0ffe357]
- Updated dependencies [c4bebbb]
- Updated dependencies [c4bebbb]
- Updated dependencies [c4bebbb]
- Updated dependencies [c4bebbb]
- Updated dependencies [c4bebbb]
  - @checkstack/ai-backend@0.4.0
  - @checkstack/automation-backend@0.6.0
  - @checkstack/catalog-backend@1.4.9
  - @checkstack/healthcheck-backend@1.7.1

## 1.5.0

### Minor Changes

- 0b6f01b: feat(dependency): contribute dependency warnings to the backend system.issues aggregator

  The dependency plugin now registers a `system.issues` contributor (sourceId
  `dependency`) from its backend `init`, so the AI assistant surfaces upstream
  dependency problems alongside incidents, SLOs, health checks, and anomalies.

  The contributor enforces its own `dependency.read` access gate (returning an
  empty map - never throwing - when the principal lacks access; service users are
  trusted), then evaluates dependency warnings for every system that participates
  in a dependency edge by reading the shared, durable `dependencies` table. The
  answer is therefore identical on every pod. Only systems with an actual warning
  appear in the result.

  The row->signal mapping (source/tone/label/detail/href/accessRule/iconName) is
  extracted into a new pure `deriveDependencySignals` deriver in
  `@checkstack/dependency-common`, shared by both the backend contributor and the
  frontend `DependencySignalsFiller` so the two surfaces stay in lockstep. The
  frontend filler now delegates to that deriver with unchanged behavior.

### Patch Changes

- Updated dependencies [dbb76a2]
- Updated dependencies [0b6f01b]
- Updated dependencies [0b6f01b]
- Updated dependencies [0b6f01b]
- Updated dependencies [0b6f01b]
  - @checkstack/ai-backend@0.3.0
  - @checkstack/healthcheck-backend@1.7.0
  - @checkstack/dependency-common@1.3.0
  - @checkstack/healthcheck-common@1.6.0
  - @checkstack/incident-common@1.5.0
  - @checkstack/maintenance-common@1.5.0
  - @checkstack/automation-backend@0.5.8
  - @checkstack/catalog-backend@1.4.8
  - @checkstack/backend-api@0.21.6
  - @checkstack/gitops-backend@0.5.6

## 1.4.7

### Patch Changes

- Updated dependencies [2428bfc]
  - @checkstack/ai-backend@0.2.0
  - @checkstack/automation-backend@0.5.7
  - @checkstack/catalog-backend@1.4.7
  - @checkstack/healthcheck-backend@1.6.7

## 1.4.6

### Patch Changes

- Updated dependencies [f9cfdae]
  - @checkstack/dependency-common@1.2.5
  - @checkstack/ai-backend@0.1.6
  - @checkstack/automation-backend@0.5.6
  - @checkstack/catalog-backend@1.4.6
  - @checkstack/healthcheck-backend@1.6.6

## 1.4.5

### Patch Changes

- Updated dependencies [0626782]
- Updated dependencies [56e7c75]
- Updated dependencies [56e7c75]
  - @checkstack/backend-api@0.21.5
  - @checkstack/catalog-common@2.3.4
  - @checkstack/ai-backend@0.1.5
  - @checkstack/common@0.15.0
  - @checkstack/dependency-common@1.2.4
  - @checkstack/gitops-common@0.6.3
  - @checkstack/healthcheck-common@1.5.4
  - @checkstack/incident-common@1.4.4
  - @checkstack/maintenance-common@1.4.4
  - @checkstack/notification-common@1.3.3
  - @checkstack/automation-backend@0.5.5
  - @checkstack/catalog-backend@1.4.5
  - @checkstack/gitops-backend@0.5.5
  - @checkstack/healthcheck-backend@1.6.5
  - @checkstack/signal-common@0.2.9

## 1.4.4

### Patch Changes

- Updated dependencies [b50916d]
  - @checkstack/backend-api@0.21.4
  - @checkstack/ai-backend@0.1.4
  - @checkstack/automation-backend@0.5.4
  - @checkstack/catalog-backend@1.4.4
  - @checkstack/gitops-backend@0.5.4
  - @checkstack/healthcheck-backend@1.6.4

## 1.4.3

### Patch Changes

- Updated dependencies [00b9367]
  - @checkstack/ai-backend@0.1.3
  - @checkstack/automation-backend@0.5.3
  - @checkstack/catalog-backend@1.4.3
  - @checkstack/healthcheck-backend@1.6.3
  - @checkstack/catalog-common@2.3.3
  - @checkstack/dependency-common@1.2.3
  - @checkstack/incident-common@1.4.3
  - @checkstack/maintenance-common@1.4.3
  - @checkstack/backend-api@0.21.3
  - @checkstack/common@0.14.1
  - @checkstack/gitops-backend@0.5.3
  - @checkstack/gitops-common@0.6.2
  - @checkstack/healthcheck-common@1.5.3
  - @checkstack/notification-common@1.3.2
  - @checkstack/signal-common@0.2.8

## 1.4.2

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1
  - @checkstack/ai-backend@0.1.2
  - @checkstack/automation-backend@0.5.2
  - @checkstack/backend-api@0.21.2
  - @checkstack/catalog-backend@1.4.2
  - @checkstack/catalog-common@2.3.2
  - @checkstack/dependency-common@1.2.2
  - @checkstack/gitops-backend@0.5.2
  - @checkstack/gitops-common@0.6.2
  - @checkstack/healthcheck-backend@1.6.2
  - @checkstack/healthcheck-common@1.5.2
  - @checkstack/incident-common@1.4.2
  - @checkstack/maintenance-common@1.4.2
  - @checkstack/notification-common@1.3.2
  - @checkstack/signal-common@0.2.8

## 1.4.1

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0
  - @checkstack/backend-api@0.21.1
  - @checkstack/ai-backend@0.1.1
  - @checkstack/automation-backend@0.5.1
  - @checkstack/catalog-backend@1.4.1
  - @checkstack/catalog-common@2.3.1
  - @checkstack/dependency-common@1.2.1
  - @checkstack/gitops-backend@0.5.1
  - @checkstack/gitops-common@0.6.1
  - @checkstack/healthcheck-backend@1.6.1
  - @checkstack/healthcheck-common@1.5.1
  - @checkstack/incident-common@1.4.1
  - @checkstack/maintenance-common@1.4.1
  - @checkstack/notification-common@1.3.1
  - @checkstack/signal-common@0.2.7

## 1.4.0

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
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
  - @checkstack/ai-backend@0.1.0
  - @checkstack/backend-api@0.21.0
  - @checkstack/healthcheck-backend@1.6.0
  - @checkstack/healthcheck-common@1.5.0
  - @checkstack/automation-backend@0.5.0
  - @checkstack/catalog-backend@1.4.0
  - @checkstack/notification-common@1.3.0
  - @checkstack/catalog-common@2.3.0
  - @checkstack/common@0.13.0
  - @checkstack/dependency-common@1.2.0
  - @checkstack/gitops-backend@0.5.0
  - @checkstack/gitops-common@0.6.0
  - @checkstack/incident-common@1.4.0
  - @checkstack/maintenance-common@1.4.0
  - @checkstack/signal-common@0.2.6

## 1.3.1

### Patch Changes

- Updated dependencies [a57f7db]
- Updated dependencies [0d9e5d8]
  - @checkstack/backend-api@0.20.0
  - @checkstack/healthcheck-backend@1.5.0
  - @checkstack/automation-backend@0.4.0
  - @checkstack/catalog-backend@1.3.1
  - @checkstack/gitops-backend@0.4.1

## 1.3.0

### Minor Changes

- b995afb: Make `dependency-edge` a plugin-backed reactive entity via the Model-B entity state machine + rewire cross-plugin consumers.

  Dependency defines a `dependency-edge` entity `{ sourceSystemId, targetSystemId, impactType, transitive }` keyed by dependency id. The `dependencies` table is BOTH authoritative AND the entity's current-state storage - there is no framework `entity_state` row for a dependency edge. `defineEntity` is given a plugin `read` accessor (`DependencyService.getManyEntityStates`) that projects the reactive subset straight off that table, and every reactive-state write goes through `handle.mutate` / `handle.remove`: `apply` performs the REAL `dependencies` write (the plugin's own db/tx, including the cycle/duplicate validation that may throw) and returns the new state; the framework snapshots `prev` via `read` BEFORE the write, appends the transition log, and emits `ENTITY_CHANGED` AFTER the write commits. Covered sites: create, update, delete (tombstone), plus the `dependency.create` / `dependency.remove` automation actions. Create sites pre-generate the id so the create's `prev` snapshot reads the not-yet-existing row as absent; `createDependency` accepts an optional pre-generated `id` (server-owned either way). The `dependency_derived_states` propagation cursor is declared non-reactive (bookkeeping).

  A change -> trigger-event deriver reproduces the existing `dependency.created` / `.updated` / `.deleted` qualified events so automations keep firing. The old `dependency.created` / `.updated` / `.deleted` change hooks are removed; the catalog + healthcheck consumers switched from `onHook(<hook>)` to `onEntityChanged({ kind })`, all keeping `work-queue` delivery (cleanup + downstream-propagation are side-effecting writes that must run once per cluster):

  - `dependency-system-cleanup`: reacts to `catalog-system` tombstones (`change.next === null`).
  - `dependency-notification-evaluator` / `-recovery`: react to `health` changes filtered to a degraded / recovered transition via `classifyHealthChange`, reproducing the old `systemDegraded` / `systemHealthy` predicates.

  `@checkstack/automation-backend` adds `makeEntityDrivenTriggerSetup()` - a no-op `setup` factory so a migrated domain's lifecycle triggers stay in the editor's trigger catalog (and register cleanly) while being fired by the entity change deriver via Stage-1 routing rather than a hook.

  BREAKING CHANGES:

  - The `dependency.created` / `dependency.updated` / `dependency.deleted` cross-plugin hooks (the `createHook` descriptors) are removed. Dependency lifecycle is now the reactive `dependency-edge` entity; the matching trigger events still fire (via the entity change deriver), so existing automations on `dependency.created/.updated/.deleted` keep working. The `dependency.impact_propagated` hook is KEPT (a derived fan-out signal, not a single mutable field). No in-repo plugin subscribed to the removed hooks.
  - On the RPC create path, the `dependency.created` entity emit (via `mutate`) now precedes the `DEPENDENCY_CHANGED` realtime signal broadcast (previously the signal fired first, then the mirror); both still fire on a successful create.
  - NARROWING: `dependency.updated` now fires only on a change to the REACTIVE state (`impactType`, `source`, `target`, or `transitive`). A label-only edit no longer fires `dependency.updated` (the label is not reactive entity state). Re-author any automation that needed to react to a label-only dependency edit against a different signal.

- b995afb: Restore the documented domain payload fields on entity-driven automation triggers.

  Migrated triggers declare domain-named `payloadSchema`s (incident `incidentId`; health `systemId` / `previousStatus`; catalog `systemId` / `changedFields`; dependency `dependencyId`), but Stage-2 dispatch built `trigger.payload` from the generic entity-change shape (`{ kind, id, prev, next, delta, ...next }`). Operator filters and templates reading `trigger.payload.incidentId` / `.systemId` / `.previousStatus` silently resolved to `undefined` — a regression vs the legacy hook payloads.

  Changes:

  - `@checkstack/automation-backend`: `registerChangeDeriver` now accepts an optional per-kind `toPayload(changed) => Record<string, unknown>` mapper (at most one per kind; a second distinct mapper throws). Stage-2's `changedToPayload` uses the registered mapper to build `trigger.payload` so it matches the kind's declared `payloadSchema`, falling back to the generic change shape for kinds without a mapper. New exported type `EntityChangePayloadMapper`.
  - `@checkstack/incident-backend`, `@checkstack/healthcheck-backend`, `@checkstack/catalog-backend`, `@checkstack/dependency-backend`: implement and register a `toPayload` for each entity-driven kind so `trigger.payload` carries the legacy domain keys again.

  Descriptive incident payload fields not derivable from the reactive entity state (`title`, `description`, `createdAt`, `resolvedAt`) are now OPTIONAL on the incident trigger `payloadSchema`s — they were always absent from an entity-driven payload.

### Patch Changes

- b995afb: Extract a shared `withEntityWrite` / `withEntityRemove` guard for PLUGIN-BACKED (Model B) reactive entities and refactor the per-domain copies onto it.

  Every plugin-backed domain (incident, catalog, dependency, maintenance, slo, satellite) reimplemented the same "no handle wired → run the plugin write directly; handle wired → route through `handle.mutate` / `handle.remove`" guard, varying only in the id-key name. `@checkstack/automation-backend` now exports `withEntityWrite` / `withEntityRemove` (from the entity barrel) and each domain's thin, well-named wrappers (`writeIncidentEntity`, `writeMaintenanceEntity`, satellite's `mirror`, …) delegate to it, so the branch lives in exactly one place. Behavior is unchanged.

  `writeHealthEntity` (healthcheck-backend) is intentionally NOT migrated onto the helper — it is genuinely bespoke (closure-captured durable state, distinct rethrow-vs-fail-soft branches, a per-system serializer, and it returns the computed state). SLO keeps its fail-soft `onError` wrapper around the shared guard.

- Updated dependencies [270ef29]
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
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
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
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
  - @checkstack/backend-api@0.19.0
  - @checkstack/automation-backend@0.3.0
  - @checkstack/gitops-common@0.5.0
  - @checkstack/gitops-backend@0.4.0
  - @checkstack/healthcheck-backend@1.4.0
  - @checkstack/healthcheck-common@1.4.0
  - @checkstack/maintenance-common@1.3.0
  - @checkstack/catalog-backend@1.3.0

## 1.2.0

### Minor Changes

- 41c77f4: feat(automation): type enum-able trigger/artifact fields as enums for editor value autocompletion

  The automation editor's staged completion offers concrete values after a
  comparator (`{{ trigger.payload.severity == "high" }}`) only when the
  field's JSON Schema carries an `enum`. Several trigger payload + artifact
  schemas declared closed-set fields as loose `z.string()`, so no values
  were suggested. Tightened them to the canonical enums that already
  existed in each plugin's `-common` package (and matched the hook payload
  types in lockstep so the trigger's `payloadSchema` and `hook` keep the
  same `TPayload`):

  - **incident** — trigger payloads: `severity` → `IncidentSeverityEnum`,
    `status` / `statusChange` → `IncidentStatusEnum`.
  - **healthcheck** — trigger payloads: `previousStatus` / `newStatus` /
    `status` → `HealthCheckStatusSchema` (across systemDegraded,
    systemHealthy, systemHealthChanged, checkFailed; plus checkCompleted's
    hook type).
  - **dependency** — trigger + artifact: `impactType` → `ImpactTypeSchema`;
    impactPropagated `previousState` / `newState` → `DerivedStateSchema`.
    Also deduped the inline `impactTypeSchema` action-config enum to reuse
    the canonical `ImpactTypeSchema`.
  - **maintenance** — trigger + artifact: `status` →
    `MaintenanceStatusEnum`; deduped the inline `maintenanceStatusEnum`
    (used by `add_update.statusChange`) to the canonical one.
  - **slo** — `achievement.unlocked` trigger + hook: `achievement` →
    `AchievementTypeSchema`.

  Runtime behaviour is unchanged — these fields always carried valid enum
  values (the underlying records are enum-constrained); only the schema
  types were loose. The hook payload generics are now precise too, which
  caught one stale test fixture asserting an invalid `impactType: "soft"`.

  Fields that look enum-ish but are genuinely free-form were intentionally
  left as `z.string()`: satellite `region` (user-entered), Jira issue
  `status` (per-instance workflow name), notification `strategyQualifiedId`
  / `errorMessage`, healthcheck collector `result`, and script
  `stdout` / `stderr`.

- 41c77f4: feat(dependency): Phase 9 — triggers + create/remove actions for the Automation Platform

  - Triggers `dependency.created`, `dependency.updated`, `dependency.deleted`,
    each carrying `contextKey: (p) => p.dependencyId` so `wait_for_trigger`
    resumes on the same edge.
  - New hook `dependencyHooks.impactPropagated` + matching trigger
    `dependency.impact_propagated` — fires once per upstream event from
    `evaluateAndNotifyDownstream` with the list of downstream systems
    whose derived state actually moved. Carries previous/new state for
    each affected system so subscribers don't have to re-query the
    graph. Fires regardless of notification suppression, so an
    automation can react even when the user-facing notification is
    skipped. `contextKey: (p) => p.sourceSystemId`.
  - Actions `dependency.create` (with cycle + duplicate-edge detection
    surfaced via the action's `error`) and `dependency.remove`. Both emit
    the matching `dependencyHooks.*` so downstream automations and caches
    react identically to RPC-driven changes.
  - Artifact type `dependency.edge` for source/target/impact pass-through
    between steps.

### Patch Changes

- Updated dependencies [e2d6f25]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [e1a2077]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [6d52276]
- Updated dependencies [6d52276]
- Updated dependencies [35bc682]
  - @checkstack/automation-backend@0.2.0
  - @checkstack/healthcheck-backend@1.3.0
  - @checkstack/catalog-backend@1.2.0
  - @checkstack/common@0.12.0
  - @checkstack/backend-api@0.18.0
  - @checkstack/healthcheck-common@1.3.0
  - @checkstack/catalog-common@2.2.3
  - @checkstack/dependency-common@1.1.3
  - @checkstack/incident-common@1.3.1
  - @checkstack/maintenance-common@1.2.3
  - @checkstack/gitops-backend@0.3.7
  - @checkstack/gitops-common@0.4.2
  - @checkstack/notification-common@1.2.1
  - @checkstack/signal-common@0.2.5

## 1.1.6

### Patch Changes

- Updated dependencies [ba07ae2]
  - @checkstack/healthcheck-common@1.2.0
  - @checkstack/healthcheck-backend@1.2.0
  - @checkstack/incident-common@1.3.0
  - @checkstack/backend-api@0.17.1
  - @checkstack/catalog-backend@1.1.6
  - @checkstack/gitops-backend@0.3.6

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
  - @checkstack/catalog-common@2.2.2
  - @checkstack/dependency-common@1.1.2
  - @checkstack/gitops-common@0.4.1
  - @checkstack/healthcheck-common@1.1.2
  - @checkstack/incident-common@1.2.2
  - @checkstack/maintenance-common@1.2.2
  - @checkstack/signal-common@0.2.4

## 1.1.4

### Patch Changes

- Updated dependencies [a06b899]
- Updated dependencies [a06b899]
  - @checkstack/backend-api@0.16.0
  - @checkstack/notification-common@1.1.1
  - @checkstack/catalog-backend@1.1.4
  - @checkstack/gitops-backend@0.3.4
  - @checkstack/healthcheck-backend@1.1.3
  - @checkstack/catalog-common@2.2.1
  - @checkstack/dependency-common@1.1.1
  - @checkstack/healthcheck-common@1.1.1
  - @checkstack/incident-common@1.2.1
  - @checkstack/maintenance-common@1.2.1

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
  - @checkstack/incident-common@1.2.0
  - @checkstack/maintenance-common@1.2.0
  - @checkstack/notification-common@1.1.0
  - @checkstack/dependency-common@1.1.0
  - @checkstack/gitops-common@0.4.0
  - @checkstack/backend-api@0.15.2
  - @checkstack/catalog-backend@1.1.1
  - @checkstack/gitops-backend@0.3.1
  - @checkstack/signal-common@0.2.3

## 1.1.0

### Minor Changes

- f6f9a5c: Add a GitOps `System.dependencies` extension and lock the matching UI.

  Each entry references an upstream system by ref and tunes the impact:

  ```yaml
  apiVersion: checkstack.io/v1alpha1
  kind: System
  metadata: { name: payments-api }
  spec:
    dependencies:
      - targetRef: { kind: System, name: payments-db }
        impactType: critical
        transitive: false
        label: "primary store"
  ```

  The reconciler diffs the YAML-declared edges against the persisted ones
  where this system is the source and converges via
  create / update / delete. GitOps is the source of truth, so any edges
  no longer listed are removed. Refs that resolve to the source system
  itself are rejected; refs that fail to resolve abort the diff before
  any mutation.

  UI gates:

  - The `DependencyEditor` (system editor drawer) hides Add and disables
    Edit/Delete on upstream rows when the source system is GitOps-managed.
    Downstream rows are gated per-row by the _other_ system's lock.
  - The `DependencyMap` blocks `onConnect` when the source is locked,
    surfaces a "Managed by GitOps" notice in the edge editor panel, and
    disables Save/Delete there.

### Patch Changes

- Updated dependencies [42abfff]
- Updated dependencies [f6f9a5c]
- Updated dependencies [1ef2e79]
  - @checkstack/common@0.9.0
  - @checkstack/gitops-common@0.3.0
  - @checkstack/gitops-backend@0.3.0
  - @checkstack/incident-common@1.1.0
  - @checkstack/maintenance-common@1.1.0
  - @checkstack/catalog-common@2.1.0
  - @checkstack/catalog-backend@1.1.0
  - @checkstack/backend-api@0.15.1
  - @checkstack/dependency-common@1.0.2
  - @checkstack/healthcheck-backend@1.0.4
  - @checkstack/healthcheck-common@1.0.2
  - @checkstack/notification-common@1.0.2
  - @checkstack/signal-common@0.2.2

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
  - @checkstack/dependency-common@1.0.1
  - @checkstack/healthcheck-backend@1.0.3
  - @checkstack/maintenance-common@1.0.1
  - @checkstack/healthcheck-common@1.0.1
  - @checkstack/incident-common@1.0.1
  - @checkstack/notification-common@1.0.1
  - @checkstack/signal-common@0.2.1

## 1.0.2

### Patch Changes

- Updated dependencies [302cd3f]
  - @checkstack/backend-api@0.14.1
  - @checkstack/catalog-backend@1.0.1
  - @checkstack/healthcheck-backend@1.0.2
  - @checkstack/catalog-common@2.0.0
  - @checkstack/common@0.7.0
  - @checkstack/dependency-common@1.0.0
  - @checkstack/healthcheck-common@1.0.0
  - @checkstack/incident-common@1.0.0
  - @checkstack/maintenance-common@1.0.0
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

### Patch Changes

- 32d52c6: Bulk notifications affecting multiple systems and collapse lifecycle events into a single card.

  Notifications now carry an optional `subjects` array (the entities they affect) and an optional `collapseKey` (so related notifications collapse into one row per recipient). Incidents, maintenances, anomalies, healthchecks, and dependency-impact events route through these new fields, so an incident affecting three systems produces one in-app notification + one external send per subscriber instead of three. Lifecycle updates for the same entity (created → updated → resolved) also collapse, with an expandable "+N updates" timeline.

  Subject kinds are namespaced as `<pluginId>.<localKind>` and built via type-safe helpers exported from each domain's common package (`createSystemSubject`, `incidentCollapseKey`, etc.). The frontend kind registry (`registerSubjectKind`) lets plugins bind icon + label for their kinds; unknown kinds fall back to a generic chip.

  All notification strategies (SMTP, Slack, Discord, Teams, Telegram, Pushover, Gotify, Webex, Backstage) render the affected subjects natively in their format (HTML cards, Slack blocks, Discord embed fields, adaptive cards, markdown lists, etc.).

- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
  - @checkstack/notification-common@1.0.0
  - @checkstack/catalog-backend@1.0.0
  - @checkstack/catalog-common@2.0.0
  - @checkstack/incident-common@1.0.0
  - @checkstack/maintenance-common@1.0.0
  - @checkstack/healthcheck-common@1.0.0
  - @checkstack/healthcheck-backend@1.0.0
  - @checkstack/dependency-common@1.0.0
  - @checkstack/backend-api@0.14.0

## 0.3.3

### Patch Changes

- Updated dependencies [208ad71]
  - @checkstack/signal-common@0.2.0
  - @checkstack/dependency-common@0.3.0
  - @checkstack/healthcheck-common@0.13.0
  - @checkstack/incident-common@0.5.0
  - @checkstack/maintenance-common@0.5.0
  - @checkstack/notification-common@0.3.0
  - @checkstack/backend-api@0.13.1
  - @checkstack/healthcheck-backend@0.18.1
  - @checkstack/catalog-common@1.5.3
  - @checkstack/catalog-backend@0.7.1

## 0.3.2

### Patch Changes

- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
  - @checkstack/healthcheck-common@0.12.0
  - @checkstack/healthcheck-backend@0.18.0
  - @checkstack/common@0.7.0
  - @checkstack/catalog-backend@0.7.0
  - @checkstack/backend-api@0.13.0
  - @checkstack/catalog-common@1.5.2
  - @checkstack/dependency-common@0.2.3
  - @checkstack/incident-common@0.4.9
  - @checkstack/maintenance-common@0.4.11
  - @checkstack/notification-common@0.2.9
  - @checkstack/signal-common@0.1.10

## 0.3.1

### Patch Changes

- Updated dependencies [c4e7560]
  - @checkstack/healthcheck-backend@0.17.1
  - @checkstack/catalog-common@1.5.1
  - @checkstack/dependency-common@0.2.2
  - @checkstack/incident-common@0.4.8
  - @checkstack/maintenance-common@0.4.10
  - @checkstack/catalog-backend@0.6.1

## 0.3.0

### Minor Changes

- 298bf42: ### Notification System Optimizations

  **System context in notifications**: All notification senders (healthcheck, incident, maintenance, dependency) now include the affected system name in the notification title and body. Users can immediately identify which system is affected without clicking through to the detail page.

  **Upstream notification deduplication**: When an upstream dependency goes down affecting multiple downstream systems, the dependency notification sidecar now sends **one personalized notification per user** instead of one notification per affected system. Each user's notification lists only the systems they are subscribed to, with a link to the upstream root cause system. This prevents notification floods for users subscribed to groups containing many dependent systems.

  **New catalog endpoint**: Added `getSystemGroupIds` S2S RPC endpoint on the catalog to resolve which catalog groups contain a given system, used by the dependency plugin for efficient subscriber resolution during batched notification dispatch.

### Patch Changes

- Updated dependencies [298bf42]
  - @checkstack/healthcheck-backend@0.17.0
  - @checkstack/catalog-common@1.5.0
  - @checkstack/catalog-backend@0.6.0

## 0.2.16

### Patch Changes

- Updated dependencies [9a320fe]
  - @checkstack/healthcheck-backend@0.16.5

## 0.2.15

### Patch Changes

- @checkstack/catalog-backend@0.5.4
- @checkstack/healthcheck-backend@0.16.4

## 0.2.14

### Patch Changes

- Updated dependencies [b53a40e]
  - @checkstack/healthcheck-backend@0.16.3
  - @checkstack/catalog-backend@0.5.3

## 0.2.13

### Patch Changes

- Updated dependencies [57d54de]
  - @checkstack/healthcheck-backend@0.16.2
  - @checkstack/catalog-backend@0.5.2

## 0.2.12

### Patch Changes

- @checkstack/catalog-backend@0.5.1
- @checkstack/catalog-common@1.4.1
- @checkstack/healthcheck-backend@0.16.1

## 0.2.11

### Patch Changes

- Updated dependencies [80cbc51]
  - @checkstack/healthcheck-backend@0.16.0
  - @checkstack/catalog-backend@0.5.0

## 0.2.10

### Patch Changes

- Updated dependencies [bb1fea0]
  - @checkstack/catalog-common@1.4.0
  - @checkstack/catalog-backend@0.4.4
  - @checkstack/healthcheck-backend@0.15.1

## 0.2.9

### Patch Changes

- Updated dependencies [8ef367a]
- Updated dependencies [cb65e9d]
  - @checkstack/healthcheck-backend@0.15.0
  - @checkstack/catalog-backend@0.4.3

## 0.2.8

### Patch Changes

- @checkstack/catalog-backend@0.4.2
- @checkstack/healthcheck-backend@0.14.3

## 0.2.7

### Patch Changes

- @checkstack/catalog-backend@0.4.1
- @checkstack/healthcheck-backend@0.14.2

## 0.2.6

### Patch Changes

- Updated dependencies [b01078f]
  - @checkstack/catalog-backend@0.4.0
  - @checkstack/healthcheck-backend@0.14.1

## 0.2.5

### Patch Changes

- Updated dependencies [6c40b5b]
- Updated dependencies [6c40b5b]
- Updated dependencies [6c40b5b]
  - @checkstack/catalog-backend@0.3.0
  - @checkstack/healthcheck-backend@0.14.0

## 0.2.4

### Patch Changes

- Updated dependencies [aa2b3aa]
  - @checkstack/healthcheck-backend@0.13.1

## 0.2.3

### Patch Changes

- Updated dependencies [26d8bae]
- Updated dependencies [26d8bae]
  - @checkstack/healthcheck-common@0.11.0
  - @checkstack/healthcheck-backend@0.13.0
  - @checkstack/backend-api@0.12.0
  - @checkstack/catalog-backend@0.2.24

## 0.2.2

### Patch Changes

- d1a2796: Enforce stricter code quality standards and eliminate AI slop anti-patterns.

  **New utility**

  - `extractErrorMessage(error, fallback?)` in `@checkstack/common` for consistent error extraction

  **ESLint rules**

  - `react-hooks/rules-of-hooks` and `exhaustive-deps` for hook correctness
  - `no-console` in frontend packages — forces `toast` over silent `console.error`
  - `no-restricted-syntax` banning `instanceof Error` — forces `extractErrorMessage`
  - Custom `no-eslint-disable-any` rule preventing `@typescript-eslint/no-explicit-any` circumvention

  **Refactoring**

  - Replace 141 `instanceof Error` boilerplate patterns across the codebase
  - Replace swallowed `console.error` with user-visible `toast.error()` feedback
  - Remove 15 redundant `as` type casts in IntegrationsPage and ProviderConnectionsPage
  - Consolidate 3 identical callback handlers into `handleDialogClose`
  - Fix conditional React hook call in `FormField.tsx`
  - Fix unstable useMemo deps in `Dashboard.tsx`
  - Replace `useEffect`→`setState` with derived `useMemo` in `RegisterPage.tsx`
  - Rewrite `keystore.test.ts` with typed `DrizzleMockChain` (eliminating 7 `any` suppressions)
  - Delete obvious comments in `encryption.ts` and Teams `provider.ts`

- Updated dependencies [d1a2796]
- Updated dependencies [3c34b07]
  - @checkstack/common@0.6.5
  - @checkstack/backend-api@0.11.1
  - @checkstack/catalog-backend@0.2.23
  - @checkstack/healthcheck-backend@0.12.1
  - @checkstack/catalog-common@1.3.1
  - @checkstack/healthcheck-common@0.10.1
  - @checkstack/dependency-common@0.2.1
  - @checkstack/incident-common@0.4.7
  - @checkstack/maintenance-common@0.4.9
  - @checkstack/signal-common@0.1.9

## 0.2.1

### Patch Changes

- Updated dependencies [54a5f80]
  - @checkstack/healthcheck-common@0.10.0
  - @checkstack/healthcheck-backend@0.12.0
  - @checkstack/backend-api@0.11.0
  - @checkstack/catalog-backend@0.2.22

## 0.2.0

### Minor Changes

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

### Patch Changes

- Updated dependencies [1f191cf]
- Updated dependencies [3f36a64]
  - @checkstack/healthcheck-common@0.9.0
  - @checkstack/healthcheck-backend@0.11.0
  - @checkstack/dependency-common@0.2.0
  - @checkstack/catalog-common@1.3.0
  - @checkstack/backend-api@0.10.1
  - @checkstack/catalog-backend@0.2.21
