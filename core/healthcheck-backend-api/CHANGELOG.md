# @checkstack/healthcheck-backend-api

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/healthcheck-common@2.0.1

## 1.0.0

### Major Changes

- fe5dedc: Use one word per concept in every contract

  A contribution has an `id`, a `label`, an optional `description`, an `icon` and an `order` (lowest first), whichever extension point it goes to. Voice providers and GitOps provider types are registry definitions now, so they can set `order`, `docsUrl` and `icon` like every other entry. The fields of the API and the stored values keep their names.

  BREAKING CHANGES:

  - The name of a contribution is `label`. It replaces `displayName` (voice providers and engines, mention providers), `name` (search providers, automation templates, AI skills, speech library entries), `title` (triage sources, storage namespaces, AI guidance, AI tools, embed and dashboard widgets) and `kindLabel` (secret references).
  - The own id is `id`. It replaces `sourceId`, `scope`, `view`, `dimension`, `kind` (satellite capability), `name` (usage metric), `dataSourceId`, `widgetId` and `visualizationId`.
  - A position is `order`, lowest first. It replaces `priority` of search providers and triage responders and `rank` of triage task kinds. Search providers sorted the highest first: turn your number around (the default is 100).
  - "The strongest wins" is `precedence`: it replaces `priority` of text-to-speech and speech-to-text engines.
  - `featured` of a check template is `featuredOrder`.
  - An icon is `icon`, not `iconName`, for commands and alert types. An alert type has `label`, `description` and `icon` directly, not in `display`.
  - A connection check is `testConnection`, not `test` or `testDraft`. The result of an action, a delivery and a parse says `ok`, not `success`. The default secrets backend says `isDefault`, not `default`.
  - A dashboard data source has `query: Versioned`, a visualization has `options: Versioned` and a satellite capability has `payload: Versioned`. They replace the separate schema, version and migrations fields. The stored version numbers are the same.
  - A satellite capability handler no longer receives `version`: the platform migrates the payload first.
  - The argument of `register` is the definition. `aiToolExtensionPoint`, `aiScriptContextExtensionPoint` and `problemMuteSourceExtensionPoint` have no wrapper object, and `defineStorageAdapter` takes the adapter. `registerTemplates` is `register`.
  - `storedConfig` of a GitOps provider type is `config`.
  - `ai.title` and `ai.name` of a procedure are `ai.label` and `ai.id`.
  - `order` is optional in the metadata of system tabs, overview cards, settings sections and signals tabs, and `readGate` is `gate`.

- fe5dedc: Remove a contribution in one way, and infer config types everywhere

  The platform removes what a plugin contributed when the plugin leaves, so a plugin has nothing to clean up. `authStrategyExtensionPoint` and `telemetrySourceExtensionPoint` now infer the config type from the definition, so `config` is typed inside its methods.

  BREAKING CHANGES:

  - `register` of an extension point returns nothing. The `dispose()` of health check strategies, collectors and templates, the function `deriveTap` returned, and `unregister` of public hosts, public paths and pinned artifacts are removed.
  - `SecretBackend` has no `config`: nothing ever read it. A backend describes its settings in `connection`.

- fe5dedc: Settle the last names before 1.0

  A health check strategy can bring its own group when none of the built-in ones fits: set `category` to an id of your plugin and give it a `categoryLabel`. The text of an entity trigger can be translated like every other text. The `pluginInstallerExtensionPoint` contract is complete: `FetchedTarball` and `InstalledArtifact` are exported next to it.

  BREAKING CHANGES:

  - `ReadScope` and `readScopeOf` of `@checkstack/frontend-api` are `ReadCoverage` and `coverageOf`. The `ReadScope` of `@checkstack/common` keeps its name. The unused `ChartMeta` of `@checkstack/backend-api` is removed.
  - The automation health state, satellite check bridge and triage system directory extension points moved to the `/host` entry of their package. They are for the platform only.
  - `triageIssuesExtensionPoint`, `triageTasksExtensionPoint` and their types are `triageIssueSourceExtensionPoint` and `triageTaskSourceExtensionPoint`. Extension point ids are singular and camelCase.
  - `situationRelay` is `defineSituationRelay` and `systemHubChangeHook` is `defineSystemHubChangeHook`.
  - `telemetryPushTokenInvalidatedHook` is `telemetryHooks.pushTokenInvalidated`. The hook id is the same.
  - The slots for the app status and the user menu are `core.shell.app-status` and `core.shell.user-menu.items`, and dashboard widgets go into `core.dashboard.widget`. Import the slot constant and nothing changes for you.
  - A search result of the command API no longer carries `requiredAccessRules` and `manageCapability`. Results were already filtered for the caller, and the server never filled either field.

