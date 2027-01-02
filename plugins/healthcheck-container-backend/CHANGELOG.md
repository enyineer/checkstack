# @checkstack/healthcheck-container-backend

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/healthcheck-backend-api@1.0.1
  - @checkstack/healthcheck-common@2.0.1
  - @checkstack/healthcheck-container-common@1.0.1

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

### Minor Changes

- fe5dedc: Each collector declares its result contract (assertable fields, default rules): sentence-case labels, kinds and units for every result field the rule editor and the AI tools offer, plus default rules for a new check where one makes sense (for example exit code equals 0 for SSH and scripts, gRPC status equals SERVING, and degraded-severity usage thresholds for hardware and container stats).
- fe5dedc: Every assertable collector result field now declares a required `symptom`: a short lower-case predicate ("stopped receiving samples") that the health-check problem story reads after the failing item's name. Every in-tree collector declares one.

  BREAKING CHANGES:

  - `AssertableField` (`defineCollectorResult`) and its DTO require `symptom`. A collector that does not set it no longer compiles.

- fe5dedc: Add strategy templates: ready-made starting points for a new health check.

  A strategy declares `templates` (`StrategyTemplate`: label, description, icon, optional config and the collectors to start with, and an optional `featured` position). Every built-in strategy ships one; the featured ones are Website or API (HTTP), Port (TCP), Database (PostgreSQL), TLS certificate, TypeScript script and Shell script.

- fe5dedc: Sentence-case the backend-registered display names that users see: automation trigger, action and event names ("Create incident", "System created"), health-check strategy, collector and chart metric names ("Avg response time"), access-rule descriptions, notification group titles and email action labels. The fallback label for an unannotated collector field is sentence case too. The public status page hero and status rows show the status as glyph plus word instead of a coloured stripe or tinted fill. A new unit test (`scripts/check-display-name-case.test.ts`) fails when a backend registers a Title Case display name.

  Upgrade notes (not a breaking change to any package API):

  - display text only; ids, keys and stored values are unchanged. Anything that matches on the old display text (for example automation action names such as "Create Incident", collector names or chart labels) must use the sentence-case text.

- fe5dedc: Adopts the required plugin titles, access rule labels, automation categories, collector instance nouns and required problem stories (see the BREAKING CHANGES changeset `problem-story-required-names`): every plugin declares a title, a resource label and (where it contributes problems) a story on each bad report, and health-check stories name their entries in the collector's own noun. Stream health checks link to their stream from the problem story.
- fe5dedc: Every health-check strategy now extends `HealthCheckStrategyBase` and declares its transport ref with `defineTransportPlugin`; every collector lists those refs in `supportedPlugins` and types its aggregate from its declared fields. The shared transports export `sshTransportPlugin`, `rconTransportPlugin` and `containerTransportPlugin` from their `*-common` packages.

  The script strategy now validates its stored config before it runs, like every other strategy. Stored checks and their ids are unchanged.

