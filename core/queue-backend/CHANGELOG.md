# @checkstack/queue-backend

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/auth-common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/command-backend-api@1.0.1
  - @checkstack/notification-backend-api@1.0.1
  - @checkstack/notification-common@2.0.1
  - @checkstack/problems-backend-api@1.0.1
  - @checkstack/problems-common@1.0.1
  - @checkstack/queue-common@1.0.1

## 1.0.0

### Major Changes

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

- fe5dedc: Adopt the `instanceAccess` union and the `listFilter` read scope.

  Every list and search that used the `listKey` post-filter (34 endpoints) now applies the caller's read scope inside its query, so pages and totals count only readable rows. Health-check and dependency bulk reads keyed by system id (`getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHeartbeat`, `getBulkSystemHealthMatrix`, `getBulkWarnings`) now authorize on `catalog.system` read instead of a type nobody holds grants on, so team-scoped callers see their systems. Redundant `registerAccessRules` calls are gone (the router registers the rules its contract uses). The scaffold templates use the new API. Rule ids and persisted grants are unchanged.

- fe5dedc: Queue and cache, Notifications, Notification routing and Telemetry settings pages.

  - Queue and cache (`/settings/queue-and-cache`) is owned by the queue plugin; the cache plugin contributes its section. `/infrastructure/config?tab=*` redirects to the matching section.
  - Notifications (Personal: channels, subscriptions) and Notification routing (Organization: channels, retention, delivery attempts at `/settings/notification-routing/attempts`).
  - Telemetry (`/settings/telemetry`): sources plus the log, metric and trace stream lists as sections (`/settings/telemetry/<kind>-streams`). Old `/<plugin>`, `/signals/<kind>/streams` and `/settings/telemetry-sources` URLs redirect. Stream detail pages stay under `/signals`.

  Upgrade notes (not a breaking change to any package API):

  - the `@checkstack/infrastructure-frontend` and `@checkstack/infrastructure-common` packages were removed together with `InfrastructureTabsSlot`; queue and cache pages register through settings descriptors instead. The stream plugins no longer add their own sidebar entries.

- fe5dedc: Report platform trouble as admin-only problems; holders of the read rule are told without a follow.

  - `telemetry.source-failing`: opens at the third failed pull in a row, recovery 5 min or the pull interval.
  - `gitops.sync-failing`: one problem per provider, recovery 15 min or the sync interval.
  - `queue.lag`: checked every 60 s by a new job; warning or critical by the lag thresholds; `QUEUE_LAG_CHANGED` is broadcast when the severity changes.
  - `script-packages.vulnerability`: one problem per package and advisory at or above moderate severity, closed when an audit no longer finds it. Replaces the transactional "new vulnerability" notification and its delta suppression.

  Upgrade notes (not a breaking change to any package API):

  - `script_package_audit_advisory.notified` is dropped (migration `0003`); the problem lifecycle de-duplicates now. Each advisory still present notifies its holders once more after the upgrade.
  - `computeAuditDelta` and the `getUserIds`, `filterManagers` and `notifyUser` audit runner dependencies are removed; pass `reportFindings` instead.

- fe5dedc: Problem stories for the platform kinds. Every report and close of "Queue lag", "Satellite offline", "Script package vulnerability", "GitOps sync failing", "Automation failing", "Automation problem" and "Webhook deliveries failing" now carries a plain-language story: a headline that names the real subject (for example "Automation 'Page on-call for checkout' failed 3 times in a row at step 'Send Slack message'"), findings named after the failing thing with human field names and units, stable ids, and links (subject, "Open run" / "Open GitOps provider" / "Open satellite" / "Open queue settings", related). Each owning frontend plugin registers a story link resolver for its namespace (`queue`, `satellite`, `script-packages`, `gitops`, `automation`) that hides links the caller may not read.

  - Automation: a failed run's story names the failed step by its action display name and counts the failed runs in a row.
  - GitOps: the problem title, summary and notification now use the provider type's display name ("GitHub acme/infra") instead of the raw provider type id; the evidence records it as `typeLabel`.
  - The evidence renderers of old problems no longer show plugin ids (the GitOps provider type, the automation trigger event id).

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

- fe5dedc: Freeze the queue and cache backend contracts for 1.0. `api-snapshots/queue.v1.json` and `api-snapshots/cache.v1.json` were regenerated with `--accept-breaking` (the queue and cache RPC shapes below changed inside the unreleased v1).

  New: backends declare what they are. `QueuePlugin.capabilities` (`distributed`, `persistent`, `recurring`, `delay`, `priority`) and `CachePlugin.capabilities` (`distributed`, `persistent`, `stats`, `listEntries`) are required, and the in-process backend declares `isDefault`. The platform never branches on a backend id any more: the settings pages warn for any backend whose `capabilities.distributed` is `false`, the managers start a fresh install on the backend that declares `isDefault` (at most one, and its config must parse `{}`; a second one throws naming both plugins), and the cache runtime panel offers stats and entries from the declared `stats` / `listEntries`. The ids `memory`, `bullmq` and `redis` are persisted data and stay as they are, so stored configuration keeps working.

  New: declared lifecycle and connection tests. `CacheProvider.close?()` replaces the `"stop" in provider` duck typing; `CacheProvider.testConnection?()` and `Queue.testConnection()` answer with a `ConnectionTestOutcome`. New `queue.testConnection` and `cache.testConnection` RPCs and a Test panel on both settings tabs check a draft before it is saved; `setActiveBackend` refuses to switch when the check fails. When the plugin that contributed the ACTIVE backend is uninstalled, the managers close and drop what they built from it, log an error and report `unavailable` (`getActiveState()`, `status` / `unavailableReason` on `getConfiguration`) instead of serving a dead backend; reinstalling the plugin rebuilds it from the stored configuration. A contributor that forgets `contributes: [queueBackendExtensionPoint]` / `[cacheBackendExtensionPoint]` now fails its boot with a clear message (`scripts/extension-point-ordering.test.ts` checks it statically).

  BREAKING CHANGES:

  - `QueuePlugin.createQueue({ name, config, logger })` (was `createQueue(name, config, logger)`) and `CachePlugin.createProvider({ config, logger })` (was `createProvider(config, logger)`). `CreateQueueArgs` and `CreateProviderArgs` are exported.
  - `QueuePlugin` and `CachePlugin` require `capabilities`; `label` and `description` are `Text`, `icon` is optional.
  - `Queue.enqueue({ data, options })`, `consume({ consumer, options })`, `scheduleRecurring({ data, options })`, `cancelRecurring({ jobId })`, `getRecurringJobDetails({ jobId })` take one object. `EnqueueOptions` and `ScheduleRecurringOptions` are exported. `Queue.testConnection()` returns `Promise<ConnectionTestOutcome>` (was `Promise<void>` that threw).
  - `CacheProvider.get({ key })`, `set({ key, value, ttlMs })`, `delete({ key })`, `deleteByPrefix({ prefix })`, `has({ key })`. `getStats` and `listEntries` are implemented if and only if the plugin declares `capabilities.stats` / `capabilities.listEntries`. `stop()` is replaced by `close()`.
  - `CachedScope` (`@checkstack/cache-utils`): `wrap({ key, loader, ttlMs })`, `wrapMany({ ids, keyFor, loader, ttlMs })`, `wrapManyBatched({ ids, keyFor, load, ttlMs })`, `invalidate({ key })`, `invalidatePrefix({ prefix })` and `onError({ op, error })`.
  - `QueueManager.setActiveBackend({ pluginId, config })` and `CacheManager.setActiveBackend({ pluginId, config })`; both managers gain `testBackend({ pluginId, config })` and `getActiveState()`.
  - `UnrecoverableJobError({ message, cause })` takes one object.
  - `queue.getPlugins` and `cache.getPlugins` answer the shared registry metadata (`label`, `description`, `icon`, ...) plus `capabilities` and `isDefault`: `displayName` is now `label`. `getConfiguration` and `updateConfiguration` add `status` (`active` or `unavailable`) and `unavailableReason`. `PluginConfigForm` in `@checkstack/ui` takes `label` instead of `displayName`.
  - `createMockQueueManager` (`@checkstack/test-utils-backend`) follows the new `Queue` and `QueueManager` shapes.