- fe5dedc: A health-check strategy's `category` is now required and is one of the platform's well-known `StrategyCategory` ids; the platform owns each category's label and order.

  BREAKING CHANGES:

  - `HealthCheckStrategy.category` is required. `categoryLabel` and custom (non-`StrategyCategory`) categories are removed; `categoryLabel(...)` derivation is gone and `describeStrategyCategory` takes a `StrategyCategory`.
  - `collectorItemLabels` no longer falls back to a raw collector id: an unknown item reads "Unknown check item". Explained rules carry `field`, `fieldLabel`, `symptom`, `actual`, `expected` and `failing`.
  - New `getDefinitionNames` procedure (display names of collectors, check types and result fields), and shared story link helpers (`HEALTH_STORY_LINK_NAMESPACE`, `healthRunLinkId`, `parseHealthRunLinkId`).

- fe5dedc: Names are now required where a plugin declares something people read, and a problem's story is required.

  BREAKING CHANGES:

  - `PluginMetadata.title` is required. Add a `title` to your plugin metadata. Tests build metadata with `testPluginMetadata({ pluginId })`; the host uses `corePluginMetadata`; service-registry code that only needs the id takes `PluginIdentity`.
  - `defineAccessRule` requires a resource `label` (`AccessRule.resourceLabel`): add the noun people read, for example "Health check".
  - Automation actions, triggers, entity triggers and numeric-state triggers require a `category` (the picker group heading): add the group your item belongs to. The "Uncategorized" fallback is gone.
  - `CollectorStrategy.instanceNoun` (`{ singular, plural }`) is required, so health-check problems say "4 of 5 requests": add `{ singular, plural }` to your collector.
  - `report()` of a problem kind requires a `story` when `condition` is `"bad"`. Add a `story` to every bad report. A `"clear"` report may omit it: the platform keeps the latest story and freezes it at close.
  - Health-check strategies and collectors may contribute story links with the optional `storyLinks` hook; stream strategies add "Open stream" as the primary link and the story links the catalog system.
  - Problem story link resolvers hide a link only when the target is forbidden or gone (`hideUnavailableTarget`, `isAccessDeniedError`); other failures surface.
  - `ProblemSummary.headline`: problem lists show what is wrong under the title.
  - Team grant editors group resource kinds under their owning plugin.
  - The `no-raw-id-display` lint rule also covers `*.logic.ts` for plugin-defined ids.

- fe5dedc: @checkstack/healthcheck-backend-api exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

  BREAKING CHANGES:

  - No longer exported, because no plugin used them: `HEALTH_ENTITY_ID_SEPARATOR`, `buildAggregatedResultSchema`.

  Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.

- fe5dedc: **Test now** and a saved run decide health through the same code. `decidingRules` in `@checkstack/healthcheck-common` combines the rules a check item derives from its own steps, the rules somebody wrote and the default rules of its type, for a run, for a test and for the editor's live grading. Before, a multi-step check could show "Passed" in a test and be Down once saved.

  New: `stepTimeNotes` says when steps may take longer than the whole check. `readinessText` in `@checkstack/satellite-common` says why a location cannot run a check type, with the location's name in it.

  BREAKING CHANGES:

  - A health check strategy declares `connectionIsTheCheck` (does connecting alone test something?) and `example` ("a DNS record", to follow "for example"). The strategy DTO carries both.
  - A strategy's `readiness()` answers `{ ready: false, code: "missing" | "unsafe", needs, reason }`. `needs` is the missing thing as a noun ("browser"). Screens build their sentence with `readinessText` instead of showing `reason`.
  - A template can name its own group in `category` when it does not belong to its strategy's.