- fe5dedc: Check types explain themselves without technical words: every setting says what it is for and shows an example, and a type is called the same in the picker, in its check items and in the docs. Each type says what a check without a check item does. "Multi-step HTTP request" is a type of its own on the first screen, and templates are listed in the group they belong to. A browser check and a multi-step request warn when their steps may take longer than the whole check.
- fe5dedc: Health-check and satellite extension contracts frozen for 1.0.

  BREAKING CHANGES:

  - The health-check contracts moved from `@checkstack/backend-api` to `@checkstack/healthcheck-backend-api` (no re-export): `HealthCheckStrategy`, `HealthCheckStrategyBase`, the collector contract and registry types, `VersionedAggregated` and the aggregation helpers, `baseStrategyConfigSchema`, both extension points. `backend-api` no longer depends on `healthcheck-common`; the dependency-direction guard now models a foundation layer (backend-api, frontend-api, common, ui) that may not depend on domain packages.
  - `coreServices.healthCheckRegistry`, `coreServices.collectorRegistry` and the matching `RpcContext` fields are gone. The health-check plugin owns the registries: use `healthcheckServices.healthCheckRegistry` / `healthcheckServices.collectorRegistry`. The registry service resolves qualified ids only. The plugin manager has no health-check uninstall special case; the owned-registry sweep removes contributions.
  - Object arguments: `createClient({ config, signal })`, `connect({ config, signal })`, `mergeResult({ existing, run })`, `mergeAverage|Rate|Counter|MinMax({ existing, ... })`, `merge*States({ a, b })`, `mergeAggregatedStates({ a, b })`, `getCollectorsForPlugin({ pluginId })`. `ConnectedClient.close()` is async (awaited within a 5 s window). `HealthCheckClientOptions` and `HealthCheckResult` are removed.
  - `CollectorResult.error` is `string | CollectorFailure`. `HealthCheckStrategy.category` is an open string with `categoryLabel`; the strategy DTO carries `category`, `categoryLabel`, `categoryOrder` (no closed enum). `setupInstructions` is `Text`. Strategy and collector DTOs carry registry metadata; collectors may declare `requiresCapabilities`. Extension-point `register()` returns `{ dispose() }`.
  - Satellite: plugins are discovered through `checkstack.satellite: true` in `package.json` (not by directory name); capability kinds are qualified (`logstream.forward`, `metricstream.forward`, `tracestream.forward`, `telemetry.pull`) and handlers declare `payloadVersion`; the wire carries optional protocol and payload versions; the check bridge is a single-owner extension point. The advertised satellite capability `telemetry-pull` (stored on the satellite row) is unchanged, so no data migration is needed.
  - `healthcheck.check.completed` / `.failed` hook `timestamp` is an ISO-8601 UTC string.

### Patch Changes

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: Fix values that health checks measured wrongly.

  - Hardware items (disk, memory, CPU) fail with the reason when the host gives no measurement, for example for a path that does not exist or a missing tool. They used to report 0 % usage, and such a run no longer lowers the average in the charts. A time span without any measurement shows no value instead of 0 (for every item that uses averages, rates or minimum/maximum values). Disk usage now also works on hosts whose `df` has no `-B` option.
  - Container memory leaves out reclaimable page cache on hosts with cgroup v2 too, like `docker stats`.
  - The IMAP mailbox item counts all matching messages, not only the latest 500, and finds recent mail on servers that store arrival times in a time zone behind UTC.
  - SNMP interface traffic and error rates are correct for devices that answer slowly.

- fe5dedc: Migrate to the 1.0 backend-api surface: import zod from `"zod"` (with `zod` as a runtime dependency), call the `env` and `rpc` registration methods with typed objects, take privileged services from `hostServices`, and use the new resource-resolver, extension-point and pinned-artifact shapes. No behaviour change.
- fe5dedc: Every network check now refuses cloud-metadata and link-local addresses and connects to the address it checked. TLS still verifies the configured name.

  A gRPC check with an IPv6 address now connects to the configured port.

  A check whose target is only a link-local or cloud-metadata address now fails. IPv6 unique-local hosts and private IPv4 work as before, and so does a DNS name server on port 53 at a link-local address.

- fe5dedc: An HTTP check no longer fails when a server answers with a very large body: status, timing and headers are still recorded, and a multi-step check says when a body rule was checked on the start of the body only.
- fe5dedc: Every link from the app to the docs is built by one helper, and a guard checks that its page and heading exist. The links behave the same for operators: the docs are served by every instance at `/checkstack/`, on the operator's own domain, and the "Which image do I need?" and "Learn more" links of the satellite dialog, the custom-domain link of the status page builder and the field-help "Learn more" links now open that same-origin copy (the docs of the running version) instead of the public site. Nothing needs to be done when upgrading.

  Plugin authors: `docsPath({ slug, anchor? })` takes an object and a slug from `APP_DOC_SLUGS` (it took the slug as a plain argument); `docsUrl({ slug, anchor? })` is the absolute address on the public docs site, for text read outside the app (also available as `@checkstack/common/docs-links`). A field help `docsPath` (`x-help`) now holds the value of `docsPath(...)` (a same-origin `/checkstack/...` path) instead of a path below the docs root, and the field-help link no longer opens the public site. `bun run check:docs-links` fails when a docs link is written by hand or points at a page or heading that does not exist.

- fe5dedc: Fix slow regular expressions on user- and config-supplied input (CodeQL js/polynomial-redos). `@checkstack/common` exports `trimTrailingSlashes`, a linear replacement for `value.replace(/\/+$/, "")`, now used everywhere that pattern was. `stripUnsafeMarkdownLinks` in notification-backend parses links with a linear scanner instead of a backtracking regex, with the same results.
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