- fe5dedc: Make the job queue behave as documented on every backend.

  What happens on upgrade, automatically: every pod uses the selected queue backend from the start (until now all queues created during boot ran in memory after a restart, whatever was selected). Waiting, prioritized and delayed jobs and recurring schedules that an earlier release left in Redis are taken over and delivered once, also while old and new pods run side by side. Failed jobs stay listed for seven days. Completed jobs that earlier releases never removed are deleted in the background, and a queue that no pod opened for 30 days is deleted. Changing the queue backend or its configuration now moves waiting, delayed and retried jobs and all schedules; what could not be moved is shown after saving.

  BullMQ backend:

  - Every consumer group receives every job. A broadcast reaches every pod, and two plugins that listen to the same event no longer take events from each other.
  - Failing jobs are retried with the consumer's `maxRetries`, after 2, 4, 8, ... seconds.
  - A higher priority runs first.
  - Any string is a job id, also one with `:`. An id is free again when its job finished.
  - Finished jobs are removed (completed after an hour, failed after seven days). The group of a pod that died disappears after five minutes; a worker group nobody consumes is kept for a week.
  - The platform reconnects after a Redis outage, starts while Redis is still down, and can shut down during an outage.
  - Counts and the job list cover all consumer groups. Delayed jobs are counted on their own and no longer raise the queue lag.

  The queue backend scaffold is a complete in-memory queue now, with schedules, and runs the contract tests. `nextCronRun` in `@checkstack/queue-api` helps a backend whose broker has no schedules.

  Nothing below concerns people who only run Checkstack; it is for plugin authors.

  BREAKING CHANGES:

  - `onHook` and `eventBus.subscribe` require `options.mode`. `broadcast` is no longer the default and takes no `maxRetries`: use `work-queue` with a `workerGroup` for everything that writes or calls out, and `broadcast` for state of the process.
  - A failed subscription, such as a duplicate `workerGroup`, keeps the plugin from starting instead of being logged. Give every subscription of a plugin its own group.
  - Work-queue listeners and workers are retried on BullMQ too. Make them idempotent: `meta.eventId` (new) and `job.id` stay the same for every delivery.
  - `Queue.consume` resolves to a `QueueSubscription`; call its `close()` to stop one consumer.
  - `priority` is an integer from 0 to 1000, higher first. Other values are refused.
  - An enqueue with a `jobId` that is running now runs once more afterwards. Enqueue ids and read the current state in the handler.
  - Job data is JSON on the in-memory backend too. Use `z.coerce.date()` in a payload schema that takes a date.
  - Scheduling a recurring job again with the same interval keeps its next run and no longer runs at once. Enqueue a job when you want a run now.
  - `QueueManager.getInFlightJobCount` is removed; read `processing` of `getAggregatedStats`.
  - A queue backend implements `movePending` and `importPending`, reports `delayed` in `QueueStats`, and passes `describeQueueContract` from `@checkstack/test-utils-backend`.

- fe5dedc: Nobody is told about the past after a downtime or an upgrade.

  Work that was due while no instance ran, or that an earlier release left in Redis, used to run whenever it was found. Now messages, on-call pages and automations about something more than an hour old are left out (a phone call after 15 minutes, "recovered" and held digests after a day). Cleanups and syncs always run. A problem that is still there is reported as soon as a check confirms it. Automation runs whose next step is that late end as failed and say why. The queue page shows what was left out in the last week.

  BREAKING CHANGES:

  - `staleAfterSeconds` is required on `registerWorker`, on `onHook` and `eventBus.subscribe` with `mode: "work-queue"`, and on `onEntityChanged` with work-queue delivery. Use `OUTWARD_STALE_AFTER_SECONDS` for work that tells somebody or starts something, `"never"` for cleanups.
  - A queue backend sets `dueAt` on `QueueJob` and `PendingJob`. Keep it across retries and moves.
  - Implementations of `QueueManager` add `recordSkippedJob` and `listSkippedJobs`.

- fe5dedc: Jobs and kinds of things have readable names. Every background job and worker brings a `label`, and the job table shows it: "Delete unused files" instead of a queue name. The table has a new first tab "Scheduled" with the next run of every repeating job. Jobs that were queued before this version get their name by looking up the job, so nothing has to be done after an upgrade.

  BREAKING CHANGES:

  - `label` is required in `env.registerJob` and `env.registerWorker` (`JobSpec` and `WorkerSpec` in `@checkstack/backend-api`). Write what the job does: "Delete unused files".
  - `labelPlural` is required in `defineResource` and `defineAccessRule` (`@checkstack/common`). There is no guess from the singular any more.
  - `QueueManager` in `@checkstack/queue-api` has a new method `labelJobs`, `listJobs` and `listSkippedJobs` return a `label` for each job, and `JobState` has the new value `scheduled`. A queue plugin returns the next runs of its schedules for it, and leaves them out of `pending`.
  - `JobSummaryDto` and the skipped jobs in `@checkstack/queue-common` have a required `label`.

### Patch Changes