- fe5dedc: A plugin can show its own logo without a core edit (H12).

  BREAKING CHANGES:

  - New `PluginIcon = IconName | { svg: string } | { url: string }`, `pluginIconSchema`, `sanitizeSvg({ svg })` and `isAllowedIconUrl({ url })` in `@checkstack/common`. `RegistryDefinition.icon`, `registryMetaDtoSchema.icon` and every registry, strategy, provider, kind, flow-node, problem-kind, AI tool and automation outcome `icon` field widen from the closed lucide/brand name (or a bare string) to `PluginIcon`; code that read these fields as an icon NAME must handle `{ svg }` / `{ url }` (render with `DynamicIcon`).
  - `DynamicIcon` (`@checkstack/ui`) now takes a `PluginIcon`; `{ svg }` is sanitized and rendered inline, `{ url }` as an `<img>`. `ActionCard`, `ConnectorTypePicker`, `ProviderCard` and `ProviderTypeIcon` icon props are `PluginIcon`.
  - The wire schema of the affected `icon` fields changed from a string to a string-or-object union; `api-snapshots` were regenerated with `--accept-breaking` (RC phase).

### Minor Changes

- fe5dedc: Checks with credentials can be limited to the hosts you choose. The new **Allowed hosts** setting lists the only hosts a check may connect to, for example `api.example.com` or `*.example.com`. In a browser check it lists the hosts the browser may open pages from, redirects, clicks and new tabs included.

  The list is required when a check has credentials and an environment or system field decides its host, because whoever can edit those fields would otherwise decide which server gets the credentials. Such a check cannot be created, edited or tested until you fill it in. Checks you already have keep running, and GitOps keeps syncing unchanged manifests.

- fe5dedc: Make automation runs reliable.

  - The modes work as documented while a run is executing: `single` skips the new event, `restart` stops the old run, and `parallel` runs side by side. Events no longer wait behind a long run, and many events at once no longer block each other.
  - Canceling a run stops it before its next step, and it stays canceled.
  - A step that takes longer than a minute is no longer executed a second time. When an instance stops, another one continues the run.
  - A delay or a wait works everywhere: in the `else` of a choice, in a loop with `until`, and with variables that were set in the same iteration. A wake-up that arrives at the wrong moment is no longer lost.
  - A `for:` duration can be a template, ends when the state it waits on ends, and keeps counting when a degraded system goes down. The wait of the "System health degraded" trigger also ends when the checks of the system are paused or removed, so nothing is opened for a system that nothing measures.
  - A short outage while an event, an outcome or a duration is handled no longer loses the event. A condition or filter that cannot be evaluated leaves a failed run with the reason.
  - A step that reports when to try again is executed again, up to three times.

  An entity trigger can declare `stillHolds`, which says whether what it reported is still true. `isDownHealthStatus` from `@checkstack/healthcheck-backend-api` says whether a health status is an outage.

- fe5dedc: Multi-step HTTP checks hide secrets in every form and still grade their rules correctly.

  - A secret is also hidden in the run where it appears URL-encoded or escaped inside JSON.
  - A rule on a hidden value is graded on the real value. Before, it was graded on the dots that replace it, so it could fail or pass by mistake.
  - Plugin authors: a collector can grade its own derived rules while it still has the real values, and report the outcomes with the optional `settledRuleStates`. `evaluateAssertionSet` takes them as `settledStates`.