- fe5dedc: Register on the unified registry shape (`label`, `config: Versioned`, one `register` verb) and fix config schemas that the registration-time bounds audit caught (missing descriptions and bounds). Registered ids and stored configs are unchanged.
- fe5dedc: These plugins can be published again: `1.0.0-rc.3` refused them because `plugin-pack` found plugin metadata problems. The container, RCON and SSH health-check plugins now give their metadata a display name ("Container health check", "RCON health check", "SSH health check"). The Redis cache, in-memory cache, in-memory queue and BullMQ queue plugins define their metadata, with a display name, once in their common package, and the backend reuses it.

  BREAKING CHANGES:

  - The unused `cacheRedisPluginId`, `cacheMemoryPluginId`, `queueMemoryPluginId` and `queueBullmqPluginId` exports are removed. Use `pluginMetadata.pluginId` from the same package.

- fe5dedc: Health check field descriptions no longer repeat "Supports templating": the field already shows a Templating badge that says so.
- fe5dedc: Declare the plugin's display `title` in its plugin metadata and give every registered definition a human name, as the platform now requires. Also regenerates the docs index with the new "Display names for ids" developer guide page.
- fe5dedc: Drop `@checkstack/*` dependencies the package never imports (evidence renderers now use `FactList` from `@checkstack/ui` instead of `@checkstack/problems-frontend`). A repo-wide guard keeps unused workspace dependencies from coming back.
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/backend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/healthcheck-common@2.0.0
  - @checkstack/healthcheck-backend-api@1.0.0
  - @checkstack/healthcheck-container-common@1.0.0

## 0.3.3

### Patch Changes

- Updated dependencies [8b8bc53]
  - @checkstack/backend-api@0.38.0
  - @checkstack/healthcheck-common@1.22.1

## 0.3.2

### Patch Changes

- Updated dependencies [4df3788]
  - @checkstack/healthcheck-common@1.22.0
  - @checkstack/backend-api@0.37.1

## 0.3.1

### Patch Changes

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [114acf5]
- Updated dependencies [4a4dce4]
  - @checkstack/common@0.25.0
  - @checkstack/backend-api@0.37.0
  - @checkstack/healthcheck-common@1.21.0
  - @checkstack/healthcheck-container-common@0.1.5

## 0.3.0

### Minor Changes

- b946952: Harden the SSH, PostgreSQL, MySQL, and Container health-check transports. Every new option is optional and defaults to the previous behavior, so stored check configs keep working unchanged.

  - **SSH**: new optional `hostKeyFingerprint` (`SHA256:...` as printed by `ssh-keygen -lf`, or an MD5 hex fingerprint). When set, a server presenting a different host key fails the run with a clear host-key verification error (a transport failure). Command stdout/stderr are now buffered up to 1 MiB each; larger output is truncated with a `[output truncated ...]` marker while the exit code is kept. The SSH connection is destroyed when the handshake fails or the run times out.
  - **PostgreSQL**: new optional `sslRejectUnauthorized` (default `false`, the previous behavior) and `sslCa` (PEM). Queries are bounded by a server-side `statement_timeout` and a client `query_timeout` equal to the check timeout, and the connection is closed when the run times out or the connect fails.
  - **MySQL**: new optional `ssl` (default off), `sslRejectUnauthorized` (default `false`), and `sslCa`. Queries carry a per-query timeout equal to the check timeout, and the connection is closed when the run times out.
  - **Container**: runtime API responses are capped at 5 MiB before JSON parsing (a larger response is a transport failure). New opt-in operator env var `CHECKSTACK_CONTAINER_SOCKET_ALLOWLIST` (comma-separated absolute socket paths) restricts which unix sockets checks may use; unset keeps the previous behavior.
  - **Execution engine**: the hard-timeout timer is now cleared as soon as a run settles, the run aborts an `AbortSignal` on timeout, and a client whose build completes after the timeout is closed instead of leaked.
  - **backend-api**: `HealthCheckStrategy.createClient` accepts an optional second argument `{ signal?: AbortSignal }` (`HealthCheckClientOptions`), and `CollectorStrategy.execute` receives an optional `signal`. Both are optional, so existing strategies and collectors compile and behave unchanged.

