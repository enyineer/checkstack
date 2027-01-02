# @checkstack/healthcheck-http-backend

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/healthcheck-backend-api@1.0.1
  - @checkstack/healthcheck-common@2.0.1
  - @checkstack/secrets-common@1.0.1
  - @checkstack/template-engine@1.0.1
  - @checkstack/healthcheck-http-common@1.0.1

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

- fe5dedc: Checks with credentials can be limited to the hosts you choose. The new **Allowed hosts** setting lists the only hosts a check may connect to, for example `api.example.com` or `*.example.com`. In a browser check it lists the hosts the browser may open pages from, redirects, clicks and new tabs included.

  The list is required when a check has credentials and an environment or system field decides its host, because whoever can edit those fields would otherwise decide which server gets the credentials. Such a check cannot be created, edited or tested until you fill it in. Checks you already have keep running, and GitOps keeps syncing unchanged manifests.

- fe5dedc: New **HTTP flow** check item (`healthcheck-http.flow`): several HTTP requests in order, with values extracted from one response (JSONPath, header, regex or cookie) and substituted into later steps as `${{ steps.<id>.<variable> }}`, per-step assertions with the standard operators, a per-run RFC 6265 cookie jar and one time budget for the whole flow.

  - Every step and every redirect hop goes through the strategy's guarded transport (destination deny ranges, proxy, trusted certificates, client certificate). Substituted URL values are URL-encoded, a line break in a header value is refused, the check's own credentials go only to the flow's first origin, and `Authorization` is dropped on a cross-origin redirect.
  - A 401 at a step, a failed extract and an assertion failure are metrics and failed rules (`steps.<id>.statusCode`, `.responseTimeMs`, `.ok`, `.skipped`, `stepsPassed`, `stepsTotal`, `totalMs`, `failedStep`, `failureClass`), never a collector error; later steps are `skipped`. Only a request that cannot complete, or a configuration problem, sets `error`, keeping earlier steps' results.
  - Extracted header and cookie values, and values named like a credential, are masked in the per-step trace and registered with the run's secret masker.
  - The steps field declares the editor kind `httpSteps` (`httpStepsKind`), so a step editor can be contributed later; until then the form shows the JSON editor.
  - `@checkstack/healthcheck-http-common` (new) holds the step schemas, the assertion compiler, variable-reference helpers and `parseCurl`, which turns a pasted `curl` command into a request step.
  - HTTP request additions: a `bodySha256` metric for content change detection, mutual TLS (`clientCertificate` and `clientKey` on the HTTP strategy), and the `PATCH` and `OPTIONS` methods in the transport. A "body must not contain" check is the existing `notContains` rule on `body`.