- fe5dedc: The TLS check applies "Minimum days before expiry", and can check a server by IP address.

  - A certificate with fewer days left than **Minimum days before expiry** makes the check unhealthy, with or without the certificate item. The setting was shown but had no effect. New checks start at 7 days. Existing checks keep the value they were saved with, usually the former default of 30: such a check can turn unhealthy shortly before a certificate that is renewed 30 days before its end is replaced. Lower the setting in that case, for example to 7.
  - A host given as an IP address works. Before, the connection failed because an address was sent as the server name.
  - Plugin authors: a strategy can return `connectionProblem` with its connection when its own settings find the connection unhealthy.

- fe5dedc: Browser checks and hanging checks take turns instead of being skipped.

  - Before, a browser check or a check that kept timing out was skipped when too many others ran at the same moment. The same checks could lose on every tick and never run. Now they wait for their turn, also when a satellite runs the same check.
  - Browser checks no longer compete with hanging checks of other types.
  - A check that keeps timing out stays limited until it recovers. Before, the limit was lifted after every shortened run, so hanging checks could delay healthy ones.
  - A strategy can declare `capabilities.maxConcurrent`, the number of heavy runs it can do at once.

- fe5dedc: A change of a system's health always reaches automations, SLOs and dependencies.

  - A system with environments now sends a change event when its overall status changes. Before, only its environments did.
  - Pausing or unassigning the only failing check tells that the system is no longer down, so an outage does not keep counting.
  - The trigger "System health degraded" fires only when a system becomes degraded or goes down, also at its first result or after a break in monitoring. Pausing or removing the checks of a healthy system does not fire it. "System health restored" also fires when a system that was not checked is up.
  - A change event that could not be sent is sent again instead of being lost, also after a check was paused or unassigned, or when the environments of a system changed. The same goes for the status history and the problem: one failed step no longer stops the others.
  - An entity write can bring the previous state it compares with (`previous` in `mutate`), for a kind whose tables already hold the new state.

- fe5dedc: Push checks report every missed or failed job.

  - A push check is Down after the first failed or missed run, because the next one may be a day away. Set thresholds on the check to wait for more. This changes push checks that use the default thresholds.
  - The ping URL is kept while the catalog does not answer and while the check is paused on one system.
  - A new start call no longer extends the time of a run that never finished.
  - A changed schedule applies to the next expected call at once.
  - A call with characters the database cannot store is accepted and cleaned.
  - When a failure was stored but its problem could not be opened, the retry opens it.
  - Check types can declare their own default thresholds (`defaultStateThresholds`).

- fe5dedc: Add the backend contract packages `@checkstack/catalog-backend-api`, `@checkstack/healthcheck-backend-api` and `@checkstack/dashboards-backend-api` (`checkstack.type: "backend-api"`). A domain plugin's backend never depends on another domain plugin's backend; what domain backends share (extension points, hooks, contributor and reader interfaces, entity kind ids) lives in the owner's contract package, the backend equivalent of a `-common` package.

  - `@checkstack/catalog-backend-api`: `systemHubExtensionPoint`, `systemHubChangeHook`, the system hub types (`SystemHubContributor`, `SystemSituationPart`, ...), `situationRelay`, `withSystemSituationRelay`, `catalogHooks`, `CATALOG_SYSTEM_ENTITY_KIND`, `CATALOG_GROUP_ENTITY_KIND`.
  - `@checkstack/healthcheck-backend-api`: `healthCheckHooks`, `HEALTH_ENTITY_KIND`, `classifyHealthChange`, `HealthChangeClassification` and the health entity id helpers.
  - `@checkstack/dashboards-backend-api`: `dashboardBlockExtensionPoint`, `DashboardBlockExtensionPoint`, `DashboardDataSourceBlock`, `DashboardWidgetBlock`, `DashboardSnapshotReader`, `DashboardWidgetSnapshotReader` and their read args and results.