- fe5dedc: Capabilities for the platform plugins (access redesign, wave 2).

  - New capabilities for auth ("View users", "Invite and manage users", "View roles", "Manage roles", "View teams", "Manage teams", "Manage sign-in settings", "Manage applications and API keys"), AI ("Use the AI assistant", "Manage AI memory", "Manage AI skills", "Manage AI settings"), queue, cache, plugin manager, API docs and usage reporting. Backends register them with `env.registerCapabilities`.
  - AI: using the assistant is a `view` capability, so every Viewer can chat; `ai.chat.read`, `ai.skill.read` and `ai.memory.read` are now granted to signed-in users by default (the assistant can only use tools the person's own access allows). Saving memories and managing skills are `edit`.
  - OAuth scope bundle `checkstack:write` now also expands to every `*.operate` rule, and narrowing honours level implication, so a token for a principal holding only `manage` still carries the implied `operate` and `read` rules.
  - Frontend: a `parentScope` bulk read keyed by parent id (`recordKey`) is gated on the own rule held globally or a team grant on a parent object (new `recordScoped` gate kind), so `useGatedQuery` no longer fires a call the server answers with FORBIDDEN. The new `auth.myAccessibleTypes` (`{ action?, objectGrantsOnly? }`) answers that gate; `auth.myManageableTypes` is unchanged.
  - Users tab: assigning roles is gated on `auth.users.manage` (the rule `updateUserRoles` enforces), not `auth.roles.manage`.

  BREAKING CHANGES:

  - `auth.users.create.manage` is removed. Use `auth.users.manage` (also covers deleting users, assigning roles and sessions).
  - `auth.roles.create.manage`, `auth.roles.update.manage` and `auth.roles.delete.manage` are removed. Use `auth.roles.manage`, which now means "create, update and delete roles" (it previously described role assignment but guarded nothing). `authAccess.users.create` and `authAccess.roles.create/update/delete` are removed from `@checkstack/auth-common`.
  - `ai.skill-create.manage` is removed. Use `ai.skill.manage` (create, edit and delete skills). `aiAccess.skillCreate` and the unused `aiAccess.mcpManage` are removed from `@checkstack/ai-common`.
  - The unregistered, deprecated `cacheMemoryAccess`, `cacheRedisAccess`, `queueBullmqAccess` and `queueMemoryAccess` exports are removed; those packages now export only their plugin id.

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: Migrate to the typed-object foundation helpers (`emitHook`, `onHook`, `eventBus`, `signalService`, `notFound`, `withScopedTransaction`, `rpcClientAs`, `withConfigMeta`, worker `enqueue`/`handler`) and the bound `coreServices.eventBus`; integration frontends no longer read `hasConnectionSchema`.
- fe5dedc: Migrate to the 1.0 backend-api surface: import zod from `"zod"` (with `zod` as a runtime dependency), call the `env` and `rpc` registration methods with typed objects, take privileged services from `hostServices`, and use the new resource-resolver, extension-point and pinned-artifact shapes. No behaviour change.
- fe5dedc: Live updates sent to all signed-in browsers now carry only ids. Pages read the changed data through the API, which checks access.

  BREAKING CHANGES:

  - The anomaly `baseline_updated` and `trend_detected` signals no longer have `fieldPath`. Read the anomaly or baseline through the API.
  - The log, metric and trace stream `activity` signals carry only `streamId`; `linesDelta`, `worstBand`, `datapointsDelta` and `spansDelta` are removed.
  - The stream `important_event` signals no longer have `type`. Read the events through the API.
  - The queue lag signal no longer has `pending` or `severity`. Call `getLagStatus`.
  - The script package audit signal no longer has `lockfileHash` or `total`. Read the audit state.

- fe5dedc: Dead-code cleanup with no public API change: drop package dependencies the package never imports (for example unused `zod`, `hono`, `@orpc/*`, `@checkstack/queue-api` and cross-plugin backend entries), remove internal helpers and type aliases with no caller, and wire previously duplicated literals to their named constants.
- fe5dedc: Register resources with `env.registerResource`: the access rules, the resource resolver and the inheritance edge are declared together, and the read rule id of a resolver is derived instead of repeated. No behaviour change; persisted rule ids, resource types and grants are identical. Catalog group and environment resolvers now also carry a read rule id.
- fe5dedc: Saving or testing the queue or cache settings with the password field left empty uses the stored password. Before, the connection test failed, or the running instance switched to a connection without the password. The settings page now says that a password is stored, and the API no longer sends the submitted password back.
- fe5dedc: `deferProblemKind` bounds calls made before the kind is registered: at most 100 wait at once and each waits at most 5 minutes (configurable with `{ maxPending, waitMs }`); a call past either bound is rejected with an error naming the kind instead of hanging. `registerOn` now takes `{ logger }` and logs how many calls waited (warning) and how many were rejected (error), so a report wired before `init` is no longer silent.
- fe5dedc: Team channels now receive notifications about automations, telemetry sources, the queue, GitOps providers and script packages. Each of these targets registers a read-access resolver: automations and telemetry sources are team-scoped (the global read rule, a grant, or the team's own grant), the others are rule-gated (the read rule for people, a vouching manager for teams). Before, team channels failed closed on them and never got those notifications.

  The notification resource access extension point, `principalKey` and the generic `createRuleGatedAccessResolver` / new `createResourceGatedAccessResolver` now live in `@checkstack/backend-api` (re-exported from notification-backend), so plugins below notification-backend can register without a dependency cycle.

- fe5dedc: Notifications say whether they report that something is over (`stage`), so a channel that leaves recoveries out can tell. Nothing else about these messages changed.
- fe5dedc: Migrated to the unified `ConfigService` object signature, the `secret()` marker and the `{ id, label, config }` registry definition shape. Stored configs, secrets and registry ids are unchanged.
- fe5dedc: Migrate to the one-phase init, scoped extension-point handles and `implementContract`. Registered ids are unchanged.
- fe5dedc: Register on the unified registry shape (`label`, `config: Versioned`, one `register` verb) and fix config schemas that the registration-time bounds audit caught (missing descriptions and bounds). Registered ids and stored configs are unchanged.
- fe5dedc: An update changes only the fields it receives.

  Changing one setting of a log, metric or trace stream, an SLO, an anomaly rule, a health-check assignment, a status page theme, the script sandbox policy and several other settings through the API, the assistant or a form could reset fields the caller had not sent to their defaults. Every update now leaves an omitted field as it is, at every depth. Stored data is unchanged.

  For plugin authors: `partialUpdate(schema)`, `mergePartialUpdate({ schema, current, update })` and `wholeValue(schema)` in `@checkstack/common` build and apply an update input.

  BREAKING CHANGES:

  - `defineSettings` has no `update` mode any more: the update procedure always merges the fields it receives. Remove `update: "merge"` or `update: "replace"`.

- fe5dedc: The queue and cache settings show the configuration that is in use. The form read it from the wrong place and was always empty. `QueueManager.getConfigView` and `CacheManager.getConfigView` return a backend's stored configuration without its secrets.

  The selected cache backend serves as soon as its plugin has started, before the other plugins do. What they cached while starting used to be dropped.

- fe5dedc: Four upgrade steps that lost something on a real 0.149.0 database now move everything over:

  - Script package archives stored in Postgres are imported. The import looked for the old table under a wrong name, so every package had to be downloaded again, which fails without internet access.
  - Every notification subscription becomes a follow. The alert types converted at the same time and could deadlock; the one that lost kept no followers until the next start. The conversion is one statement per alert type now and runs one at a time across instances.
  - The members of an untouched "Users" role move to Viewer, as announced. The role counted as customized because it held the permission of the removed catalog views. An instance that went through a release candidate is repaired on its next start.
  - A script step that returns `{ externalId }` reports its reference again.

  An upgrade that is rolled out pod by pod disturbs less:

  - Several pods of the new release can start at the same moment. Before, they could collide while creating the built-in roles or the plugin list, and all but one exited and had to be restarted.
  - Pods that start together wait until the script package archives are moved. Before, a pod that did not wait could stay without its packages until the next start, and scripts failed on it.
  - As long as a pod of the old release still runs, people keep their access and their messages on it. The converted grants stay readable for it, somebody who registers through it gets the Viewer role, and a stored setting keeps its old version until somebody saves it.

  Found on the way:

  - The queue and cache settings show the stored connection again instead of an empty form.
  - The example automations for health checks, maintenances and catalog metadata are offered again. They were checked before the actions they use existed.
  - A problem of a check that could not run names its environment instead of showing an id.
  - A plugin installed for an older release appears in the list of what changed, with the way to fix it.

- fe5dedc: Scripts, pipelines and SDK clients written for Checkstack 0.x keep working. The unversioned paths (`/api/<plugin>/...`, `/rest/<plugin>/...`) answer the way 0.x did: a renamed procedure is still found, a renamed input field is still understood and a response still holds the fields it had. A procedure whose feature is gone answers `410` with what to use instead. The versioned paths (`/api/<plugin>/v1/...`) are unchanged.

  - New in `@checkstack/backend-api`: the `LegacyApi` type with `legacyRename`, `legacyInputFields`, `legacyBareId`, `legacyOutput`, `legacyWholeList` and `legacyGone`, passed as `rpc.registerRouter({ router, contract, legacyApi })`.
  - A test compares the recorded 0.149.0 contracts with the current ones, so a difference cannot ship without a translation.

- fe5dedc: Labels and descriptions on plugin definitions (routes and IA, settings pages and sections, slots, registry definitions, access resources, rules and capabilities, tour chapters, dashboard blocks, GitOps spec docs) are now `Text`: a plain string or a `MessageRef` made with the new plugin-scoped `defineMessages`. Adds `resolveText`, `resolveOptionalText` and `isMessageRef` to `@checkstack/common` and `useText` / `TextResolverProvider` to `@checkstack/frontend-api`. Consumers (sidebar, breadcrumbs, command palette, settings search, tour, API and AI output) resolve Text; persisted ids and API output stay unchanged. The incident, maintenance, catalog and navigation plugins declare their labels with `defineMessages`. The docs index is regenerated for the new Translatable labels sections.
- fe5dedc: The story of a problem carries typed values. A time follows the clock of the reader, and a problem says "getting worse" only when a value says so. The steps of the timeline read as sentences ("Again, 3 times so far", "From warning to critical", "Ada is handling it"). `listProblems` takes `search`, which looks at the title and at the name of the system. A run explanation says which way a measured value breaks its rule (`measured`).

  Problems that are already stored stay readable: a value that was saved as text shows as it is.

  BREAKING CHANGES:

  - A reporter sends a fact as `StoryFactInput`, whose `value` is a `MeasuredValue` or text. A stored `StoryFact` keeps the text in `value` and has the typed value in the new, optional `measured`; `storyFactValue` returns the better one. The values in `StoryDiff` are a `MeasuredValue` or text: show them with `formatMeasuredValue` from `@checkstack/ui`.
  - `StoryDiff.trend` is absent when nothing measured tells whether a problem got worse or better. It was "same" before. Set `worseWhen` on a fact to give it a trend.
  - The `note` of the problem events has new texts. Automations that compare `trigger.payload.note` with an old text need the new one, or better `trigger.payload.severity` and `trigger.payload.flapCount`.
  - The state `flapping` is called "On and off" on screen. The value in the API is the same.

- fe5dedc: Queue and cache settings say how things are, in plain words:

  - One line shows the state ("Working, 12 jobs waiting") and at most one notice follows.
  - Before you save, one sentence says what happens to waiting jobs or to cached data.
  - The chosen queue and cache are shown by name instead of by their technical id.
  - Failed jobs fit a tablet without scrolling sideways. Entries and tips are under "Advanced".
  - "Queue lag" is now called "Too many waiting jobs".

  `registryEntryName` in `@checkstack/common` gives the readable name of a registered option.

  BREAKING CHANGES:

  - `@checkstack/queue-frontend` no longer exports `QueueLagAlert`. The queue page and the chip on Home show the same information.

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
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/auth-common@1.0.0
  - @checkstack/queue-common@1.0.0
  - @checkstack/notification-common@2.0.0
  - @checkstack/notification-backend-api@1.0.0
  - @checkstack/problems-common@1.0.0
  - @checkstack/command-backend-api@1.0.0
  - @checkstack/problems-backend-api@1.0.0

## 0.4.36

### Patch Changes

- Updated dependencies [8b8bc53]
  - @checkstack/backend-api@0.38.0

## 0.4.35

### Patch Changes

- @checkstack/backend-api@0.37.1

## 0.4.34

### Patch Changes

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [114acf5]
- Updated dependencies [4a4dce4]
  - @checkstack/common@0.25.0
  - @checkstack/backend-api@0.37.0
  - @checkstack/queue-common@0.7.0
  - @checkstack/queue-api@0.4.3

## 0.4.33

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
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
  - @checkstack/backend-api@0.36.0
  - @checkstack/common@0.24.1
  - @checkstack/queue-api@0.4.2
  - @checkstack/queue-common@0.6.15

## 0.4.32

### Patch Changes

- 34f82c1: Security: remediate all fixable vulnerabilities flagged by the daily scan (#519).

  Lock-file refresh within existing curated ranges clears most findings (vite, undici, sharp, dompurify, fast-uri, brace-expansion, smol-toml, source-map-js, postcss-selector-parser, shell-quote, handlebars, @grpc/grpc-js, hono, storybook, sanitize-html). One curated range change: `nodemailer` 9 → 10 in `@checkstack/notification-smtp-backend` (all fixes for its 5 advisories live on the 10.x line; the plugin only uses `createTransport`/`Transporter`, verified against 10.1.7). Range floors re-pinned to the resolved minimums by `bun update -r`. Trivy fs scan now reports zero fixable findings.

- Updated dependencies [34f82c1]
  - @checkstack/backend-api@0.35.4

## 0.4.31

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
  - @checkstack/backend-api@0.35.3

## 0.4.30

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
  - @checkstack/backend-api@0.35.2

## 0.4.29

### Patch Changes

- @checkstack/backend-api@0.35.1

## 0.4.28

### Patch Changes

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0
  - @checkstack/backend-api@0.35.0
  - @checkstack/queue-api@0.4.1
  - @checkstack/queue-common@0.6.14

## 0.4.27

### Patch Changes

- @checkstack/backend-api@0.34.1

## 0.4.26

### Patch Changes

- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
  - @checkstack/backend-api@0.34.0
  - @checkstack/queue-api@0.4.0
  - @checkstack/common@0.23.0
  - @checkstack/queue-common@0.6.13

## 0.4.25

### Patch Changes

- Updated dependencies [d00e099]
  - @checkstack/backend-api@0.33.0
  - @checkstack/common@0.22.0
  - @checkstack/queue-api@0.3.19
  - @checkstack/queue-common@0.6.12

## 0.4.24

### Patch Changes

- @checkstack/backend-api@0.32.1

## 0.4.23

### Patch Changes

- Updated dependencies [bd41130]
  - @checkstack/backend-api@0.32.0

## 0.4.22

### Patch Changes

- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
  - @checkstack/backend-api@0.31.1

## 0.4.21

### Patch Changes

- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [d0eddc9]
- Updated dependencies [d0eddc9]
- Updated dependencies [d0eddc9]
- Updated dependencies [f93ee7a]
  - @checkstack/common@0.22.0
  - @checkstack/backend-api@0.31.0
  - @checkstack/queue-api@0.3.19
  - @checkstack/queue-common@0.6.11

## 0.4.20

### Patch Changes

- Updated dependencies [390d9cf]
  - @checkstack/backend-api@0.30.0

## 0.4.19

### Patch Changes

- Updated dependencies [c55d7c6]
  - @checkstack/common@0.21.0
  - @checkstack/backend-api@0.29.1
  - @checkstack/queue-api@0.3.18
  - @checkstack/queue-common@0.6.10

## 0.4.18

### Patch Changes

- Updated dependencies [faf98f5]
  - @checkstack/backend-api@0.29.0
  - @checkstack/common@0.20.0
  - @checkstack/queue-api@0.3.17
  - @checkstack/queue-common@0.6.9

## 0.4.17

### Patch Changes

- Updated dependencies [e819276]
  - @checkstack/backend-api@0.28.0

## 0.4.16

### Patch Changes

- @checkstack/backend-api@0.27.1

## 0.4.15

### Patch Changes

- Updated dependencies [e430fbe]
- Updated dependencies [eab80e3]
- Updated dependencies [0d912a3]
  - @checkstack/common@0.19.0
  - @checkstack/backend-api@0.27.0
  - @checkstack/queue-api@0.3.16
  - @checkstack/queue-common@0.6.8

## 0.4.14

### Patch Changes

- Updated dependencies [defb97b]
  - @checkstack/common@0.18.0
  - @checkstack/backend-api@0.26.1
  - @checkstack/queue-api@0.3.15
  - @checkstack/queue-common@0.6.7

## 0.4.13

### Patch Changes

- Updated dependencies [2e20792]
- Updated dependencies [2e20792]
  - @checkstack/backend-api@0.26.0
  - @checkstack/queue-common@0.6.6
  - @checkstack/common@0.17.0
  - @checkstack/queue-api@0.3.14

## 0.4.12

### Patch Changes

- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
  - @checkstack/backend-api@0.25.0
  - @checkstack/common@0.17.0
  - @checkstack/queue-api@0.3.14
  - @checkstack/queue-common@0.6.5

## 0.4.11

### Patch Changes

- 2ec8f64: Security: auto-remediated fixable vulnerabilities flagged by the daily scan.

  - `hono` 4.12.23 → 4.12.25 (CVE-2026-54286, CVE-2026-54287, CVE-2026-54288, CVE-2026-54289, CVE-2026-54290)
  - `nodemailer` 9.0.0 → 9.0.1 (GHSA-p6gq-j5cr-w38f)
  - `dompurify` 3.4.3 → 3.4.11 (CVE-2026-49458, CVE-2026-49459, CVE-2026-49978, GHSA-76mc-f452-cxcm, GHSA-cmwh-pvxp-8882)
  - `protobufjs` 7.5.8 → 7.6.3 (CVE-2026-48712, CVE-2026-54269)
  - `undici` 7.24.7 → 7.28.0 (CVE-2026-9678, CVE-2026-9697)

- Updated dependencies [2ec8f64]
  - @checkstack/backend-api@0.24.1

## 0.4.10

### Patch Changes

- Updated dependencies [b1a5f3c]
  - @checkstack/backend-api@0.24.0

## 0.4.9

### Patch Changes

- Updated dependencies [d2077bd]
  - @checkstack/backend-api@0.23.0
  - @checkstack/common@0.16.0
  - @checkstack/queue-api@0.3.13
  - @checkstack/queue-common@0.6.4

## 0.4.8

### Patch Changes

- Updated dependencies [6005271]
  - @checkstack/backend-api@0.22.0

## 0.4.7

### Patch Changes

- @checkstack/backend-api@0.21.7

## 0.4.6

### Patch Changes

- @checkstack/backend-api@0.21.6

## 0.4.5

### Patch Changes

- Updated dependencies [0626782]
- Updated dependencies [56e7c75]
  - @checkstack/backend-api@0.21.5
  - @checkstack/common@0.15.0
  - @checkstack/queue-common@0.6.3
  - @checkstack/queue-api@0.3.12

## 0.4.4

### Patch Changes

- Updated dependencies [b50916d]
  - @checkstack/backend-api@0.21.4

## 0.4.3

### Patch Changes

- @checkstack/backend-api@0.21.3
- @checkstack/common@0.14.1
- @checkstack/queue-api@0.3.11
- @checkstack/queue-common@0.6.2

## 0.4.2

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1
  - @checkstack/backend-api@0.21.2
  - @checkstack/queue-api@0.3.11
  - @checkstack/queue-common@0.6.2

## 0.4.1

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0
  - @checkstack/backend-api@0.21.1
  - @checkstack/queue-api@0.3.10
  - @checkstack/queue-common@0.6.1

## 0.4.0

### Minor Changes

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
  - @checkstack/backend-api@0.21.0
  - @checkstack/common@0.13.0
  - @checkstack/queue-common@0.6.0
  - @checkstack/queue-api@0.3.9

## 0.3.8

### Patch Changes

- Updated dependencies [a57f7db]
  - @checkstack/backend-api@0.20.0
  - @checkstack/queue-api@0.3.8

## 0.3.7

### Patch Changes

- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
  - @checkstack/backend-api@0.19.0
  - @checkstack/queue-api@0.3.7

## 0.3.6

### Patch Changes

- Updated dependencies [6d52276]
- Updated dependencies [35bc682]
  - @checkstack/common@0.12.0
  - @checkstack/backend-api@0.18.0
  - @checkstack/queue-common@0.5.2
  - @checkstack/queue-api@0.3.6

## 0.3.5

### Patch Changes

- @checkstack/backend-api@0.17.1
- @checkstack/queue-api@0.3.5

## 0.3.4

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
  - @checkstack/common@0.11.0
  - @checkstack/backend-api@0.17.0
  - @checkstack/queue-common@0.5.1
  - @checkstack/queue-api@0.3.4

## 0.3.3

### Patch Changes

- Updated dependencies [a06b899]
- Updated dependencies [a06b899]
  - @checkstack/backend-api@0.16.0
  - @checkstack/queue-api@0.3.3

## 0.3.2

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
  - @checkstack/queue-api@0.3.2

## 0.3.1

### Patch Changes

- Updated dependencies [9016526]
  - @checkstack/common@0.10.0
  - @checkstack/queue-common@0.5.0
  - @checkstack/backend-api@0.15.2
  - @checkstack/queue-api@0.3.1

## 0.3.0

### Minor Changes

- aa89bc5: Replace the bespoke `registerInfrastructureTab()` registry with a standard
  slot-extension contract (`InfrastructureTabsSlot` from
  `@checkstack/infrastructure-common`). Plugins now contribute infrastructure
  tabs via `createSlotExtension`, depending only on the slot owner.

  The slot system in `@checkstack/frontend-api` gains a second type parameter
  on `createSlot<TContext, TMetadata>` so extensions can declare typed static
  metadata at registration time (label, icon, access rules, ordering for the
  infrastructure tab bar). A new `useSlotExtensions(slot)` hook returns typed
  extensions and subscribes to plugin lifecycle changes.

  Each tab body now stacks a **Runtime** sub-section (live state, read-only)
  on top of a **Configuration** sub-section (settings, gated by `canUpdate`).

  **Queue runtime panel.** Surfaces aggregated counts (pending / processing /
  completed / failed) plus three sub-tabs of recent jobs: **Active**, **Recent
  failed** (with the failure message), and **Recent completed** (with
  duration). Job payloads are deliberately not surfaced — they may carry
  secrets and need a separate manage-access gate to be shown.

  To support this, `Queue<T>` gains a required `listJobs(opts)` method
  returning `JobSummary[]` (no payloads), and `QueueStats` gains a
  `scope: "instance" | "cluster"` field. The in-memory queue keeps rolling
  ring buffers (200 entries) for completed/failed history and tracks active
  jobs by id; BullMQ uses native `getJobs`. `QueueManager.listJobs` aggregates
  across queues and sorts (most-recent-first for terminal states, FIFO for
  active/waiting/delayed).

  **Cache runtime panel.** Lists the top N entries by size (or by recency) so
  operators can debug a cache filling up. Values are deliberately omitted —
  PII / secret risk. Backends opt in via an optional `listEntries?` method on
  `CacheProvider`; non-supporting backends return `{ supported: false }` and
  the UI renders a "not supported by this backend" hint. The in-memory cache
  implements it using its existing per-entry byte tracking.

  `CacheStats` also gains `scope: "instance" | "cluster"`.

  **Multi-instance scope warning.** A new `<InstanceScopeBanner>` component in
  `@checkstack/ui` renders a yellow banner above any runtime panel whose
  backend reports `scope: "instance"` — i.e. in-memory queue or cache running
  in a horizontally scaled deployment. The banner explains the metrics are
  local to the responding replica and recommends switching to a clustered
  backend (Redis-backed queue / cache) for cluster-wide visibility.

  **Bug fix — stable cache provider proxy.** `CacheManagerImpl.getProvider()`
  now returns a single stable proxy that delegates to whatever provider is
  currently active. Previously, consumers of `createCachedScope` (and any
  direct `cacheManager.getProvider()` caller) captured the active provider
  reference at plugin-init time. After any `setActiveBackend` call — including
  saving the same memory config in the new Cache tab, which reconstructs the
  in-memory cache — those scopes wrote to an orphaned old provider while the
  runtime panel read stats from the new (empty) one, making the runtime panel
  appear to report 0 keys. With the proxy, all consumers share a single stable
  identity and writes always land in the active provider.

  **Bytes tracking on the in-memory cache.** `InMemoryCache.getStats().sizeBytes`
  now returns a running approximation (UTF-8 bytes of the key plus
  `v8.serialize(value).byteLength`, with a JSON fallback) that's kept in sync
  across all eviction paths. Treat the number as a sanity gauge; it doesn't
  include `Map` per-entry overhead.

  **Pagination.** Both `Queue<T>.listJobs` and `CacheProvider.listEntries?`
  are offset-paginated. Inputs gain an `offset: number`; outputs change to
  `{ items, total: number | null, hasMore: boolean }`. `total` is nullable
  so backends that can't compute it cheaply still paginate via `hasMore`.
  The UI uses the existing `<Pagination>` component with a 25-row default
  page size. `QueueManager.listJobs` aggregates by over-fetching
  `[0, offset+limit)` per queue, merge-sorting, then slicing the window —
  optimal for the single-queue case, acceptable for the multi-queue case
  within the UI's reasonable page-depth bounds. BullMQ uses native offset
  ranges via `getJobs(types, start, end)` plus `getJobCounts` for `total`.

  **Pending tab.** The Queue runtime panel exposes a virtual `"pending"`
  state (waiting ∪ delayed, FIFO). It's now the default sub-tab, since
  "what's queued up?" is the most common question. Per-row state is shown
  when viewing the combined list.

  **Recurring schedules visible under Pending.** Cron- and interval-based
  recurring jobs (e.g. healthchecks) are surfaced under Pending/Delayed
  between fires, with a `nextRunAt` countdown column and a "(recurring)"
  label. `JobSummary` gains optional `nextRunAt: Date` and `recurring:
boolean` fields. The in-memory queue synthesises these rows from its
  `recurringJobs` registry; BullMQ already materialises the next fire of
  each scheduler as a delayed job and we now surface its trigger time and
  the `repeatJobKey`-derived `recurring` flag.

  **Bug fix — drop hook emits with no listeners.** `EventBus.emit` no
  longer enqueues a job when zero listeners (distributed or instance-local)
  are registered for the hook. Previously, hooks like
  `core.plugin.initialized` — emitted on every plugin init but subscribed
  to by nothing in the core repo — accumulated one waiting job per emit
  forever. The in-memory queue's `processNext` short-circuits when there
  are zero consumer groups, so its post-loop cleanup never ran for these
  orphaned jobs. The fix drops the emit at the source and logs a debug
  line. Note: in distributed deployments using a Redis-backed queue, this
  means a subscriber on another replica won't receive an event if no
  replica that emits it has a local listener. Plugins needing cross-process
  delivery must register their listener on every replica that should
  receive the hook.

  **Breaking notes (treated as minor under beta semantics)**:

  - `@checkstack/infrastructure-common` removes `registerInfrastructureTab`
    and `getInfrastructureTabs`; former callers must register an extension
    into `InfrastructureTabsSlot`.
  - `@checkstack/queue-api`'s `Queue<T>` interface requires the new
    `listJobs(opts)` method returning `ListJobsResult` (paginated). Both
    bundled queue backends (memory, BullMQ) are updated; out-of-tree
    implementations will need to add it.
  - `QueueStats` and `CacheStats` add a required `scope` field.
  - `CacheProvider.listEntries?` (when implemented) now returns
    `ListEntriesResult` instead of `CacheEntrySummary[]`.
  - `JobState` adds a `"pending"` variant.

### Patch Changes

- Updated dependencies [42abfff]
- Updated dependencies [aa89bc5]
  - @checkstack/common@0.9.0
  - @checkstack/queue-api@0.3.0
  - @checkstack/queue-common@0.4.0
  - @checkstack/backend-api@0.15.1

## 0.2.22

### Patch Changes

- Updated dependencies [50e5f5f]
  - @checkstack/backend-api@0.15.0
  - @checkstack/common@0.8.0
  - @checkstack/queue-api@0.2.18
  - @checkstack/queue-common@0.3.1

## 0.2.21

### Patch Changes

- Updated dependencies [302cd3f]
  - @checkstack/backend-api@0.14.1
  - @checkstack/queue-api@0.2.17
  - @checkstack/common@0.7.0
  - @checkstack/queue-common@0.3.0

## 0.2.20

### Patch Changes

- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
  - @checkstack/backend-api@0.14.0
  - @checkstack/queue-api@0.2.16

## 0.2.19

### Patch Changes

- Updated dependencies [208ad71]
  - @checkstack/queue-common@0.3.0
  - @checkstack/backend-api@0.13.1
  - @checkstack/queue-api@0.2.15

## 0.2.18

### Patch Changes

- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
  - @checkstack/common@0.7.0
  - @checkstack/backend-api@0.13.0
  - @checkstack/queue-common@0.2.9
  - @checkstack/queue-api@0.2.14

## 0.2.17

### Patch Changes

- Updated dependencies [26d8bae]
  - @checkstack/backend-api@0.12.0
  - @checkstack/queue-api@0.2.13

## 0.2.16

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
  - @checkstack/common@0.6.5
  - @checkstack/backend-api@0.11.1
  - @checkstack/queue-common@0.2.8
  - @checkstack/queue-api@0.2.12

## 0.2.15

### Patch Changes

- Updated dependencies [54a5f80]
  - @checkstack/backend-api@0.11.0
  - @checkstack/queue-api@0.2.11

## 0.2.14

### Patch Changes

- @checkstack/backend-api@0.10.1
- @checkstack/queue-api@0.2.10

## 0.2.13

### Patch Changes

- Updated dependencies [23c80bc]
  - @checkstack/backend-api@0.10.0
  - @checkstack/queue-api@0.2.9

## 0.2.12

### Patch Changes

- Updated dependencies [c0c0ed2]
  - @checkstack/backend-api@0.9.0
  - @checkstack/queue-api@0.2.8

## 0.2.11

### Patch Changes

- 67158e2: Standardize package metadata, unify AJV versions to 8.18.0, and enforce monorepo architecture rules via updated ESLint configuration. This ensures consistent package discovery and runtime dependency safety across the platform.
- Updated dependencies [67158e2]
  - @checkstack/backend-api@0.8.2
  - @checkstack/common@0.6.4
  - @checkstack/queue-api@0.2.7
  - @checkstack/queue-common@0.2.7

## 0.2.10

### Patch Changes

- Updated dependencies [0ebbe56]
  - @checkstack/backend-api@0.8.1
  - @checkstack/common@0.6.3
  - @checkstack/queue-api@0.2.6
  - @checkstack/queue-common@0.2.6

## 0.2.9

### Patch Changes

- Updated dependencies [869b4ab]
  - @checkstack/backend-api@0.8.0
  - @checkstack/queue-api@0.2.5

## 0.2.8

### Patch Changes

- Updated dependencies [3dd1914]
  - @checkstack/backend-api@0.7.0
  - @checkstack/queue-api@0.2.4

## 0.2.7

### Patch Changes

- Updated dependencies [f676e11]
- Updated dependencies [48c2080]
  - @checkstack/common@0.6.2
  - @checkstack/backend-api@0.6.0
  - @checkstack/queue-common@0.2.5
  - @checkstack/queue-api@0.2.3

## 0.2.6

### Patch Changes

- 0b9fc58: Fix workspace:\* protocol resolution in published packages

  Published packages now correctly have resolved dependency versions instead of `workspace:*` references. This is achieved by using `bun publish` which properly resolves workspace protocol references.

- Updated dependencies [0b9fc58]
  - @checkstack/backend-api@0.5.2
  - @checkstack/common@0.6.1
  - @checkstack/queue-api@0.2.2
  - @checkstack/queue-common@0.2.4

## 0.2.5

### Patch Changes

- Updated dependencies [db1f56f]
  - @checkstack/common@0.6.0
  - @checkstack/backend-api@0.5.1
  - @checkstack/queue-common@0.2.3
  - @checkstack/queue-api@0.2.1

## 0.2.4

### Patch Changes

- Updated dependencies [2c0822d]
- Updated dependencies [66a3963]
  - @checkstack/queue-api@0.2.0
  - @checkstack/backend-api@0.5.0

## 0.2.3

### Patch Changes

- Updated dependencies [8a87cd4]
- Updated dependencies [8a87cd4]
- Updated dependencies [8a87cd4]
  - @checkstack/backend-api@0.4.1
  - @checkstack/common@0.5.0
  - @checkstack/queue-common@0.2.2
  - @checkstack/queue-api@0.1.3

## 0.2.2

### Patch Changes

- Updated dependencies [83557c7]
- Updated dependencies [83557c7]
  - @checkstack/backend-api@0.4.0
  - @checkstack/common@0.4.0
  - @checkstack/queue-api@0.1.2
  - @checkstack/queue-common@0.2.1

## 0.2.1

### Patch Changes

- Updated dependencies [d94121b]
  - @checkstack/backend-api@0.3.3
  - @checkstack/queue-api@0.1.1

## 0.2.0

### Minor Changes

- 180be38: # Queue Lag Warning

  Added a queue lag warning system that displays alerts when pending jobs exceed configurable thresholds.

  ## Features

  - **Backend Stats API**: New `getStats`, `getLagStatus`, and `updateLagThresholds` RPC endpoints
  - **Signal-based Updates**: `QUEUE_LAG_CHANGED` signal for real-time frontend updates
  - **Aggregated Stats**: `QueueManager.getAggregatedStats()` sums stats across all queues
  - **Configurable Thresholds**: Warning (default 100) and Critical (default 500) thresholds stored in config
  - **Dashboard Integration**: Queue lag alert displayed on main Dashboard (access-gated)
  - **Queue Settings Page**: Lag alert and Performance Tuning guidance card with concurrency tips

  ## UI Changes

  - Queue lag alert banner appears on Dashboard and Queue Settings when pending jobs exceed thresholds
  - New "Performance Tuning" card with concurrency settings guidance and bottleneck indicators

### Patch Changes

- Updated dependencies [180be38]
- Updated dependencies [7a23261]
  - @checkstack/queue-common@0.2.0
  - @checkstack/queue-api@0.1.0
  - @checkstack/common@0.3.0
  - @checkstack/backend-api@0.3.2

## 0.1.1

### Patch Changes

- Updated dependencies [9a27800]
  - @checkstack/queue-api@0.0.6
  - @checkstack/backend-api@0.3.1

## 0.1.0

### Minor Changes

- 9faec1f: # Unified AccessRule Terminology Refactoring

  This release completes a comprehensive terminology refactoring from "permission" to "accessRule" across the entire codebase, establishing a consistent and modern access control vocabulary.

  ## Changes

  ### Core Infrastructure (`@checkstack/common`)

  - Introduced `AccessRule` interface as the primary access control type
  - Added `accessPair()` helper for creating read/manage access rule pairs
  - Added `access()` builder for individual access rules
  - Replaced `Permission` type with `AccessRule` throughout

  ### API Changes

  - `env.registerPermissions()` → `env.registerAccessRules()`
  - `meta.permissions` → `meta.access` in RPC contracts
  - `usePermission()` → `useAccess()` in frontend hooks
  - Route `permission:` field → `accessRule:` field

  ### UI Changes

  - "Roles & Permissions" tab → "Roles & Access Rules"
  - "You don't have permission..." → "You don't have access..."
  - All permission-related UI text updated

  ### Documentation & Templates

  - Updated 18 documentation files with AccessRule terminology
  - Updated 7 scaffolding templates with `accessPair()` pattern
  - All code examples use new AccessRule API

  ## Migration Guide

  ### Backend Plugins

  ```diff
  - import { permissionList } from "./permissions";
  - env.registerPermissions(permissionList);
  + import { accessRules } from "./access";
  + env.registerAccessRules(accessRules);
  ```

  ### RPC Contracts

  ```diff
  - .meta({ userType: "user", permissions: [permissions.read.id] })
  + .meta({ userType: "user", access: [access.read] })
  ```

  ### Frontend Hooks

  ```diff
  - const canRead = accessApi.usePermission(permissions.read.id);
  + const canRead = accessApi.useAccess(access.read);
  ```

  ### Routes

  ```diff
  - permission: permissions.entityRead.id,
  + accessRule: access.read,
  ```

### Patch Changes

- Updated dependencies [9faec1f]
- Updated dependencies [827b286]
- Updated dependencies [f533141]
- Updated dependencies [aa4a8ab]
  - @checkstack/backend-api@0.3.0
  - @checkstack/common@0.2.0
  - @checkstack/queue-common@0.1.0
  - @checkstack/queue-api@0.0.5

## 0.0.4

### Patch Changes

- Updated dependencies [97c5a6b]
- Updated dependencies [8e43507]
  - @checkstack/backend-api@0.2.0
  - @checkstack/common@0.1.0
  - @checkstack/queue-api@0.0.4
  - @checkstack/queue-common@0.0.4

## 0.0.3

### Patch Changes

- Updated dependencies [f5b1f49]
- Updated dependencies [f5b1f49]
- Updated dependencies [f5b1f49]
  - @checkstack/backend-api@0.1.0
  - @checkstack/common@0.0.3
  - @checkstack/queue-api@0.0.3
  - @checkstack/queue-common@0.0.3

## 0.0.2

### Patch Changes

- d20d274: Initial release of all @checkstack packages. Rebranded from Checkmate to Checkstack with new npm organization @checkstack and domain checkstack.dev.
- Updated dependencies [d20d274]
  - @checkstack/backend-api@0.0.2
  - @checkstack/common@0.0.2
  - @checkstack/queue-api@0.0.2
  - @checkstack/queue-common@0.0.2

## 0.0.3

### Patch Changes

- Updated dependencies [b4eb432]
- Updated dependencies [a65e002]
  - @checkstack/backend-api@1.1.0
  - @checkstack/common@0.2.0
  - @checkstack/queue-api@1.0.1
  - @checkstack/queue-common@0.0.3

## 0.0.2

### Patch Changes

- Updated dependencies [ffc28f6]
- Updated dependencies [e4d83fc]
- Updated dependencies [71275dd]
- Updated dependencies [ae19ff6]
- Updated dependencies [b55fae6]
- Updated dependencies [b354ab3]
- Updated dependencies [8e889b4]
- Updated dependencies [81f3f85]
  - @checkstack/common@0.1.0
  - @checkstack/backend-api@1.0.0
  - @checkstack/queue-api@1.0.0
  - @checkstack/queue-common@0.0.2