- fe5dedc: New step editor for HTTP flow checks, replacing the JSON text editor of the `steps` field. Steps are cards (`POST /login`, name, last test result) with a panel (a bottom sheet on a phone) holding Request, Extract and Assertions tabs. Paste a cURL command as a step or into a URL field, complete `${{ steps.<id>.<name> }}` and `${{ env.NAME }}` as you type, pick a stored secret with "Insert secret" (the editor keeps the flow's secret mapping in step, which is now hidden in the form), see the variables of earlier steps, test the flow, open a step's masked request and response from its badge, and "Run up to this step". Step ids are made from the step names and renaming updates the references of later steps. A step assertion may now carry `id`, `match`, `index` and `optional`, which the compiled rules honor.

  Problems across steps (a reference to a later step, duplicate ids, an unmapped secret) now block Save. `{{` in a step field also offers the check's own values (`check.*`, `system.*`, `environment.*`), "Insert secret" writes at the caret or over the selection, and the secret picker can create a new secret (name and value) through the secrets settings when the caller may create secrets.

- fe5dedc: Every assertable collector result field now declares a required `symptom`: a short lower-case predicate ("stopped receiving samples") that the health-check problem story reads after the failing item's name. Every in-tree collector declares one.

  BREAKING CHANGES:

  - `AssertableField` (`defineCollectorResult`) and its DTO require `symptom`. A collector that does not set it no longer compiles.

- fe5dedc: Add strategy templates: ready-made starting points for a new health check.

  A strategy declares `templates` (`StrategyTemplate`: label, description, icon, optional config and the collectors to start with, and an optional `featured` position). Every built-in strategy ships one; the featured ones are Website or API (HTTP), Port (TCP), Database (PostgreSQL), TLS certificate, TypeScript script and Shell script.

- fe5dedc: The HTTP request collector declares its result contract (assertable fields, default rules), with `statusCode lessThan 400` as the default rule. The response body is read with a 5 MiB memory cap: `bodyLength` is now the exact size in UTF-8 bytes (bytes past the cap are counted, not kept) and `bodyTruncated` flags a cut body. Response headers are captured as an ephemeral `headers` field, readable by rules with a JSONPath such as `$["content-type"]`. Transport failures now name their stage (DNS, connect, TLS, request or response).
- fe5dedc: Sentence-case the backend-registered display names that users see: automation trigger, action and event names ("Create incident", "System created"), health-check strategy, collector and chart metric names ("Avg response time"), access-rule descriptions, notification group titles and email action labels. The fallback label for an unannotated collector field is sentence case too. The public status page hero and status rows show the status as glyph plus word instead of a coloured stripe or tinted fill. A new unit test (`scripts/check-display-name-case.test.ts`) fails when a backend registers a Title Case display name.

  Upgrade notes (not a breaking change to any package API):

  - display text only; ids, keys and stored values are unchanged. Anything that matches on the old display text (for example automation action names such as "Create Incident", collector names or chart labels) must use the sentence-case text.

- fe5dedc: Adopts the required plugin titles, access rule labels, automation categories, collector instance nouns and required problem stories (see the BREAKING CHANGES changeset `problem-story-required-names`): every plugin declares a title, a resource label and (where it contributes problems) a story on each bad report, and health-check stories name their entries in the collector's own noun. Stream health checks link to their stream from the problem story.
- fe5dedc: A failed health-check run now explains itself.

  - Each check item has its own name. `CollectorStrategy.describeInstance` names one instance from its config and result (`GET https://api/health`, `“Player <*> joined the game” pattern`, `A example.com`, a script's first comment), implemented by every multi-instance collector. Items that would still read alike are numbered. Tabs, rule groups, the headline and the AI run tools use these names.
  - Rules are said in field labels, attributed to their item: `“Player <*> was kicked from the game” pattern: occurrences 1, expected less than 1`. New `explainRun` (healthcheck-common) builds the headline, item names and rule texts; `getRunById` and `getDetailedHistory` return it as the optional `explanation` field, and the run list rows and the rule filter use it.
  - The run detail groups rules under their check item when a check has several; a click on the item or a rule selects that item's tab. The headline wraps instead of being cut off.
  - The pattern-occurrence collector records the evidence: `pattern`, `lastMatchedLine` (credentials redacted, at most 500 characters) and `lastMatchedAt`. The pattern-metric collector records `pattern`. Older runs still parse and render.
  - Run-list rows no longer show a bare "None" for a run without an environment.
  - The result viewer's filter box appears only for a large or nested result.
  - New helpers: `ruleFailureClause` and `expectedPhrase` (common), `quoteInstanceValue`, `firstScriptLine` and `urlForInstanceName` (backend-api).

- fe5dedc: Connections that open their own TLS socket now honor Settings > Outbound network > Trusted certificates. Each of them gets a per-configuration option "Trust Checkstack's certificates" (default on, also for existing configurations through a config migration): the HTTP, PostgreSQL, MySQL, Redis and gRPC health checks, LDAP sign-in (`tlsOptions.trustCheckstackCertificates`) and the SMTP notification channel. With it on the connection trusts the system roots plus the Trusted certificates, read per connection so a change applies without a restart; a failing provider falls back to the system roots. The TLS health check is intentionally excluded.

  `@checkstack/backend-api` exports `resolveOutboundCaIf` and `withTrustCheckstackCertificates`. Config versions: HTTP 3 to 4, PostgreSQL 2 to 3, MySQL 2 to 3, Redis 2 to 3, gRPC 2 to 3, LDAP 5 to 6, SMTP 1 to 2. A new guard (`scripts/outbound-tls-trust-guard.test.ts`) fails when backend code builds TLS options without the resolver.

- fe5dedc: Every health-check strategy now extends `HealthCheckStrategyBase` and declares its transport ref with `defineTransportPlugin`; every collector lists those refs in `supportedPlugins` and types its aggregate from its declared fields. The shared transports export `sshTransportPlugin`, `rconTransportPlugin` and `containerTransportPlugin` from their `*-common` packages.

  The script strategy now validates its stored config before it runs, like every other strategy. Stored checks and their ids are unchanged.

- fe5dedc: Check types explain themselves without technical words: every setting says what it is for and shows an example, and a type is called the same in the picker, in its check items and in the docs. Each type says what a check without a check item does. "Multi-step HTTP request" is a type of its own on the first screen, and templates are listed in the group they belong to. A browser check and a multi-step request warn when their steps may take longer than the whole check.
- fe5dedc: A failed run says what failed, where and why in plain words, also when an older release stored it. A run that could not connect names the address and the cause ("Could not connect to orders-db:5432: connection refused"), and a multi-step request names the step and the field ("Check out: status code 500, expected 200") instead of `steps.check_out.statusCode`.

  New: a collector can put result fields that depend on its settings in words (`describeResult`), and a strategy can say where it connects to (`describeTarget`, answered by `HealthCheckStrategyBase` for the usual field names). `getDetailedHistory` takes `latestFailureOf`: the newest run that did not pass of each listed check, in one read.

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

- fe5dedc: A regular expression or JSONPath in a check rule, an HTTP flow step or a log stream's trace-id rule can no longer slow down the server.

  - Patterns run in a matcher whose work grows with the length of the text, so an ordinary rule such as `error.*code.*timeout` is decided at once on any response. It finds the same matches and capture groups as before, also with inline flags such as `(?i:error)`.
  - Patterns with nested repeats, such as `(a+)+`, are now accepted. Backreferences (`\1`) are still refused in new rules, and so are patterns that repeat too much, such as `(a{1000}){1000}`.
  - A pattern or JSONPath that would need too much work on a response is reported as a rule error.
  - When a log stream's trace-id pattern is too slow, the remaining lines of that flush are stored without an extracted id and the server logs a warning. Other streams are not affected.
  - For plugin authors: `compileUserPattern` and `createPatternRunner` in `@checkstack/common` run a pattern that a user typed.

- fe5dedc: Multi-step HTTP checks hide secrets in every form and still grade their rules correctly.

  - A secret is also hidden in the run where it appears URL-encoded or escaped inside JSON.
  - A rule on a hidden value is graded on the real value. Before, it was graded on the dots that replace it, so it could fail or pass by mistake.
  - Plugin authors: a collector can grade its own derived rules while it still has the real values, and report the outcomes with the optional `settledRuleStates`. `evaluateAssertionSet` takes them as `settledStates`.

- fe5dedc: HTTP checks only request web addresses.

  A URL that does not start with `http://` or `https://` after its templates are filled in fails the check with a clear message, with and without a proxy.

- fe5dedc: Migrate to the 1.0 backend-api surface: import zod from `"zod"` (with `zod` as a runtime dependency), call the `env` and `rpc` registration methods with typed objects, take privileged services from `hostServices`, and use the new resource-resolver, extension-point and pinned-artifact shapes. No behaviour change.
- fe5dedc: An HTTP check no longer fails when a server answers with a very large body: status, timing and headers are still recorded, and a multi-step check says when a body rule was checked on the start of the body only.
- fe5dedc: Dead-code cleanup with no public API change: drop package dependencies the package never imports (for example unused `zod`, `hono`, `@orpc/*`, `@checkstack/queue-api` and cross-plugin backend entries), remove internal helpers and type aliases with no caller, and wire previously duplicated literals to their named constants.
- fe5dedc: A failed run reads well everywhere.

  - The system page says why a check failed in the words of its rule ("Status code is 503, not 200") instead of "Assertion failed: statusCode equals 200". Runs from before this release read the same way.
  - Run details show readable names and values ("Kind of failure: Connection") without the stored field name, and long values wrap instead of being cut.
  - `SelectTrigger` has `wrap`: a long value is shown in full on several lines.
  - `SaveChangesButton` is the save button of an edit dialog. It is off and reads "No changes" until something changed.
  - The note in the save bar of an editor is no longer cut on a phone.

  BREAKING CHANGES:

  - The confirmation action `update` is gone. Use `saveChanges`, whose button says "Save changes".

- fe5dedc: Config forms show labelled choices for the AI model family, DNS record type, HTTP authentication and method, Redis command and the SNMP version, security level and protocols, and duration inputs for the AI spend cap window, the in-memory cache sweep and queue heartbeat intervals and the webhook timeout. Stored values are unchanged. The settings developer guide now describes the `SettingsForm` hints, deep links and guards.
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

- fe5dedc: Migrated to the unified `ConfigService` object signature, the `secret()` marker and the `{ id, label, config }` registry definition shape. Stored configs, secrets and registry ids are unchanged.
- fe5dedc: Register on the unified registry shape (`label`, `config: Versioned`, one `register` verb) and fix config schemas that the registration-time bounds audit caught (missing descriptions and bounds). Registered ids and stored configs are unchanged.
- fe5dedc: Health check field descriptions no longer repeat "Supports templating": the field already shows a Templating badge that says so.
- fe5dedc: Declare the plugin's display `title` in its plugin metadata and give every registered definition a human name, as the platform now requires. Also regenerates the docs index with the new "Display names for ids" developer guide page.
- fe5dedc: Versioned migrations are a typed chain: `migrationChain<V1>().step(...)` passes each step the previous step's output, and `Versioned`, `defineSettings`, auth strategies and aggregated results require the chain to end in the schema's input shape, so a migration producing the wrong shape no longer compiles. A chain can declare real version-1 `examples`; a repo test migrates and validates every registered definition's examples. Stored data and migration behaviour are unchanged.

  BREAKING CHANGES:

  - `migrations` on `Versioned`, `defineSettings`, `AuthStrategy` and `VersionedAggregated` takes a `MigrationChain` built with `migrationChain<V1>().step(...)` instead of an array of `Migration`s.
  - `MigrationBuilder` is removed. Use `migrationChain`.
  - `Versioned.migrations` returns the erased `MigrationStep[]`; use `migrateRecord` to run them.

- fe5dedc: The same sentence reads the same everywhere.

  - Questions: "Delete Payments?", what is lost, "This cannot be undone.", and a button that repeats the verb. Delete, Remove, Revoke and Disconnect are used for what they mean.
  - "Could not load the systems.", "Enter a name.", "Choose a system.", "Changes saved.", "Team created." and "Could not delete the team" have one form each.
  - "New" opens an editor, "Create" saves it, "Add" puts an existing thing on a list. An editor is titled with the name of the thing it edits.
  - A missing value is a dash everywhere, with "No value" for screen readers.
  - Error messages end with a full stop, and all text is American English.

- fe5dedc: Clearer texts when you set up a channel or a connection, and in alerts.

  - Setup guides name the field to fill in instead of "the field above", and start with the first step.
  - The help of a field says something its label does not. Azure AD is now called Microsoft Entra ID.
  - An escalated on-call alert keeps its title and adds "(escalated)". A satellite that returns is announced as "Satellite EU West is back online", without its region code.

- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/backend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/secrets-common@1.0.0
  - @checkstack/healthcheck-common@2.0.0
  - @checkstack/healthcheck-http-common@1.0.0
  - @checkstack/healthcheck-backend-api@1.0.0
  - @checkstack/template-engine@1.0.0

## 0.9.8

### Patch Changes

- Updated dependencies [8b8bc53]
  - @checkstack/backend-api@0.38.0
  - @checkstack/healthcheck-common@1.22.1

## 0.9.7

### Patch Changes

- Updated dependencies [4df3788]
  - @checkstack/healthcheck-common@1.22.0
  - @checkstack/backend-api@0.37.1

## 0.9.6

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

## 0.9.5

### Patch Changes

- b946952: Re-enter stored secrets when a health check's destination changes.

  Config fields that define where a probe connects or sends credentials can now carry `x-destination` metadata (`isDestinationSchema` in `@checkstack/backend-api`). The HTTP (`proxyUrl`, request collector `url`), Jenkins (`baseUrl`), MySQL, PostgreSQL, Redis, SNMP, RCON, and SSH (`host`, `port`) strategies mark theirs.

  `updateConfiguration` now rejects, with `FORBIDDEN` and a "Re-enter <secret> when changing <destination>" message, an edit that changes a destination field while keeping a stored secret (blank = keep existing, or an unchanged secret reference), unless the caller holds the global `healthcheck.healthcheck.manage` rule, holds `secrets.secret.use.manage`, or is a service. Previously a team-scoped manager could point a check at a new host and the platform would send the stored credential there. Re-entering or clearing the secret passes, and edits that change no destination are unaffected. The rule is documented on the procedure's `accessNote`.

- b946952: Harden outbound-request SSRF guards. No configuration changes are needed; legitimate targets (including internal RFC1918 hosts) keep working.

  - `backend-api`: the shared egress guard (`ipInCidr` / `findBlockingCidr`, used by `resolveAndValidateHost`, `createGuardedFetch` and notification egress) now recognizes IPv6 addresses that embed an IPv4 address (IPv4-mapped `::ffff:a9fe:a9fe`, IPv4-compatible, NAT64 `64:ff9b::/96` and `64:ff9b:1::/48`, 6to4, Teredo) and also checks the embedded IPv4 against the IPv4 deny ranges, so a blocked IPv4 target can no longer be reached through its IPv6 spelling. `createGuardedFetch` now rewrites the method on redirect exactly like native `fetch` (only POST becomes GET on 301/302; HEAD stays HEAD on 303).
  - `ai-backend`: `ai.probeUrl` now matches private ranges through the shared guard (fixing the hex-normalized `[::ffff:169.254.169.254]` bypass) and issues the request through `createGuardedFetch` (redirects still not followed).
  - `healthcheck-http-backend`: redirects are still followed (up to 20 hops), but now manually, re-validating every hop against the same egress denylist; `Authorization`/`Cookie` are dropped on a cross-origin hop. Behind a configured proxy, behavior is unchanged.
  - `satellite`: the Prometheus pull executor follows redirects through `createGuardedFetch`, re-validating every hop and dropping the bearer token on a cross-origin hop.
  - `integration-webhook-backend`: the "Send Webhook" automation action now applies the same default egress policy as the HTTP health check (cloud-metadata, link-local, IPv6 ULA blocked; RFC1918 and loopback still allowed) and re-validates every redirect hop.
  - `healthcheck-ping-backend`: a host starting with `-` is rejected (after templating) instead of being passed to `ping`, where it would be parsed as an option.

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

## 0.9.4

### Patch Changes

- Updated dependencies [34f82c1]
  - @checkstack/backend-api@0.35.4

## 0.9.3

### Patch Changes

- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
  - @checkstack/backend-api@0.35.3

## 0.9.2

### Patch Changes

- Updated dependencies [68ef4b2]
  - @checkstack/backend-api@0.35.2
  - @checkstack/healthcheck-common@1.19.3

## 0.9.1

### Patch Changes

- @checkstack/healthcheck-common@1.19.2
- @checkstack/backend-api@0.35.1

## 0.9.0

### Minor Changes

- 88f4333: Route HTTP health checks through a proxy

  HTTP checks gained optional **Proxy URL**, username and password settings, so a
  network that requires an outbound proxy (a filtering proxy, an audited egress
  gateway) can be monitored through the same path its users take. The proxy URL is
  templatable, so one check can use a different proxy per environment, and proxy
  credentials are stored as secrets.

  Two deliberate consequences, both documented in the field description:

  - **The proxy becomes the egress policy boundary for that check.** The SSRF
    denylist is applied to the PROXY host, because that is the only host Checkstack
    connects to, and the target is left for the proxy to resolve. A filtering proxy
    is frequently the only thing that CAN resolve the target (split-horizon DNS),
    so pre-resolving locally would reject valid checks while proving nothing about
    the real egress. A proxy pointed at a denied range is still refused.
  - **Connect/TLS timings are omitted for proxied checks.** The probe that measures
    them opens a raw socket to the resolved target, which is a path a proxied
    request never takes; missing data is honest, a direct-connection timing
    reported for a proxied request is not.

  A proxy that answers with an error is a COMPLETED request: 407 and 502 surface as
  an assertable `statusCode`, not as a transport failure. Only failing to reach the
  proxy at all is a transport failure.

  **Credentials.** The proxy password is a secret field - encrypted at rest,
  redacted in the UI, resolvable as `${{ secrets.NAME }}`, and delivered to a
  satellite just in time per run. It is deliberately NOT `{{ }}`-templatable:
  secret and template fields are resolved in separate ordered passes and marking a
  field both is rejected at plugin load. So the proxy URL can vary per environment
  while the credential cannot - documented, and pinned by tests so the
  boot-breaking combination cannot be introduced.

  **An empty rendered proxy URL means no proxy**, and the target is guarded as
  usual. Worth knowing when templating a mandatory proxy: an environment missing
  the field degrades to a direct connection rather than to an error.

### Patch Changes

- 88f4333: Cover the features that shipped on logic-only tests

  Inline mentions shipped completely inert while ~90 unit tests passed, because
  those tests proved the pure functions and nothing proved the render path. Four
  features carried exactly the same shape of coverage. Each now has a guard that
  was VERIFIED to fail when the thing it guards is broken.

  - **HTTP proxy.** `fetch({ proxy })` had never run: every test covered the URL
    we build, the SSRF host we guard and the field contracts, but no test routed a
    request through an actual proxy. A real proxy server now proves the request
    arrives there, that credentials are sent, that a 407 is a COMPLETED request
    (not a transport failure), that an unreachable proxy IS a transport failure,
    and that an empty templated proxy falls back to a direct connection.
  - **Status-coloured timeline dots.** The feature was `StatusUpdateTimeline`
    forwarding a caller's `renderDot`; the colour helpers were tested but the
    one-line forward was not. Now pinned, including per-item independence and the
    newest-first ordering a dot renderer must not assume away.
  - **System custom-field preview.** `SystemPreviewPicker` had no render coverage
    at all. Now covers the empty case, that the SELECTION is displayed, and that
    "No system" reports `null` rather than leaking the internal sentinel.
  - **Per-satellite offline threshold.** `computeStatus` is called from five
    places and a site that forgets the per-satellite value silently falls back to
    the global default, so the admin list, the entity read and the monitor
    disagree about the same satellite. A behavioural drift guard now drives the
    real reads with a heartbeat stale by the global default but fresh by the
    satellite's own threshold - and the shorter-threshold direction too.

  Tests only; no runtime behaviour changes.

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0
  - @checkstack/healthcheck-common@1.19.1
  - @checkstack/backend-api@0.35.0

## 0.8.1

### Patch Changes

- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
  - @checkstack/healthcheck-common@1.19.0
  - @checkstack/backend-api@0.34.1

## 0.8.0

### Minor Changes

- 6c8b36b: The HTTP request collector emits a W3C `traceparent` header on every probe,
  DEFAULT-ON with a per-collector opt-out (`emitTraceparent: false`). Ids are
  freshly generated per run (CSPRNG); a user-configured traceparent header
  (any casing) wins and is passed through verbatim. The sent trace id is
  persisted on the collector result as a text-annotated, non-anomaly
  `traceId` field, powering the run detail panel's "View trace" jump when the
  probed application exports spans to a trace stream.

  BEHAVIOR CHANGE for existing checks: stored configs have no
  `emitTraceparent` field, so they parse as `true` and every pre-existing HTTP
  check starts sending the header (with the `01` sampled flag) on deploy. A
  probed backend whose sampling is traceparent-driven will start sampling
  probe requests, and a strict header-allowlisting gateway may reject them -
  set `emitTraceparent: false` on affected checks to opt out.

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

## 0.7.7

### Patch Changes

- Updated dependencies [a74fa01]
- Updated dependencies [4568dcc]
- Updated dependencies [d00e099]
  - @checkstack/healthcheck-common@1.17.0
  - @checkstack/backend-api@0.33.0
  - @checkstack/common@0.22.0

## 0.7.6

### Patch Changes

- @checkstack/healthcheck-common@1.16.2
- @checkstack/backend-api@0.32.1

## 0.7.5

### Patch Changes

- Updated dependencies [bd41130]
  - @checkstack/backend-api@0.32.0
  - @checkstack/healthcheck-common@1.16.1

## 0.7.4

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

## 0.7.3

### Patch Changes

- d0eddc9: Cut health-check connection churn and de-cluster the scheduling "thundering
  herd" so per-run durations stop varying wildly for the same check against the
  same target. Grounded in live OpenTelemetry phase histograms: per-run wall time
  was dominated by TCP/TLS connection setup under a self-inflicted burst, not by
  slow targets, CPU, or the database.

  - **In-memory queue now honors `startDelay` in `scheduleRecurring`.** It was
    silently dropped, so every recurring job (health checks included) fired
    immediately on boot and then on a boot-anchored interval grid - keeping all
    equal-interval checks phase-aligned forever. `scheduleRecurring` now defers the
    first execution by `startDelay` and anchors the recurrence to that first fire,
    matching the queue contract and the BullMQ backend's intent. Jobs scheduled
    without `startDelay` are unchanged (first run is immediate).
  - **The BullMQ queue now honors `startDelay` in `scheduleRecurring` too.** It also
    dropped `startDelay`, and its `every` scheduler captures the grid phase from
    whenever `upsertJobScheduler` first runs - so a bootstrap loop scheduling many
    equal-interval jobs at ~the same instant handed them all the same phase.
    `scheduleRecurring` now pins the first fire to `now + startDelay` via the
    scheduler's `startDate`, which shifts the whole recurrence, so the same jittered
    `startDelay` de-clusters checks on the Redis backend identically to the
    in-memory one. Cron schedules (absolute times) are unaffected.
  - **The health-check scheduler jitters each check's first fire** by a small,
    deterministic fraction of its interval (stable across restarts, keyed on the
    check). A synchronized set of checks now spreads across the interval instead of
    hammering their targets at the same instant. Because the queue anchors the
    recurrence to the first fire, this offset persists for every subsequent run.
  - **The HTTP collector refreshes its TCP/TLS connect-timing probe in the
    background, per origin, and never awaits it.** Bun's `fetch` already pools and
    reuses connections across runs (verified: warm reuse survives 20s+ idle gaps),
    but the timing probe opened a fresh handshake on EVERY run - mis-reporting the
    reused request's real latency and doubling the connection count under a burst.
    The probe now refreshes a per-origin sample at most once per TTL (60s) and runs
    fully in the background: it is NEVER on a request's critical path. Pinned to one
    resolved IP, the probe can be far slower than the reused fetch (e.g. an
    intermittent IPv6 SYN retry the real request never pays), and per the collector
    contract best-effort timing must never delay the check - the previous code
    `await`ed it, so a slow probe's refresh run showed up as a latency outlier. The
    `connect`/`tls` phases are now explicitly a cached, per-host estimate.
  - **The run detail UI now labels the estimate.** The timing-breakdown caption
    clarifies that DNS, wait, and transfer are measured on the request, while
    connection and TLS setup are an estimate sampled from a periodic per-host probe
    and cached briefly (about a minute), so an operator does not read the cached
    connect/TLS value as a per-run measurement.

  Behaviour is otherwise unchanged: health status and assertions are the same;
  there are simply far fewer connections, the herd is spread out, and the timing
  breakdown can no longer be inflated by a slow best-effort probe. No configuration
  or API changes.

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

## 0.7.2

### Patch Changes

- Updated dependencies [390d9cf]
- Updated dependencies [fc64fad]
- Updated dependencies [9d30324]
  - @checkstack/backend-api@0.30.0
  - @checkstack/healthcheck-common@1.14.0

## 0.7.1

### Patch Changes

- c55d7c6: Unify the healthcheck chart system on the `@checkstack/ui` SVG kit and
  redesign the HealthCheck drawer.

  - `@checkstack/ui` gains six chart primitives (each with a Storybook story):
    `StackedTimeline` (stacked status counts per bucket on the colorblind-safe
    status triad), `ChartTooltip` + `useBandHover` (the one shared chart
    tooltip and its cursor hit-testing), `ChartCard` / `chartCardChromeClass`
    (the premium gradient card chrome, flat on low-power devices), `StatTile`
    (number-led metric tile with delta chip, sparkline/ribbon footer, and
    click-to-expand disclosure), `DistributionBar` (stacked horizontal
    distribution + legend, replaces pies), and `CategoryRibbon` (categorical
    history ribbon). `TimeSeriesChart` gains a hover tooltip with a crosshair
    marker.
  - `@checkstack/common` adds four optional chart metadata keys to
    `BaseHealthResultMeta`: `x-chart-priority` (tile sort weight, lower first,
    default 100), `x-chart-good-direction` (`"up" | "down"`, which direction
    of change is an improvement; consumers fall back to
    `x-anomaly-direction`), and `x-chart-true-label` / `x-chart-false-label`
    (prose for a boolean field's values wherever they surface in text, e.g. a
    dominance chip reading "Usually successful (98%)" instead of "Usually
    true"). Built-in collector backends annotate their headline metrics and
    boolean fields accordingly (purely additive metadata).
  - `@checkstack/healthcheck-frontend` rebuilds the drawer: a hero status
    banner (status pill, healthy %, avg latency, interval, last run with the
    exact datetime on hover, full-width status ribbon) replaces the metric
    tiles; the status timeline and latency heroes share the `ChartCard`
    chrome; the auto-generated charts become a prioritized, click-to-expand
    2-up tile grid (collector ids demoted to hover titles); the anomaly
    Expected/Trend derivation is consolidated into one tested module shared by
    the latency hero and the tiles.

  BREAKING CHANGES: `recharts` is removed from `@checkstack/healthcheck-frontend`
  (and the unused dependency from `@checkstack/ui`); the
  `HealthCheckStatusTimeline` and `SparklineTooltip` components are deleted.
  Extensions rendering into `HealthCheckDiagramSlot` should build on the
  `@checkstack/ui` chart primitives instead.

- Updated dependencies [c55d7c6]
- Updated dependencies [c55d7c6]
  - @checkstack/healthcheck-common@1.13.0
  - @checkstack/common@0.21.0
  - @checkstack/backend-api@0.29.1

## 0.7.0

### Minor Changes

- faf98f5: Security: config secrets (health-check strategy/collector credentials such as
  SSH passwords, DB credentials, HTTP auth, and integration connection
  credentials) ride ONE shared, domain-agnostic extraction channel instead of
  being stored as plaintext or re-implemented per plugin.

  New primitive and shared service:

  - `configSecret({ id })` (in `@checkstack/backend-api`) declares an
    extraction-channel secret keyed by a STABLE `id`, independent of field name or
    position, so renaming or reordering a field never orphans its value. Use it
    (not `configString({ "x-secret": true })`) for any credential whose config is
    relayed to a satellite, projected to AI, or diffed by GitOps. `validateSecretIds`
    rejects, at plugin registration, an `x-secret` field with no `id`, a duplicate
    `id`, or a secret nested in an un-keyable container (array / record / tuple /
    map) - so a mis-keyable schema fails boot rather than at run time.
  - `ConfigSecretChannel` (in `@checkstack/secrets-backend`) is the single
    extract / inflate / collect / redact / merge / delete / prune implementation.
    Health-checks and integration connections both BIND it to their own scope
    (marker prefix + internal-secret key layout); neither re-implements the walk.

  Lifecycle (both bindings):

  - **Write**: an inline value is extracted into the encrypted internal secret
    store; the stored config keeps only an opaque marker. `${{ secrets.NAME }}`
    references are stored verbatim and resolve through the active backend (local
    or Vault) at run time.
  - **Read**: configuration and connection reads strip `x-secret` values and
    internal markers while keeping `${{ secrets.NAME }}` references visible; the
    AI `getConfigurations` tool and create/update responses are redacted too. A
    value never reaches a browser or an AI model context.
  - **Run**: the core executor inflates markers/references in memory just before
    the client is built. Satellites receive markers only and fetch values
    just-in-time over the authenticated WS channel, per run, never persisted, then
    fail CLOSED if any marker/reference survives resolution.
  - **No orphan**: clearing a secret, removing a field/collector, swapping an
    inline value for a reference, updating a connection, or deleting a
    configuration/connection deletes the now-unreferenced internal secret. Cleanup
    is schema-free (scans markers by prefix) and best-effort on delete, so it works
    even when the owning plugin is uninstalled and never blocks a delete.
  - **Forged-marker safe**: extract/inflate key each internal secret by the
    SCHEMA leaf's stable `id`, never by an id parsed out of a stored marker string,
    so a crafted marker can never resolve or delete another scope's secret.

  Health-checks additionally get an idempotent, advisory-locked backfill that
  moves pre-existing plaintext values into the internal store, and per-config-id
  locking so concurrent writers across pods can never leave a dangling marker.
  Integration connection credentials keep their released `__connref__:` marker
  prefix and key layout (id equals the flat field name), so existing stored
  connections are byte-compatible.

  BREAKING CHANGES:

  - Configuration and connection reads no longer include `x-secret` field values
    (clients must treat blank-on-save as keep-existing; the bundled editors
    already do).
  - Satellites must be upgraded together with the core: an old satellite cannot
    resolve the markers a new core stores, so its credentialed checks fail until
    upgraded.

### Patch Changes

- Updated dependencies [faf98f5]
  - @checkstack/backend-api@0.29.0
  - @checkstack/common@0.20.0
  - @checkstack/healthcheck-common@1.12.0

## 0.6.1

### Patch Changes

- Updated dependencies [e819276]
  - @checkstack/backend-api@0.28.0

## 0.6.0

### Minor Changes

- b4e0832: Add optional authentication to the HTTP health check strategy. A new
  **Authentication** picker (`none` / `basic` / `token`) on the strategy config
  sets the outbound `Authorization` header: `basic` sends
  `Basic <base64(username:password)>`, `token` sends `Bearer <token>`. Passwords
  and tokens are secret fields (encrypted at rest, redacted in the UI). A
  collector that sets its own `Authorization` header still takes precedence.
  Existing configs are unaffected (`authType` defaults to `none`; no
  schema-version bump required).

## 0.5.4

### Patch Changes

- Updated dependencies [0cac684]
  - @checkstack/healthcheck-common@1.11.0
  - @checkstack/backend-api@0.27.1

## 0.5.3

### Patch Changes

- Updated dependencies [52c55bf]
- Updated dependencies [d9f4654]
- Updated dependencies [21e0d88]
- Updated dependencies [52c55bf]
- Updated dependencies [e430fbe]
- Updated dependencies [eab80e3]
- Updated dependencies [d2d49cf]
- Updated dependencies [0d912a3]
  - @checkstack/healthcheck-common@1.10.0
  - @checkstack/common@0.19.0
  - @checkstack/backend-api@0.27.0

## 0.5.2

### Patch Changes

- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
  - @checkstack/common@0.18.0
  - @checkstack/healthcheck-common@1.9.0
  - @checkstack/backend-api@0.26.1

## 0.5.1

### Patch Changes

- Updated dependencies [2e20792]
- Updated dependencies [2e20792]
  - @checkstack/backend-api@0.26.0
  - @checkstack/healthcheck-common@1.8.1
  - @checkstack/common@0.17.0

## 0.5.0

### Minor Changes

- 8cad340: Fix collectors hard-failing on successful-but-non-OK application results.

  A health-check collector must fail only when the TRANSPORT fails (the probe
  could not complete: DNS/connect/TLS failure, timeout, aborted, unspawnable
  process). A successfully-received result that is simply "not what you hoped" is
  an assertable metric, not a collector failure - the user's assertions (or the
  no-assertion default) decide health.

  BREAKING CHANGE: checks that previously relied on a collector auto-failing on a
  non-OK result will now report healthy unless an explicit assertion is added.
  Affected collectors:

  - HTTP request collector: a received response (including 4xx/5xx) is now a
    successful collection. `statusCode` / `statusText` / `success` are exposed as
    metrics; the collector no longer sets `error` on a non-2xx. Add a
    `statusCode equals 200` assertion to fail on non-200 (or `statusCode equals
404` for a check that wants a 404). Only a real transport failure fails the
    collector.
  - gRPC health collector: a completed health RPC returning `NOT_SERVING` /
    `SERVICE_UNKNOWN` / `UNKNOWN` is now a successful collection. `serving` /
    `status` are assertable metrics; only a real RPC transport error fails the
    collector.
  - Jenkins node-health collector: offline nodes are now an assertable metric
    (`offlineNodes`); a successful all-nodes API call no longer fails the
    collector when some nodes are offline.
  - Script (shell) execute collector: a non-zero exit code is now an assertable
    metric (`exitCode` / `success`); the collector no longer hard-fails on a
    non-zero exit. A timeout or a script that could not be spawned still fails the
    collector (those are transport failures). Add a `success is true` (or
    `exitCode equals 0`) assertion to fail on a non-zero exit.

  Other strategies (DNS, TCP, TLS, ping, ssh, mysql, postgres, redis, rcon,
  hardware, and the inline-script collector) were audited and already failed only
  on genuine transport failures.

- 8cad340: feat(healthcheck-http): SSRF egress guard for the in-process HTTP collector

  The HTTP healthcheck strategy runs in-process on the trusted core (whenever a
  check is local or not satellite-only), so it now applies a secure-by-default
  egress guard before connecting:

  - Denies the cloud-metadata + link-local ranges by default (the same
    `ALWAYS_BLOCKED_CIDRS` the script sandbox enforces), so a check can no longer
    be pointed at `http://169.254.169.254/...` to read instance credentials.
  - Keeps RFC1918 / internal probing ALLOWED by default (a monitoring tool's job).
  - Resolves the target host to IP(s) and checks the CONNECTED IP, pinning the
    request to the validated IP to resist DNS-rebind.
  - Operator-extensible: the new optional `egressDenyCidrs` field on the HTTP
    strategy config adds further CIDRs on top of the always-on block.

  `@checkstack/backend-api` exports a reusable `resolveAndValidateHost` /
  `pinUrlToIp` SSRF guard plus `DEFAULT_EGRESS_DENY_CIDRS`.

- 8cad340: Add a finer per-run transport timing breakdown to health checks.

  Each run now records an optional structured `metadata.timings` (DNS, connect,
  TLS, wait/time-to-first-byte, transfer, and a `processing` catch-all for
  non-HTTP operation time). The run-detail view renders the phases it has, in
  transport order, and falls back to the previous Connection + Processing split
  for older runs that lack the finer data.

  For HTTP the request is issued verbatim through `fetch` (original URL, headers,
  and body), so request behavior is identical to a plain `fetch`. The timing is
  measured around it: `fetch` resolves at the response headers, so wait
  (time-to-first-byte) and transfer (body) are measured exactly on the request,
  DNS is timed at the resolve step, and connect/TLS come from a short-lived,
  best-effort raw `net`/`tls` probe to the same already-validated IP (the request
  socket exposes no connect/handshake events on the Bun runtime). The probe is
  timing-only and never fails the check. The probe validates the TLS certificate
  (against the original hostname via SNI) like the real request does - it does not
  disable certificate validation; an unverifiable cert simply yields no TLS-phase
  timing rather than aborting. Other transports surface the connect and operation
  times they already measure.

  The SSRF guard now validates the resolved host (rejecting cloud-metadata /
  link-local and operator-denied ranges) as a pre-flight check and no longer pins
  the request to the resolved IP. Pinning rewrote the URL to the IP literal and
  moved the host to the `Host` header, which breaks HTTP/2 origins (their
  authority comes from the URL's `:authority`, not `Host`) - that is why real
  hosts such as `google.com` started answering 404/429 instead of 200. The
  pre-flight validation keeps blocking static metadata/link-local targets and
  direct denied IP literals; the only thing dropped is DNS-rebind TOCTOU
  protection (a narrow window that pinning closed at the cost of breaking
  legitimate HTTP/2 requests).

  The run-detail "slowest" badge no longer collides with the timing bar, and a
  genuinely sub-millisecond phase reads as "<1 ms" instead of a bare "0 ms".

### Patch Changes

- 8cad340: Retune anomaly-detection defaults across every health-check strategy and the
  hardware collector for a low-noise, problem-focused out-of-the-box experience.

  The detection engine already learns a per-metric baseline, debounces with a
  confirmation window, and applies practical-significance floors. This pass tunes
  the per-metric **defaults** so a fresh install alerts only on genuine,
  statistically-significant, problem-mapping deviations instead of flooding on
  every metric that wiggles. 264 metrics were reviewed:

  - **Default-disabled** the high-noise and un-baselineable classes that were
    alerting for no good reason: raw identifiers and counts (status codes, error
    and row counts, build counts, player and executor counts), config echoes and
    near-constants (probe packet counts, CPU core count, total/swap memory),
    payload-size and other run-to-run-volatile values, and deterministic values
    like certificate days-remaining (governed by the check's own static-threshold
    health logic, not statistics). These stay chartable and can be re-enabled per
    field.
  - **Hardened** the signals that should alert - latency/response/execution time
    and availability/success/saturation percentages - with confirmation windows
    and absolute + relative floors so brief spikes and sub-threshold jitter no
    longer flap, and prefer percentage metrics over their absolute twins.

  No detection-engine or schema changes; only per-metric `x-anomaly-*` defaults.
  Users who had opted into any now-disabled metric keep their explicit override.

- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
  - @checkstack/backend-api@0.25.0
  - @checkstack/healthcheck-common@1.8.0
  - @checkstack/common@0.17.0

## 0.4.11

### Patch Changes

- Updated dependencies [2ec8f64]
  - @checkstack/backend-api@0.24.1

## 0.4.10

### Patch Changes

- Updated dependencies [b1a5f3c]
  - @checkstack/backend-api@0.24.0
  - @checkstack/healthcheck-common@1.7.1

## 0.4.9

### Patch Changes

- Updated dependencies [551eaa9]
- Updated dependencies [d2077bd]
  - @checkstack/healthcheck-common@1.7.0
  - @checkstack/backend-api@0.23.0
  - @checkstack/common@0.16.0

## 0.4.8

### Patch Changes

- Updated dependencies [6005271]
  - @checkstack/backend-api@0.22.0
  - @checkstack/healthcheck-common@1.6.2

## 0.4.7

### Patch Changes

- @checkstack/healthcheck-common@1.6.1
- @checkstack/backend-api@0.21.7

## 0.4.6

### Patch Changes

- Updated dependencies [0b6f01b]
  - @checkstack/healthcheck-common@1.6.0
  - @checkstack/backend-api@0.21.6

## 0.4.5

### Patch Changes

- Updated dependencies [0626782]
- Updated dependencies [56e7c75]
  - @checkstack/backend-api@0.21.5
  - @checkstack/common@0.15.0
  - @checkstack/healthcheck-common@1.5.4

## 0.4.4

### Patch Changes

- Updated dependencies [b50916d]
  - @checkstack/backend-api@0.21.4

## 0.4.3

### Patch Changes

- @checkstack/backend-api@0.21.3
- @checkstack/common@0.14.1
- @checkstack/healthcheck-common@1.5.3

## 0.4.2

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1
  - @checkstack/backend-api@0.21.2
  - @checkstack/healthcheck-common@1.5.2

## 0.4.1

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0
  - @checkstack/backend-api@0.21.1
  - @checkstack/healthcheck-common@1.5.1

## 0.4.0

### Minor Changes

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

- 9dcc848: Add environments as a first-class catalog primitive, with per-environment health-check fan-out, config templating, per-environment reactive health, and script run-context exposure.

  - Catalog primitive: an environment is a sibling of groups - a named, instance-global record carrying free-form custom fields (baseUrl, region, tier, ...) that any system can belong to many-to-many. New `environments` + `systems_environments` tables, `EnvironmentSchema` + create/update schemas, `EntityService` environment CRUD and membership joins, RPC endpoints gated by a new `catalogAccess.environment` access rule, a GitOps `Environment` kind + `System.environments` extension, and frontend management (an `EnvironmentEditor`, an Environments management panel, and a per-system environment picker). The Environments card's Add/Edit/Delete affordances are gated on `catalogAccess.environment.manage`.
  - Per-environment fan-out: run identity becomes `(systemId, configurationId, environmentId)`. Runs, aggregates, and state transitions gain a nullable `environmentId`. The health-check assignment gains an `environmentIds` selector with three modes (All / Specific / None; `null` and `[]` are distinct). The queue executor resolves the effective environment set via the catalog `resolveSystemEnvironments` read and executes one isolated run per environment.
  - Config templating: a new `x-templatable` config-field marker renders a string field through the template engine at execute time, against `{ environment, check, system }`. A shared `renderTemplatableConfig` and a `renderTemplatePreview` helper (re-exported from `@checkstack/template-engine`) keep editor previews identical to the run-time render. The HTTP collector's `url`, `headers[].value`, and `body` are templatable, rendered per environment (the strategy client build moves inside the per-env loop); the `url`'s `.url()` validation moves post-render. Secrets resolve before templating; a field marked both secret and `x-templatable` is rejected at plugin load. `DynamicForm` shows a live "Preview" line, and the catalog `EnvironmentPreviewPicker` ("Preview as: <environment>") drives it in the collector editor (only when the schema has a templatable field).
  - Script run-context: `CollectorRunContext` gains an optional `environment` field (`{ id, name, fields }`, metadata only). Shell collectors receive `CHECKSTACK_ENV_ID` / `_NAME` / `CHECKSTACK_ENV_<FIELD>` vars; inline TS collectors read `globalThis.context.environment`; the editor test panel mirrors both. The env-less path is unchanged.
  - Per-environment reactive health (see BREAKING below), env-keyed read/write paths, env-qualified serialization locks, an optional `trigger.payload.environmentId`, per-environment isolation, and an `ENVIRONMENT_RESOLUTION_FAILED` signal when catalog resolution degrades to a single env-less run.

  BREAKING CHANGES: the reactive `health` entity's id-shape and cardinality change. It now encodes two views: per-environment (id `"<systemId>::<environmentId>"`) and a system rollup (id `"<systemId>"`, the worst status across environments + env-less runs). The rollup PRESERVES the pre-existing system-level contract - dashboards, status badges, and automations referencing health by `systemId` keep working without re-authoring - but the entity's contract surface changed (new id-shape, higher cardinality, new payload field), so it is flagged breaking. `getBulkHealthState` parses env-qualified ids and keys results by the original id.

  State and scale: membership and custom fields live only in catalog Postgres and are re-read every tick via the cross-plugin RPC; env-keyed health reads from shared `health_check_runs` / aggregates / transitions (compute-on-read). Every pod resolves the same effective set and the same per-environment health. No pod-local environment state.

  Also: `unwrapSchema` in `zod-config.ts` loops instead of single-pass-stripping so multi-layer wrappers (`.optional().default()`) still resolve `x-templatable` meta. The env-less `{{ environment.* }}` run notice logs at `debug` (a legitimate recurring configuration), while the post-render HTTP `.url()` check still fails a genuinely-broken empty render with a clear "Rendered URL is invalid" error.

  This is a beta minor.

- 9dcc848: Health-check strategy and collector configs now migrate-then-validate when loaded, instead of being cast/rendered raw.

  These configs declared `version: 2`/`3` migrations but the load path never ran them: stored values are persisted UNVERSIONED, and the executor cast them straight to the strategy/collector type. Both the execution path (`queue-executor`) and the read API (`mapConfig`, feeding router / frontend / gitops `getConfiguration`) now use assume-v1-on-read (`Versioned.parseAssumingV1`): wrap as version 1, run the declared chain, then validate. Order is preserved: migrate -> secret resolve -> template render -> execute. An unregistered strategy/collector or a failed migrate falls back to the raw stored blob rather than dropping the configuration. Every reshaper migration is now IDEMPOTENT, guarding on its legacy discriminator so already-current data passes through untouched.

  BREAKING CHANGE: for any config GENUINELY at version 1 in the database (e.g. an HTTP strategy still carrying `url`/`method`, or an execute collector still carrying `command`/`args`), the declared migrations now actually RUN on load, so the loaded/returned shape changes for such rows. This is the intended fix - those fields were already supposed to have been migrated away. Configs already at the current shape are unaffected. No data backfill is performed; migration is applied on every read.

  This is a beta minor.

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
  - @checkstack/backend-api@0.21.0
  - @checkstack/healthcheck-common@1.5.0
  - @checkstack/common@0.13.0

## 0.3.23

### Patch Changes

- Updated dependencies [a57f7db]
  - @checkstack/backend-api@0.20.0

## 0.3.22

### Patch Changes

- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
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
  - @checkstack/backend-api@0.19.0
  - @checkstack/healthcheck-common@1.4.0

## 0.3.21

### Patch Changes

- Updated dependencies [6d52276]
- Updated dependencies [35bc682]
  - @checkstack/common@0.12.0
  - @checkstack/backend-api@0.18.0
  - @checkstack/healthcheck-common@1.3.0

## 0.3.20

### Patch Changes

- Updated dependencies [ba07ae2]
  - @checkstack/healthcheck-common@1.2.0
  - @checkstack/backend-api@0.17.1

## 0.3.19

### Patch Changes

- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
  - @checkstack/common@0.11.0
  - @checkstack/backend-api@0.17.0
  - @checkstack/healthcheck-common@1.1.2

## 0.3.18

### Patch Changes

- Updated dependencies [a06b899]
- Updated dependencies [a06b899]
  - @checkstack/backend-api@0.16.0
  - @checkstack/healthcheck-common@1.1.1

## 0.3.17

### Patch Changes

- Updated dependencies [1909a61]
- Updated dependencies [b33fb4d]
  - @checkstack/backend-api@0.15.3

## 0.3.16

### Patch Changes

- Updated dependencies [9016526]
  - @checkstack/common@0.10.0
  - @checkstack/healthcheck-common@1.1.0
  - @checkstack/backend-api@0.15.2

## 0.3.15

### Patch Changes

- 42abfff: Add practical-significance floors to anomaly detection.

  Two new schema annotations — `x-anomaly-min-absolute-delta` and `x-anomaly-min-relative-delta` — let plugin authors and operators suppress alerts whose statistical deviation is large but practical impact is negligible. Both floors must clear in addition to the existing μ ± Nσ trigger; defaults are 0 (disabled) so existing behaviour is unchanged.

  This is the fix for cases like a 6 ms latency baseline whose σ ≈ 1 ms causes routine 20 ms blips to fire as anomalies despite Δ=14 ms being operationally irrelevant. With `min-absolute-delta: 50` and `min-relative-delta: 0.5`, those blips stay silent while a 6 ms → 200 ms spike still fires.

  Built-in plugins ship with sensible defaults applied to every per-run field: 50 ms + 50 % for ms-unit fields, 5 percentage points for `%`-unit fields, 1 + 25 % for counter fields, 1 GB + 5 % for disk fields, 50 MB + 10 % for memory fields, 1 day for TLS expiry, 0.5 + 25 % for load average, 1 + 5 % for Minecraft TPS. Operators can override per-system or per-field via the assignment UI.

- Updated dependencies [42abfff]
  - @checkstack/common@0.9.0
  - @checkstack/backend-api@0.15.1
  - @checkstack/healthcheck-common@1.0.2

## 0.3.14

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
  - @checkstack/common@0.8.0
  - @checkstack/healthcheck-common@1.0.1

## 0.3.13

### Patch Changes

- Updated dependencies [302cd3f]
  - @checkstack/backend-api@0.14.1
  - @checkstack/common@0.7.0
  - @checkstack/healthcheck-common@1.0.0

## 0.3.12

### Patch Changes

- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
  - @checkstack/healthcheck-common@1.0.0
  - @checkstack/backend-api@0.14.0

## 0.3.11

### Patch Changes

- Updated dependencies [208ad71]
  - @checkstack/healthcheck-common@0.13.0
  - @checkstack/backend-api@0.13.1

## 0.3.10

### Patch Changes

- 8d1ef12: ## Downstream consumer bumps for the anomaly detection + cache system rollout

  Packages on this branch were updated as part of the anomaly detection feature (schema annotations on result fields, plugin metadata for the modular cache system) but were not listed in the upstream changesets.

  - **`@checkstack/healthcheck-common`** (minor) — new RPC contract additions and schema changes supporting per-field anomaly metadata.
  - **`@checkstack/cache-memory-common`** (minor) — new package providing access rules + plugin metadata for the in-memory cache backend.
  - **healthcheck plugins** (patch) — adopt the new `x-anomaly-*` schema annotations on their result fields so anomaly detection works automatically against their checks. No public API changes.
  - **integration / notification / auth / queue / collector plugins** (patch) — minor internal updates as consumers of upstream API changes (cache plugin registry, schema additions). No public API changes.

- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
  - @checkstack/healthcheck-common@0.12.0
  - @checkstack/common@0.7.0
  - @checkstack/backend-api@0.13.0

## 0.3.9

### Patch Changes

- Updated dependencies [26d8bae]
- Updated dependencies [26d8bae]
  - @checkstack/healthcheck-common@0.11.0
  - @checkstack/backend-api@0.12.0

## 0.3.8

### Patch Changes

- Updated dependencies [d1a2796]
- Updated dependencies [3c34b07]
  - @checkstack/common@0.6.5
  - @checkstack/backend-api@0.11.1
  - @checkstack/healthcheck-common@0.10.1

## 0.3.7

### Patch Changes

- 54a5f80: ### Health Check Editor Redesign — IDE-Style Experience

  Replaces the modal-based health check editor with a full-page, IDE-style experience:

  - **Strategy Picker Page**: New `/config/create` page with categorized strategy discovery, search filtering, and grouped card grid layout
  - **IDE Editor Page**: New `/config/:configId/edit` page with a split-view layout — explorer tree on the left, editor panel on the right
  - **Strategy Categories**: Introduces `StrategyCategory` enum with 16 categories (Networking, Database, Infrastructure, etc.) — all 13 strategy plugins now declare their category
  - **New RPC Endpoint**: Added `getConfiguration` (singular by ID) for efficient single-resource fetching on the edit page
  - **Explorer Tree**: Left-hand navigation with General, Check Items (collectors), and Access Control sections, with real-time validation indicators
  - **Validation Status Bar**: Bottom bar showing aggregated validation issues with clickable navigation
  - **Unsaved Changes Guard**: Browser `beforeunload` protection when the form is dirty
  - **Responsive Design**: Split-view on desktop, stacked layout on mobile
  - **Deleted**: Legacy `HealthCheckEditor.tsx` modal component

- Updated dependencies [54a5f80]
  - @checkstack/healthcheck-common@0.10.0
  - @checkstack/backend-api@0.11.0

## 0.3.6

### Patch Changes

- Updated dependencies [1f191cf]
  - @checkstack/healthcheck-common@0.9.0
  - @checkstack/backend-api@0.10.1

## 0.3.5

### Patch Changes

- Updated dependencies [23c80bc]
  - @checkstack/backend-api@0.10.0

## 0.3.4

### Patch Changes

- Updated dependencies [c0c0ed2]
  - @checkstack/backend-api@0.9.0

## 0.3.3

### Patch Changes

- 67158e2: Standardize package metadata, unify AJV versions to 8.18.0, and enforce monorepo architecture rules via updated ESLint configuration. This ensures consistent package discovery and runtime dependency safety across the platform.
- b839ccb: Security: Hardened production Docker image by upgrading Alpine system libraries, migrating to Drizzle beta (v1.0.0-beta.21), and implementing aggressive binary pruning to eliminate vulnerable build-time tools (esbuild/drizzle-kit).
- Updated dependencies [67158e2]
  - @checkstack/backend-api@0.8.2
  - @checkstack/common@0.6.4
  - @checkstack/healthcheck-common@0.8.4

## 0.3.2

### Patch Changes

- Updated dependencies [0ebbe56]
  - @checkstack/backend-api@0.8.1
  - @checkstack/common@0.6.3
  - @checkstack/healthcheck-common@0.8.3

## 0.3.1

### Patch Changes

- 869b4ab: ## Health Check Execution Improvements

  ### Breaking Changes (backend-api)

  - `HealthCheckStrategy.createClient()` now accepts `unknown` instead of `TConfig` due to TypeScript contravariance constraints. Implementations should use `this.config.validate(config)` to narrow the type.

  ### Features

  - **Platform-level hard timeout**: The executor now wraps the entire health check execution (connection + all collectors) in a single timeout, ensuring checks never hang indefinitely.
  - **Parallel collector execution**: Collectors now run in parallel using `Promise.allSettled()`, improving performance while ensuring all collectors complete regardless of individual failures.
  - **Base strategy config schema**: All strategy configs now extend `baseStrategyConfigSchema` which provides a standardized `timeout` field with sensible defaults (30s, min 100ms).

  ### Fixes

  - Fixed HTTP and Jenkins strategies clearing timeouts before reading the full response body.
  - Simplified registry type signatures by using default type parameters.

- Updated dependencies [869b4ab]
  - @checkstack/backend-api@0.8.0

## 0.3.0

### Minor Changes

- 3dd1914: Migrate health check strategies to VersionedAggregated with \_type discriminator

  All 13 health check strategies now use `VersionedAggregated` for their `aggregatedResult` property, enabling automatic bucket merging with 100% mathematical fidelity.

  **Key changes:**

  - **`_type` discriminator**: All aggregated state objects now include a required `_type` field (`"average"`, `"rate"`, `"counter"`, `"minmax"`) for reliable type detection
  - The `HealthCheckStrategy` interface now requires `aggregatedResult` to be a `VersionedAggregated<AggregatedResultShape>`
  - Strategy/collector `mergeResult` methods return state objects with `_type` (e.g., `{ _type: "average", _sum, _count, avg }`)
  - `mergeAggregatedBucketResults`, `combineBuckets`, and `reaggregateBuckets` now require `registry` and `strategyId` parameters
  - `HealthCheckService` constructor now requires both `registry` and `collectorRegistry` parameters
  - Frontend `extractComputedValue` now uses `_type` discriminator for robust type detection

  **Breaking Change**: State objects now require `_type`. Merge functions automatically add `_type` to output. The bucket merging functions and `HealthCheckService` now require additional required parameters.

### Patch Changes

- Updated dependencies [3dd1914]
  - @checkstack/backend-api@0.7.0

## 0.2.5

### Patch Changes

- 48c2080: Migrate aggregation from batch to incremental (`mergeResult`)

  ### Breaking Changes (Internal)

  - Replaced `aggregateResult(runs[])` with `mergeResult(existing, run)` interface across all HealthCheckStrategy and CollectorStrategy implementations

  ### New Features

  - Added incremental aggregation utilities in `@checkstack/backend-api`:
    - `mergeCounter()` - track occurrences
    - `mergeAverage()` - track sum/count, compute avg
    - `mergeRate()` - track success/total, compute %
    - `mergeMinMax()` - track min/max values
  - Exported Zod schemas for internal state: `averageStateSchema`, `rateStateSchema`, `minMaxStateSchema`, `counterStateSchema`

  ### Improvements

  - Enables O(1) storage overhead by maintaining incremental aggregation state
  - Prepares for real-time hourly aggregation without batch accumulation

- Updated dependencies [f676e11]
- Updated dependencies [48c2080]
  - @checkstack/common@0.6.2
  - @checkstack/backend-api@0.6.0
  - @checkstack/healthcheck-common@0.8.2

## 0.2.4

### Patch Changes

- 0b9fc58: Fix workspace:\* protocol resolution in published packages

  Published packages now correctly have resolved dependency versions instead of `workspace:*` references. This is achieved by using `bun publish` which properly resolves workspace protocol references.

- Updated dependencies [0b9fc58]
  - @checkstack/backend-api@0.5.2
  - @checkstack/common@0.6.1
  - @checkstack/healthcheck-common@0.8.1

## 0.2.3

### Patch Changes

- Updated dependencies [d6f7449]
  - @checkstack/healthcheck-common@0.8.0

## 0.2.2

### Patch Changes

- Updated dependencies [1f81b60]
- Updated dependencies [090143b]
  - @checkstack/healthcheck-common@0.7.0

## 0.2.1

### Patch Changes

- Updated dependencies [11d2679]
  - @checkstack/healthcheck-common@0.6.0

## 0.2.0

### Minor Changes

- db1f56f: Add ephemeral field stripping to reduce database storage for health checks

  - Added `x-ephemeral` metadata flag to `HealthResultMeta` for marking fields that should not be persisted
  - All health result factory functions (`healthResultString`, `healthResultNumber`, `healthResultBoolean`, `healthResultArray`, `healthResultJSONPath`) now accept `x-ephemeral`
  - Added `stripEphemeralFields()` utility to remove ephemeral fields before database storage
  - Integrated ephemeral field stripping into `queue-executor.ts` for all collector results
  - HTTP Request collector now explicitly marks `body` as ephemeral

  This significantly reduces database storage for health checks with large response bodies, while still allowing assertions to run against the full response at execution time.

### Patch Changes

- Updated dependencies [ac3a4cf]
- Updated dependencies [db1f56f]
  - @checkstack/healthcheck-common@0.5.0
  - @checkstack/common@0.6.0
  - @checkstack/backend-api@0.5.1

## 0.1.8

### Patch Changes

- Updated dependencies [66a3963]
  - @checkstack/backend-api@0.5.0

## 0.1.7

### Patch Changes

- Updated dependencies [8a87cd4]
- Updated dependencies [8a87cd4]
- Updated dependencies [8a87cd4]
  - @checkstack/backend-api@0.4.1
  - @checkstack/common@0.5.0
  - @checkstack/healthcheck-common@0.4.2

## 0.1.6

### Patch Changes

- 83557c7: ## Multi-Type Editor Support for HTTP Requests

  - Updated request collector to use new multi-type editor field for body templates

- Updated dependencies [83557c7]
- Updated dependencies [83557c7]
  - @checkstack/backend-api@0.4.0
  - @checkstack/common@0.4.0
  - @checkstack/healthcheck-common@0.4.1

## 0.1.5

### Patch Changes

- Updated dependencies [d94121b]
  - @checkstack/backend-api@0.3.3

## 0.1.4

### Patch Changes

- Updated dependencies [7a23261]
  - @checkstack/common@0.3.0
  - @checkstack/backend-api@0.3.2
  - @checkstack/healthcheck-common@0.4.0

## 0.1.3

### Patch Changes

- @checkstack/backend-api@0.3.1

## 0.1.2

### Patch Changes

- f533141: Enforce health result factory function usage via branded types

  - Added `healthResultSchema()` builder that enforces the use of factory functions at compile-time
  - Added `healthResultArray()` factory for array fields (e.g., DNS resolved values)
  - Added branded `HealthResultField<T>` type to mark schemas created by factory functions
  - Consolidated `ChartType` and `HealthResultMeta` into `@checkstack/common` as single source of truth
  - Updated all 12 health check strategies and 11 collectors to use `healthResultSchema()`
  - Using raw `z.number()` etc. inside `healthResultSchema()` now causes a TypeScript error

- Updated dependencies [9faec1f]
- Updated dependencies [827b286]
- Updated dependencies [f533141]
- Updated dependencies [aa4a8ab]
  - @checkstack/backend-api@0.3.0
  - @checkstack/common@0.2.0
  - @checkstack/healthcheck-common@0.3.0

## 0.1.1

### Patch Changes

- 97c5a6b: Add UUID-based collector identification for better multiple collector support

  **Breaking Change**: Existing health check configurations with collectors need to be recreated.

  - Each collector instance now has a unique UUID assigned on creation
  - Collector results are stored under the UUID key with `_collectorId` and `_assertionFailed` metadata
  - Auto-charts correctly display separate charts for each collector instance
  - Charts are now grouped by collector instance with clear headings
  - Assertion status card shows pass/fail for each collector
  - Renamed "Success" to "HTTP Success" to clarify it's about HTTP request success
  - Fixed deletion of collectors not persisting to database
  - Fixed duplicate React key warnings in auto-chart grid

- Updated dependencies [97c5a6b]
- Updated dependencies [8e43507]
- Updated dependencies [97c5a6b]
  - @checkstack/backend-api@0.2.0
  - @checkstack/common@0.1.0
  - @checkstack/healthcheck-common@0.2.0

## 0.1.0

### Minor Changes

- f5b1f49: Refactored health check strategies to use `createClient()` pattern with built-in collectors.

  **Strategy Changes:**

  - Replaced `execute()` with `createClient()` that returns a transport client
  - Strategy configs now only contain connection parameters
  - Collector configs handle what to do with the connection

  **Built-in Collectors Added:**

  - DNS: `LookupCollector` for hostname resolution
  - gRPC: `HealthCollector` for gRPC health protocol
  - HTTP: `RequestCollector` for HTTP requests
  - MySQL: `QueryCollector` for database queries
  - Ping: `PingCollector` for ICMP ping
  - Postgres: `QueryCollector` for database queries
  - Redis: `CommandCollector` for Redis commands
  - Script: `ExecuteCollector` for script execution
  - SSH: `CommandCollector` for SSH commands
  - TCP: `BannerCollector` for TCP banner grabbing
  - TLS: `CertificateCollector` for certificate inspection

### Patch Changes

- f5b1f49: Added JSONPath assertions for response body validation and fully qualified strategy IDs.

  **JSONPath Assertions:**

  - Added `healthResultJSONPath()` factory in healthcheck-common for fields supporting JSONPath queries
  - Extended AssertionBuilder with jsonpath field type showing path input (e.g., `$.data.status`)
  - Added `jsonPath` field to `CollectorAssertionSchema` for persistence
  - HTTP Request collector body field now supports JSONPath assertions

  **Fully Qualified Strategy IDs:**

  - HealthCheckRegistry now uses scoped factories like CollectorRegistry
  - Strategies are stored with `pluginId.strategyId` format
  - Added `getStrategiesWithMeta()` method to HealthCheckRegistry interface
  - Router returns qualified IDs so frontend can correctly fetch collectors

  **UI Improvements:**

  - Save button disabled when collector configs have invalid required fields
  - Fixed nested button warning in CollectorList accordion

- Updated dependencies [f5b1f49]
- Updated dependencies [f5b1f49]
- Updated dependencies [f5b1f49]
- Updated dependencies [f5b1f49]
  - @checkstack/backend-api@0.1.0
  - @checkstack/healthcheck-common@0.1.0
  - @checkstack/common@0.0.3

## 0.0.3

### Patch Changes

- cb82e4d: Improved `counter` and `pie` auto-chart types to show frequency distributions instead of just the latest value. Both chart types now count occurrences of each unique value across all runs/buckets, making them more intuitive for visualizing data like HTTP status codes.

  Changed HTTP health check chart annotations: `statusCode` now uses `pie` chart (distribution view), `contentType` now uses `counter` chart (frequency count).

  Fixed scrollbar hopping when health check signals update the accordion content. All charts now update silently without layout shift or loading state flicker.

  Refactored health check visualization architecture:

  - `HealthCheckStatusTimeline` and `HealthCheckLatencyChart` now accept `HealthCheckDiagramSlotContext` directly, handling data transformation internally
  - `HealthCheckDiagram` refactored to accept context from parent, ensuring all visualizations share the same data source and update together on signals
  - `HealthCheckSystemOverview` simplified to use `useHealthCheckData` hook for consolidated data fetching with automatic signal-driven refresh

  Added `silentRefetch()` method to `usePagination` hook for background data refreshes without showing loading indicators.

  Fixed `useSignal` hook to use a ref pattern internally, preventing stale closure issues. Callbacks now always access the latest values without requiring manual memoization or refs in consumer components.

  Added signal handling to `useHealthCheckData` hook for automatic chart refresh when health check runs complete.

- Updated dependencies [cb82e4d]
  - @checkstack/healthcheck-common@0.0.3

## 0.0.2

### Patch Changes

- d20d274: Initial release of all @checkstack packages. Rebranded from Checkmate to Checkstack with new npm organization @checkstack and domain checkstack.dev.
- Updated dependencies [d20d274]
  - @checkstack/backend-api@0.0.2
  - @checkstack/common@0.0.2
  - @checkstack/healthcheck-common@0.0.2

## 0.0.3

### Patch Changes

- Updated dependencies [b4eb432]
- Updated dependencies [a65e002]
  - @checkstack/backend-api@1.1.0
  - @checkstack/common@0.2.0
  - @checkstack/healthcheck-common@0.1.1

## 0.0.2

### Patch Changes

- 81f3f85: ## Breaking: Unified Versioned<T> Architecture

  Refactored the versioning system to use a unified `Versioned<T>` class instead of separate `VersionedSchema`, `VersionedData`, and `VersionedConfig` types.

  ### Breaking Changes

  - **`VersionedSchema<T>`** is replaced by `Versioned<T>` class
  - **`VersionedData<T>`** is replaced by `VersionedRecord<T>` interface
  - **`VersionedConfig<T>`** is replaced by `VersionedPluginRecord<T>` interface
  - **`ConfigMigration<F, T>`** is replaced by `Migration<F, T>` interface
  - **`MigrationChain<T>`** is removed (use `Migration<unknown, unknown>[]`)
  - **`migrateVersionedData()`** is removed (use `versioned.parse()`)
  - **`ConfigMigrationRunner`** is removed (migrations are internal to Versioned)

  ### Migration Guide

  Before:

  ```typescript
  const strategy: HealthCheckStrategy = {
    config: {
      version: 1,
      schema: mySchema,
      migrations: [],
    },
  };
  const data = await migrateVersionedData(stored, 1, migrations);
  ```

  After:

  ```typescript
  const strategy: HealthCheckStrategy = {
    config: new Versioned({
      version: 1,
      schema: mySchema,
      migrations: [],
    }),
  };
  const data = await strategy.config.parse(stored);
  ```

- Updated dependencies [ffc28f6]
- Updated dependencies [4dd644d]
- Updated dependencies [71275dd]
- Updated dependencies [ae19ff6]
- Updated dependencies [0babb9c]
- Updated dependencies [b55fae6]
- Updated dependencies [b354ab3]
- Updated dependencies [81f3f85]
  - @checkstack/common@0.1.0
  - @checkstack/backend-api@1.0.0
  - @checkstack/healthcheck-common@0.1.0