- fe5dedc: A plugin can contribute templates to a strategy it does not own with `healthCheckTemplateExtensionPoint`, and a template item can carry its own starting `assertions` (the editor seeds them instead of the collector defaults). `@checkstack/test-utils-backend` gains `describeItOptIn` for suites that need a heavy opt-in compose service, and the compose stack gains a drifted second CoreDNS and an opt-in k3s profile.
- fe5dedc: Platform support for multi-step collectors.

  - `CollectorStrategy.compileAssertions({ config, result })`: rules a collector derives from its own config are graded by the stock evaluator ahead of the entry's stored rules, on every path (scheduled run, satellite ingest, Test now).
  - `CollectorStrategy.limitToStep` and the optional `upToStep: { collectorEntryId, stepId }` input of `testNow` run a multi-step collector only up to a step ("Run up to this step").
  - `execute` receives `registerSecretValue`: a value a collector learns during the run (an extracted token) joins the run's secrets and is masked from stored results, captures and messages.
  - New result-field meta `x-uncaptured` keeps an ephemeral field out of the run capture; a guard test requires it to be `x-ephemeral` too.
  - `isSensitiveHeaderName` and `MASKED_HEADER_VALUE` moved to `@checkstack/healthcheck-common` so plugins mask traces by the same rule as run captures (still re-exported by `healthcheck-backend`).

- fe5dedc: A strategy can declare `readiness()` so a node that cannot run it is listed with `unavailableReason` instead of failing runs silently, and `capabilities.heavy` so every run of an expensive strategy (a browser) takes a slot in the single-flight slow-check lane. Run captures gain an `image` section (field flag `x-capture-images`), shown in the run envelope as a binary body, for per-step screenshots.
- fe5dedc: `doctor` (and so `pack`) finds what only an installed instance showed before: a `schema.ts` that is ahead of the migrations, a team-scoped resource that is never registered, a contract rule the host refuses, and a plugin id that belongs to a built-in plugin. The scaffolder refuses those ids too.

  - A health check strategy or collector whose methods destructure only what they use registers without a type error; `CollectorExecuteParams` types the parameter.
  - The alert types of a plugin installed at runtime are saved right away. Before, their notifications failed until the next restart.
  - A `dispose()` handle kept from before an upgrade no longer withdraws the new version's strategy or collector.

- fe5dedc: An installed plugin runs on the platform's own copy of the `@checkstack/*` packages, `zod`, `drizzle-orm` and `@orpc/*`.

  Security: before, an installed plugin could bring its own copy, and the platform then did not know which of its settings are secret. Such values were stored in plain text and returned to the browser. Values that were stored that way are encrypted automatically once the platform and the plugin have started. A package that would load another copy is refused.

  State that has to be one per process (registries, React contexts, brands) is now shared between copies in the backend and in the browser, and every error about a plugin carries a stable code such as `[CSP410]`, explained on the "Boot rules and errors" page.

  BREAKING CHANGES:

  - Ids are checked where they are written. `definePluginMetadata`, `defineHook`, `createSlot`, `createExtensionPoint`, `createServiceRef`, `createApiRef`, `defineFieldKind`, `defineOptionsResolver` and `defineConfigRegistry` throw on an id that is not `<pluginId>.<name>`.
  - `defineFieldKind` throws when the id exists with another value schema.
  - The result viewer kinds are renamed: `tlsCertificateChain`, `dnsRecords` and `sqlResultGrid` to `healthcheck.<same name>`, `browserSteps` to `healthcheck-browser.steps`, `httpSteps` to `healthcheck-http.steps`.
  - A hook payload schema that transforms to another type no longer compiles, and emitting a payload the schema rejects is an error in development.
  - `DEFINED_ACTION`, `DEFINED_TRIGGER`, `DEFINED_OUTCOME` and `DEFINED_ENTITY_TRIGGER` are strings, so the compiler says `use defineAction()` for a plain object.
  - Display-name namespaces of an installed plugin start with its plugin id.