### Patch Changes

- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
  - @checkstack/backend-api@0.36.0
  - @checkstack/healthcheck-common@1.20.0
  - @checkstack/common@0.24.1
  - @checkstack/healthcheck-container-common@0.1.4

## 0.2.10

### Patch Changes

- Updated dependencies [34f82c1]
  - @checkstack/backend-api@0.35.4

## 0.2.9

### Patch Changes

- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
  - @checkstack/backend-api@0.35.3

## 0.2.8

### Patch Changes

- Updated dependencies [68ef4b2]
  - @checkstack/backend-api@0.35.2
  - @checkstack/healthcheck-common@1.19.3

## 0.2.7

### Patch Changes

- @checkstack/healthcheck-common@1.19.2
- @checkstack/backend-api@0.35.1

## 0.2.6

### Patch Changes

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0
  - @checkstack/healthcheck-common@1.19.1
  - @checkstack/backend-api@0.35.0
  - @checkstack/healthcheck-container-common@0.1.3

## 0.2.5

### Patch Changes

- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
  - @checkstack/healthcheck-common@1.19.0
  - @checkstack/backend-api@0.34.1

## 0.2.4

### Patch Changes

- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
  - @checkstack/backend-api@0.34.0
  - @checkstack/healthcheck-common@1.18.0
  - @checkstack/common@0.23.0
  - @checkstack/healthcheck-container-common@0.1.2

## 0.2.3

### Patch Changes

- Updated dependencies [a74fa01]
- Updated dependencies [4568dcc]
- Updated dependencies [d00e099]
  - @checkstack/healthcheck-common@1.17.0
  - @checkstack/backend-api@0.33.0
  - @checkstack/common@0.22.0
  - @checkstack/healthcheck-container-common@0.1.1

## 0.2.2

### Patch Changes

- @checkstack/healthcheck-common@1.16.2
- @checkstack/backend-api@0.32.1

## 0.2.1

### Patch Changes

- Updated dependencies [bd41130]
  - @checkstack/backend-api@0.32.0
  - @checkstack/healthcheck-common@1.16.1

## 0.2.0

### Minor Changes