- fe5dedc: Push checks platform support: a health-check strategy can declare `capabilities.execution: "push"` (default `"pull"`, so every existing strategy is unchanged).

  - `healthcheck-backend-api`: new `execution` capability with `strategyExecution` / `isPushStrategy`, optional `createObservationClient` and `loadLastObservation` on a strategy, and the `healthcheckServices.pushRunRecorder` service (`PushRunRecorder`) through which a push plugin records a received call or a synthesized missed call as a run.
  - `healthcheck-backend`: the executor, the schedule reconciler (which now takes the strategy `registry` and cancels a stale job), adaptive timeouts and the slow-check classifier skip push strategies; a satellite assignment of a push check is refused with a clear message (associate, create-and-assign, check defaults); "Test now" grades the last received call instead of probing; the run recorder reuses the shared post-run path and can stamp a run at its deadline.
  - `backend-api` and `backend`: `rpc.registerHttpHandler({ handler, mount: { segment, secretPathSegments }, maxBodyBytes })` mounts a handler at a short, stable `/api/<segment>` path that does not carry the plugin id. It runs before platform authentication, never shadows a plugin, is never served on a custom public domain, may declare a body limit below the platform default, and has its secret path segments redacted from request logs.
  - `healthcheck-frontend`: the check editor hides the location pickers and the check interval for a push check.

  - `healthcheck-backend-api`: collectors can set `defaultRulesWhenUnruled` so an entry with no rules is graded by the contract defaults on every path; strategies can implement `expectedIntervalSeconds`, which the platform stores as a push check's `intervalSeconds`. `PushRunRecorder` calls take an `idempotencyKey` and report `duplicate`.
  - `healthcheck-backend`: new nullable `health_check_runs.idempotency_key` (unique where set; migration 0028, existing rows untouched) so a retried or recovered push run records once; push runs carry the source label "Push".

- fe5dedc: Health check editor and pages: the check timeout is a friendly duration input, an empty "Check items" state with a clear action and a save-bar note, phone cards for the systems a check runs on, the access block moved off the run history page, a named delete dialog, a type hint under the picker, "Could not complete" instead of "Transport failure", a plain note when a failed run has no recorded rule, and the Monitors card counts degraded checks and says "Not set up yet" when none exist.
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

- fe5dedc: Fix values that health checks measured wrongly.

  - Hardware items (disk, memory, CPU) fail with the reason when the host gives no measurement, for example for a path that does not exist or a missing tool. They used to report 0 % usage, and such a run no longer lowers the average in the charts. A time span without any measurement shows no value instead of 0 (for every item that uses averages, rates or minimum/maximum values). Disk usage now also works on hosts whose `df` has no `-B` option.
  - Container memory leaves out reclaimable page cache on hosts with cgroup v2 too, like `docker stats`.
  - The IMAP mailbox item counts all matching messages, not only the latest 500, and finds recent mail on servers that store arrival times in a time zone behind UTC.
  - SNMP interface traffic and error rates are correct for devices that answer slowly.

- fe5dedc: The list of allowed hosts is asked for in the right cases: a GitOps sync of an unchanged manifest with a secret written into it is accepted again, and a template with a dollar sign in front of it counts as a templated host.
- fe5dedc: API descriptions name things that exist: the example outcome id of an automation condition is `maintenance.maintenance_starts`, and doc comments use the current names of the instance access modes, hooks and wait steps.
- fe5dedc: A plugin that passes its unit tests starts on a real instance.

  Every extension point declares what its methods take (`createExtensionPoint({ contributions })`): how an id is written, and which configs must be described and bounded. `createTestPlugin` and `checkstack-scripts doctor` check contributions against it with the new `checkContribution`, and jobs and workers with the new `createJobClaims`. Before, they accepted what the host refused at boot.

  BREAKING CHANGES:

  - `createTestPlugin` throws where the host would: on a contribution without an id, with an id outside the plugin's namespace or used twice, on a config schema with an undescribed or unbounded field, and on a misspelled method of an extension point handle. Fix the contribution; the plugin would not have started.
  - `createTestPlugin` throws on a repeated job or worker id and on an invalid cron pattern. Give each its own id and a valid pattern.
  - `createTestPlugin` throws on two hook subscriptions with the same `workerGroup` and when a plugin emits a hook of another plugin. Give each subscription its own group and emit only your own hooks.
  - `createTestPlugin` throws on a hook payload its schema refuses, in `emitHook` and `fireHook`. Send a payload of the declared shape.

  The host uses `createJobClaims` too, so both always agree. A job with an invalid cron pattern now fails when the plugin registers it.

  A scaffolded speech engine now gets the id a host accepts for its library entry (`<plugin id>.<name>`).

  Pass `firstParty: true` to test a plugin that ships with the platform; built-in plugins keep a few ids from before these rules.

- fe5dedc: An automation that names something that does not exist is reported when you save it.

  - Saving refuses a template that can never resolve (an unknown trigger, step, artifact or variable) and warns about a field the trigger does not list. Before, the text was silently empty when the automation ran.
  - The health-check number trigger refuses a field that is not part of a check result, such as `p95LatencyMs`, which never fired. Use `latencyMs` or a collector value, or a condition on `health.system.p95_latency_ms`.
  - Automations you already have keep running, and can be edited even when they contain such a reference.
  - Health-check triggers now carry the system name, the check name and the environment, so `{{ trigger.payload.systemName }}` works.

  For plugin authors: a trigger can declare `validateConfig`, a numeric trigger `describeInvalidField`, and an entity trigger's `toPayload` may be async.

  BREAKING CHANGES:

  - `automation.createAutomation` and `automation.updateAutomation` answer the automation with an optional `warnings` list.
  - Declare every field your payload can carry in `payloadSchema`: a reference to an undeclared field is shown to the author as a warning.

- fe5dedc: Clearer failures, and small fixes to what plugins build on.

  - A failed database query is logged with its reason, and a rejected request names the field that was wrong.
  - A system's Overview no longer stays blank for eight seconds because of one card that does not report its state.
  - Switching the cache backend is saved before it takes effect, so a failed save leaves every server on the old one.
  - A readiness probe that hangs is reported as failed after five seconds.
  - The id of a request (`x-correlation-id`) follows it into other plugins. An id that is not a plain token of at most 128 characters is replaced.
  - Refreshing a read you may not see, or that is switched off, sends nothing.

  BREAKING CHANGES:

  - `instanceAccess: { by: "id", param }` is now `{ by: "id", idParam }`, the name every other mode uses.
  - `useInitOnceForKey` takes one object: `{ value, key, onInit }`.
  - `<Tip>` and `<TipBanner>` require `gate`.
  - `CORRELATION_ID_HEADER` is exported by `@checkstack/common`, not `@checkstack/backend-api`.
  - `enabled` of a gated query is a boolean; a function never worked.
  - A `clear` problem report no longer needs `severity`.

- fe5dedc: A configuration saved before a limit was tightened keeps working and can be saved again. Before, a health check whose timeout was above the new 10 minute limit failed every run after the upgrade, and other over-limit settings logged "save the config to fix" on every read while the save was refused.

  - A limit applies to new values only. A run, a delivery and an automation step use the stored value; an edit is refused only for the field that was changed to something above the limit. The same holds for a manifest in a Git repository that nobody touched.
  - New in `@checkstack/common` (and re-exported by `@checkstack/backend-api`): `parseConfigUpdate`, `isUnchangedStoredValue`, and `Versioned.validateUpdate`, `validateStored` and `parseStrictUpdateAssumingV1`. `parseStoredConfig` also tolerates a stored fraction of a field that is an integer now.
  - `prepareConfigSubmit`, `useConnectorSetup` and `useSchemaFormSections` in `@checkstack/ui` take the saved config as `stored`.
  - `validateDefinition` takes an optional `automationId`, the automation being edited.

- fe5dedc: Every extension point declares a description and the version it appeared in (`since`), so the extension catalog, the API report and the plugin manager can show them.
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/backend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/healthcheck-common@2.0.0