- 43e4484: Extend `{{ … }}` environment templating across every built-in health-check type
  and add editor UX for it, so one check config can cover N environments (mirrors
  the existing HTTP `url` pattern).

  Templatable connection/target fields now marked `x-templatable`:

  - TLS: `host`, `servername`; TCP: `host`; Ping: `host`; gRPC: `host`, `service`.
  - MySQL / Postgres: `host`, `database`, `user`, `query`.
  - SSH: `host`, `username`, `command`; Redis: `host`, `args`; RCON: `host`,
    `command`.
  - DNS: `hostname`, `nameserver`; Jenkins: `url` (`baseUrl`), `jobName`;
    Container: `endpoint`, `container`.
  - SNMP: `host` (strategy), `oid` (collector).
  - Script (shell): `cwd` (working directory).

  This closes the last gaps so the coverage is now truly every built-in
  health-check type. The Script collectors' `script` bodies are deliberately NOT
  templatable: rendering `{{ … }}` into shell/TypeScript source would splice env
  values into executed code. Per-environment data reaches those scripts safely via
  the reserved `CHECKSTACK_ENV_*` shell vars (shell collector) and
  `globalThis.context.environment` (inline collector) instead.

  Because templating strips `{{ }}` and renders an undefined variable to an empty
  string, every REQUIRED templatable field now has a post-render config-error
  guard so an empty/invalid render is treated as a transport failure instead of a
  silent "healthy" empty probe. Strategy connection fields (host, database, user,
  endpoint, container, Jenkins base URL, SNMP host) throw from `createClient`;
  collector target fields (query, command, hostname, jobName, SNMP oid) return a
  `CollectorResult` with an `error`. Jenkins `baseUrl` moves its `.url()` validation to post-render.
  Secret fields (passwords/tokens/keys) are never templatable; optional fields
  (SNI `servername`, gRPC `service`, DNS `nameserver`, Redis `args`, Script `cwd`)
  are templatable but not non-empty-guarded, since an empty render is a legitimate
  "unset". SSRF/egress guards continue to run on the rendered host (rendering
  happens before `createClient`).

  Editor UX (`@checkstack/ui` + `@checkstack/healthcheck-frontend`):

  - The environment "Preview as" picker + live preview line now also apply to the
    strategy (connection) form, not just collector forms, so host/port templates
    preview too.
  - A single-line templatable field shows a small "Templating" badge next to its
    label and, when a completion provider is supplied, renders a
    `TemplateValueInput` with `{{ … }}` autocomplete. The health-check editor
    seeds the provider with the fixed `environment.* / check.* / system.*`
    namespace (`createReferenceCompletionProvider`, new `@checkstack/ui` export),
    and `DynamicForm` gains a `templatableFieldsOnly` prop so only `x-templatable`
    fields become template inputs (automation keeps templating every string field).

  BREAKING CHANGE: none. Existing non-templatable configs and stored values are
  unaffected; only fields explicitly marked `x-templatable` change behavior.

  The `@checkstack/ai-backend` bump reflects the regenerated docs index for the
  updated health-check collector and config-schema templating documentation.

  Thanks to [@stuajnht](https://github.com/stuajnht) for the valuable feedback.

### Patch Changes

- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
  - @checkstack/healthcheck-common@1.16.0
  - @checkstack/backend-api@0.31.1

## 0.1.1

### Patch Changes

- Updated dependencies [8aae4e2]
- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [d0eddc9]
- Updated dependencies [d0eddc9]
- Updated dependencies [8aae4e2]
- Updated dependencies [d0eddc9]
- Updated dependencies [f93ee7a]
  - @checkstack/healthcheck-common@1.15.0
  - @checkstack/common@0.22.0
  - @checkstack/backend-api@0.31.0
  - @checkstack/healthcheck-container-common@0.1.1

## 0.1.0

### Minor Changes

- 390d9cf: Add a **Container** health-check strategy for monitoring Docker and Podman
  containers that expose no external service of their own. It reports container
  existence, running state, healthcheck status, exit code, restart count, and
  OOM-killed via the **Container Status** collector, and CPU/memory usage via the
  **Container Stats** collector. Both collectors issue only read (GET) requests
  against the runtime REST API.

  The check runs wherever the executor runs: locally on the core instance (the
  default) to watch containers that share a host with Checkstack, or on a
  satellite pinned to another host.

  Critically, Checkstack never touches the raw container socket. The strategy
  talks the Docker Engine / Podman libpod API over either a unix socket path or an
  `http(s)` endpoint, so operators point it at a **read-only socket-proxy**
  (`lscr.io/linuxserver/socket-proxy` with `POST=0`) running next to whichever
  Checkstack instance runs the check - core or a satellite - or at a rootless
  Podman socket. The raw socket is mounted only into the proxy; even a compromised
  instance can only read container state, never control the host. A stopped or missing container is a successful collection whose metrics
  feed assertions (following the transport-failure-vs-metric rule) - only an
  unreachable runtime endpoint fails the check. Container `exec` probes are
  intentionally not offered because they would require write access to the socket.

  To support in-product setup guidance, the health-check strategy contract gains
  an optional `setupInstructions` (Markdown) field, surfaced in the DTO and
  rendered as a collapsible "Setup guide" callout above the strategy config fields
  in the editor. The Container strategy populates it with the secure proxy setup.

  The hardened socket-proxy compose is maintained as a single canonical file
  (`deploy/socket-proxy/docker-compose.yml`) that operators `include:` from their
  core or satellite compose, so the read-only / `POST=0` / internal-network
  hardening is defined in exactly one place; the docs and the in-product setup
  guide reference it rather than duplicating the YAML.

  Also removes a stale hand-written `HealthCheckStrategyDto` interface in
  `@checkstack/healthcheck-common` that shadowed (and lagged behind) the
  Zod-inferred DTO; the inferred type from `schemas.ts` is now the single source
  of truth and correctly carries `resultSchema`, `aggregatedResultSchema`, and the
  new `setupInstructions`.

  Thanks to [@stuajnht](https://github.com/stuajnht) for the valuable feedback
  that shaped this release.

### Patch Changes

- Updated dependencies [390d9cf]
- Updated dependencies [fc64fad]
- Updated dependencies [9d30324]
  - @checkstack/healthcheck-container-common@0.1.0
  - @checkstack/backend-api@0.30.0
  - @checkstack/healthcheck-common@1.14.0
