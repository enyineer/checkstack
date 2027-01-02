# @checkstack/healthcheck-common

## 2.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/catalog-common@3.0.1
  - @checkstack/dashboards-common@1.0.1
  - @checkstack/frontend-api@1.0.1
  - @checkstack/notification-common@2.0.1
  - @checkstack/problems-common@1.0.1
  - @checkstack/satellite-common@1.0.1
  - @checkstack/secrets-common@1.0.1
  - @checkstack/signal-common@1.0.1
  - @checkstack/tips-common@1.0.1
  - @checkstack/triage-common@1.0.1

## 2.0.0

### Major Changes

- fe5dedc: Visitors who are not signed in see nothing by default: guest access is opt-in
  through the Anonymous role. Guests get a sign-in card on Home, the sidebar
  hides Settings when the visitor can open no settings page, and the
  organization's default environment is only looked up by visitors who may read
  environments. The command palette shows a guest only the commands whose rules
  the Anonymous role holds (a command without rules is never offered to guests),
  and "Manage SLOs" now requires the SLO read rule. `isNavEntryVisible` (sidebar,
  settings nav and the palette's page results) hides an entry with neither an
  `accessRule` nor an `isVisible` predicate from guests, since such pages need
  an account.

  BREAKING CHANGES:

  - The read rules for systems, groups, environments, health check status,
    incidents, maintenances, SLOs, anomalies and dependencies are no longer
    public defaults. The Anonymous role no longer gets them automatically, and an
    auth migration removes the grants the old default wrote, once. Add them back
    to the Anonymous role to let guests see that data. Published status pages,
    public dashboards and wall links stay public.
  - Anonymous signal sockets only receive broadcasts whose signal declares an
    `accessRule` (new optional field on `createSignal`) that the Anonymous role
    holds. A signal without one no longer reaches anonymous visitors. The
    health check, incident, maintenance, catalog, SLO, anomaly and dependency
    data signals declare their read rule.
  - The Explore > Signals and Settings > Queue and cache sidebar entries are only
    listed for visitors who can read them (`canSeeSignalsExplorer` in
    `@checkstack/telemetry-common`).

- fe5dedc: Say which plugin you are in one way

  Every helper that names something for your plugin takes one object with `plugin` and a local `id`, and builds the full id itself. You no longer type your plugin id into a string, so an id can not drift from the plugin that owns it. No id value changed, so stored data and permissions keep working without a migration.

  BREAKING CHANGES:

  - `defineResource`, `defineAccessRule`, `defineCapabilities` and `defineMessages` take one object: `defineResource({ plugin: pluginMetadata, id: "station", ... })`.
  - `createRoutes({ plugin: pluginMetadata, routes })` takes the plugin metadata, not a repeated id string.
  - `createClientDefinition({ plugin: pluginMetadata, contract })` replaces `createClientDefinition(contract, pluginMetadata)`.
  - `createSignal`, `createSlot`, `createExtensionPoint`, `createServiceRef`, `defineHook`, `defineProblemKind`, `defineTourChapter`, `defineAiToolRef`, `defineEmbedWidget` and the dashboard and status page spec helpers take `{ plugin, id, ... }`.
  - `extensionScope(pluginMetadata)` is `extensionScope({ plugin: pluginMetadata })`.
  - `qualifyResourceType(pluginId, resource)` is `qualifyResourceType({ pluginId, resource })`, and `qualifyTipId` takes `{ plugin, id }`.
  - The curried factories are plain functions: `createAlertTypeFactory(plugin).defineAlertType(...)` is `defineAlertType({ plugin, id, ... })`, and `createDiagramExtensionFactory(plugin, id)(...)` is `defineDiagramExtension({ plugin, ... })`. `createCollapseKeyBuilder` and `createSubjectKindBuilder` take one object.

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

- fe5dedc: Assertion model v2. Rules can be grouped as All of, Any of or None of (one level). Each rule or group has a severity (Unhealthy or Degraded), rules can be optional, and every rule has a stable id. Rules on a list can explicitly match every, any, none or one indexed item, and the failing item is reported. Each rule declares an expected type. The engine fixes these semantic defects:

  - messages use field labels and units instead of internal names;
  - a missing field fails, or is skipped when the rule is optional;
  - `exists` and `isNull` are distinct;
  - numbers are never silently coerced;
  - an invalid or unsafe regex is rejected when the check is saved, and matching is bounded in size;
  - the actual value is shown with its type;
  - a rule error is a third state.

  The run verdict is the worst failing severity, or a transport failure with its stage. A degraded run counts toward the degraded threshold only. Each collector declares a result contract with `defineCollectorResult` (assertable fields, default rules, viewer). Stored rule lists migrate to the v2 shape, and failing runs plus the last healthy run keep a capture of the raw response.

  BREAKING CHANGES:

  - `@checkstack/backend-api` no longer exports `evaluateAssertion`, `evaluateAssertions`, `evaluateJsonPathAssertions` or the field factories `numericField`, `timeThresholdField`, `stringField`, `booleanField`, `enumField`, `jsonPathField`, `arrayField`, nor the operator enums `NumericOperators`, `StringOperators`, `BooleanOperators`, `ArrayOperators` and `DynamicOperators`. Use `evaluateAssertionSet`, `validateAssertionSet` and `operatorsForKind` from `@checkstack/common`.
  - `CollectorStrategy` requires `resultContract`. Declare it with `defineCollectorResult({ schema, assertable, defaults })` from the same schema as `result`.
  - `@checkstack/healthcheck-common` replaces `CollectorAssertionSchema` / `CollectorAssertion` with `CollectorAssertionsSchema` (an assertion set: rules and groups). `CollectorDto` has a required `result` contract DTO.
  - A rule on a missing field now fails unless it is `optional`, including negative rules (`notEquals`, `notContains`, `notIncludes`) that used to pass.
  - The AI capability schema returns `assertable` (fields with their operators) and `defaultRules` instead of `assertionOperators`.
  - Stored run outcomes JSON-quote string actual values (`"ok"`) so text and numbers stay distinguishable.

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

- fe5dedc: The collector editor host's `test` is one mechanism for every step editor. New `CollectorTestRequest`, and the host value gains `unavailableReason`. `result` carries the last result of the whole check next to the item's `values`.

  BREAKING CHANGES:

  - `CollectorTestState.runTest({ upToStepId })` is replaced by `run({ upToStepId, configPatch, strategyConfigPatch })`, which resolves with the check's result (or `undefined` when the run was not possible).
  - `CollectorTestState` requires `result`.

- fe5dedc: Remove unused exports found by the 1.0 dead-code audit: runtime helpers, constants, signals and slots with no caller, and type-only aliases nobody imports. Each was verified unused across the monorepo before removal.

  BREAKING CHANGES:

  - `@checkstack/ai-backend`: `AgentToolDisposition` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/ai-backend`: `AiToolCalledPayload` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/ai-backend`: `disposeAgentTool` (function) is removed; it had no caller.
  - `@checkstack/ai-backend`: `offeredTools` (function) is removed; it had no caller.
  - `@checkstack/ai-common`: `AiContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/ai-common`: `AiMemory` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/ai-common`: `AiSkillSource` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/ai-common`: `CapabilityOutcome` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/ai-common`: `CapabilityRole` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/ai-common`: `DocSummary` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/ai-common`: `FoundTool` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/ai-common`: `GetCapabilitySchemaInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/ai-common`: `GetScriptContextInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/ai-common`: `ListCapabilitiesInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/ai-common`: `TestScriptInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/announcement-common`: `AnnouncementContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/announcement-common`: `AnnouncementsWidgetConfig` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/announcement-common`: `AnnouncementsWidgetItemDto` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/announcement-common`: `CreateAnnouncementInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/announcement-common`: `UpdateAnnouncementInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/anomaly-common`: `AnomalyContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/anomaly-common`: `AnomalyNotificationMuteDto` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/anomaly-common`: `AnomalyStateChange` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/api-docs-common`: `ApiDocsContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/api-docs-common`: `ApiPluginSummary` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/api-docs-common`: `SearchEndpointsInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/auth-backend`: `ScopeBundle` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/auth-common`: `AuthContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/auth-common`: `LinkedSignInMethod` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/auth-common`: `highestCapabilityLevel` (function) is removed; it had no caller.
  - `@checkstack/automation-backend`: `EntityStateOf` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/automation-common`: `AUTOMATION_RUN_STARTED` (const) is removed; it had no caller.
  - `@checkstack/automation-common`: `AUTOMATION_RUN_STEP_COMPLETED` (const) is removed; it had no caller.
  - `@checkstack/automation-common`: `AutomationContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/automation-common`: `ListArtifactsInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/automation-common`: `ReplayScopeInputDto` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/automation-common`: `ReplayScopeResultDto` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/automation-common`: `RunRetentionSettings` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/automation-common`: `ScriptTestInputDto` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/automation-common`: `ScriptTestResultDto` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/automation-common`: `SearchTargetOptionsInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/automation-common`: `TargetDimensionExplanation` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/automation-common`: `ValidateDefinitionResult` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/automation-common`: `automationStatusToKind` (function) is removed; it had no caller.
  - `@checkstack/automation-common`: `entityRefKindOf` (function) is removed; it had no caller.
  - `@checkstack/automation-common`: `flattenScope` (function) is removed; it had no caller.
  - `@checkstack/automation-common`: `getFieldHelp` (function) is removed; it had no caller.
  - `@checkstack/automation-common`: `jsonSchemaHasEntityRef` (function) is removed; it had no caller.
  - `@checkstack/automation-common`: `stepStatusToKind` (function) is removed; it had no caller.
  - `@checkstack/cache-common`: `CacheConfigurationDto` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/cache-common`: `CacheContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/cache-common`: `CacheStatsScope` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/cache-common`: `ListCacheEntriesInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/cache-common`: `ListCacheEntriesResult` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/cache-common`: `UpdateCacheConfiguration` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/catalog-common`: `ContactType` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/catalog-common`: `CreateEnvironment` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/catalog-common`: `SetDefaultEnvironmentInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/catalog-common`: `SetDefaultEnvironmentOutput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/catalog-common`: `SystemActivityKind` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/catalog-common`: `SystemFailingKind` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/catalog-common`: `SystemLink` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/catalog-common`: `UpdateEnvironment` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/catalog-common`: `View` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/catalog-common`: `ViewSchema` (const) is removed; it had no caller.
  - `@checkstack/catalog-common`: `WellKnownSystemTabId` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/catalog-common`: `catalogViewRules` (const) is removed; it had no caller.
  - `@checkstack/catalog-frontend`: `View` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/command-backend`: `clearRegistry` (function) is removed; it had no caller.
  - `@checkstack/command-backend`: `unregisterSearchProvider` (function) is removed; it had no caller.
  - `@checkstack/command-common`: `CommandContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/dashboards-backend`: `DashboardBlockDefinition` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/dashboards-common`: `DashboardsContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/dashboards-common`: `SetHomePinsInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/dashboards-common`: `WIDGET_PANEL_SPEC` (const) is removed; it had no caller.
  - `@checkstack/dashboards-common`: `WidgetPanelOptions` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/dependency-common`: `AffectedUpstream` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/dependency-common`: `DependencyContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/gitops-common`: `DeletionPolicy` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/gitops-common`: `EntityMetadata` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/gitops-common`: `GitOpsContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/gitops-common`: `KindDeprecation` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/gitops-common`: `KindExample` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/gitops-common`: `KindReference` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/healthcheck-common`: `AssertionCounts` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/healthcheck-common`: `CollectorAssertions` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/healthcheck-common`: `CollectorScriptTestInputDto` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/healthcheck-common`: `CollectorScriptTestResultDto` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/healthcheck-common`: `CreateAndAssignHealthCheck` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/healthcheck-common`: `GetBulkSystemHeartbeatOutput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/healthcheck-common`: `HealthCheckContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/healthcheck-common`: `SystemBinding` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/healthcheck-common`: `TestNowInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/healthcheck-common`: `TimingPhase` (interface) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/healthcheck-common`: `ValidateConfigurationResult` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/healthcheck-common`: `buildRunTimingPhases` (function) is removed; it had no caller.
  - `@checkstack/healthcheck-common`: `hasGranularTimings` (function) is removed; it had no caller.
  - `@checkstack/healthcheck-common`: `systemHealthCollapseKey` (const) is removed; it had no caller.
  - `@checkstack/incident-common`: `BulkIncidentActionStatus` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/incident-common`: `BulkIncidentIdsInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/incident-common`: `BulkResolveIncidentsInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/incident-common`: `DeleteIncidentUpdateInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/incident-common`: `IncidentContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/incident-common`: `IncidentStatusSlot` (const) is removed; it had no caller.
  - `@checkstack/incident-common`: `LinkIncidentProblemsInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/incident-common`: `ListIncidentsInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/incident-common`: `UnlinkIncidentProblemInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/incident-common`: `incidentHealthOverrideToKind` (function) is removed; it had no caller.
  - `@checkstack/incident-common`: `incidentSeverityLabelOrRaw` (function) is removed; it had no caller.
  - `@checkstack/incident-common`: `incidentStatusToKind` (function) is removed; it had no caller.
  - `@checkstack/integration-common`: `ConnectionSummary` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/integration-common`: `CreateConnectionInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/integration-common`: `IntegrationContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/integration-common`: `UpdateConnectionInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/k8s-events-common`: `K8sEventList` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/k8s-events-common`: `K8sEventsPublicConfig` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/k8s-events-common`: `K8sObjectReference` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/logstream-common`: `ListPatternAlertsInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/logstream-common`: `ListPatternAlertsResult` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/logstream-common`: `ListPatternsAcrossStreams` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/logstream-common`: `ListPatternsAcrossStreamsResult` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/logstream-common`: `ListServiceNames` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/logstream-common`: `LogStreamConfigInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/logstream-common`: `LogStreamId` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/logstream-common`: `LogstreamContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/logstream-common`: `SearchEventsAcrossStreamsResult` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/logstream-common`: `SeverityBucketsAcrossStreams` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/logstream-common`: `SeverityBucketsAcrossStreamsResult` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/logstream-common`: `SeverityPatternOverride` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/maintenance-common`: `BulkCloseMaintenancesInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/maintenance-common`: `BulkMaintenanceActionStatus` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/maintenance-common`: `BulkMaintenanceIdsInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/maintenance-common`: `DeleteMaintenanceUpdateInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/maintenance-common`: `ListMaintenancesInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/maintenance-common`: `MaintenanceContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/maintenance-common`: `MaintenanceStatusSlot` (const) is removed; it had no caller.
  - `@checkstack/metricstream-common`: `ListLabelKeysResult` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/metricstream-common`: `ListLabelValuesResult` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/metricstream-common`: `ListMetricNamesAcrossStreams` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/metricstream-common`: `ListMetricNamesAcrossStreamsResult` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/metricstream-common`: `ListMetricNamesResult` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/metricstream-common`: `ListMetricSeriesResult` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/metricstream-common`: `MetricStreamConfigInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/metricstream-common`: `MetricstreamContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/navigation-common`: `NavigationContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/notification-backend`: `escapeTelegramMarkdownV2` (function) is removed; it had no caller.
  - `@checkstack/notification-common`: `CreateTeamChannelInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/notification-common`: `FollowMode` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/notification-common`: `IdentityCoverage` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/notification-common`: `IdentityLoginStatus` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/notification-common`: `IdentityStatus` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/notification-common`: `LinkedChatAccount` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/notification-common`: `NOTIFICATION_COUNT_CHANGED` (const) is removed; it had no caller.
  - `@checkstack/notification-common`: `NotificationTargetResourceRecord` (interface) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/notification-common`: `RetentionSettings` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/pluginmanager-common`: `PluginManagerContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/problems-common`: `ListProblemsQuery` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/problems-common`: `ProblemEvent` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/problems-common`: `ProblemLink` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/problems-common`: `ProblemRetentionSettings` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/problems-common`: `ProblemsContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/queue-common`: `ListJobsInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/queue-common`: `ListJobsResultDto` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/queue-common`: `QueueContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/queue-common`: `QueueLagStatus` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/queue-common`: `QueueStatsDto` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/queue-common`: `StatsScope` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/queue-common`: `queueLagToKind` (function) is removed; it had no caller.
  - `@checkstack/satellite-common`: `AuthFailedMessage` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/satellite-common`: `AuthenticateMessage` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/satellite-common`: `AuthenticatedMessage` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/satellite-common`: `CapabilityConfigMessage` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/satellite-common`: `CapabilitySecretResponseMessage` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/satellite-common`: `ConfigSecretsMessage` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/satellite-common`: `ConfigUpdatedMessage` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/satellite-common`: `CreateSatellite` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/satellite-common`: `HeartbeatMessage` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/satellite-common`: `RefreshScriptPackagesMessage` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/satellite-common`: `RequestConfigSecretsMessage` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/satellite-common`: `RequestRunSecretsMessage` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/satellite-common`: `RequestScriptPackageBlobMessage` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/satellite-common`: `RequestScriptPackageManifestMessage` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/satellite-common`: `RunSecretsMessage` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/satellite-common`: `SatelliteContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/satellite-common`: `SatelliteRunResult` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/satellite-common`: `ScriptPackageBlobMessage` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/satellite-common`: `ScriptPackageManifestMessage` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/satellite-common`: `ShutdownMessage` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/satellite-common`: `StrategyErrorMessage` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/script-packages-backend`: `resolveResolutionRootForHost` (function) is removed; it had no caller.
  - `@checkstack/script-packages-common`: `AuditReport` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/script-packages-common`: `GetPackageVersionsInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/script-packages-common`: `GetPackageVersionsOutput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/script-packages-common`: `PackageTypeFile` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/script-packages-common`: `SCRIPT_PACKAGES_CHANGED_SIGNAL` (const) is removed; it had no caller.
  - `@checkstack/script-packages-common`: `SandboxPolicyChangedPayload` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/script-packages-common`: `ScopedRegistry` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/script-packages-common`: `ScriptPackagesChangedPayload` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/script-packages-common`: `ScriptPackagesContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/script-packages-common`: `SdkTypesResponse` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/script-packages-common`: `SearchPackagesInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/script-packages-common`: `SearchPackagesOutput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/script-packages-common`: `SetRegistryConfigInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/script-packages-common`: `migrationStatusToKind` (function) is removed; it had no caller.
  - `@checkstack/secrets-common`: `SecretEnvMapping` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/secrets-common`: `SecretsChangedPayload` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/secrets-common`: `SecretsContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/secrets-common`: `SetBackendConfigInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/secrets-common`: `TestBackendInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/secrets-common`: `TestBackendResult` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/signal-common`: `ClientToServerMessage` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/signal-common`: `SignalChannel` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/slo-common`: `BurnRateThresholds` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/slo-common`: `SloAttributionEntry` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/slo-common`: `SloContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/slo-common`: `deriveSloSignals` (function) is removed; it had no caller.
  - `@checkstack/status-page-common`: `DividerDto` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/status-page-common`: `StatusPageBlockInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/status-page-common`: `StatusPageLayoutInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/telemetry-common`: `CountAcrossStreams` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/telemetry-common`: `CountAcrossStreamsResult` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/telemetry-common`: `LOG_TO_METRIC_SOURCE_TYPE_ID` (const) is removed; it had no caller.
  - `@checkstack/telemetry-common`: `LOG_TO_TRACE_SOURCE_TYPE_ID` (const) is removed; it had no caller.
  - `@checkstack/telemetry-common`: `StreamCountEntry` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/telemetry-common`: `TELEMETRY_RECORD_SCHEMAS` (const) is removed; it had no caller.
  - `@checkstack/telemetry-common`: `TelemetryContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/telemetry-common`: `TelemetryCounterKind` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/telemetry-common`: `TelemetryMetricType` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/telemetry-common`: `TelemetryPullBatch` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/telemetry-common`: `TelemetryPullStatusEntry` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/telemetry-common`: `TestExistingSource` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/telemetry-common`: `TestSourceConfigInline` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/telemetry-common`: `chunkSystemIdsForStatusLookup` (function) is removed; it had no caller.
  - `@checkstack/telemetry-common`: `isEmptySignalsFilters` (function) is removed; it had no caller.
  - `@checkstack/telemetry-common`: `mergeLinkedStreamStatuses` (function) is removed; it had no caller.
  - `@checkstack/telemetry-common`: `normalizedSpanToWire` (function) is removed; it had no caller.
  - `@checkstack/theme-common`: `ThemeContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/tips-common`: `DismissedTip` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/tips-common`: `LocalTipId` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/tips-common`: `TipsContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/tips-common`: `WELCOME_MIN_CHAPTERS` (const) is removed; it had no caller.
  - `@checkstack/tracestream-common`: `GetStreamOverview` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/tracestream-common`: `ListServicesAcrossStreams` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/tracestream-common`: `ListServicesAcrossStreamsResult` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/tracestream-common`: `SatelliteSpanEvent` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/tracestream-common`: `SatelliteTraceBatch` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/tracestream-common`: `SearchTracesAcrossStreamsResult` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/tracestream-common`: `TracestreamContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/triage-common`: `CreateWallLinkInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/triage-common`: `GetMyTasksInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/triage-common`: `SearchWallLinkSystemsInput` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/triage-common`: `TriageContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/triage-common`: `TriageOwnerTeam` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/triage-common`: `WallLinkSystemOption` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/usage-reporting-common`: `UsageReportCategory` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/usage-reporting-common`: `UsageReportingContract` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/usage-reporting-common`: `UsageSection` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/usage-reporting-common` (`./report`): `UsageReportCategory` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.
  - `@checkstack/usage-reporting-common` (`./report`): `UsageSection` (type) is removed; it had no importer. Derive the type from its schema (`z.infer<typeof ...Schema>`) or contract where you need it.

- fe5dedc: Declare access with `defineResource` / `defineAccessRule`. The hand-listed `*AccessRules` arrays are gone; the `*Access` and `*ResourceTypes` exports keep their names and values, and every rule id and resource type string is unchanged.

  BREAKING CHANGES:

  - The `<plugin>AccessRules` array exports are removed from every listed package. Register the plugin's resource with `env.registerResource(<plugin>Resource)`, or pass `flattenAccessRules(<plugin>Access)` to `env.registerAccessRules` for plain rules.
  - The `isDefault` field on access rules is removed; use a `view` capability.

- fe5dedc: Remove every platform -> domain package dependency and add `bun run check:dependency-direction` (wired into PR checks) so it cannot regress.

  - satellite-backend no longer imports healthcheck-backend / healthcheck-common: it owns `satelliteCheckBridgeExtensionPoint` (assignments, result ingest, config secrets) which healthcheck-backend fills. satellite-common now owns its result wire schema (`SatelliteRunResultSchema`); a parity test in healthcheck-backend keeps it identical to the canonical run result.
  - automation-backend no longer imports healthcheck-common: it owns `automationHealthStateExtensionPoint`, filled by healthcheck-backend.
  - ai-backend no longer imports catalog-common: `aiSystemScopeExtensionPoint` (filled by catalog-backend) supplies the system access rules, and the `SystemSignal` shapes now live in triage-common (catalog-common re-exports them).
  - notification-frontend and automation-frontend no longer import catalog-common: catalog-frontend fills its own browse boundary and system tab slots; `BulkSubscriptionStatusProvider` takes a generic `resources` prop.

  BREAKING CHANGES:

  - The unused service procedures `getAssignmentsForSatellite` and `ingestSatelliteResult` are removed from the healthcheck contract (the satellite bridge replaces them).
  - `HealthCheckStatusSchema`, `RunTimingsSchema` and `HealthCheckRunResultSchema` are now the satellite-common schemas (same shape).
  - `BulkSubscriptionStatusProvider` props changed from `systemIds` / `groupIds` to `resources`.
  - The automation dispatch dependency `healthCheckClient` is now `healthStateProvider`.
  - `@checkstack/automation-frontend` no longer contributes the system hub Automations tab (catalog-frontend does).

- fe5dedc: Replace the two options-resolver slots with `field.resource` and the one `OptionsResolverSlot`. Config fields that hold the id of a system, health check, incident, maintenance, dependency or stream now render the caller-scoped resource picker, so a picker only offers what the signed-in user may read and keeps a selection that is no longer visible. User, trace service and span, log pattern and variable, metric name and label, and automation state lists are typed `defineOptionsResolver` references contributed once through `OptionsResolverSlot`; the health-check editor hands them the strategy config as form host values. Stored configs are unchanged.

  BREAKING CHANGES:

  - `AutomationOptionsResolverSlot` and `AutomationOptionsResolverContext` are removed from `@checkstack/automation-common`. Contribute options lists through `OptionsResolverSlot` (`@checkstack/frontend-api`); entity link builders take `AutomationEntityLinkContext`. `AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER` is now a `defineOptionsResolver` reference.
  - `HealthCheckConfigOptionsResolverSlot` and `ConfigOptionsResolverContext` are removed from `@checkstack/healthcheck-frontend`. Contribute through `OptionsResolverSlot` and read the strategy config from `hostValues`.
  - `CATALOG_SYSTEM_OPTIONS_RESOLVER`, `HEALTHCHECK_CONFIGURATION_OPTIONS_RESOLVER`, `INCIDENT_OPTIONS_RESOLVER`, `MAINTENANCE_OPTIONS_RESOLVER`, `DEPENDENCY_OPTIONS_RESOLVER` and the stream `*_STREAM_OPTIONS_RESOLVER` constants are removed. Declare the field as `field.resource({ type, action })` or `"x-resource": { type, action }` with the owner's resource type.
  - The other stream resolver constants (`TRACESTREAM_SERVICE_OPTIONS_RESOLVER`, `LOGSTREAM_PATTERN_OPTIONS_RESOLVER`, `METRICSTREAM_METRIC_NAME_OPTIONS_RESOLVER`, ...) are now `defineOptionsResolver` references; use `.id` in a raw `"x-options-resolver"` hint.
  - `STREAM_OPTIONS_RESOLVER` is no longer exported from `@checkstack/tracestream-backend` and `@checkstack/logstream-backend`, nor `PATTERN_OPTIONS_RESOLVER` from `@checkstack/logstream-backend`.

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

- fe5dedc: Health checks are the first problem kind. A failing check opens one problem per check x system x environment (an env-less run is its own problem; the system rollup never opens one), and every failure and recovery notification goes through the problems outbox, idempotent and linking to the `/problems/:id` permalink. The problem page shows the failing run, each collector's error and failed assertions, then (at open) next to now.

  The dead "healthy after N successes" threshold is replaced by a per-assignment recovery time: Automatic (twice the interval, between 2 and 30 minutes) or Custom (1 minute to 24 hours), in the editor's Thresholds panel, GitOps (`recoverySeconds`), `associateSystem` / `createAndAssign` and `healthcheck.propose` (validated in the dry run).

  Existing installs: migration 0025 adds `system_health_checks.recovery_seconds`, turns a stored `healthy.minSuccessCount` of N >= 2 (consecutive mode) into (N - 1) x interval seconds clamped to 60..86400 and rewrites stored thresholds to version 2 without the `healthy` block. Follows of health checks and systems keep working unchanged (same alert type and targets). Notifications are now sent per problem: a check flipping inside its recovery time no longer sends a message per flip.

  BREAKING CHANGES:

  - `healthy` is removed from `ConsecutiveThresholdsSchema` and `DEFAULT_STATE_THRESHOLDS`. Use the assignment's `recoverySeconds` instead; stored configs are migrated.
  - `getSystemAssociations` and `getConfigurationAssignments` return `recoverySeconds` (null = Automatic).
  - The direct health-state notification path (`notifyStateChange`, `notification-policy`, `health-notification-content`) is removed; health-check messages come from the problems platform. Maintenance and incident silencing now apply through problems mute sources.
  - The health status cache keys env-less slices as `status:<system>:none` and the rollup as `status:<system>:all`, so the two can no longer collide.

- fe5dedc: A health-check strategy's `category` is now required and is one of the platform's well-known `StrategyCategory` ids; the platform owns each category's label and order.

  BREAKING CHANGES:

  - `HealthCheckStrategy.category` is required. `categoryLabel` and custom (non-`StrategyCategory`) categories are removed; `categoryLabel(...)` derivation is gone and `describeStrategyCategory` takes a `StrategyCategory`.
  - `collectorItemLabels` no longer falls back to a raw collector id: an unknown item reads "Unknown check item". Explained rules carry `field`, `fieldLabel`, `symptom`, `actual`, `expected` and `failing`.
  - New `getDefinitionNames` procedure (display names of collectors, check types and result fields), and shared story link helpers (`HEALTH_STORY_LINK_NAMESPACE`, `healthRunLinkId`, `parseHealthRunLinkId`).

- fe5dedc: A registration-time input-bounds audit replaces the 12 generated per-package `input-bounds.test.ts` files. Every string and array in a contract procedure input must be bounded: the plugin manager checks it at boot in development and test (`validateContractInputBounds`, like `enforceConfigBounds`), `bun run check:input-bounds` runs it over every `*-common` contract and is part of `bun run check`, and `auditContractInputBounds` is exported from `@checkstack/common`. The tests that pin exact limits and defaults (healthcheck, incident, maintenance, slo, anomaly and satellite list windows) stay.

  The audit found about 80 unbounded inputs, now bounded (automation definitions, script test env maps, the plugin install source, notification registration and delivery schedule fields, sandbox network allow list, status page theme, telemetry bindings, link URLs, service-only auth inputs and more). `signal-backend` asks `auth.filterUsersByAccessRule` in chunks of 1000 ids to stay within the new bound.

  BREAKING CHANGES:

  - An input that used to pass with an oversized string or array (for example a link URL over 2000 characters, an automation condition list over 200 entries, a plugin source field over its limit) is rejected with `BAD_REQUEST`. Stored data is not affected: only the contract inputs are validated.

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

- fe5dedc: @checkstack/healthcheck-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

  BREAKING CHANGES:

  - Moved to `@checkstack/healthcheck-common/host`, which is for the platform only: `isUnresolvedConfigSecret`, `strategyCategoryProblem`.
  - No longer exported, because no plugin used them: `ASSERTION_ACTUAL_MAX_LENGTH`, `BUILT_IN_RESULT_VIEWER_IDS`, `HEALTHCHECK_SIGNAL_SOURCE_ID`, `HEALTH_STATUS_COLUMNS`, `LeanRun`, `MAX_HEARTBEAT_WINDOW_MS`, `RUN_TIMING_PHASE_LABELS`, `RUN_TIMING_PHASE_ORDER`, `RunTimings`, `RunTimingsSchema`, `STRATEGY_CATEGORY_META`, `bucketValue`, `checkKind`, `checkToSeries`, `collectorItemLabels`, `describeRetention`, `diagramMatchesStrategy`, `everyInterval`, `isEnvSliceEffective`, `isSecretReference`, `itemEntries`, `metricUnit`, `omissionTileText`, `orderedCollectorEntries`, `outcomeState`, `resolveSystemRowStatus`, `runsLocally`, `selectEffectiveEnvKeys`, `selectorForSource`, `systemRowDetail`, `systemRowLabel`, `typedRuleValue`.
  - Read whether a stored secret is set with `isHealthcheckSecretMarker`.

  Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.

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

- fe5dedc: BREAKING CHANGES:

  - `healthcheck.getConfiguration`, `healthcheck.getRunById` and `healthcheck.getRunCaptures` answer an explicit `null` for a missing or unreadable record instead of an empty response body (like `catalog.getSystem`). Their output types are now `T | null` instead of `T | undefined`: clients that compared the result to `undefined` must check for `null` (or use a falsy check). A guard fails when a `get*` or `find*` procedure declares an optional output.

  Fix: `healthcheck.updateConfiguration` silently dropped unknown strategy and collector config fields (create already rejected them). An update that changes the strategy config or the collector list is now validated against the same strict schemas as a create and refused with a BAD_REQUEST naming the unknown key. Edits that touch neither (rename, pause, interval) are not re-validated. The delete and disassociate docs now state that they succeed for a missing target.

- fe5dedc: The remaining fixed-id settings pairs move to `defineSettings`: notification retention, platform registration, MCP OAuth, the health-check notification defaults, the global sandbox default, the secrets backend and Vault configs, and the active queue and cache pointers. Persisted config ids, versions and encrypted secrets are unchanged, so every stored row keeps loading (`scripts/settings-stored-rows.test.ts` loads an old-shape row for each set). Raw `ConfigService` stays only for rows addressed by a dynamic id (per strategy, user or connection).

  - `SettingsService.find(def)` and `findRedacted(def)` return `undefined` for a row that was never saved (`get` still returns the default).
  - `defineSettings` takes `readScope: "type"` for a read that team-scoped users may use while only a global rule writes; generated redacted outputs keep their defaults.
  - `toJsonSchema` and `toInputJsonSchema` live in `@checkstack/common` (still re-exported by `@checkstack/backend-api`).
  - New `SettingsForm` in `@checkstack/ui` renders a plain settings section from the definition (the notification retention and the sign-in registration sections use it).

  BREAKING CHANGES:

  - `auth.getRegistrationSchema` and `notification.getRetentionSchema` are removed; render the form from the settings schema (`SettingsForm`).
  - `auth.setRegistrationStatus`, `auth.setMcpOAuthSettings`, `notification.setRetentionSettings` and `healthcheck.setPlatformNotificationDefaults` return the saved settings instead of `{ success }` or nothing.
  - `readGlobalSandboxDefault`, `writeGlobalSandboxDefault` and `createSandboxPolicyService` take `settings` instead of `configService`; `globalSandboxDefaultConfig`, `backendConfigVersioned` and `vaultConfigVersioned` are replaced by `globalSandboxDefaultSettings`, `backendConfigSettings` and `vaultConfigSettings`; `createBackendConfigStore` and `createVaultConfigStore` take `settings`.
  - `HealthCheckService` takes a `SettingsService` as its fourth constructor argument (was `ConfigService`), and the health-check router option `configService` is now `settings`.

- fe5dedc: **Test now** and a saved run decide health through the same code. `decidingRules` in `@checkstack/healthcheck-common` combines the rules a check item derives from its own steps, the rules somebody wrote and the default rules of its type, for a run, for a test and for the editor's live grading. Before, a multi-step check could show "Passed" in a test and be Down once saved.

  New: `stepTimeNotes` says when steps may take longer than the whole check. `readinessText` in `@checkstack/satellite-common` says why a location cannot run a check type, with the location's name in it.

  BREAKING CHANGES:

  - A health check strategy declares `connectionIsTheCheck` (does connecting alone test something?) and `example` ("a DNS record", to follow "for example"). The strategy DTO carries both.
  - A strategy's `readiness()` answers `{ ready: false, code: "missing" | "unsafe", needs, reason }`. `needs` is the missing thing as a noun ("browser"). Screens build their sentence with `readinessText` instead of showing `reason`.
  - A template can name its own group in `category` when it does not belong to its strategy's.

- fe5dedc: Remove the legacy system-signals surface (replaced by `triage.getIssues` and the triage issue sources).

  BREAKING CHANGES:

  - `@checkstack/catalog-common`: removed `SystemSignalsSlot` and `SystemSignalsSlotContext` (slot id `plugin.catalog.system-signals`), together with every in-tree filler and registration. Nothing rendered the slot since Home and the System health widget moved to `triage.getIssues`. Third-party plugins must drop their `createSlotExtension(SystemSignalsSlot, ...)` and contribute a `TriageIssueSource` from the backend instead (`triageIssuesExtensionPoint` in `@checkstack/triage-backend`).
  - `@checkstack/ai-backend`: removed `systemSignalsExtensionPoint`, `SystemSignalsExtensionPoint`, `SystemSignalsContributor`, `SystemSignalsContribution`, `createGatedSystemSignalsContributor`, `mergeSystemSignalsMaps`, `collectSystemSignals`, `createSystemIssuesTool`, `toSystemIssuesOutput`, `SystemIssuesInputSchema`, `SystemIssuesOutputSchema` and their input/output types, and the triage adapter for them (`draftsFromLegacyMap`, `LegacySystemSignalsContributor`, `LegacySystemSignalsMap`). Contribute a `TriageIssueSource` to triage instead. The `system_issues` AI tool keeps its name but is the projection of `triage.getIssues` and returns triage's result shape (`groups` per system with `issues`, plus `checkedSources`, `inaccessibleSources` and `failedSources`). `createSystemAccessResolver` and `principalGrantedRuleIds` stay.
  - `@checkstack/telemetry-frontend`: removed `useLinkedStreamSignals` (and `UseLinkedStreamSignalsOptions`). `@checkstack/healthcheck-common`: removed `deriveHealthcheckSignals`. Their only consumers were the removed fillers. The `SystemSignal` / `SystemSignalsMap` value types and the other shared signal derivers stay.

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

- fe5dedc: Health-check and satellite extension contracts frozen for 1.0.

  BREAKING CHANGES:

  - The health-check contracts moved from `@checkstack/backend-api` to `@checkstack/healthcheck-backend-api` (no re-export): `HealthCheckStrategy`, `HealthCheckStrategyBase`, the collector contract and registry types, `VersionedAggregated` and the aggregation helpers, `baseStrategyConfigSchema`, both extension points. `backend-api` no longer depends on `healthcheck-common`; the dependency-direction guard now models a foundation layer (backend-api, frontend-api, common, ui) that may not depend on domain packages.
  - `coreServices.healthCheckRegistry`, `coreServices.collectorRegistry` and the matching `RpcContext` fields are gone. The health-check plugin owns the registries: use `healthcheckServices.healthCheckRegistry` / `healthcheckServices.collectorRegistry`. The registry service resolves qualified ids only. The plugin manager has no health-check uninstall special case; the owned-registry sweep removes contributions.
  - Object arguments: `createClient({ config, signal })`, `connect({ config, signal })`, `mergeResult({ existing, run })`, `mergeAverage|Rate|Counter|MinMax({ existing, ... })`, `merge*States({ a, b })`, `mergeAggregatedStates({ a, b })`, `getCollectorsForPlugin({ pluginId })`. `ConnectedClient.close()` is async (awaited within a 5 s window). `HealthCheckClientOptions` and `HealthCheckResult` are removed.
  - `CollectorResult.error` is `string | CollectorFailure`. `HealthCheckStrategy.category` is an open string with `categoryLabel`; the strategy DTO carries `category`, `categoryLabel`, `categoryOrder` (no closed enum). `setupInstructions` is `Text`. Strategy and collector DTOs carry registry metadata; collectors may declare `requiresCapabilities`. Extension-point `register()` returns `{ dispose() }`.
  - Satellite: plugins are discovered through `checkstack.satellite: true` in `package.json` (not by directory name); capability kinds are qualified (`logstream.forward`, `metricstream.forward`, `tracestream.forward`, `telemetry.pull`) and handlers declare `payloadVersion`; the wire carries optional protocol and payload versions; the check bridge is a single-owner extension point. The advertised satellite capability `telemetry-pull` (stored on the satellite row) is unchanged, so no data migration is needed.
  - `healthcheck.check.completed` / `.failed` hook `timestamp` is an ISO-8601 UTC string.

- fe5dedc: A plugin can show its own logo without a core edit (H12).

  BREAKING CHANGES:

  - New `PluginIcon = IconName | { svg: string } | { url: string }`, `pluginIconSchema`, `sanitizeSvg({ svg })` and `isAllowedIconUrl({ url })` in `@checkstack/common`. `RegistryDefinition.icon`, `registryMetaDtoSchema.icon` and every registry, strategy, provider, kind, flow-node, problem-kind, AI tool and automation outcome `icon` field widen from the closed lucide/brand name (or a bare string) to `PluginIcon`; code that read these fields as an icon NAME must handle `{ svg }` / `{ url }` (render with `DynamicIcon`).
  - `DynamicIcon` (`@checkstack/ui`) now takes a `PluginIcon`; `{ svg }` is sanitized and rendered inline, `{ url }` as an `<img>`. `ActionCard`, `ConnectorTypePicker`, `ProviderCard` and `ProviderTypeIcon` icon props are `PluginIcon`.
  - The wire schema of the affected `icon` fields changed from a string to a string-or-object union; `api-snapshots` were regenerated with `--accept-breaking` (RC phase).

- fe5dedc: Slot contracts are frozen for 1.0: slots live in the owning `*-common` package, ordering has one vocabulary, authoring helpers mint ids one way, and options resolvers return pages.

  BREAKING CHANGES:

  - `HealthCheckDiagramSlot`, `HealthCheckDiagramSlotContext`, `TypedAggregatedBucket`, `createDiagramExtensionFactory` and `diagramMatchesStrategy` moved from `@checkstack/healthcheck-frontend` to `@checkstack/healthcheck-common` (no re-export).
  - `SubjectKindSlot`, `SubjectKindMetadata`, `SubjectKindRenderer`, `FollowDetailsSlot`, `followDetails`, `FollowDetailsMetadata` and `FollowDetailsComponent` moved from `@checkstack/notification-frontend` to `@checkstack/notification-common`. `SubjectKindRenderer.label` is `Text`, its `icon` is a component taking `className`.
  - `TeamDetailSectionsSlot`, `TeamDetailSectionContext`, `SignInMethodSlot` and `SignInMethodContext` moved from `@checkstack/auth-frontend` to `@checkstack/auth-common`.
  - Ordering: `priority` is `order` (lower first) in every slot metadata type (`SlotOrdering`); `rank` is `precedence` (higher wins) in `ResultViewerSlot` metadata; `SystemActionMetadata.priority` is split into `order` (menu position) and `precedence` (primary candidate, higher wins). Every metadata type now extends `SlotOrdering`.
  - `defineStatusWidgetRenderer`, `defineStatusWidgetEditorPart`, `defineDashboardDataSource`, `defineDashboardVisualization`, `defineProblemEvidenceRenderer` and `defineFlowNodeEditor` take `scope: extensionScope(pluginMetadata)` (a local id; the scope prefixes it with the plugin id) instead of `pluginMetadata` / a full id / positional arguments. `defineProblemEvidenceRenderer({ scope, kind, component })` mints `<pluginId>.problem-evidence.<kindId>` (it was `problems.evidence.<kindId>`).
  - `StatusWidgetManageLink.label` and `DashboardVisualizationMetadata.newPanelTitle` are `Text`.
  - Options resolvers return `OptionsPage` (`{ items, nextCursor?, truncated? }`) and receive `query`, `cursor`, `limit` and `signal`; the `@checkstack/ui` `OptionsResolver` takes an optional request and may return an array or a page. Pickers search on the server for a partial list and offer "Load more".

- fe5dedc: Label-like fields of slot metadata, IA nodes, settings groups and field hints are now `Text` (a plain string or a `defineMessages` ref), so a translation provider can be added after 1.0 without another definition change. Readers resolve with `resolveText` / `useText`.

  BREAKING CHANGES:

  - `@checkstack/common`: `IaLevel1Node.label`, `IaSettingsSection.label`, `SettingsGroupMeta.label` and the return type of `iaNodeLabel()` are `Text` (were `string`). `FieldUi.label/description/placeholder` and `FieldHelp.summary/details/example` are `Text`. The served JSON Schema keeps resolved strings; a message ref also records its key in the new `x-messages` hint.
  - `@checkstack/catalog-common`: `SystemTabMetadataBase.label`, `SystemTabEmptyState.title/description`, `SystemTabGlobalLink.label`, `SystemTabSectionMetadata.title`, `SystemActionState.label` and the `title` of the system settings and rail section slots are `Text`.
  - `@checkstack/healthcheck-common`: `EditorSavePart.label` and the `label` of `useEditorPartRegistration` are `Text`.
  - `@checkstack/triage-common`: `WallLinkViewMetadata.label` is `Text`.
  - `@checkstack/telemetry-common`: `SignalsExplorerTab.label` and `StreamSystemLinksSlotContext.title/description` are `Text`.
  - A plugin that reads these fields and renders them as a React child must call `resolveText(value)` first.

### Minor Changes

- fe5dedc: Access redesign wave 2: capabilities and operate rules for the domain plugins.

  - Each plugin now exports `<plugin>Capabilities` (catalog, healthcheck, dependency, anomaly, slo, triage) and registers them with `env.registerCapabilities`.
  - New operate rules: `healthcheck.healthcheck.operate` (pause and resume checks), `anomaly.anomaly_feed.operate` (suppress and unsuppress anomalies) and `triage.issues.operate` (acknowledge issues). The latter replaces `triage.acknowledgement.manage`.
  - Pause, resume, suppress, unsuppress, acknowledge and unacknowledge no longer need manage access to the system; read access to the system is enough.
  - `healthcheck.getSystemAssociations` and `getBulkAssignedHealthCheckCounts` need only the health status rule. Check configuration payloads still need configuration read.
  - `anomaly.getAnomalyConfig` and `getAnomalyAssignmentConfig` need health check configuration read.
  - `dependency.listDependencies` is public: the dependency map is part of "View dependencies" and works for guests that hold it. `dependency.map.read` is deprecated and no longer enforced.
  - `triage.getIssues` and `getIssueCount` are public: guests holding "View issues" see current issues of non-private systems, without detail text, owners, acknowledgements or snoozes.

- fe5dedc: Add `meta.docs` (summary, description, side effects, errors) to procedures so the API reference, OpenAPI document and SDK explain every endpoint.
- fe5dedc: Push checks report every missed or failed job.

  - A push check is Down after the first failed or missed run, because the next one may be a day away. Set thresholds on the check to wait for more. This changes push checks that use the default thresholds.
  - The ping URL is kept while the catalog does not answer and while the check is paused on one system.
  - A new start call no longer extends the time of a run that never finished.
  - A changed schedule applies to the next expected call at once.
  - A call with characters the database cannot store is accepted and cleaned.
  - When a failure was stored but its problem could not be opened, the retry opens it.
  - Check types can declare their own default thresholds (`defaultStateThresholds`).

- fe5dedc: Uptime and run statistics are correct over long ranges, and old results are cleaned up.

  - Uptime over 30 or 90 days counts the hourly and daily summaries too. Before, it only saw the raw runs of the last 7 days.
  - Statistics are counted in the database, so a long range no longer loads every run into memory.
  - The 95th percentile of the latency covers every run of the window. It is left out where only daily summaries are left (after 30 days by default), because they cannot give it.
  - `getBulkRunStats` takes `percentiles: false` to leave the 95th percentile out, which is faster for many systems.
  - Runs without a latency no longer lower the average latency, except where only daily summaries are left.
  - Runs of a satellite have their own hourly summary instead of being mixed into the local one. Summaries stored before the upgrade cannot be split.
  - An interrupted cleanup no longer counts hours twice in the daily summary.
  - Results of checks that are no longer assigned, and of deleted systems, are removed after the default retention times.

- fe5dedc: The status of a check follows its thresholds and what is checked now.

  - A check that waits for more than 100 failed runs in a row can go Down.
  - The system health overview judges by the same runs as the status, so one failing environment or location among many is never missed.
  - The last result of an environment that the system has left no longer keeps the system unhealthy. When a system leaves an environment, or the environment is deleted, its status, downtime and automations follow within seconds, not at its next run. The left environment itself is no longer reported as down either, so an automation that waits on that environment does not fire.
  - Thresholds that can never be reached (more failures than the window holds, or more than 10,000 in a row) are refused by the API, GitOps and the AI tools, as in the editor. Stored ones keep working and are read as the highest count that can be reached.
  - On databases with a time zone east of UTC, runs stored before the upgrade can lie in the future. They no longer hide newer results; they are moved to just before the next run.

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

- fe5dedc: Add the `imageOmitted` capture section and the shared image-capture limits (`CAPTURE_IMAGES_MAX_COUNT`, `CAPTURE_IMAGES_MAX_BYTES`, `IMAGE_OMISSION_REASONS`, `ImageOmissionSchema`), so the producer's budgets and the run store's cap read the same numbers and a missing picture always carries a reason. The run envelope turns an omitted image into a placeholder body section.
- fe5dedc: A plugin can contribute templates to a strategy it does not own with `healthCheckTemplateExtensionPoint`, and a template item can carry its own starting `assertions` (the editor seeds them instead of the collector defaults). `@checkstack/test-utils-backend` gains `describeItOptIn` for suites that need a heavy opt-in compose service, and the compose stack gains a drifted second CoreDNS and an opt-in k3s profile.
- fe5dedc: Platform support for multi-step collectors.

  - `CollectorStrategy.compileAssertions({ config, result })`: rules a collector derives from its own config are graded by the stock evaluator ahead of the entry's stored rules, on every path (scheduled run, satellite ingest, Test now).
  - `CollectorStrategy.limitToStep` and the optional `upToStep: { collectorEntryId, stepId }` input of `testNow` run a multi-step collector only up to a step ("Run up to this step").
  - `execute` receives `registerSecretValue`: a value a collector learns during the run (an extracted token) joins the run's secrets and is masked from stored results, captures and messages.
  - New result-field meta `x-uncaptured` keeps an ephemeral field out of the run capture; a guard test requires it to be `x-ephemeral` too.
  - `isSensitiveHeaderName` and `MASKED_HEADER_VALUE` moved to `@checkstack/healthcheck-common` so plugins mask traces by the same rule as run captures (still re-exported by `healthcheck-backend`).

- fe5dedc: A strategy can declare `readiness()` so a node that cannot run it is listed with `unavailableReason` instead of failing runs silently, and `capabilities.heavy` so every run of an expensive strategy (a browser) takes a slot in the single-flight slow-check lane. Run captures gain an `image` section (field flag `x-capture-images`), shown in the run envelope as a binary body, for per-step screenshots.
- fe5dedc: The health check editor now gives a plugin's field editor inside a check item's config form a host (`useCollectorEditorHost` in `@checkstack/healthcheck-common`): Test now for that item with `runTest({ upToStepId })` and the item's last result values, and the editor's rule rows as `RuleEditor` (with a new `flat` mode that offers rules only). Test now accepts an `upToStep` from the editor, so "Run up to this step" works from a step card.
- fe5dedc: Dashboard wall snapshot readers for health status, health metrics, SLO objectives and metric streams.

  - The pure frame mapping of these dashboard data sources moved from each `*-frontend` into its `*-common` package (health status and metrics, SLO objectives, metric frames) so the server-side readers and the browser draw the same thing.
  - Each backend registers a `DashboardSnapshotReader` that gates the ids a query names (check configurations, objectives, streams) with the link creator's rule or team grants before it reads.
  - Catalog fills `WallLinkEnvironmentPickerSlot` with an environment picker for Home wall links.
  - Not breaking: the moved helpers were internal `dashboards/*.logic` modules of the frontend packages (not package exports); the `*-common` packages now export them.

- fe5dedc: Own the health check editor's plugin contract so peer domain plugins no longer import `@checkstack/healthcheck-frontend`: `HealthCheckEditorSectionSlot`, `AssignmentSettingsSectionSlot`, their context types, `EditorSavePart`, `RegisterEditorPart`, the `useEditorPartRegistration` hook, `healthCheckEditorSectionAnchor` (the `hc-section-<id>` deep-link anchor) and the `useStrategySchemas` hook. Adds `react` as a dependency (hooks over the plugin's own contract, like `triage-common`).
- fe5dedc: The platform notification defaults dialog is rendered by `SettingsForm`. Retention tiers, the recovery time and the check interval (editor and first-check wizard) use the duration input; stored units are unchanged. Threshold run counts show an inline error outside the schema bounds instead of silently clamping.
- fe5dedc: Rule fields must be assertable fields of the collector: each collector's result contract (`defineCollectorResult`) declares them explicitly, and `validateConfiguration`, and so the editor, the `healthcheck.propose` dry run and the GitOps `Healthcheck` kind, reject any other field, an operator that does not fit the field's kind, or a JSONPath on a field that is not JSON, with the path and the fix.
- fe5dedc: Status page widget configs are declared once, with form hints, in the owning plugin's common package (`BannerConfigSchema` and friends in healthcheck-common, `IncidentsConfigSchema` in incident-common, `MaintenanceConfigSchema` in maintenance-common, the content and event-feed schemas in status-page-common).

  - `listWidgetTypes` serves each widget's `configSchema`, `defaultConfig` and `previewFromConfig`.
  - The builder renders every block config with the shared form and contributed editor parts (`defineWidgetEditorPart`, `withWidgetEditorParts`, `StatusWidgetEditorPartSlot`, `defineStatusWidgetEditorPart`); the event-feed scope tree is such a part. Config problems show inline on the block, and the subscriber rate limit is a schema form with an inline error.
  - `updateStatusPage` rejects a layout whose block configs do not fit their widget schemas, with every issue at `draftLayout.<i>.config.<field>`, and the AI dry run validates block configs against the registered widgets (`statusWidgetConfigRegistry`).
  - History windows (`days`, `pastMaxAgeDays`) are duration fields stored in days, as before.

- fe5dedc: The single-procedure AI write tools of catalog, incident, maintenance, healthcheck and automation (create/update/delete system, group, environment, incident, maintenance, health check, automation and so on) are now generated from each procedure's `ai` declaration instead of hand-written. Tool names and effects are unchanged (guarded by `scripts/fixtures/ai-tool-names.json`); the generated tools return the procedure's own output and take their access rules from the contract. Hand-written tools remain for the cross-procedure workflows (`healthcheck.propose`, `automation.propose`, `dashboards.propose`, ...). The workflow tools' names come from new typed `AiToolRef`s exported from `*-common` (`healthcheckAiTools`, `automationAiTools`, `dashboardsAiTools`, `logstreamAiTools`, `aiMemoryTools`). The scaffolded contract no longer sets `operationType`.
- fe5dedc: Add check-level assignment defaults with per-system overrides.

  - A health check can carry `assignmentDefaults` (thresholds, recovery time, locations, environments, notification policy, retention). Every assigned system follows them unless it overrides a setting; a change to the defaults rewrites every following assignment in the same transaction and reschedules it.
  - Assignments record `inheritedFields`. `associateSystem` and `createAndAssign` accept `inherit`, the exact list of settings that follow the defaults; without it a new assignment follows the defaults for every setting it does not name and an existing one keeps its list minus what the call names, so callers that send no `inherit` behave as before.
  - `updateRetentionConfig` with a value overrides; `null` returns the system to the check's default.
  - `getSystemAssociations` and `getConfigurationAssignments` return `retentionConfig` and `inheritedFields`.
  - Migration `0027_little_sinister_six` adds the columns and marks every existing setting that already held the platform default as inherited, so no effective value changes.
  - GitOps: the `Healthcheck` kind takes `assignmentDefaults`; a `System.healthchecks` entry follows the defaults for the fields it leaves out.
  - AI: `healthcheck.propose` accepts `assignmentDefaults`, and the propose and update dry runs summarise the draft with the editor's plain-language review; the update diff describes rule changes in sentences. The onboarding guidance covers rule groups, severity, optional rules, match modes, `expectedType`, check-level defaults and the test-then-assert workflow.
  - `getStrategies` serves each strategy's `icon` and `templates`.
  - A deleted satellite is also removed from check-level defaults.
  - `HealthCheckConfiguration` is now the type inferred from `HealthCheckConfigurationSchema` (it was a hand-written twin that lacked new fields).

- fe5dedc: Health check editor: fixes from the post-build UX review.

  - **What to check** shows only the fields you must fill. Every optional setting of the type and of each check item sits under one **More options** disclosure, grouped by **Check settings** and check item; it names what you changed and opens by itself when a value differs from its default.
  - The test panel grades the sample live with the current rules (the shared `@checkstack/common` assertion evaluator, the same subset the rule editor grades), so the verdict, the rule list and the footer's **Last test** line always agree. What the request did is shown apart as **Request completed** or **Request failed**.
  - The test panel docks beside the page from 1536px and steps aside while a code editor has focus. Narrower, **Test** in the footer opens a non-modal drawer along the bottom, so a picked value can be seen landing as a rule (**Show rule** jumps to it). The test hint can be dismissed.
  - The inline **Test script** panel under a script check item is removed: **Test now** runs scripts with the real context of the system and environment you test as.
  - The section index marks the section you are reading (and the last one at the end of the page) and opens a collapsed section before scrolling to it; a `#hc-section-*` deep link does the same.
  - Save reads **No changes** (disabled) on an unchanged existing check; the footer summary is shortened at a word and expands to a full list. The summary names the runs a day over environments and locations and what each added or changed system sets for itself.
  - Leaving with unsaved changes through an in-app link now asks first, on a new check as soon as a type is picked.
  - Resuming a paused check applies without a confirm, and the paused banner offers **Resume**. The breadcrumb shows the check's name.
  - Type chips are one tab stop with arrow-key navigation (focus moves, Enter or Space picks), and **More types** is a link outside the radio group. The add-system picker is labelled "Add a system to this check".
  - **Change the platform defaults** opens the notification defaults section of the settings page; the retention summary reads "Built-in data retention".

  `@checkstack/healthcheck-common`: `describeHealthCheckDraft` accepts an optional `runVolume` (`{ runsPerDay, breakdown }`) and appends the runs a day to the schedule line. The "How often" description no longer names the stored unit (the duration hint carries it).

  `@checkstack/auth-frontend`: `ScopedResourcePicker` accepts an `aria-label` for the search field.

- fe5dedc: Add the `healthCheckSettingsPage` descriptor (Settings > Platform > Health checks, gated on `setPlatformNotificationDefaults`) and its routes (`healthChecks`, `healthChecksSection`). Add `healthChecksIndexLegacyTarget` and `healthcheckLegacyRedirects` so `/health-checks?tab=configure` and `/healthcheck/config?tab=configure` lead to `/settings/health-checks`. `@checkstack/common` lists `healthcheck` under the reserved `/settings` mount.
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

- fe5dedc: Rules read the same everywhere, picks of timings suggest a sensible bound, and new rules no longer show errors right away.

  - `ruleSentence`, `ruleSubject`, `readableJsonPath` and `ruleValueText` in `@checkstack/common` are now the one rule-sentence implementation. `describeRule` (editor, review and AI summaries), the pick popover and the result viewer's rules panel all use it. Numbers are never quoted (`Status code is less than 400`). A JSONPath reads as a field (`Field completed in the response body is false`). A multi-value path always says its quantifier.
  - A picked measurement (a duration, size, percentage or number with a unit) suggests `is less than` a rounded headroom bound (`Execution time is less than 60 ms` for 22 ms) instead of equality with one reading. New helpers: `suggestMeasuredBound`, `niceCeiling` and `isMeasuredField`. `suggestRuleForValue` now takes `{ value, field }`.
  - Run outcomes now record the type of the configured value and the rule's match mode (`valueType`, `match` and `index`, all optional). The result envelope's rule outcomes carry `unit`, `match`, `index` and a typed `value`, so the rules panel shows the rule as it was written.
  - The rules panel shows each outcome in one sentence plus what was seen (`Got 200 (number).`), without repeating the rule or saying "mismatch".
  - Group members read in their group's terms, both in the rules panel and in the editor's live verdicts:
    - In a None of group, a member that holds shows as Matched / Matches (counts against), and one that does not as Did not match / Does not match. Both are neutral.
    - A miss inside a passing Any of group is not flagged.
  - The rule editor keeps a rule or group added after the latest Save or Test attempt neutral until its fields are left or the next attempt. New props: `attemptCount`, and `onShownValidChange`, which drives the issue counts. `onValidChange` still reports every issue.

- fe5dedc: Script health checks: the editor shows a script run the way a real run grades it.

  - The collector script test (`testCollectorScript`) no longer reports a non-zero shell exit as an error. A non-zero exit is a completed run whose `exitCode` the rules grade, exactly like the real shell collector; only a script that cannot start or times out is an error. Regression tests cover exit 3 with the default `exitCode equals 0` rule, a spawn failure and a timeout.
  - `testCollectorScript` accepts the full run context: `system.metadata` and `environment` (`{ id, name, fields }`), so `context.environment` and the `CHECKSTACK_ENV_*` / `CHECKSTACK_SYSTEM_*` variables can be tried in the editor. Additive, optional input fields.
  - The health-check script test panel sends the item's shell `env`, `cwd`, `secretEnv` (placeholders or test overrides, never real secrets) and timeout (capped at 30 s), seeds a placeholder environment, and shows a verdict line (exit code, or the returned `success` and message, or why the run could not complete), a pickable **Result** section with the fields a real run records, the raw returned value, and stdout / stderr as separate sections, with one line explaining what fails a run versus what the rules grade.
  - `ScriptTestPanel` takes `toEnvelope`, `outcomeNote` and `onPick` (pick mode), derives its collapsed badge from the envelope, and has an opaque surface.
  - `healthcheckScriptContext` takes `secretEnv`: mapped secret names are typed on `process.env` and offered after `$`. The result type documents the verdict semantics.
  - Starter templates can be named choices (`StarterTemplateChoice[]` per language): the first seeds an empty field and a **Start from a template** menu offers the rest while the script is empty or an unchanged starter. Health-check scripts ship **Return success**, **Fetch a URL and check JSON** and **Read a value** (TypeScript) and **Check an exit code**, **Fetch a URL** and **Read a value** (shell).
  - The shell collector's `script` description no longer says "exit non-zero to fail the check"; it describes the `exitCode` metric and the default rule.
  - `createCollectorScriptTestRenderer` takes `{ config, onPick? }`.

- fe5dedc: - A failed retention write of a system stays staged, so saving again retries it.
  - Picking two check types quickly ends on the last one, and a failed pick shows an error.
  - The result of "Run again" is shown only for the run it was made from.
  - The charts of the "No environment" slice show only runs without an environment, and the expected band follows the environment.
- fe5dedc: Bulk heartbeat strips (`healthcheck.getBulkSystemHeartbeat`).

  - New read procedure: a per-system status strip (worst run status per bucket, `no_data` for empty buckets) for up to 200 systems, 12 to 96 buckets, over a window of at most 31 days. One set-based `GROUP BY` query for every system; buckets of an hour or longer read the hourly aggregates tier. Exposed to AI as a read tool; post-filtered to readable systems.
  - Migration: new index `health_check_runs_system_time_idx` on `health_check_runs (system_id, timestamp)`. It is created with a plain `CREATE INDEX`, which locks writes to `health_check_runs` while it builds on a large table.
  - `createHealthCheckCache` takes an optional `onStatusChanged` hook, called after a reconcile that changed a system's status and after every invalidation.
  - Health checks contribute the heartbeat strip to triage's wall screen through `triageTimelineExtensionPoint`.

  State and scale: (1) strips derive on read from `health_check_runs` / `health_check_aggregates` in Postgres; (2) they are cached on the SHARED platform cache (`heartbeat:<systemId>:...`, 30 s) and evicted together with the status cache, so every pod returns the same answer; (3) not duplicated - no materialized copy.

- fe5dedc: Add the built-in result viewer kinds `tlsCertificateChain`, `dnsRecords` and `sqlResultGrid` (each typed with the result shape it reads), `serializeSqlRows`, and the `healthResultHeaders` field factory for an ephemeral header map.
- fe5dedc: Adopt the `instanceAccess` union and the `listFilter` read scope.

  Every list and search that used the `listKey` post-filter (34 endpoints) now applies the caller's read scope inside its query, so pages and totals count only readable rows. Health-check and dependency bulk reads keyed by system id (`getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHeartbeat`, `getBulkSystemHealthMatrix`, `getBulkWarnings`) now authorize on `catalog.system` read instead of a type nobody holds grants on, so team-scoped callers see their systems. Redundant `registerAccessRules` calls are gone (the router registers the rules its contract uses). The scaffold templates use the new API. Rule ids and persisted grants are unchanged.

- fe5dedc: Integrate the result viewer with the 1.0 line.

  - `defineCollectorResult` types the EXPLICITLY declared assertable fields: a default rule or a `contract.rule({ ... })` on a field that is not declared assertable does not compile, and `AssertableFieldOf<typeof contract>` names the declared fields.
  - One rule validator for every path (editor, `validateConfiguration`, `healthcheck.propose`, GitOps `Healthcheck`, create and update): it also rejects an operator that does not fit the field's kind and points to the JSON field for an unknown field.
  - `getDetailedHistory` takes `verdictFilter` (`failed` or `transport`) and `failingRuleKey`, applied in SQL, so the runs viewer's verdict and failing-rule filters count and paginate on the server.
  - Health-check problem evidence lists only the rules that decided the verdict, tagged when degraded; a degraded verdict opens a warning problem.
  - The result viewer's body-parser web worker is bundled again in production builds (its URL keeps the `./` prefix Vite needs).

- fe5dedc: Every surface now shows the one resolved system status.

  - The Systems list "Signals" health badge shows the row's resolved status (Down or Degraded) instead of the checks alone, so it matches the Status column. `SystemStateBadgesSlot` gains an optional `resolvedStatus` in its context.
  - The Systems list reads health and triage for the same selected environment: `healthcheck.getBulkSystemHealthStatus` accepts an optional `environmentId`.
  - `catalog.getSystemSituation` carries the resolved status in `reach.downstream[].status` (triage verdict read as the caller, overlaid on check health), so AI and MCP consumers see what the UI shows. The system page rail no longer overlays it again.
  - The dashboards "Health status" panel's "System" row explains a verdict-driven status with its top issue ("Open incident: Checkout outage") instead of only a health override. Adds `verdictReason` to `@checkstack/triage-common`.
  - Not breaking relative to 0.x (new in 1.0): a dashboard snapshot reader (`DashboardSnapshotReadArgs`) now receives `readIssues`, triage's issues read as the wall link's creator, and `TriageWallViewProvider.read` receives the same. The wall "Health status" panel resolves its verdict through it, so it is narrowed to the triage sources the link creator may read (it used to read triage through the service client). Custom readers and test fixtures must pass `readIssues`.

- fe5dedc: The Health checks page at `/health-checks` gains Checks, Runs and Configure tabs. Checks shows each check's worst current status across its systems in the selected environment; Runs replaces the separate history page; Configure holds the platform notification defaults. The landing page shows a failing-checks count.

  Upgrade notes (not a breaking change to any package API):

  - `HealthCheckConfigPage` and `HealthCheckHistoryPage` are replaced by `HealthChecksPage` and `HealthCheckRunsPage`.

- fe5dedc: Contracts declare `meta.gitops` on the writes that a GitOps-managed object must refuse (catalog systems, groups and environments; health-check configurations and their system associations). Additive: no input or output changed.
- fe5dedc: Migrate to the single `Gate`, synthesized settings routes and typed route placement (route ids, paths and legacy redirects are unchanged; some settings pages gain a `:section` deep-link route).
- fe5dedc: Sentence-case the backend-registered display names that users see: automation trigger, action and event names ("Create incident", "System created"), health-check strategy, collector and chart metric names ("Avg response time"), access-rule descriptions, notification group titles and email action labels. The fallback label for an unannotated collector field is sentence case too. The public status page hero and status rows show the status as glyph plus word instead of a coloured stripe or tinted fill. A new unit test (`scripts/check-display-name-case.test.ts`) fails when a backend registers a Title Case display name.

  Upgrade notes (not a breaking change to any package API):

  - display text only; ids, keys and stored values are unchanged. Anything that matches on the old display text (for example automation action names such as "Create Incident", collector names or chart labels) must use the sentence-case text.

- fe5dedc: Information architecture as data: flat-noun URLs, IA placement on every route,
  and permanent client-side redirects from the old URLs.

  - `createRoutes(pluginId, routes, { mount })` accepts `RouteSpec` entries
    (`{ path, ia, legacy }`). Every `RouteDefinition` now carries `fullPath`
    (the mounted path), `ia` and `legacy`; `resolveRoute` returns `fullPath`.
    New `mergeRoutes`, `IaNodes`, `IA_LEVEL1`, `IA_SETTINGS`,
    `IA_SETTINGS_SECTIONS` and `RESERVED_MOUNTS` in `@checkstack/common`.
  - The plugin registry builds the IA tree, throws a `RouteConflictError` on
    duplicate paths or shadowing legacy paths, and registers a `replace`
    redirect (query and hash preserved) for every legacy path and every
    `FrontendPlugin.redirects` entry.
  - The sidebar groups entries by IA node (Systems, Monitors, Incidents,
    Explore, Automations, Settings: Personal / Organization / Platform) and
    highlights the nearest listed IA ancestor of the current page.
  - New `bun run check:ia` audit (also in CI) and `.claude/rules/ia-placement.md`.
  - Read-only users can open the health-check index (`/health-checks`).
  - Stream plugins and the notification OAuth callback resolve their URLs from
    route definitions instead of hard-coded paths.

  BREAKING CHANGES:

  - Most app URLs moved. Examples: `/catalog/` -> `/systems`,
    `/catalog/system/:id` -> `/systems/:id`, `/healthcheck/config` ->
    `/health-checks`, `/incident/` -> `/incidents`, `/slo/` -> `/slos`,
    `/automation/` -> `/automations`, `/ai/chat` -> `/assistant`,
    `/auth/settings` -> `/settings/access`, `/notification/settings` ->
    `/settings/notifications`, `/logstream/` -> `/signals/logs/streams`, and
    every admin page under `/settings/<page>`. Old URLs redirect, but code that
    compares `location.pathname` against hard-coded old paths must switch to
    `resolveRoute`.
  - `NavEntry` lost `group`, `label` and `order`; placement comes from
    `RouteSpec.ia`. `NAV_GROUP_ORDER` and `NAV_GROUPS_COLLAPSED_BY_DEFAULT` were
    removed and `NavGroups` is deprecated. A built plugin that still sets
    `nav.group` is mapped to an IA node at runtime with a warning.
  - `PluginRoute.title` and `PluginRoute.standalone` are deprecated (use
    `ia.label` and `chrome: "none"`).
  - `createRoutes` throws when a plugin mounts outside its default
    `/<pluginId>` or a reserved noun listed for it.
  - `@checkstack/queue-common`: `queueRoutes.routes.config` is removed. The queue
    page is `queueRoutes.routes.settings` / `settingsSection`
    (`/settings/queue-and-cache`, `/settings/queue-and-cache/:section`); the old
    `/infrastructure/config?tab=*` URLs redirect.
  - `about-frontend` and `api-docs-frontend` routes moved to
    `@checkstack/about-common` / `@checkstack/api-docs-common` (the frontend
    re-exports are deprecated).
  - The plugin scaffold template places new plugins under Settings: Platform.

  See the "Migrating a plugin to IA routes" developer guide page.

- fe5dedc: Add the Porcelain status model: one shared `StatusKind` vocabulary
  (`up`, `degraded`, `down`, `maintenance`, `nodata`, `paused`) with
  `worstStatus` (rank down > degraded > nodata > maintenance > paused > up),
  `STATUS_WORD` and `isProblemStatus` in `@checkstack/common`.

  Every domain `*-common` package now exports pure, exhaustive mappers from its
  own vocabulary onto the shared model (for example `healthStatusToKind`,
  `incidentSeverityToKind`, `logEventToKind`, `metricEventToKind`,
  `sloTierToKind`, `dashboardStatusToKind`). A minor incident maps to the
  neutral (no glyph) state, a log error spike maps to `degraded` and a failing
  metric scrape maps to `down`.

  `SystemSignal` gains an optional `status` field, set by every built-in
  contributor and surfaced by the `system.issues` AI tool. `classifySloStatus`
  and `SloStatusTier` moved to `@checkstack/slo-common` (still re-exported from
  the SLO frontend).

  Upgrade notes (not a breaking change to any package API):

  - log and trace error-spike system signals now use the `warn` tone (status `degraded`) instead of `error`, so they no longer render as an outage.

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

- fe5dedc: An automation that names something that does not exist is reported when you save it.

  - Saving refuses a template that can never resolve (an unknown trigger, step, artifact or variable) and warns about a field the trigger does not list. Before, the text was silently empty when the automation ran.
  - The health-check number trigger refuses a field that is not part of a check result, such as `p95LatencyMs`, which never fired. Use `latencyMs` or a collector value, or a condition on `health.system.p95_latency_ms`.
  - Automations you already have keep running, and can be edited even when they contain such a reference.
  - Health-check triggers now carry the system name, the check name and the environment, so `{{ trigger.payload.systemName }}` works.

  For plugin authors: a trigger can declare `validateConfig`, a numeric trigger `describeInvalidField`, and an entity trigger's `toPayload` may be async.

  BREAKING CHANGES:

  - `automation.createAutomation` and `automation.updateAutomation` answer the automation with an optional `warnings` list.
  - Declare every field your payload can carry in `payloadSchema`: a reference to an undeclared field is shown to the author as a warning.

- fe5dedc: An update changes only the fields it receives.

  Changing one setting of a log, metric or trace stream, an SLO, an anomaly rule, a health-check assignment, a status page theme, the script sandbox policy and several other settings through the API, the assistant or a form could reset fields the caller had not sent to their defaults. Every update now leaves an omitted field as it is, at every depth. Stored data is unchanged.

  For plugin authors: `partialUpdate(schema)`, `mergePartialUpdate({ schema, current, update })` and `wholeValue(schema)` in `@checkstack/common` build and apply an update input.

  BREAKING CHANGES:

  - `defineSettings` has no `update` mode any more: the update procedure always merges the fields it receives. Remove `update: "merge"` or `update: "replace"`.

- fe5dedc: Health check editor and pages: the check timeout is a friendly duration input, an empty "Check items" state with a clear action and a save-bar note, phone cards for the systems a check runs on, the access block moved off the run history page, a named delete dialog, a type hint under the picker, "Could not complete" instead of "Transport failure", a plain note when a failed run has no recorded rule, and the Monitors card counts degraded checks and says "Not set up yet" when none exist.
- fe5dedc: The rolled-up row of the dashboards "Health status" panel is named after its system ("Checkout API (overall)", or "Overall status" when the name is unknown) instead of the bare word "System", in the app and on wall screens. `buildHealthStatusFrame` takes an optional `systemName`.
- fe5dedc: Final pre-1.0 UI QA sweep. Dialog footers use the shared `DialogCancel`; the health check and satellite lists keep one visible action and move the rest into a row menu; percentage charts are capped at 100; detail pages that cannot find their record name what is missing; the system health status-page widget now publishes its public system labels (`defineWidgetType` accepts and forwards `publicSystemLabels`).

  Shared components: one clock convention everywhere (a 12-hour clock has no leading zero and a screen never mixes 12h and 24h; new `formatClockTime` and `formatWeekdayDateTime`), a date-only mode for `DateTimePicker`, `AccessDenied` with a clearer title and a way back to Home, a single-item breadcrumb trail is hidden, the save bar of a settings page built on the create kit reads "No changes" until something changes, the connector enable switch sits on the right, key-value rows stack on phones, sheet close buttons show a focus ring only on keyboard focus, and the Explore and Monitors hubs describe each card. `SettingsForm` no longer claims a never-saved secret is stored (new optional `storedSecretFields`).

  `SettingsForm` shows a secret as stored only when it is listed in the new `storedSecretFields` prop; callers that relied on every secret reading as stored must pass the stored keys.

- fe5dedc: Every AI tool now has a REQUIRED, plugin-written human title, and the platform no longer guesses a tool's name from its id.

  `ai.title` is required on every contract `ai` exposure (`AiReadTool` and `AiWriteTool`), `AiTool.title` and `AiToolDescriptor.title` are required, and every shipped tool (638 projected from contracts, 33 hand-authored) now names itself ("List systems", "Search documentation", "Propose a health check"). The chat status line, the confirm and applied cards and the MCP `title` show it. The chat resolves titles through the new `getToolTitles` read, and a tool the registry no longer knows (an old stored conversation) shows as "Unknown tool", never its id. Stored conversations still render.

  `bun run check:ai-surface` and `scripts/display-name-required.test.ts` now fail on a tool with an empty title, a title that is just the id (or the id read as words), an identifier-looking title, or a title another tool already uses.

  BREAKING CHANGES:

  - `title` is required on `ai: { effect, ... }` (read, mutate and destructive tools) in every contract, on `AiTool` / `RegisteredAiTool`, and on `AiToolDescriptor`.
  - `defineSettings({ ai })` takes `{ get: { title, description }, update: { title, description } }` instead of two description strings.
  - ai-backend: `humanizeToolName` is removed; `describeMcpTool` uses the tool's own title.
  - ai-frontend: the id-to-label tables (`toolActivityLabel`, `KNOWN_LABELS`, `ACTION_VERBS`) are removed; `ConfirmCardView` and `AppliedCardView` take a required `toolTitle`.
  - ai-common: new `getToolTitles` RPC (`ai.chat.use`).

- fe5dedc: Add `ResultViewerSlot` (ranked per viewer kind; the highest `rank` wins, the first registered wins a tie) and `pickResultViewerFiller`.
- fe5dedc: Add "Test now" and stored run captures.

  - `testNow` runs a health check draft once and returns a `ResultEnvelope` without storing anything. The draft is validated in full (every issue at once), an edited check's stored secrets are merged in, the save-path secret guards apply, the run context comes from the chosen system and environment, and every resolved secret is masked. It runs on the core through the same engine hooks as a scheduled run, or on an online satellite. Each caller may test 10 times per 60 seconds (shared cache, `TOO_MANY_REQUESTS` with `retryAfterMs`). An edited check needs manage access, the chosen system needs read access.
  - Every run insert path (scheduled runs and satellite ingest) lifts each collector's transient `_capture` out of the result and stores it in `health_check_run_captures` in the same transaction. Failing runs keep their capture until the run is deleted (cascade); passing runs keep only the latest capture per check, system, environment and location. `getRunCaptures` is authorized exactly like `getRunById`.
  - The AI onboarding guidance tells the agent to test a draft with `healthcheck.testNow` before proposing it.
  - Guard tests pin that a degraded run stays degraded (a warning) in the run engine, the state evaluator, problem severity, notification importance and the status page.

- fe5dedc: A failed health-check run now explains itself.

  - Each check item has its own name. `CollectorStrategy.describeInstance` names one instance from its config and result (`GET https://api/health`, `“Player <*> joined the game” pattern`, `A example.com`, a script's first comment), implemented by every multi-instance collector. Items that would still read alike are numbered. Tabs, rule groups, the headline and the AI run tools use these names.
  - Rules are said in field labels, attributed to their item: `“Player <*> was kicked from the game” pattern: occurrences 1, expected less than 1`. New `explainRun` (healthcheck-common) builds the headline, item names and rule texts; `getRunById` and `getDetailedHistory` return it as the optional `explanation` field, and the run list rows and the rule filter use it.
  - The run detail groups rules under their check item when a check has several; a click on the item or a rule selects that item's tab. The headline wraps instead of being cut off.
  - The pattern-occurrence collector records the evidence: `pattern`, `lastMatchedLine` (credentials redacted, at most 500 characters) and `lastMatchedAt`. The pattern-metric collector records `pattern`. Older runs still parse and render.
  - Run-list rows no longer show a bare "None" for a run without an environment.
  - The result viewer's filter box appears only for a large or nested result.
  - New helpers: `ruleFailureClause` and `expectedPhrase` (common), `quoteInstanceValue`, `firstScriptLine` and `urlForInstanceName` (backend-api).

- fe5dedc: System hub Overview matches the Porcelain mockup. The outage banner is a box with a 3px status-coloured top rule and a two-column fact grid (Down for, Failing, Response with an incident link, Reach). The Overview "Health checks - last 24 hours" card shows one row per check with a 96-tick heartbeat strip (tall coloured ticks for degraded and down, hatched for maintenance), the uptime and a shared time axis, fed by the new bulk `healthcheck.getSystemCheckHeartbeats` read (no per-row requests). SLOs are cards side by side with the large availability number, the error-budget `SloScale` ruler and a note ("31% of budget left, burning 2.4x too fast, empty in ~4 days"). The rail rows (Depends on, Affected downstream, Recent changes) carry a status glyph and a right-aligned mono meta through the new `StatusRow` and `statusMetaText` in `@checkstack/ui`; recent changes are single truncated lines.

  The per-environment words in the header meta line now agree with the system status: a system-wide cause (forcing incident, breaching SLO, maintenance, triage) that no environment explains is folded into every environment (`foldSystemWideStatus`), so a Down header no longer sits next to "production up".

  Not breaking relative to 0.x (new in 1.0): `buildOutageBanner` in catalog-frontend returns `{ status, facts }` instead of the `headline` / `failing` / `response` / `reach` strings.

- fe5dedc: The story of a problem carries typed values. A time follows the clock of the reader, and a problem says "getting worse" only when a value says so. The steps of the timeline read as sentences ("Again, 3 times so far", "From warning to critical", "Ada is handling it"). `listProblems` takes `search`, which looks at the title and at the name of the system. A run explanation says which way a measured value breaks its rule (`measured`).

  Problems that are already stored stay readable: a value that was saved as text shows as it is.

  BREAKING CHANGES:

  - A reporter sends a fact as `StoryFactInput`, whose `value` is a `MeasuredValue` or text. A stored `StoryFact` keeps the text in `value` and has the typed value in the new, optional `measured`; `storyFactValue` returns the better one. The values in `StoryDiff` are a `MeasuredValue` or text: show them with `formatMeasuredValue` from `@checkstack/ui`.
  - `StoryDiff.trend` is absent when nothing measured tells whether a problem got worse or better. It was "same" before. Set `worseWhen` on a fact to give it a trend.
  - The `note` of the problem events has new texts. Automations that compare `trigger.payload.note` with an old text need the new one, or better `trigger.payload.severity` and `trigger.payload.flapCount`.
  - The state `flapping` is called "On and off" on screen. The value in the API is the same.

- fe5dedc: The health check list says why a check fails, names the system it runs on and shows its last run. Its type and system filters are searchable, and two types with the same label can be told apart. The list of all runs filters by health check and by system, and every run row shows its reason in full, on a phone too.

  Also: a run's sheet and breadcrumb name the check, its result and the time instead of "Run detail". "Clear filters" goes away once the filters are cleared. An empty run list says when runs appear. The comparison of two runs is one sentence, and its button says what it does. The health check settings explain once who they apply to.

- fe5dedc: A failed run says what failed, where and why in plain words, also when an older release stored it. A run that could not connect names the address and the cause ("Could not connect to orders-db:5432: connection refused"), and a multi-step request names the step and the field ("Check out: status code 500, expected 200") instead of `steps.check_out.statusCode`.

  New: a collector can put result fields that depend on its settings in words (`describeResult`), and a strategy can say where it connects to (`describeTarget`, answered by `HealthCheckStrategyBase` for the usual field names). `getDetailedHistory` takes `latestFailureOf`: the newest run that did not pass of each listed check, in one read.

- fe5dedc: One name per check type and schedule, a hint for systems without checks, and a run detail without repeats.

  - New `checkTypeLabel` and `scheduleLabel` (healthcheck-common): a check is named after the type the user picked ("Website or API", "TypeScript script", "Shell script") in the editor title, the check list, its type filter and the system drawer (which showed the raw strategy id), and schedules read "Every minute" everywhere instead of "Every 60s".
  - Systems list and configure mode: a system without a health check says "No health checks", with an "Add check" link (prefilled with the system) for callers who may add one, instead of a bare "No data".
  - Run detail: the timing shows each phase once (bar and duration on one line, then the total) instead of bars followed by a table of the same numbers, and the value tiles that repeated every field below the result are gone.
  - `ResultViewer` names each check item that failed (could not run, or returned its own failure) with its message (`itemErrors`), above the rules.

- fe5dedc: Health check runs name what they belong to, and a saved check shows its status.

  - The Runs list shows "Health check" and "System" columns with names (linked) instead of "System ID" and "Configuration ID" UUIDs, on desktop and mobile.
  - A run history page is titled with the check's name, says which system it is on, and its breadcrumbs show the system and check names. "Back to All History" is now "Back to the health check".
  - `getDetailedHistory` returns each run's `configurationName` (additive).
  - A saved check's page opens with a Status panel: the status on each system it runs on (per environment), the last run, a link to that system's runs, the latest runs and "All runs". It updates live, so the first run after "Save and start" appears without a reload.
  - New route `/health-checks/:configId/runs` (`healthcheck.checkRuns`, below the check in the breadcrumbs): every run of one check across its systems.

- fe5dedc: Test now no longer says "Passed" for a script check that returned `success: false`, threw or did not compile. A check item that could not complete now fails the test with its own message, exactly like a real run.

  - New shared `gradeCheckItem` / `collectorErrorOf` / `COLLECTOR_ERROR_KEY` in `@checkstack/healthcheck-common`: the run executor, satellite ingest and the editor's live re-grade all grade a check item through it.
  - `ResultEnvelope` gains an optional `itemErrors` list (items that could not complete, with their why); the health-check run envelope fills it.
  - The test panel says "Check completed" instead of "Request completed" for every check type, and the rule verdict chip no longer puts a space before its comma ("Passes, got 200").
  - The inline script starter no longer greets an empty system name in a test without a system.

- fe5dedc: A check's run history lives under Monitors > Health checks (`/health-checks/:configId/systems/:systemId`). The old `/systems/:systemId/health-checks/:configurationId` and `/healthcheck/history/...` links redirect.
- fe5dedc: Test now runs without unfinished rules (an empty group, a rule with no value) and says which it skipped in words, instead of failing with a raw schema path.
- fe5dedc: The "First steps" tour chapter is now owned by the platform (`tips.first-steps`) instead of the anomaly plugin. Plugins contribute steps to a chapter they do not own with `defineTourStepContribution`: the catalog adds "Add a system", health checks "Attach a health check" and notifications "Connect a notification channel", each gated by its own contract procedure (team grants included). The chapter shows when at least one step is usable, a missing plugin simply adds no step, and steps are ordered by `order`. Stored progress and "don't ask again" for `anomaly.first-steps` move to the new id in a forward migration, and old `?chapter=anomaly.first-steps` links still open it.

  The tour is also isolated from the app: each tour surface has its own error boundary, malformed contributions are skipped with a console warning, and `planUsableGate` treats a missing gate as not usable instead of throwing.

- fe5dedc: Add the welcome tour: a per-person side panel of short chapters that say what the signed-in user can do, with a Home welcome card, a "new for you" prompt for features that became usable for them, a Help menu entry and assistant support (`tour.listMyChapters`). Every verdict (chapters, steps, actions) is derived from the contract and includes team-scoped access (team grants, creator grants, system inheritance), not just global rules. Each plugin contributes its own chapter; `check:tour` fails CI when a listed route has none. Replaces the Getting started checklist on Home with a First steps chapter.
- fe5dedc: New SMTP health check: banner, EHLO capabilities, STARTTLS or implicit TLS with certificate metrics (`tlsEstablished`, `certValid`, `certDaysRemaining`, ...), sign-in as a metric (a `535` is `authenticated: false`, never an error) and a recipient check (MAIL FROM, RCPT TO, RSET, nothing is sent). Credentials are never sent over an unencrypted connection unless allowed. Adds `@checkstack/net-probe-utils` (guarded, pinned sockets, STARTTLS upgrade with an injection check, line reader, TLS peer description) and the shared `tlsSessionResultFields` helper in `@checkstack/healthcheck-common`.

### Patch Changes

- fe5dedc: Real names instead of raw plugin ids in the access UI. A plugin's display name is now declared once as `title` on its metadata (`definePluginMetadata`) and flows through `defineCapabilities` (`CapabilityDefinition.pluginTitle`), `auth.getCapabilities` group titles, the Guest access page, the Access checker and AI output, so group headings read "Health checks" and "GitOps" instead of "Healthcheck" and "Gitops". Resource types get a `label` / `labelPlural` on their access rule pair (`accessPair(..., { label })`), served by `auth.getResourceKinds` (`labelPlural` is new and additive), so the team page lists "Health checks" instead of "Healthcheck (healthcheck)". `bun run check:capabilities` reports a plugin with capabilities but no title. The frontend keeps no label map.
- fe5dedc: Deleting an object no longer leaves team grants behind. A procedure declares `deletes: { resourceType, idParam | resultsKey }` in its contract metadata and `autoAuthMiddleware` releases the grants after the handler succeeds, for every caller (users, applications, other plugins) and for bulk deletes (only ids reported `deleted` or `notFound`). It is declared on the delete procedures of every team-scoped type (systems, groups, environments, incidents, maintenances, health checks, SLOs, dependencies, dashboards, status pages, automations, telemetry sources, trace/log/metric streams, secrets); a conformance test fails when one is forgotten. `AuthService.deleteObjectRelations` is added to the S2S auth interface (mocked in test utils, a no-op in the dev auth fake).

  The auth plugin also sweeps orphan grants at boot and every six hours under an advisory lock: only object types with a registered resolver are examined, only ids the owning plugin did not return are deleted, a resolver that is missing or throws never deletes anything, type-level grants and tuples younger than ten minutes are kept, and a second run finds nothing. Telemetry sources now register a resource resolver. `auth.resolveResourceNames` returns the unknown ids in an additive optional `missing` list, and the team page and the user access sheet show such a grant as "Deleted incident" (type-aware) with a remove button instead of a raw id.

- fe5dedc: Dashboard data source specs must declare `requiredCapabilities` (no more inference from the owning plugin's view capabilities). Every built-in data source names its capability (`healthcheck.viewStatus`, `slo.viewSlos`, `metricstream.view`, `logstream.view`, `tracestream.view`), `checkDataSourceSpec` rejects a spec without it, and the building-blocks tool no longer returns `requiredCapabilitiesInferred`.

  BREAKING CHANGES:

  - `DashboardDataSourceSpec.requiredCapabilities` is required. Declare the capability ids the viewer needs (or `[]`).
  - `resolveDataSourceRequirement` no longer takes a `registry` and `DataSourceRequirement.inferred` is removed.

- fe5dedc: The assistant asks before it tests something or takes something away.

  - Tools that contact an address you did not configure, or that run code the assistant wrote, are no longer "reads" that run without a question: trying a health check draft, testing a connection, a sign-in method, a phone provider or a telemetry source, probing a URL and testing a script now show a card in approve mode. The assistant reads the outcome after you approve and continues with your question.
  - A health check test that uses a stored secret, runs a script or tries a change to a saved check always needs your yes, also in auto mode.
  - Changes that delete data, take access away or install code always need your yes, for example replacing a user's roles, shortening how long data is kept, installing a plugin or a script package, and replacing a secret's value. They are not available to unattended AI actions or to MCP connections limited to "Create and change".
  - Plugin authors can mark single inputs of a tool this way with `destructiveWhen` on the `ai` metadata, built with `whenInput` from `@checkstack/common`; `aiCallEffect` gives the effect of one call. `defineSettings` accepts an `effect` for its update tool.
  - An AI action in an automation no longer has the "Probe a URL" tool.

- fe5dedc: Secrets you set through the assistant are no longer kept in readable form.

  The arguments of a proposed change are encrypted while the change waits for your click and removed once it is applied, fails or expires. The confirm card, the audit log and the stored conversation show a mask instead of the value. The upgrade removes the arguments of closed proposals from earlier versions, and the stored tool calls of chat turns that set a secret, a health check or an automation. The text of those turns stays. Which fields of a health check or an action are secrets is read from the plugin's own settings, whatever their names. A card still shows the name of every stored secret a call uses, also when other text stands next to it, so you see what you approve. The assistant can no longer save the mask itself as a value.

  Plugin authors: `maskAroundSecretReferences` and `splitSecretReferences` from `@checkstack/secrets-common` hide a value but keep its `${{ secrets.NAME }}` references. `registryConfig` takes `validatedByOwner` for a config your own procedure validates.

  What you type into the chat yourself is still stored as you typed it. A change that fails is now recorded as failed in the AI audit log.

- fe5dedc: A check rule saved by an older version no longer makes the health checks list fail to load.

  - A stored rule with a very long expected value, a long JSONPath or an object as value runs as before. The editor and the API show a text over the limit cut, and more than 100 rules shortened, and say so. Saving a check without changing its rules keeps them in full. To change the rules of such a check item, correct or remove the marked rule first.
  - A stored rule with a comparison that does not exist is shown in the editor and reports an error until you correct or remove it. It is no longer left out of the result.
  - Only a rule that the stored check already has keeps the comparison from before 1.0. A new or copied rule uses the current one.
  - Creating a check together with its system now checks the rules like every other save. An invalid rule was stored before and failed at run time.

- fe5dedc: A global permission no longer opens the detailed runs of a health check or system that is private to teams you are not on: the run history, a single run, its captured response and the detailed charts follow the same rule as the check itself. **Test now** no longer accepts such a check or system either. Services and team members see what they saw before.
- fe5dedc: Stored secrets of a health check stay where they were entered for. Someone who manages a check through a team, without the right to use secrets, now has to enter a secret again, or ask someone who may use secrets, before they save or test a check that:

  - opens another address in a step of an HTTP flow while the check keeps a token or password (as was already the case for the address of a plain request);
  - uses a stored secret in another field, another check item or another type of check;
  - has a changed script, request or browser step that can read a secret from the check item's **Secrets**.

  For plugins, `x-step-destination` marks an address that receives the check's credentials and that the collector fills in while it runs, such as the URL of a step. Use `x-destination` for every other address.

- fe5dedc: The open problem of a health check is closed when the check is paused, turned off or no longer runs for that environment, also when only its satellites were limited to other environments. Before, it stayed open forever because no later run could close it. The message says that the check is no longer checked instead of claiming a recovery.

  The status of a check in one environment no longer counts old results of a satellite that does not run the check there anymore.

- fe5dedc: `checkTypeLabel` keeps naming a plain HTTP check "Website or API" when preset plugins add templates that start with the same collector (Elasticsearch, RabbitMQ). The strategy's own template wins over presets.
- fe5dedc: A plugin that calls a helper such as `defineHook`, `defineAccessRule` or `createExtensionPoint` without its `plugin` now gets an error that names the function and the missing argument (CSP317), instead of "undefined is not an object". A helper package of your own can report it the same way with `declaringPluginId`.

  `resolveApiVersion` is no longer part of the plugin API: only the host calls it, so it moved to `@checkstack/common/host`. A plugin states its version as `apiVersion` in its metadata.

- fe5dedc: The assistant's confirm cards name records instead of showing their ids. This covers every write tool: a missing record, or one you may not read, reads "Unknown <thing>". Incidents are named by reference and title, also in pickers and team grants.

  A plugin can declare `ai.names` on a write procedure for id fields the platform cannot name by itself.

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

- fe5dedc: The first-check quick start dialog is folded into the health-check create page. "Create your first check" opens the create page, which reads its prefill from the URL query only. There is one way to create a check.
- fe5dedc: A new plugin always gets one copy of what it shares with the platform.

  `react`, `react-dom`, `react-router` and `@tanstack/react-query` are peer dependencies with a caret range now, instead of dependencies pinned to one version. A plugin that installed a newer React 19 got a second copy, and its first test failed with "Invalid hook call". The `@orpc/*` and `better-auth` packages are pinned to the exact version the platform is tested with, so a new release of one of them cannot break new plugins.

  For plugin authors: scaffolded plugins need no change. A package that imported React without declaring it has to add it to its own dependencies.

- fe5dedc: A failed run reads well everywhere.

  - The system page says why a check failed in the words of its rule ("Status code is 503, not 200") instead of "Assertion failed: statusCode equals 200". Runs from before this release read the same way.
  - Run details show readable names and values ("Kind of failure: Connection") without the stored field name, and long values wrap instead of being cut.
  - `SelectTrigger` has `wrap`: a long value is shown in full on several lines.
  - `SaveChangesButton` is the save button of an edit dialog. It is off and reads "No changes" until something changed.
  - The note in the save bar of an editor is no longer cut on a phone.

  BREAKING CHANGES:

  - The confirmation action `update` is gone. Use `saveChanges`, whose button says "Save changes".

- fe5dedc: Systems and checks are up, degraded or down in every text. Triggers, conditions, activities, SLO texts, templates and the descriptions of check types no longer say "healthy" or "unhealthy". Stored values and ids are unchanged.

  The menu, the tabs and the links all say "Logs, metrics and traces".

- fe5dedc: The page of a failing system and its problems say why a check could not connect in the same words as its runs ("connection refused") instead of the raw error text.
- fe5dedc: Pages no longer contradict themselves in a few places.

  - "Check an event" says that the last event started the automation when it did. Before, it could say that "Incident opened" did not match an incident that had just started a run.
  - A check that has not run yet shows "No data" on the Overview of a system, not "Up".
  - The settings of a health check on one system name the anomaly switch by what it does: "Watch this system for anomalies".
  - Section headings in that panel have the same size as the ones around them.
  - The settings of the "AI analysis" step have plain names: "AI connection", "Model", "Skill" and "Rounds at most".
  - A check that runs once a day says "about 1 run a day".

- fe5dedc: Home, embeds and the health check editor say a status in the same words as the rest of the app.

  - The folded Reliability section on Home says "2 SLOs missed" for missed SLOs. It called them "at risk", next to rows and problems that said missed.
  - Its maintenance count reads "2 maintenance windows", counts every window and not only the two it lists, and says when a window starts with the same rounding as the task list. One window read "in 1 h" and "in 2 h" on the same page.
  - A failing check on Home reads "Down from Frankfurt (1 of 2 locations)", not "Unhealthy from ...".
  - Embedded widgets show a check as Up or Down and a run as Passed or Failed.
  - The summary of a health check draft, also in the assistant's confirm card, says "a run fails unless ..." and "Down at 5 failed runs", and "an LDAP directory check".
  - The badge of a system in a running maintenance window says "Maintenance", as its status does.
  - The documentation index follows the changed pages.

- fe5dedc: A run and Home say what happened when an answer is missing.

  - A health check run whose request got no answer says "Could not complete" on its own page too. Before, the list said so and the page said "Failed".
  - Home no longer shows a loading placeholder next to its title after its data could not be loaded.

- fe5dedc: Settings > Following links each item to its page and gives every row the full Follow menu (alert types, importance, mute, unfollow) instead of a lone Unfollow / Unmute button. Rows are grouped under plural headings ("Systems", "Health checks"), names sorted.

  A notification target may declare `linkOf: (resourceKey) => path`; it is stored as a template (new nullable `link_template` column) and returned as `href` by `listMyFollows`. Every built-in target declares one. The docs index is regenerated for the updated follows pages.

- fe5dedc: Anomaly field overrides offer only numeric and boolean result fields (the engine learns nothing from text such as a response body). The health check name placeholder is now generic.
- fe5dedc: Fix problems found while testing the new health check editor in the browser.

  - Editor: a system shows the Unsaved dot while its sheet has unsaved plugin sections, such as an anomaly exception.
  - Editor: deep links to a tall section, such as `#hc-section-more`, scroll its heading into view.
  - Editor: Ctrl/Cmd+Enter in the Test drawer runs the test without also opening the focused system picker.
  - Editor: the section reveal and the edited name survive a draft reset, and the Test panel docks with a bounded height.
  - Anomaly exceptions: a system without its own exception now shows the check defaults instead of the platform defaults.
  - Draft summary: reads "runs an HTTP/HTTPS check", uses a lowercase quantifier in the middle of a sentence, and marks Optional rules.
  - Result viewer: the "Rules" header and the live announcement count an Any-of or None-of group once, by its outcome, so a passing run no longer reads "1 failing".
  - Result viewer: switching sections with 1-6 moves focus to the section tab, so later shortcuts keep working.
  - Result viewer: numbers in the value tree use the foreground color.
  - App shell: the main area is a positioning context, so absolutely positioned overlays stay inside it.

- fe5dedc: Sending `includeLocal` alone now stops an assignment from inheriting its locations. Changing the defaults of a check updates the schedule of all affected systems in one step.
- fe5dedc: Control characters in the source are written as escapes, so text search and the text checks no longer skip these files. No change in behavior.
- fe5dedc: Messages, lists, exports, automation templates and assistant answers no longer show a record's id when its name cannot be read; they say "Unknown system" (user, team, stream and so on) instead.
- fe5dedc: Show the one resolved system status (the triage verdict combined with check health) on the system page rail sections "Depends on" and "Affected downstream" and on the dashboards "Health status" panel's "System" row, in the app and on the dashboard wall. A system that is down because of an open major incident no longer reads "No data" or "Up" there. Adds `verdictsFromGroups` and `overlayStatusVerdicts` to `@checkstack/triage-common`.
- fe5dedc: Migrate frontend plugins to scoped, branded extensions, the `tour` and `mentions` fields and slot-based registration; per-row slots declare a `contextKey`. Extension ids are unchanged except the status page tour contribution (`statuspage.tour`, non-persisted).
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

- fe5dedc: The Teams resource type picker lists only types that can actually be granted. Rules gated only through a parent (`parentScope`) or marked `global` no longer show up as grantable types, which removes entries such as "Home", "Published", "Wall" and "Settings". The health check status rule is labelled "Health check status", so it no longer reads like the health check resource.
- fe5dedc: `getAggregatedHistory` is now scoped on its system (`parent` on `catalog.system`, like the other per-system status reads) instead of `by: "id"` on `configurationId` under the standalone `healthcheck.status` rule, which checked configuration ids against a type no grant is keyed on. A team-grant holder on the system can now read the chart, a team-private system is protected, and a team-private check additionally needs a grant on it (the same rule as run history). The input and output are unchanged.
- fe5dedc: Run history (`getHistory`) and run stats (`getRunStats`) no longer refuse a team-grant holder who lacks the global `healthcheck.status` rule. The read is authorized in the handler (`status-run-scope.ts`): with a `systemId` it decides like `parent` on the system; without one, a caller with neither the rule nor any team grant on a system or check gets a 403, and everyone else gets only the rows they may read (systems or checks they hold a grant on, filtered in SQL before paging so `total` is right). Input and output are unchanged.
- fe5dedc: Welcome tour: chapter levels are cumulative (higher levels add steps and keep the core purpose), the level badge is replaced by "You can view" only for read-only access, First steps detects an established instance (assigned check, connected channel) and leaves the Home card once done, the progress counter counts every step, "Open it" is dropped when the action goes to the same page, and the right-hand panel is full width on narrow screens.
- fe5dedc: Queue workers parse every job with a required `payload` zod schema before the handler runs, and event-bus hooks parse every delivery with the hook's `payload` schema before a listener runs. A job is enqueued on one pod and handled on another (possibly a newer release), so its data is now validated instead of trusted.

  A job or hook delivery that does not match its schema is logged with the worker id, queue and job id and moved straight to failed without retries (`UnrecoverableJobError`, honoured by the BullMQ and in-memory queue backends), so a malformed job no longer crashes the handler or causes a retry storm. Every worker in the repo declares its payload schema; schemas accept the shapes older releases enqueued (the health-check job's `environmentId` defaults to `null` for jobs queued before it existed).

  BREAKING CHANGES:

  - `env.registerWorker` requires a `payload` zod schema; the handler and `enqueue` types are inferred from it. Declare `payload: z.object({...})` instead of `registerWorker<T>(...)`.
  - `@checkstack/queue-api` exports `UnrecoverableJobError` / `isUnrecoverableJobError`; a custom queue backend must move such a failure to failed without retrying.

- fe5dedc: The tour finds every menu entry it points at, also while you are in Settings, where the Settings list stands in the place of the main menu. A chapter opens at its first step, and the panel scrolls the active step into view. Each step has one button, and only the one to do next is highlighted. The list starts with the chapters that fit you best; the rest is under "All chapters". The steps use plain words. The checklist on Home stays away while it is not known what is done.

  New in `@checkstack/frontend-api`: `PANEL_SCROLL_ATTRIBUTE`, which marks the scroll area of the right panel.

- fe5dedc: Permissions in the role editor have clearer names ("Manage" for everything that creates, changes and deletes). A capability can name the area it is shown under with the new optional `group`.
- fe5dedc: Every switch has a name, the health-check notification default saves itself, and picked rules warn before they fail.

  - `Toggle` now requires an accessible name: `aria-label`, `aria-labelledby` or an `id` that a `<label htmlFor>` points at (new `aria-labelledby` prop). The switches that had none (strategy cards, script packages, automation dwell, rate, stop and wait options, anomaly settings, telemetry sources) are named after their visible text.
  - Settings > Health checks: the single notification default is a switch that saves on change (no "Save defaults" button) and reads "Do not notify when a system gets better but is not yet healthy" instead of "Suppress de-escalation notifications". `SettingsForm` gains an `autoSave` prop for this: it saves every valid change at once and renders no save bar (`SchemaForm` accepts `saveBar="none"`).
  - Rules: an empty number value shows the placeholder "number" instead of "0", so a new rule no longer reads as "Status code is 0". Picking a number from a response body or output (a counter such as `uptime`) adds a note that it will likely change between runs.

- fe5dedc: Settings links open what they name. A secret has the address `/settings/secrets/secret/<name>` and an integration provider `/settings/integrations/provider/<id>`, so a secret called "storage" and the Storage section no longer hide each other. "About this installation" has the tabs About, Updates and Usage reports, and Backstage is one page with the tabs Setup and Links. Every old address redirects, with its query and hash, so links in sent notifications and bookmarks keep working. Nothing has to be done after the upgrade.

  Pages with the same name got different ones: "Notification settings", "Automation settings", "Health check settings" and "Problem settings" are the settings pages.

  BREAKING CHANGES:

  - The route parameters of the secret and provider pages keep their names, but the paths changed. Build links with `resolveRoute`.
  - The Updates and Usage reporting settings pages are sections of `aboutSettingsPage`. The two Backstage settings pages are one, with the sections `setup` and `links`.
  - A settings page whose own route would hide one of its sections is refused by `bun run check:ia`, which names the route and the section.

- fe5dedc: Times, durations, file sizes and names read the same on every page: "5 min ago", "1 min 30 s", "12.4 MB", the 12 or 24 hour clock of the viewer. Every background job of the platform has a readable name in the job table, and every kind of thing has a proper plural.
- fe5dedc: The Follow button of a list page is about that page. On Health checks it says "Follow health checks", its menu shows only health check alerts, and stopping it leaves your other follows alone. An alert type can name what it is about with the optional `things` of `defineAlertType`. The menu fits a phone, wraps long names and shows when more follows below.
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

- fe5dedc: Health check configurations follow a team's role on their assigned systems (configuration edge: any system reads, every system is needed to operate or change). Assignment rows are scoped to the systems the caller can read.
- fe5dedc: Read procedures that the AI call assistant used to reach through its plugin allowlist now declare `callAssistant: true` in their contract `ai` block (opt-in, no behaviour change except `oncall.listUsableServiceSecrets`, which a call no longer offers: a phone call has no business listing secret names).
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
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/frontend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/triage-common@1.0.0
  - @checkstack/catalog-common@3.0.0
  - @checkstack/satellite-common@1.0.0
  - @checkstack/secrets-common@1.0.0
  - @checkstack/dashboards-common@1.0.0
  - @checkstack/notification-common@2.0.0
  - @checkstack/signal-common@1.0.0
  - @checkstack/problems-common@1.0.0
  - @checkstack/tips-common@1.0.0

## 1.22.1

### Patch Changes

- @checkstack/catalog-common@2.10.2
- @checkstack/dashboards-common@0.1.1

## 1.22.0

### Minor Changes

- 4df3788: AI agents (the chat assistant and MCP clients) can now build and edit dashboards. `dashboards.getBuildingBlocks` describes the grid, every visualization with its options schema, every registered data source with its query schema, an example query and the tools that find its ids, and the widgets. `dashboards.propose` validates a whole draft (panel types, options, queries, widget ids, grid bounds and overlaps), shows a layout picture and a per-panel diff for review, and creates or updates the dashboard through the contract on approval. A "Building dashboards" guidance section teaches the discover, draft, propose flow and layout conventions.

  Each dashboard data source's query schema now lives in its plugin's `*-common` package as a `DashboardDataSourceSpec` (`defineDashboardDataSourceSpec`), shared by the frontend and registered by the backend through the new `dashboardBuildingBlocksExtensionPoint`. Built-in visualization option schemas moved to `@checkstack/dashboards-common`.

  BREAKING CHANGES: `defineDashboardDataSource` now takes `{ spec, icon, defaultQuery, describeQuery, useQueryData, editor | loadEditor }`; move `pluginMetadata`, `id`, `label`, `description`, `produces` and `querySchema` into a spec in your `*-common` package. `createDashboard` and `updateDashboard` are no longer projected as AI tools; agents use `dashboards.propose`.

### Patch Changes

- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [f47e471]
- Updated dependencies [4df3788]
  - @checkstack/dashboards-common@0.1.0
  - @checkstack/frontend-api@0.20.0
  - @checkstack/catalog-common@2.10.1

## 1.21.0

### Minor Changes

- 49cf0c7: The 24 existing AI read-tool projections move into their contracts' `ai` metadata (same tool names, calmer descriptions with `{{tool:...}}` placeholders, no "Read-only." suffix). `catalog.listSystems`, `incident.list`, `healthcheck.status`, `slo.listObjectives`, `anomaly.list` and `maintenance.list` are marked `core`. The lean result projections (`projectRunHistoryForModel`, `projectLogEventsForModel`, `projectStreamListForModel`, `projectSearchTracesForModel`, `projectGetTraceForModel`) move from the backend packages into the matching `*-common` packages and are exported from there.

  BREAKING CHANGES: the backends no longer call `aiToolProjectionExtensionPoint.expose(...)`; `@checkstack/tracestream-backend` no longer exports `registerTracestreamAiProjections`, and the logstream, metricstream and tracestream backends drop their `@checkstack/ai-backend` dependency.

- 49cf0c7: Health-check procedures now declare AI exposure: configuration reads, pause/resume, system association, retention, notification defaults, run detail and history, aggregated history and system health reads are available to AI agents as tools. Create/update/delete, script test and the strategy/collector catalogs are covered by the existing `healthcheck.propose`, `healthcheck.update`, `healthcheck.delete`, `healthcheck.testScript` and `healthcheck.listCapabilities` tools.

### Patch Changes

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
  - @checkstack/common@0.25.0
  - @checkstack/catalog-common@2.10.0
  - @checkstack/notification-common@1.10.0
  - @checkstack/secrets-common@0.5.0
  - @checkstack/frontend-api@0.19.2
  - @checkstack/signal-common@0.3.4

## 1.20.0

### Minor Changes

- adeafe0: Remove friction from the automation editor.

  - **Pickers instead of typed ids.** Every automation config field that holds a system, incident, maintenance, user, health-check configuration or dependency id (24 fields across incident, maintenance, health-check, dependency, catalog, notification and the built-in notify action) now renders as a searchable picker. Owning frontends contribute the resolvers through the new `AutomationOptionsResolverSlot` (`@checkstack/automation-common`), and each `*-common` exports its resolver name (e.g. `CATALOG_SYSTEM_OPTIONS_RESOLVER`). The automation editor imports no domain plugin.
  - **Pick or template.** In templating forms, resolver fields have a **Use a template** switch for values such as `{{ trigger.payload.systemId }}`. Templates, ids not among the options, and lists that fail to load (no permission) open in template mode, so the stored value is always visible (`PickOrTemplateField` in `@checkstack/ui`).
  - **Readable forms.** Fields without a `title` get a humanized label (`connectionId` becomes "Connection ID"), core action fields gained titles and descriptions, defaulted fields no longer show a required `*`, and the webhook action shows only the auth fields for the chosen method. `toJsonSchema` now carries config metadata onto primitive array items.
  - **Escape** in an autocomplete closes only the suggestion list. Before, it closed the surrounding sheet or dialog, and Escape's key-up reopened the list. Template inputs expose `role="combobox"` / `aria-expanded`.
  - **Save blockers in plain words**, e.g. "Add at least one trigger." or "Trigger 1: Project key: Replace the template placeholder REPLACE_PROJECT with a real value." Unfilled template placeholders now block Save and badge their card.
  - **Readable runs.** Runs are labelled with the trigger's name and their subject ("Jira Issue Lifecycle · OPS-42 · closed"), and steps with their action name and position ("Resolve Incident · Step 1 › branch 3 › step 1").
  - **Last run on the list.** `listAutomations` items carry `lastRun` (status, start, error), loaded in one `DISTINCT ON` query. The Automations list shows it, so failing automations stand out, and triggers show their display names.
  - **Run now** opens a dialog: choose the trigger and edit the event payload, pre-filled from that trigger's most recent run or a skeleton from its payload schema. Before, it always ran with an empty payload.

### Patch Changes

- b946952: Re-enter stored secrets when a health check's destination changes.

  Config fields that define where a probe connects or sends credentials can now carry `x-destination` metadata (`isDestinationSchema` in `@checkstack/backend-api`). The HTTP (`proxyUrl`, request collector `url`), Jenkins (`baseUrl`), MySQL, PostgreSQL, Redis, SNMP, RCON, and SSH (`host`, `port`) strategies mark theirs.

  `updateConfiguration` now rejects, with `FORBIDDEN` and a "Re-enter <secret> when changing <destination>" message, an edit that changes a destination field while keeping a stored secret (blank = keep existing, or an unchanged secret reference), unless the caller holds the global `healthcheck.healthcheck.manage` rule, holds `secrets.secret.use.manage`, or is a service. Previously a team-scoped manager could point a check at a new host and the platform would send the stored credential there. Re-entering or clearing the secret passes, and edits that change no destination are unaffected. The rule is documented on the procedure's `accessNote`.

- b946952: Harden secret use and related write paths. Existing configurations, automations and assignments keep saving and running unchanged; only newly added references and newly attached configurations are checked.

  - `secrets-common`: new access rule `secrets.secret.use.manage` ("Reference secrets in configurations you author"), NOT granted by default, plus the pure `authorizeSecretReferences` write-time decision. Adding a `${{ secrets.NAME }}` reference (or a bare name in a `secretEnv` mapping) that the stored version did not already contain now requires the global manage rule of the resource being saved or `secrets.secret.use.manage`; otherwise the save fails with `FORBIDDEN` naming the secret. Wildcard admins and trusted services (GitOps apply) are unaffected. To let a team-scoped manager add secret references, grant their role `secrets.secret.use.manage`. `maskSecretsDeep` no longer flattens non-plain objects (such as `Date`) while masking.
  - `healthcheck-backend`: enforces the rule on `createConfiguration`, `updateConfiguration` and `createAndAssign`. `associateSystem` now also requires read access to the attached configuration (global configuration read/manage or a team grant on it) when it attaches a configuration not yet assigned to that system; updating an existing assignment is unchanged. `getHistory` / `getRunStats` omit runs of team-private systems and configurations the caller cannot read (public data unchanged). Strategy and collector config secrets inflated for a run are now masked out of stored run results and error messages, like `secretEnv` values.
  - `automation-backend`: enforces the rule on `createAutomation` / `updateAutomation`. `updateAutomation` now re-checks bind authority for the automation's existing `runAs` service account when the definition changes (name / group / status edits and unchanged definitions are not affected), so a caller who could not bind that account can no longer rewrite what it runs.
  - `secrets-backend`: `getBackendConfig` returns the Vault connection metadata (address, mounts, role, namespace) only to `secrets.secret.manage` holders, wildcard admins and services.
  - `healthcheck-common` / `automation-common`: `accessNote`s document the handler-enforced rules.

- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [e05cf0f]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
  - @checkstack/catalog-common@2.9.0
  - @checkstack/common@0.24.1
  - @checkstack/notification-common@1.9.1
  - @checkstack/secrets-common@0.4.0
  - @checkstack/frontend-api@0.19.1
  - @checkstack/signal-common@0.3.3

## 1.19.3

### Patch Changes

- @checkstack/catalog-common@2.8.4

## 1.19.2

### Patch Changes

- Updated dependencies [c38551f]
  - @checkstack/frontend-api@0.19.0
  - @checkstack/catalog-common@2.8.3

## 1.19.1

### Patch Changes

- 1deaac5: Make endpoint authorization self-documenting in the generated API docs

  Every procedure's authorization is now derived from its contract metadata (its
  `access` rules + `instanceAccess` mode) via a shared mode-descriptor registry and
  emitted into the OpenAPI spec - both structurally (`x-orpc-meta.authorization`)
  and as a human `**Authorization.**` sentence folded into the operation
  description. Previously the docs surfaced only a flat list of global rule ids, so
  an integrator (an API-key/application principal that CAN hold team grants) never
  saw the team-grant / per-object dimension, and endpoints gated purely in the
  handler showed no restriction at all.

  For authorization that no declarative mode can express and is therefore enforced
  in the handler (a compound OR, a graded verdict, a DB-derived id set), a new
  optional `accessNote` on the procedure metadata surfaces the real rule in the
  docs as an explicitly handler-enforced addendum. The note is documentation, not a
  guarantee: per `.claude/rules/rlac.md` the drift guard for such authz is
  behavioral tests over an extracted pure decision function, and the note must
  state exactly what those tests pin.

  Every handler-enforced authorization endpoint now carries such a note so the docs
  are complete: the team read/scoping and team-management endpoints
  (`@checkstack/auth-common`), the health-check assignment/history reads
  (`@checkstack/healthcheck-common`), the audience-graded incident/maintenance
  reads (`@checkstack/incident-common`, `@checkstack/maintenance-common`), status
  -page publish's bound-resource check (`@checkstack/status-page-common`), the
  stream `setSystemLinks` readable-additions check
  (`@checkstack/{metricstream,tracestream,logstream}-common`), and the automation
  `runAs` escalation guard (`@checkstack/automation-common`). These are
  metadata-only additions - no runtime behavior changed. The notes describe the
  rule for API-doc readers only; the drift guard is behavioral tests over the
  check's decision function (per `.claude/rules/rlac.md`), so the notes name no
  internal test files.

  The API docs viewer (`@checkstack/api-docs-frontend`) now renders each
  operation's description as Markdown, so the `**Authorization.**` block (and any
  inline `code`) formats correctly instead of showing raw markdown.

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0
  - @checkstack/frontend-api@0.18.0
  - @checkstack/notification-common@1.9.0
  - @checkstack/catalog-common@2.8.2
  - @checkstack/secrets-common@0.3.4
  - @checkstack/signal-common@0.3.2

## 1.19.0

### Minor Changes

- be74b01: Evaluate health per probe location, so a failing satellite can no longer read as healthy

  Thanks to @stuajnht for reporting: a system whose local check succeeded and
  whose satellite check failed was shown as **healthy**, and the report correctly
  guessed the cause - one combined verdict where there should have been one per
  location.

  A check's runs were grouped into slices by environment alone, so both locations'
  runs landed in the same slice and were handed to the threshold evaluator as one
  interleaved stream. In the default `consecutive` mode the streak breaks on every
  alternation, no threshold is ever reached, and evaluation falls through to its
  healthy default. A satellite failing 100% of the time was therefore invisible
  for as long as a local check succeeded between its runs.

  A slice is now an **(environment, source)** pair - one environment as probed
  from one location - and each is evaluated on its own window, with the worst
  result deciding the check. This is the same rule environments already followed;
  the source dimension was simply never considered. Both the system rollup and the
  system overview were affected, and both are fixed.

  Related correctness fixes that fall out of keying slices by source:

  - A **de-assigned satellite** (or the core after **Include local** is turned
    off) stops counting immediately instead of dragging the rollup with its last
    failures until they age out of the window. Its history moves under **Old
    checks**.
  - **Per-satellite environment scoping** is honoured when resolving slices, so a
    satellite narrowed to production no longer keeps a stale staging slice alive.
  - A satellite scoped to run env-less while the core fans out keeps its slice
    live; the "has a live environment slice" question is now answered per
    location, as the backend already did.

  The system overview shows one row per slice and names the location (for example
  **EU West**) as soon as a check runs from more than one place. A check that only
  ever runs on the core shows no location label - there is nothing to
  disambiguate.

  `checkStatuses[].slices` and the overview's per-slice entries carry the
  breakdown (`sourceId`, `sourceLabel`, `sourceOrphaned`) on the wire, and
  `sliceCount` / `failingSliceCount` now count locations as well as environments -
  so a check probing one environment from the core and one satellite contributes
  2 to the dashboard's "X of Y checks failing" denominator, not 1.

- be74b01: Satellites run per environment, and can be scoped to specific ones

  Satellites were handed no environment information at all, so every result they
  reported was stored env-less. On a system with environments that meant satellite
  checks contributed nothing to per-environment health - and, until the preceding
  fix, were labelled "Old checks" for it.

  A satellite now fans out exactly as the local executor does:

  - `getAssignmentsForSatellite` resolves each assignment's effective environments
    and sends them with the assignment.
  - The agent schedules ONE run per environment and reports each result with its
    `environmentId`, so per-environment history, charts and rollups include
    satellite results.
  - Collectors on a satellite now receive the `environment` run-context block, so
    `{{ environment.<key> }}` templating resolves there exactly as it does locally.

  **A satellite can also be scoped to specific environments.** Without that, every
  satellite would probe every environment - a staging-network satellite would start
  failing prod checks it has no route to, and one per-environment slice would merge
  results from satellites in different networks. A new `satelliteEnvironmentIds`
  map on the assignment scopes each satellite: an absent key means "all
  environments" (so every existing assignment behaves exactly as before), `[]` means
  one env-less run, and a list narrows to those ids. A satellite can only ever
  narrow the assignment's own selector, never widen it.

  Both protocol additions are optional, for version skew in either direction: an
  older satellite sends no `environmentId` and its runs are stored env-less as they
  always were, while an older core sends no environments and the agent falls back to
  a single env-less run.

  The assignment's Execution panel gains a per-satellite environment picker,
  shown for each assigned satellite once the system has environments.

  Thanks to [@stuajnht](https://github.com/stuajnht) for the valuable feedback.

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

### Patch Changes

- be74b01: Stop a system with no health data from reading as "Degraded"

  A system with no health checks (or whose checks have not run yet) has health
  status `unknown`, but two display paths treated every non-`healthy` status as a
  problem and fell through to the amber "Degraded" label - so a check-less system
  falsely showed "Degraded" on its detail page, in catalog rows, and as a problem
  card on the dashboard, with no incident, no failing check, and no failing
  dependency to explain it.

  Both now omit `unknown` alongside `healthy` (only `degraded` / `unhealthy`
  produce a badge or signal), matching the "an unmeasured system is no signal, not
  a fault" model the catalog rollup already uses:

  - `deriveHealthcheckSignals` (`@checkstack/healthcheck-common`) no longer emits a
    dashboard signal for an `unknown` system. Its doc already said healthy and
    unknown are omitted; the code only skipped healthy.
  - The system health badge (`@checkstack/healthcheck-frontend`) returns no badge
    for `unknown`. The decision was extracted into a pure `resolveHealthBadge`
    helper with unit tests.

  The dependency "Degrading impact" chips on the edge are unrelated - they show the
  edge's configured impact type, and the dependency warning engine already maps an
  unmeasured upstream to operational, so it raises no warning.

- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
  - @checkstack/notification-common@1.8.0
  - @checkstack/frontend-api@0.17.0
  - @checkstack/catalog-common@2.8.1

## 1.18.0

### Minor Changes

- 6c8b36b: Promote the health-check run-queue contract and the observability window
  math into `@checkstack/healthcheck-common`: `HEALTH_CHECK_QUEUE`,
  `HealthCheckJobPayload`, `fastPathJobId` (per-plugin prefix) and
  `computeWindowBounds`/`computeSecondsSinceLast` now have ONE definition
  that the queue owner (healthcheck-backend) and every observability
  strategy plugin import, replacing the per-plugin mirror copies that had
  to be kept in lock-step by convention. Enqueued job ids and window
  semantics are byte-identical; this is a drift-proofing refactor, not a
  behavior change.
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

- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
  - @checkstack/catalog-common@2.8.0
  - @checkstack/frontend-api@0.16.1
  - @checkstack/common@0.23.0
  - @checkstack/notification-common@1.7.2
  - @checkstack/secrets-common@0.3.3
  - @checkstack/signal-common@0.3.1

## 1.17.0

### Minor Changes

- a74fa01: Relocate health-check assignment management from the catalog-entered,
  system-centric Assignment IDE into the check editor itself, so a check's
  settings AND its assignments (with their per-system settings) are managed in
  one place. Users think in terms of "Health Checks", not the catalog - the
  old flow was discovered through a catalog system row and inverted that mental
  model.

  - **Check editor Assignment section** (edit mode): lists every assigned
    system as a tree group with the per-assignment panels (General, Thresholds,
    Retention, Execution with satellites + environment fan-out, Notifications)
    plus an "Assign to system..." picker that only offers systems the caller
    can manage. The `AssignmentIDENodeSlot`/`AssignmentIDEPanelSlot` extension
    points keep their names and context shape - extension node ids are
    namespaced per system internally so config-keyed ids (e.g. the anomaly
    panels) no longer collide across systems.
  - **New procedure `getConfigurationAssignments`** (config → systems, the
    inverse of `getSystemAssociations`), handler-authorized fail-closed: global
    configuration read or a team grant on the configuration sees every row;
    otherwise rows filter to systems the caller may read.
  - **`getConfiguration` relaxed** (handler-authorized): a reader of an
    ASSIGNED system may load the (redacted) configuration - the same exposure
    `getSystemConfigurations` already allowed - so system managers can open the
    editor. Unauthorized callers still get the same `undefined` as a missing id.
  - **RLAC**: the edit and config routes now declare
    `manageCapability.parentType: catalog.system`, so a pure system manager
    reaches the editor for its Assignment section; the config side renders
    read-only for them (Save disabled, strategies/collectors/access-control
    gated per-node) while their systems' assignment panels stay writable.
    GitOps-locked systems lock exactly their own assignment nodes.
  - **Catalog wayfinding**: the per-system row button is now a
    "Manage health checks" link opening the Health Checks list pre-filtered to
    that system (`?system=<id>`); the filtered list loads via the
    system-read-gated `getSystemConfigurations`, so it also works for system
    managers without healthcheck grants.

  BREAKING CHANGES: the standalone system-centric assignment page is removed -
  the `healthcheck` plugin's `assignments` route (`/assignments/:systemId`) no
  longer exists and `healthcheckRoutes.routes.assignments` is gone from
  `@checkstack/healthcheck-common`. Deep links to the old page now 404; use the
  check editor's Assignment section (or the filtered Health Checks list)
  instead.

- 4568dcc: Expose health check environment resolution to cross-plugin callers via a new
  `resolveEnqueueEnvironments({ configId, systemId })` procedure. It returns the
  effective environment ids a one-off run should enqueue for (or `[null]` for an
  env-less system) - the same fan-out the `run_now` automation and the recurring
  scheduler use. Gated by any healthcheck read capability (`typeScoped` read),
  consistent with the other utility reads.

  This lets a cross-plugin health trigger enqueue exactly the environment slices
  the run executor accepts. Previously such a caller could only enqueue an env-less
  run (`environmentId: null`), which the executor drops as stale for a system that
  has effective environments - so the trigger was a silent no-op for env-assigned
  systems. The log-stream fast-path health trigger is the first consumer (covered
  by the existing log streams changeset).

### Patch Changes

- Updated dependencies [a74fa01]
- Updated dependencies [4568dcc]
- Updated dependencies [a74fa01]
- Updated dependencies [d00e099]
  - @checkstack/frontend-api@0.16.0
  - @checkstack/signal-common@0.3.0
  - @checkstack/catalog-common@2.7.3
  - @checkstack/common@0.22.0
  - @checkstack/notification-common@1.7.1
  - @checkstack/secrets-common@0.3.2

## 1.16.2

### Patch Changes

- Updated dependencies [5e704cd]
  - @checkstack/frontend-api@0.15.0
  - @checkstack/catalog-common@2.7.2

## 1.16.1

### Patch Changes

- Updated dependencies [b80160a]
- Updated dependencies [bd41130]
  - @checkstack/frontend-api@0.14.2
  - @checkstack/notification-common@1.7.0
  - @checkstack/catalog-common@2.7.1

## 1.16.0

### Minor Changes

- 43e4484: Fix an N+1 in the catalog manager: the per-system "Health Checks" count badge
  fired one `getSystemAssociations` request per system row, each holding a pooled
  Postgres connection that contended with the background health-check run
  executor and could exhaust the pool on large catalogs.

  - Add `getBulkAssignedHealthCheckCounts({ systemIds })` to healthcheck, which
    returns per-system assignment counts (0 for systems with no assignments) from
    ONE grouped `COUNT(*) ... GROUP BY system_id` query. Read authorization
    matches the per-system endpoint it replaces (`configuration.read` +
    `catalog.system` read via `recordKey`), so a team-scoped user only sees counts
    for systems they may read.
  - `CatalogSystemActionsSlot` now passes `visibleSystemIds` (every system id in
    the row's list) so a per-row filler can bulk-fetch for the whole visible set
    in a single deduped request instead of one request per row. This mirrors how
    `CatalogBrowseHealthSlot` / `SystemSignalsSlot` already pass `systemIds`.
  - The health-check count badge now reads its count from that one deduped bulk
    query. N visible rows cause 1 request instead of N.

  State & scale: the counts are derived on read from the shared
  `system_health_checks` table, so every pod returns the same answer; no
  process-local or duplicated state is introduced.

- 43e4484: Name the failing health check in system-health notifications. The notification
  body now names the check that drove the transition (in addition to the system
  and environment), and a `healthcheck.healthcheck` subject is pushed alongside
  the `catalog.system` subject, deep-linked to the check's run history. Recovery
  notifications stay system-level. Adds a `createHealthcheckSubject` builder to
  `healthcheck-common`.

  Thanks to [@stuajnht](https://github.com/stuajnht) for the valuable feedback.

- 43e4484: Eliminate N+1 RPC fan-outs in the public status-page widget resolvers.

  Each of these widgets renders a PUBLIC page, so every per-item RPC was real
  external DB load. Three bulk-by-id endpoints replace the per-item fetches:

  - `healthcheck-common`: new `getBulkRunStats({ systemIds, startDate, endDate,
maxBuckets })` -> `{ stats: Record<systemId, RunStats> }`. The `systemHealth`
    widget's uptime column now issues ONE request for all systems instead of one
    `getRunStats` per system. Systems with no runs in the window are omitted, so
    the resolver's output is unchanged.
  - `incident-common`: new `getBulkIncidentUpdates({ incidentIds })` ->
    `{ updates: Record<incidentId, IncidentUpdate[]> }`. The incidents widget now
    fetches every selected incident's update timeline in ONE request instead of
    one `getIncident` per incident.
  - `maintenance-common`: new `getBulkMaintenanceUpdates({ maintenanceIds })` ->
    `{ updates: Record<maintenanceId, MaintenanceUpdate[]> }` (symmetric with the
    incident endpoint) for the maintenance widget.

  The new update endpoints apply the same per-item audience filter as
  `getIncident` / `getMaintenance`, so internal/logged-in updates and author
  identity never leak to a non-manager caller. Each endpoint is keyed by the
  resource id and gated with the record post-filter (`recordKey`) matching the
  single endpoint's read scope, mirroring `getBulkSystemHealthStatus` /
  `getBulkIncidentsForSystems`. Widget DTO output is unchanged - this is a pure
  request-count optimization.

- 43e4484: Status pages can now publish only a subset of catalog environments. The page
  builder gains a "Published environments" picker (empty = all environments, the
  backward-compatible default). When a non-empty set is selected, the page omits
  status, incidents, maintenances and uptime for systems that belong to none of
  the selected environments.

  - Status pages store an optional `publishedEnvironmentIds` set (new nullable
    `published_environment_ids` column; NULL = all environments, so existing pages
    are unchanged) exposed on `StatusPage`, `createStatusPage`, and
    `updateStatusPage`.
  - The scope is threaded onto `WidgetResolveContext.publishedEnvironmentIds` as
    opaque strings and passed identically to `resolvePublic`,
    `resolveScopedSystems`, and `resolveScopedSystemsDetailed` (and the email
    subscribe clamp + fan-out), so what a page shows, offers for subscription, and
    emails about all agree.
  - Health widgets recompute per environment: they read the per-environment health
    matrix and roll up only the selected environments. `getBulkRunStats` and
    `getRunStats` gain an optional `environmentIds` filter so uptime counts only
    runs recorded in the selected environments.
  - Incident and maintenance widgets filter their feed and scope by intersecting
    each item's affected systems with the environment-visible systems. Incidents
    and maintenance windows carry no environment of their own, so a system in
    several environments makes its items visible on a page publishing ANY of them
    (the multi-environment caveat).

### Patch Changes

- 43e4484: fix(healthcheck): disabling an environment for an assignment now clears its stale slice from the rollup and overview immediately

  Disabling an environment for a health-check assignment (removing it from the
  assignment's `environmentIds`) stopped that environment from fanning out, but a
  check that was FAILING there kept dragging the system health rollup/badge to
  unhealthy and kept showing as a live failing row in the system overview. Because
  the rollup is recomputed by an event-driven consumer subscribed to per-env health
  CHANGES, and a disabled env produces no further runs (so no change event fires),
  the stale unhealthy status was never recomputed away - it only cleared
  incidentally, once the disabled env's runs aged out of the bounded run window
  (which needs the assignment's OTHER active environments to produce enough newer
  runs first). With a single active/failing env, it could persist until retention.

  Scope: this reconciles environments DISABLED/removed ON THE ASSIGNMENT (its
  `systemHealthChecks.environmentIds` selector - switching to Specific and
  deselecting, or None).

  Fixes:

  - The rollup aggregation (`getSystemHealthStatus`) and the per-check status in
    `getSystemHealthOverview` now consider only CURRENTLY-EFFECTIVE environment
    slices, derived from the durable `systemHealthChecks.environmentIds` selector
    (catalog-free, identical on every pod). A slice whose environment was disabled
    for the assignment, or the stale env-less slice of a check that now fans out,
    no longer contributes.

  Known limitation: under an "all-environments" assignment (`environmentIds` is
  `null`), an environment removed only from the system's CATALOG MEMBERSHIP (rather
  than disabled on the assignment) can still contribute to the backend rollup/badge
  until the assignment is re-evaluated, because the rollup read path is
  intentionally catalog-free for horizontal-scale correctness (it must return the
  same answer on every pod without a per-read catalog lookup). This is pre-existing;
  the frontend overview, which can see membership, still orphans such a slice.

  - Each environment is now windowed by its OWN query in the rollup, instead of a
    single shared `LIMIT` across the mixed-env pool. The old shared window
    truncated per-env evaluation for checks that fan out to many environments (or
    with large threshold windows); every environment now gets its full evaluation
    depth.
  - Changing an assignment's environment set now triggers an immediate rollup
    recompute for that system, so the persisted `health` entity (badge + SLO
    downtime) converges at once rather than waiting for stale runs to age out.
  - The system-overview frontend tucks a slice whose environment was disabled for
    the assignment under "Old checks" (system membership alone could not detect it,
    since the environment is still part of the system). `getSystemHealthOverview`
    now returns each check's `environmentIds` selector to drive this.

  Shared pure helpers `selectorIncludesEnvironment` / `isEnvSliceEffective` /
  `selectEffectiveEnvKeys` are added to `@checkstack/healthcheck-common` so the
  backend and frontend agree on effective-slice detection.

- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
  - @checkstack/catalog-common@2.7.0
  - @checkstack/notification-common@1.6.0
  - @checkstack/frontend-api@0.14.1

## 1.15.0

### Minor Changes

- 8aae4e2: Count fanned-out environment slices in the dashboard's "X of Y checks failing".

  The dashboard problem card counted CHECKS, so a system with a single check that
  fans out to three environments showed "Unhealthy 1 of 1 checks failing" even
  when only one of the three environments was failing. It now counts (check ×
  environment) slices: that system reads "1 of 3 checks failing", and a system
  with a three-environment check plus a single-environment check with one
  environment failing reads "1 of 4 checks failing". An env-less check counts as a
  single slice, so a system with no environments reads exactly as before.

  The per-check status DTO (`SystemCheckStatus`, returned by
  `getSystemHealthStatus` / `getBulkSystemHealthStatus` /
  `getBulkSystemHealthMatrix`) gains two fields: `sliceCount` (environment slices
  this check currently fans out to, always >= 1) and `failingSliceCount` (how many
  of those slices are non-healthy). `deriveHealthcheckSignals` sums them across
  checks for the honest numerator/denominator.

- f93ee7a: Fix a class of 403s where team-scoped managers were blocked from endpoints they
  needed. A repo-wide audit of every `instanceAccess: { global: true }` procedure
  found more instances of the same bug behind the health-check editor fix: an
  endpoint on a team-scopable resource type, gated so only the GLOBAL access rule
  (never a team grant) authorizes it.

  Automation: the editor utilities and catalogs (`validateDefinition`,
  `listTriggers`, `listActions`, `listArtifactTypes`, `listAutomationGroups`,
  `listAutomationTemplates`, `renderTemplate`, `testScript`) now use `typeScoped`
  so a team-scoped automation manager can author without the global rule. The run
  endpoints (`listRuns`, `getRun`, `cancelRun`, `getRunScopeForReplay`) are scoped
  to their parent automation via `parentScope` on `automationId`; `getRun`,
  `cancelRun`, and `getRunScopeForReplay` now take the owning `automationId`
  (always available in the run URL/editor) and the handler filters the run fetch by
  it, so a run id cannot be paired with a foreign automation the caller happens to
  hold a grant on. The two migration-admin endpoints stay `global: true` (genuine
  platform-admin actions).

  Health check: `validateConfiguration` (editor deep-validate) and
  `getPlatformNotificationDefaults` (fetched on every assignment-editor mount) move
  to `typeScoped`. The paired WRITE `setPlatformNotificationDefaults` stays
  `global: true` on purpose - it rewrites instance-wide defaults for every team, so
  a single team grant must not authorize it. Because that write stays global-only,
  the assignment editor's "Notification defaults" button is now gated on the global
  `configuration.manage` rule (`healthcheck-frontend`), so a team-scoped manager no
  longer sees an editor whose Save always 403'd.

  Anomaly: the anomaly settings panels embedded in the health-check editor
  (`updateAnomalyConfig` / `getAnomalyConfig` and `updateAnomalyAssignmentConfig` /
  `getAnomalyAssignmentConfig`) were authorized against the non-team-scopable
  `anomaly_feed` type (via `global: true` or an `idParam` that could never match a
  team grant), so a team-scoped manager who owns the check/system saw "Save
  Defaults" / "Save Exceptions" buttons whose Save always 403'd. They now
  `parentScope` on the owning health-check configuration (`healthcheck.healthcheck`)
  and catalog system (`catalog.system`) respectively, so managing the check/system
  authorizes reading and editing its anomaly settings. The frontend needed no
  change: those buttons were already disabled for non-managers, and the panels are
  only reachable inside the manager-gated editor. Also, the automation "New
  automation" template picker (`automation-frontend`) gated its page on the bare
  global manage rule; it now uses the create capability, so a team-scoped creator
  (whom the route already reveals the page to) is no longer shown a blocked page.

  Incident & maintenance: `removeLink` was `global: true` because its input carried
  only the link id. It now takes the owning `incidentId` / `maintenanceId`
  (mirroring `addLink`), authorizes per-instance via `idParam`, and the service
  scopes the delete by that parent id so a link cannot be removed by pairing its id
  with a different incident/maintenance the caller manages. The AI `removeLink`
  tools carry the parent id too.

  BREAKING CHANGES: `automation.getRun`, `automation.cancelRun`,
  `automation.getRunScopeForReplay`, `incident.removeLink`, and
  `maintenance.removeLink` now require a parent id (`automationId` /
  `incidentId` / `maintenanceId`) in their input. Endpoints previously gated by a
  global rule alone now also accept the owning team's grant; no endpoint became
  more permissive for a user who lacks both the global rule and a relevant team
  grant.

  Not team-scopable, so intentionally left `global: true` (verified by the audit):
  catalog environments, anomaly config, SLO list/streak/milestone reads and
  health-check history/stats (their read rules are public/default), and every
  hand-rolled HTTP route (global admin/infra or already team-aware).

- 8aae4e2: Show the last successful run per check (or per check+environment when fanned
  out) in the system overview.

  Each overview row that is currently degraded or unhealthy now shows when it was
  last healthy (for example "Healthy until 2h ago", or "Never healthy" when it has
  never succeeded), so operators can see at a glance since when a system has been
  degraded or unhealthy without opening the drawer.

  `getSystemHealthOverview` gains a `lastSuccessfulRunAt` field at both the check
  level (most recent healthy run across all of the check's environments) and per
  environment (`perEnvironment[].lastSuccessfulRunAt`). It is computed with a
  dedicated max-per-environment aggregate query OUTSIDE the bounded sparkline
  window, so it stays accurate even when a check has been failing for far longer
  than the last runs shown in the sparkline.

- f93ee7a: Fix a 403 that blocked team-scoped health-check managers from opening the
  health-check editor.

  The editor's utility endpoints (`healthcheck.getStrategies`,
  `healthcheck.getCollectors`, `healthcheck.testCollectorScript`, and the
  script-package SDK/type endpoints) were gated with `instanceAccess: { global:
true }` or a separate global `script-packages.read` rule. A `global: true` gate
  is enforced ONLY against a caller's global access rules - team grants never
  satisfy it - so a user who could manage a health check through a team grant, but
  did not hold the global `healthcheck.configuration.read` rule, got a 403 on the
  metadata endpoints the editor needs and could not open it.

  New `typeScoped` instanceAccess mode. A no-instance utility/catalog endpoint can
  now be gated by ANY team grant of its resource type (or the global rule): a
  `viewer`/`editor`/`owner` grant on any instance, or a `creator`
  (create-capability) grant so a team member who may CREATE the type can open its
  authoring UI before owning an instance. `healthcheck.getStrategies` /
  `getCollectors` use it at read level; `testCollectorScript` at manage level.
  Backed by an `includeCreator` option threaded through `hasAnyTypeGrant`
  (store -> auth S2S contract -> `AuthService`), so the create-capability path is
  counted only where intended (the list/record post-filter keeps its old
  semantics). The boot validator recognises `typeScoped` as one of the mutually
  exclusive modes.

  Script-package authoring endpoints relaxed to authenticated. `getInstallState`
  and the two raw type routes (`/api/script-packages/sdk-types/:version` and
  `/api/script-packages/types/:hash/:spec`) now require only authentication, not
  the global `script-packages.read` grant. They serve IntelliSense metadata
  (installed package inventory, `.d.ts` closures, the `@checkstack/sdk` bundle) -
  no secrets - which any script author, including a team-scoped health-check
  manager, needs. The install/registry MANAGE endpoints stay restricted.

  Why the team-permission guards did not catch this: `check:manage-capabilities`
  only covers management routes/nav, not the procedures a page calls; the boot
  conformance validator treats `global: true` as a deliberate, valid "not
  team-scoped" marker and cannot tell it is actually a dependency of a
  team-scopable editor flow. The RLAC rule now documents `typeScoped` as the
  correct mode and warns against `global: true` for endpoints a team manager
  needs.

### Patch Changes

- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
  - @checkstack/common@0.22.0
  - @checkstack/frontend-api@0.14.0
  - @checkstack/catalog-common@2.6.3
  - @checkstack/notification-common@1.5.3
  - @checkstack/secrets-common@0.3.2
  - @checkstack/signal-common@0.2.17

## 1.14.0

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

- 9d30324: Incidents can now optionally override the health status of their affected
  systems. When creating or editing an incident you can pick "Override system
  health" (Degraded or Unhealthy); while the incident is active (not resolved)
  that status is folded into every affected system's derived health via
  worst-wins, so it shows on every health surface (status pages, dashboards,
  dependency map, catalog badges). A health check reporting a worse status still
  wins, and the override lifts automatically when the incident resolves. This
  covers components that no automated check can monitor (e.g. a running app whose
  licenses were revoked so it won't open).

  The override is a deliberate operator choice, independent of the incident's
  severity. A new service-typed incident RPC `getActiveHealthOverrides` exposes
  active overrides per system, which `@checkstack/healthcheck-backend` reads and
  folds into `getSystemHealthStatus`. The system-health response gains an optional
  `override` field naming the contributing incident so UIs can explain why a
  system reads unhealthy when its checks look fine. The system health badge uses
  it to show, on hover, when a status was forced by an incident.

  The dashboard "problem system" signal attributes an override-forced status to
  the incident ("Forced by incident: <title>") instead of misreporting
  "0 of N checks failing", while a genuinely worse health check still drives the
  signal and its detail. Public status pages reflect the forced status but never
  carry the incident title (the widget DTOs project only the status), so an
  override cannot leak the name of a hidden incident.

  Behavior change: a system's derived health now reflects active incident
  overrides in addition to its health checks. Adds a forward-only migration for
  the new nullable `incidents.health_override` column.

  Thanks to [@stuajnht](https://github.com/stuajnht) for the valuable feedback
  that shaped this release.

## 1.13.0

### Minor Changes

- c55d7c6: Make collector assertions analyzable: structured per-assertion outcomes on
  every run, pass/fail counts in every aggregate tier, and dedicated analysis
  surfaces. Previously a passing assertion left no trace and only the first
  failure was recorded as a string.

  - `@checkstack/healthcheck-common` adds the assertion-analytics contract:
    `AssertionOutcomeSchema`, per-bucket `BucketAssertionStats` (stored under
    the platform-owned top-level `assertions` key of `aggregatedResult`), and
    the canonical assertion identity key (`computeAssertionKey` /
    `parseAssertionKey`, a JSON tuple of field/jsonPath/operator/value).
    Editing an assertion starts a new series; identical duplicates collapse.
  - The executor evaluates ALL assertions (no first-failure short-circuit) and
    stores `_assertions` on each collector entry alongside the unchanged
    `_assertionFailed` compatibility string. Pass/fail counts are folded into
    the hourly realtime aggregation, the on-read raw tier, cross-tier bucket
    re-merges, and the daily retention rollup (assertion counts are the only
    `aggregatedResult` content that survives the rollup - they are purely
    additive), so assertion analytics do not silently end at the hourly
    retention horizon.
  - Satellite ingest now evaluates assertions on the core
    (`ingestSatelliteResult`), downgrading a satellite-reported healthy run
    whose assertions fail, and strips ephemeral result fields (e.g. raw HTTP
    bodies) at ingest for parity with local runs. BEHAVIOR CHANGE:
    satellite-executed checks previously never enforced assertions at all;
    they now do, with no satellite upgrade or wire-protocol change. Buffered
    satellite results are evaluated against the configuration current at
    ingest time.
  - The run detail gains an Assertions tab (per-collector groups, pass AND
    fail rows with expected vs actual, a legacy fallback for pre-feature
    runs), and the drawer's auto-chart grid leads each collector group with
    per-assertion pass-rate tiles (sparkline of per-bucket pass rate,
    expandable to a pass/fail StackedTimeline; currently-configured assertions
    appear before any data exists, historical-only series are flagged).

  State & scale: all new state lives in the existing `healthCheckRuns.result`
  and `healthCheckAggregates.aggregated_result` jsonb columns (durable, shared
  Postgres - no new tables, no pod-local state); reads resolve identically on
  every pod; the run-vs-bucket duplication is the platform's existing
  raw-vs-aggregate tiering with the existing single-writer upsert paths.

### Patch Changes

- Updated dependencies [c55d7c6]
  - @checkstack/common@0.21.0
  - @checkstack/catalog-common@2.6.2
  - @checkstack/frontend-api@0.13.2
  - @checkstack/notification-common@1.5.2
  - @checkstack/secrets-common@0.3.1
  - @checkstack/signal-common@0.2.16

## 1.12.0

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
  - @checkstack/secrets-common@0.3.0
  - @checkstack/common@0.20.0
  - @checkstack/catalog-common@2.6.1
  - @checkstack/frontend-api@0.13.1
  - @checkstack/notification-common@1.5.1
  - @checkstack/signal-common@0.2.15

## 1.11.0

### Minor Changes

- 0cac684: Align the health-check run-history gates end to end. The history surfaces had a
  three-way drift: the route allowed `configuration.read`, the page required
  manage capability, and the procedures required the standalone
  `healthcheck.details` rule - so global read-rule holders reached a page that
  denied them, and team-scoped managers passed the page gate but got 403s from
  every data call.

  Detailed run history is now a MANAGER surface everywhere, with system owners
  included: access requires global `configuration.manage`, a team manage grant
  on the CONFIGURATION, or manage access to the SYSTEM - a system's owning team
  sees every run of that system, whoever owns the configuration.

  - Routes, pages, drawer links, and the anomaly/health signals gate on the
    manage capability (with `catalog.system` as the parent type); the drawer and
    chart hook check the caller's grant on the specific configuration OR system.
  - All three history procedures (`getDetailedHistory`,
    `getDetailedAggregatedHistory`, `getRunById`) are authorized in the handler
    via a shared fail-closed module (`history-access.ts`) - the triple-OR is not
    expressible with the declarative instanceAccess modes. `getRunById`
    authorizes against the fetched run's own configuration/system, and answers
    `undefined` for unauthorized callers so run ids don't leak existence.
  - The feed (`getDetailedHistory`) scopes team callers to runs of their
    configurations UNION runs of their systems, with correct pagination totals.

  BREAKING CHANGES:

  - The standalone `healthcheck.details` access rule is REMOVED. Roles that held
    `details` without `configuration.manage` lose access to detailed run data;
    grant them the manage rule (or a team grant on the configuration/system)
    instead. Stale role rows referencing the removed rule are inert.
  - `getDetailedAggregatedHistory` is `authenticated` (was `public`); anonymous
    callers could never pass its access rule anyway.

## 1.10.0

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

- d9f4654: Fix team-scoped health-check management being invisible. Health-check
  configuration team grants are keyed on `healthcheck.healthcheck` (the RPC
  middleware derives the grant key from the configuration access rule's
  `resource`, and that rule is `accessPair("healthcheck", ...)`), but the frontend
  capability gate, the route `manageCapability`, and the Teams grant-name resolver
  all declared `healthcheck.configuration`. Because the two never matched, a user
  who could manage a health check via a team grant (without the global manage
  rule) saw none of the health-check management surfaces, and health-check grant
  names did not resolve in the Teams admin UI.

  `healthCheckResourceTypes.configuration` now resolves to `healthcheck.healthcheck`
  (with a regression test pinning it to the middleware's grant key), the resolver
  registers under the same type, and the create/edit/assignments routes gain the
  `manageCapability` they were missing so team-scoped health-check managers (and,
  for create/assign, system managers) can reach them. This is a non-breaking fix:
  no stored access-rule id or grant key changes.

- 21e0d88: Paused health-check configurations no longer contribute to their systems'
  health aggregate, pausing one now closes any open SLO downtime event it was
  keeping open, and the system overview's "Health Checks" list renders a
  "Paused" pill for paused checks instead of their stale run-evaluated status.

  Previously, pausing a configuration only skipped execution — its stale
  failing runs inside the evaluation window kept the system's rollup status
  `degraded`/`unhealthy`, which in turn kept any open SLO downtime event open
  until those runs aged out, and the system overview list still showed the
  paused check as "Unhealthy". Now:

  - `getSystemHealthStatus` excludes paused configurations from the worst-
    wins aggregate, so a system whose only failing check is paused reads
    healthy (and paused checks no longer drive the system's red badge).
  - The `pauseConfiguration` RPC recomputes the rollup `health` entity for
    every system the config is enabled-assigned to. If the recomputed
    aggregate transitions degraded → healthy, the existing `HEALTH_ENTITY_KIND`
    "recovered" edge fires and the SLO engine closes the open downtime event
    at the pause time. If the system stays degraded (other failing checks),
    the event correctly stays open.
  - `resumeConfiguration` intentionally does NOT recompute. The next actual
    run drives any degraded transition: if the check still fails, a fresh
    downtime event opens (the previous one was closed on pause, so the
    `handleSystemDown` idempotent guard doesn't suppress it); if it now
    passes, no event opens. This avoids fabricating a downtime from stale
    last-known state when the underlying condition may have been fixed
    during the pause.
  - `getSystemHealthOverview` now returns a `paused` boolean per check. The
    system overview's "Health Checks" list renders a "Paused" pill (unknown
    tone) for paused checks instead of the run-evaluated status, while still
    showing the pre-pause sparkline for context. Paused checks only appear
    under the "All" filter tab, not "Failing" or "Healthy".

- 52c55bf: Per-environment health semantics: rollup no longer masks sibling outages,
  and notifications + automation windows are env-scoped.

  ## The bug

  When a `(system, configuration)` assignment fanned out to multiple
  environments and only some of them failed, the system rollup could
  read **healthy** (masking a permanently-failing env), or **flap**
  healthy↔degraded/unhealthy tick-by-tick whenever env insertion order
  drifted, because the rollup derivation flattened every env's runs into
  one `timestamp DESC` list and handed the interleaved list to the
  threshold evaluator. The default `consecutive` mode walks newest-first
  and breaks the streak on the first interleaving env, so the rollup
  collapsed to whichever single env's status the most recent run landed
  on. Each flap fired an escalation/recovery notification + a
  `system_health_changed` trigger event.

  ## What changed

  - **`getSystemHealthStatus(systemId)` rollup** now groups the latest
    run window by `environmentId`, evaluates the threshold window PER
    ENVIRONMENT, and takes worst-wins across envs within each association
    (unhealthy > degraded > healthy) before worst-wins across associations.
    This is stable regardless of env insertion order or multi-pod racing.
    For a single-env (or env-less-only) assignment this reduces to the
    pre-existing flat-window behavior. Per-env and env-less slices
    (`environmentId: string` / `null`) are unchanged.
  - **`getSystemHealthOverview`** now groups runs per `(configurationId,
environmentId)`, evaluates each env's slice on its own monotonic run
    window, and worst-wins across envs — mirroring `getSystemHealthStatus`.
    The response carries `environmentId` on every `recentRuns[]` entry,
    and adds `perEnvironment[]` per check (one entry per env with its own
    `status` and env-scoped `recentRuns`) so a frontend can render one
    row per `(check, environment)` pair, surfacing per-env outages the
    rollup intentionally hides in the aggregate view. The top-level
    `recentRuns[]` and `status` keep their pre-existing shape for
    backwards compatibility (single-env checks are unchanged).
  - **`HealthCheckSystemOverview`** (frontend) now flattens multi-env
    assignments into one row per `(check, environment)` — each row carries
    the check name, an env pill (resolved via the same
    `getSystemEnvironments` query the drawer already uses), the per-env
    status, sparkline, and last-run. With the "Failing"/"Healthy" filter
    now scoped per env, a permanently-failing environment surfaces as its
    own failing row beside its healthy sibling, instead of being masked by
    the rollup's worst-wins / latest-wins. Single-env and env-less
    assignments render the historical single row (no env pill). Clicking
    any env row opens the check-level drawer, scoped to that env via the
    server-side env filter on the queries below — the drawer's run
    history table, charts, and tiles all see only the (check, environment)
    pair the operator clicked, never a mixed-env pool.
  - **`getHistory`, `getDetailedHistory`, `getRunStats`,
    `getAggregatedHistory`, and `getDetailedAggregatedHistory`** now accept
    an optional `environmentId: string | null` input that filters
    server-side at the DB layer (`environment_id = $X` for an env, `IS
NULL` for the env-less slice, no predicate when omitted). The drawer's
    charts and Recent Runs table pass the clicked row's `environmentId`
    so the pagination, totals, and buckets reflect only that env — a
    client-side filter would double-paginate and miscount totals; the
    filter is at the DB so the data is honest end-to-end. The aggregated
    history applies the env filter to all three tiers the cross-tier
    aggregation engine reads (raw `health_check_runs` + hourly and daily
    `health_check_aggregates`), since both tables are env-keyed. Single-env
    and env-less rows omit the filter, so historical callers are
    unchanged.
  - **Anomaly baselines are NOT yet env-scoped** — `anomaly_baselines` is
    keyed on `(systemId, configurationId, fieldPath)` with no
    `environmentId` column, and the detector computes a single baseline
    across all envs of an assignment. Scoping the drawer's anomaly overlay
    per env needs a schema migration + a per-env detector rewrite, and is
    tracked as a follow-up. The drawer continues to show the cross-env
    baseline next to the (now env-scoped) history + charts.
  - **`system_health_changed` / `system_degraded` / `system_healthy`
    triggers** now partition by `(systemId, environmentId)` instead of
    the bare `systemId` when the trigger fires from a per-env change.
    Two failing environments of one system now fire two distinct events
    with independent flapping/dwell/dedup windows — operators can author
    per-env automations and get per-env notifications. A bare rollup
    transition (`environmentId` absent) partitions on `systemId` alone,
    so existing recipes that read only `payload.systemId` keep working.
  - **`notifyStateChange`** now accepts `environmentId` +
    `environmentName`. Per-env notifications get an env-qualified title
    (`"System health critical (prod): ..."`) and body, and an
    env-qualified collapse key (`systemHealthCollapseKey(systemId, envId)`)
    so two failing envs render as two independent cards instead of
    merging into one. Suppression checks (maintenance/incident) remain
    system-scoped.

  ## Notes

  - Each failing env now fires its own `system_health_changed` event with
    its own partition — this is the documented migration away from the
    bug-report flapping cadence into a per-env flap cadence. Operators
    with existing `window:` / `dwell:` recipes on `system_health_changed`
    may see different refire cadence per env (one flapping env no longer
    drowns out its steady sibling). To opt back into the pooled
    historical behavior, an automation recipe can override its own
    `partitionBy: (p) => p.systemId`.
  - `SYSTEM_STATUS_CHANGED` remains rollup-only (one broadcast per tick
    on the rollup status transition): it drives low-noise cache
    invalidation for `SystemHealthBadge` and `DependencyBadge`, and the
    per-env trigger events above already cover per-env automation needs.

- d2d49cf: Show the environment for fanned-out runs in the dashboard Recent Activity feed.
  The `healthcheck.run.completed` signal now carries optional `environmentId` and
  `environmentName` fields, populated at the two per-environment fan-out broadcast
  sites in the run executor. The Dashboard "Recent activity" terminal feed renders
  the environment name inline (`system (config) @ env -> status`) when a run was
  fanned out to an environment. Runs that are not environment-scoped omit both
  fields and render exactly as before, so their behavior is unchanged.
- 0d912a3: Make the frontend fully RLAC-aware so team-scoped users see and can use exactly
  what the backend already authorises - no more, no less. Previously every nav
  entry, route, management page, create button, per-row action, and resource
  picker gated purely on a user's GLOBAL access rule, so a user whose team manages
  a system saw none of the surfaces the backend would happily let them use, and
  (where a page did render) could select systems they don't manage and only fail
  after submit.

  Platform primitives (on `AccessApi`, from `@checkstack/frontend-api`, implemented
  in `@checkstack/auth-frontend`). Each ORs the global RBAC rule with team-derived
  (ReBAC) grants, so a global-rule holder always sees everything:

  - `useCanCreate({ accessRule, objectType, parentType? })` - may the user create
    this type (global rule, a team `creator` grant, or managing a parent resource).
  - `useCanAccessType({ accessRule, objectType, parentType? })` - may the user
    reach a management SURFACE for this type at all (create capability OR managing
    any existing object of the type / its parent). Powers route guards, sidebar
    entries, and a management page's top-level `allowed`.
  - `useResourceAccess({ accessRule, objectType, resourceIds })` - a `canAccess(id)`
    predicate for per-row controls and for filtering resource pickers.

  Backed by three authenticated `auth` RPC procedures - `canCreate`,
  `myManageableTypes`, and `listMyAccessibleResources` - the frontend-facing
  mirrors of the existing S2S authorization endpoints, resolved against the
  caller's own team grants.

  Route/nav gating is now capability-aware: a route may declare
  `manageCapability: { objectType, parentType? }`; the route guard and sidebar then
  show/allow it for team-scoped users via `myManageableTypes`. Applied to the
  catalog, incident, maintenance, SLO, healthcheck, automation, and status-page
  management routes. The route guard resolves this through a single
  `useRouteAccess` hook with a constant hook count, since the guard is reconciled
  in place as the URL changes (a conditional hook there would trip the rules of
  hooks).

  Resource types are now typed, plugin-qualified constants. A new
  `resourceType(pluginMetadata, localType)` factory in `@checkstack/common` mints a
  nominal `ResourceType`, and each `*-common` package exports its constants (e.g.
  `catalogResourceTypes.system`, `incidentResourceTypes.incident`). The capability
  APIs accept `ResourceType`, so a mistyped `"catalog.system"` string now fails
  typecheck instead of silently breaking a gate.

  Resource pickers now offer only what the backend will accept:

  - Incident and maintenance "Affected Systems" pickers show only systems the user
    manages (or all with the global rule), matching the backend's requirement of
    MANAGE on every referenced system.
  - SLO creation is now system-scoped end to end: `createObjective` gains a
    `catalog.system` parent gate (managing the target system authorises creating an
    SLO for it, like incident/maintenance), and the SLO editor's system picker is
    filtered to manageable systems.
  - Catalog group and environment membership (add-to-group / add-to-environment,
    per-row and bulk) is gated on managing the system being (re)assigned.
  - The health-check assignment surface (Assignment IDE + the system-detail
    "Health Checks" action) requires MANAGE on the target system.

  Catalog membership chips only render a removable "x" for systems the user
  manages (removing a group/environment membership requires managing the system),
  and the Dependency Map only lets a user originate an edge from a system they
  manage (the source is access-checked; the target is not).

  Owning-team correctness: a parent-gated creator (team member, no global rule)
  who left the owning team unset previously created an object with no team grant -
  which they then could not edit. The `authorizeCreate` parent-gate path now
  resolves an owning team instead of silently orphaning the object (auto-assigns
  when the caller belongs to exactly one team, requires an explicit choice when
  several), and the `TeamOwnershipPicker` marks the field required and
  auto-selects the sole eligible team.

  Dependency writes are fixed to authorize on the SOURCE system. `createDependency`
  / `updateDependency` / `deleteDependency` previously used `instanceAccess:
{ idParam: "systemId" }`, which made the middleware look for a `dependency` grant
  keyed by the system id - a grant that never exists - so every team-scoped source
  manager was denied ("Access denied to resource dependency:<systemId>"). They now
  `parentScope` on `catalog.system` manage, so managing the source system
  authorises editing its dependencies (the target is not access-checked), matching
  health-check assignment.

  The backend authorization changes are limited to: the new read-only capability
  procedures (`canCreate` / `myManageableTypes` / `listMyAccessibleResources`), the
  SLO create parent gate, the `authorizeCreate` owning-team resolution, and the
  dependency source-scope fix. Everything else only aligns the UI with
  authorization the backend already enforced.

### Patch Changes

- Updated dependencies [d1b71b6]
- Updated dependencies [d9f4654]
- Updated dependencies [e430fbe]
- Updated dependencies [eab80e3]
- Updated dependencies [259b93c]
- Updated dependencies [53666a7]
- Updated dependencies [0d912a3]
  - @checkstack/notification-common@1.5.0
  - @checkstack/frontend-api@0.13.0
  - @checkstack/common@0.19.0
  - @checkstack/catalog-common@2.6.0
  - @checkstack/signal-common@0.2.14

## 1.9.0

### Minor Changes

- defb97b: fix(healthcheck): emit a realtime signal on config/assignment changes

  The health-check executor broadcasts run/status signals, but config and
  assignment CRUD (create/update/delete/pause/resume, associate/disassociate,
  create-and-assign) emitted nothing - so a check created or edited out-of-band
  (the AI assistant, GitOps, another pod/user) did not appear in an open Health
  Checks list until the first run fired a status signal, up to an interval later.

  Add a `HEALTHCHECK_CONFIG_CHANGED` (`healthcheck.config.changed`) signal,
  broadcast from every config/assignment mutation, so the frontend signal
  auto-invalidator refreshes the `[[healthcheck]]` cache on every connected client
  immediately.

- defb97b: feat(healthcheck): atomically create and assign a health check in one step

  Add a `createAndAssign` RPC that creates a health-check configuration and
  assigns it to a system in a single transaction, so the common "one system, one
  check" case can never leave a dormant, unassigned check that runs nothing. When
  the assignment is enabled it is scheduled immediately, exactly like
  `associateSystem`.

  The AI `healthcheck.propose` tool now prefers the HTTP strategy for a URL
  (instead of authoring a script health check) and, when given `assignToSystemId`,
  creates, assigns, and starts the check in the same approval.

  Also fixes a latent bug where the `associateSystem` handler silently dropped the
  per-assignment `notificationPolicy` before it reached the database.

### Patch Changes

- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
  - @checkstack/catalog-common@2.5.0
  - @checkstack/common@0.18.0
  - @checkstack/frontend-api@0.12.1
  - @checkstack/notification-common@1.4.2
  - @checkstack/signal-common@0.2.13

## 1.8.1

### Patch Changes

- 2e20792: Declare `sideEffects` (CSS-only) so bundlers can tree-shake these packages' barrel exports

  These packages now declare `"sideEffects": ["**/*.css"]` in their
  `package.json`. This lets a consuming bundle drop unused barrel re-exports
  instead of pulling a whole package's component graph when only one
  provider/hook is imported (e.g. importing `SessionProvider` no longer dragged an
  admin form). It is build metadata only - no runtime behavior change.

- Updated dependencies [2e20792]
- Updated dependencies [2e20792]
  - @checkstack/frontend-api@0.12.0
  - @checkstack/catalog-common@2.4.3
  - @checkstack/notification-common@1.4.1
  - @checkstack/signal-common@0.2.12
  - @checkstack/common@0.17.0

## 1.8.0

### Minor Changes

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

- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
  - @checkstack/notification-common@1.4.0
  - @checkstack/common@0.17.0
  - @checkstack/frontend-api@0.11.1
  - @checkstack/catalog-common@2.4.2
  - @checkstack/signal-common@0.2.11

## 1.7.1

### Patch Changes

- Updated dependencies [b1a5f3c]
  - @checkstack/frontend-api@0.11.0
  - @checkstack/catalog-common@2.4.1

## 1.7.0

### Minor Changes

- 551eaa9: AI assistant context-window management + leaner health-check history for chat.

  The assistant previously sent the full conversation history verbatim every turn
  with no size bounds, so analyzing historical health-check runs blew the model's
  context window fast. Two problems are addressed:

  **Verbosity.** Read-tool results are now shaped for the model:

  - A generic, last-resort size clamp on every read result (head-trims the largest
    arrays and adds a `_truncated` hint to narrow/paginate) so one wide pull can't
    blow the context — and, since history replays each turn, keep blowing it.
  - Projections can declare an optional `projectResult` to return a LEANER
    model-facing shape than the UI procedure (authz + audit still see the full
    result). `healthcheck.runHistory` uses it to drop the opaque ids the model
    merely echoes, keeping time/status/latency/source.
  - New `healthcheck.runStats` AI tool (backed by a new public `getRunStats`
    procedure): compact window totals (counts by status, uptime %, latency
    avg/min/max/p95) plus a small capped time series, so "how often / how much
    downtime / uptime over the last N days" questions return aggregates instead of
    thousands of rows. `runHistory`'s description now steers wide-window questions
    here.

  **Context limits.** The chat loop now estimates the prompt's tokens (a
  provider-agnostic heuristic) against a budget derived from the connection's
  context window, and COMPACTS the conversation before it overflows: the oldest
  turns are summarized into a durable running summary (persisted on the
  conversation row in shared Postgres, so any pod resumes consistently) and dropped
  from the verbatim replay, with the summary folded into the system prompt.
  Splitting at message-row boundaries keeps tool-call/result pairs intact, and the
  summarization step is fail-open. A new optional `contextWindowTokens` on the
  OpenAI-compatible connection sets the window (blank = conservative default).

  All additive: a new optional connection field, a new public read endpoint, and an
  additive `ai-backend` migration (`0009`) adding nullable `summary` /
  `summarized_through_message_id` columns to `ai_conversations`.

- d2077bd: Platform-wide team-scoped access control on a unified relation-tuple store.

  Admins can scope any resource to teams, and the **platform** (not each plugin)
  enforces it. A plugin opts in declaratively by adding `instanceAccess` to a
  procedure's contract; the auth middleware does the rest, so enforcement is
  consistent across catalog, health checks, incidents, maintenances, SLOs,
  automations, and the dependency map, and any third-party plugin gets it for free.

  Core model:

  - **Teams are optional.** A resource with no team grants behaves exactly as
    before.
  - **Team grants are additive and restrict who can CHANGE a resource, not who can
    SEE it.** Granting a team `Manage` lets its members view and change the
    resource; `Read-only` lets them view it. Either level grants access to team
    members **even when they lack the global permission**, and granting never
    removes read from anyone who already had it (e.g. a public status page stays
    readable). Privacy is a separate, explicit opt-in via the **Private** toggle,
    which removes the global read path so only the resource's teams can see it.
  - **Ownership at creation.** Create forms expose an **Owning team** picker. A
    non-admin can create a resource for a team they belong to that holds a
    create-capability grant for that type; the new resource is auto-granted to that
    team. Incidents and maintenances are **parent-gated**: anyone who can manage a
    system may open incidents/maintenances for it, no separate grant needed.
  - **Meaningful authorization errors.** A caller with neither the global rule nor
    any team grant for a resource type gets a `403` with a structured body instead
    of a silently-empty `200`. Anonymous callers on public endpoints are never
    `403`'d, so status pages keep rendering.

  Unified relation-tuple store:

  - The previously separate access primitives (`resource_team_access.canRead` /
    `.canManage`, ownership, `resource_access_settings.teamOnly`, and
    `resource_create_grant`) are collapsed onto ONE
    `relation_tuple(object, relation, subject)` store: "a team has
    `viewer`/`editor`/`owner` on an object, or `creator` on a type". Privacy is an
    explicit **`private` marker** tuple — its **presence** closes the global read
    path (team grants only), its **absence** is the readable-by-default state, so a
    private resource with zero grants is correctly inaccessible to everyone rather
    than silently globalized. The access decision is a pure, unit-tested function.
  - The auth API is generic: `writeRelation` / `removeRelation` / `setObjectPublic`
    / `listObjectRelations` / `listSubjectRelations` / `setCreateGrant` /
    `listTeamCreateGrants` (user-facing) and `check` / `listAccessibleObjectIds` /
    `hasAnyTypeGrant` / `authorizeCreate` / `setOwner` / `deleteObjectRelations`
    (service-to-service). Migration `0008` backfills tuples from the legacy tables
    and drops them.

  Explicit per-procedure scoping:

  - Access rules (`access()` / `accessPair()`) define only the rule (id, level,
    defaults); every procedure declares its own `instanceAccess`. This removes a
    "loaded gun" default that silently applied a shared `idParam` to any procedure
    which forgot its own override.
  - Modes: `idParam` (single-resource pre-check, fails **closed** if the id does
    not resolve), `listKey` / `recordKey` (post-filter a list/record to the
    accessible subset), `create` (authorize creation + write the owning-team
    grant), `parentScope` (scope by read/manage access to a PARENT type,
    cross-plugin single-hop: "you may see incidents/maintenances/SLOs/health for
    system S iff you may see S"), and `global: true` (the honest "intentionally not
    team-scoped" opt-out). A boot-time validator **rejects** any procedure gated on
    a team-scopable resource type that declares no `instanceAccess`, turning the
    previous fail-open into a boot error.

  Teams administration:

  - **Team managers** manage their own team's members and managers without the
    global `auth.teams.manage` rule; creating, deleting, and granting a team access
    remain admin-only.
  - A **standalone Teams page** (gated on `auth.teams.read`) lets managers reach
    team administration without the admin Auth Settings page; members are added via
    a debounced directory picker.
  - A **cross-plugin `ResourceResolverRegistry`** lets owning plugins register a
    name/search resolver for their resource types, so the Teams page lists a team's
    grants **by name** (grouped by type) and offers a resource picker — an admin can
    change a grant's level, revoke it, or add one, without auth depending on every
    plugin. Resolvers shipped for catalog systems, health-check configurations,
    incidents, maintenances, SLO objectives, and automations.

  Frontend:

  - The resource-side editor is **"Who can change this"** (one Manage checkbox per
    team; unticked = read-only), with an always-visible **Private** toggle
    (disabled until a team that can Manage exists, so a resource can't be stranded).
  - `TeamOwnershipPicker` explains _why_ there's nothing to pick (not a member of
    any team, or none of your teams manage the selected parent) instead of a bare
    "global resource" line.
  - Read-only **"who can change this"** indicators on resource detail pages expand
    to the actual people by name; bulk + per-row **Scope to team** actions in the
    catalog systems list; and the team-access copy spells out that grants are
    additive and that Read-only grants view (not change) even without the global
    permission.

  Security hardening:

  - Child deletes in catalog (`removeSystemContact` / `removeSystemLink`) are scoped
    to both the child id and its parent `systemId`, closing a cross-system IDOR for
    team-scoped managers.
  - `searchUsers` is restricted to team administrators, closing a directory/email
    enumeration path opened by the default `auth.teams.read` rule.
  - Grant setters reject unregistered resource types.

  BREAKING CHANGES (beta; shipped as minor bumps):

  - `access()` and `accessPair()` no longer accept `idParam` / `listKey` /
    `recordKey`; move instance config to the procedure's `instanceAccess`.
  - Boot fails if a procedure gated on a team-scopable resource type omits
    `instanceAccess`. Declare a scoping mode or `instanceAccess: { global: true }`.
  - The `AuthService` interface is reshaped: `check`, `listAccessibleObjectIds`,
    `hasAnyTypeGrant`, `authorizeCreate` (returns `isPrivate`), `setOwner`
    (`isPrivate`), and `deleteObjectRelations`. Custom `AuthService` implementations
    and mocks must update.
  - The auth RPC contract's per-concept resource-access endpoints are replaced by
    the generic tuple API above; external callers of the old
    `getResourceTeamAccess` / `setResourceTeamAccess` / `setResourceAccessSettings`
    / `grantResourceCreate` / etc. must move to the new procedures.
  - Several contract inputs changed from a bare `string` to an object so the
    middleware can resolve the resource id: catalog `deleteSystem` (`{ id }`),
    `removeSystemContact` / `removeSystemLink` (`{ id, systemId }`); health-check
    `deleteConfiguration` / `pauseConfiguration` / `resumeConfiguration` (`{ id }`).
    All in-tree callers are updated.
  - List/record endpoints that relied on returning an empty `200` to signal "no
    access" now return a `403` for categorically-unauthorized principals.
  - The mis-keyed bulk endpoints `getBulkIncidentsForSystems`,
    `getBulkMaintenancesForSystems`, and `getBulkObjectivesForSystems` no longer
    post-filter their (systemId-keyed) result; access is already gated by
    `catalog.system` upstream.
  - Team membership/manager mutations (`addUserToTeam`, `removeUserFromTeam`,
    `addTeamManager`, `removeTeamManager`) now require `auth.teams.read` instead of
    `auth.teams.manage` at the contract level (broadened to per-team managers).
  - The `resource_team_access`, `resource_access_settings`, and
    `resource_create_grant` tables are dropped (data backfilled into
    `relation_tuple` by migration `0008`). A previously inconsistent "team-only with
    zero grants" resource is now correctly inaccessible to global-access holders.

### Patch Changes

- Updated dependencies [d2077bd]
- Updated dependencies [9ab73c5]
- Updated dependencies [5c6393f]
  - @checkstack/common@0.16.0
  - @checkstack/catalog-common@2.4.0
  - @checkstack/frontend-api@0.10.0
  - @checkstack/notification-common@1.3.4
  - @checkstack/signal-common@0.2.10

## 1.6.2

### Patch Changes

- @checkstack/catalog-common@2.3.6

## 1.6.1

### Patch Changes

- @checkstack/catalog-common@2.3.5

## 1.6.0

### Minor Changes

- 0b6f01b: feat(healthcheck): contribute health problems to the backend system.issues aggregator

  The healthcheck plugin now registers a `system.issues` contributor (sourceId
  `healthcheck`) from its backend `init`, so the AI assistant surfaces degraded
  and unhealthy systems alongside incidents, SLOs, anomalies, and dependency
  problems.

  The contributor enforces its own `healthcheck.status` access gate (returning an
  empty map - never throwing - when the principal lacks access; service users get
  no signals), then reads the current problem rows for every system from the
  shared, durable `health_check_runs` / `system_health_checks` tables via a new
  global `getAllUnhealthySystemStatuses` service method (every system with an
  enabled check association, evaluated with the same per-system evaluator the
  dashboard uses, healthy systems omitted). The answer is therefore identical on
  every pod, and only systems with a current problem appear in the result.

  The row->signal mapping (source/tone/label/detail/href/accessRule/iconName) is
  extracted into a new pure `deriveHealthcheckSignals` deriver in
  `@checkstack/healthcheck-common`, shared by both the backend contributor and the
  frontend `HealthSignalsFiller` so the two surfaces stay in lockstep. The
  frontend filler now delegates to that deriver with unchanged behavior.

## 1.5.4

### Patch Changes

- 56e7c75: Fix frontend access checks to use FULLY-QUALIFIED access-rule ids, and resolve
  the anonymous role on the frontend.

  Granted access-rule ids are stored fully-qualified as `{pluginId}.{ruleId}` (e.g.
  `incident.incident.read`) so two plugins defining the same short rule id never
  collide. The frontend, however, was checking the UNqualified id (`incident.read`)
  via `isAccessRuleSatisfied`, so every check failed for any user without the `*`
  (admin) grant - masked in development because dev-auth grants `*`. This silently
  broke ALL non-admin frontend gating (route guards, sidebar entries, and
  `useAccess`-based button/link gating).

  - **`@checkstack/common`**: `AccessRule` now carries a REQUIRED owning `pluginId`;
    `access()` / `accessPair()` require and stamp it; `isAccessRuleSatisfied`
    qualifies the rule (`{pluginId}.{id}`, plus the manage->read escalation) and
    matches ONLY the qualified form. There is intentionally NO unqualified fallback
    - matching a bare id would let one plugin's grant satisfy another plugin's
      identically-named rule (a cross-plugin privilege-escalation flaw). Every plugin
      that defines access rules now passes its own `pluginId`.
  - **`@checkstack/backend`**: `pluginManager.getAllAccessRules()` no longer strips
    the `pluginId` field (the rule `id` is already fully-qualified for the DB sync).
  - **Route guard** (`@checkstack/frontend` / `@checkstack/frontend-api`) now
    checks the FULL rule object (so it qualifies and escalates), not a bare id.
  - **Anonymous role on the frontend**: the `accessRules` procedure is now
    `public`, returning the configurable anonymous role's grants to unauthenticated
    callers; `useAccessRules` fetches them for guests instead of returning an empty
    set. So anonymous UI now reflects exactly what the anonymous role is allowed -
    which an admin can change (`isPublic` is only the seeded default).
  - Incident / maintenance / SLO detail routes are now read-gated (their read rule
    is an `isPublic` default, so the anonymous role holds it unless an admin
    revokes it); their dashboard status signals carry that rule and render as a
    link only when the viewer may open it.

  **BREAKING (`@checkstack/common`):** `AccessRule.pluginId` is now REQUIRED, and
  `access()` / `accessPair()` require a `pluginId` option. `isAccessRuleSatisfied`
  matches ONLY the fully-qualified `{pluginId}.{ruleId}` form - the previous
  unqualified fallback is removed, because it was a cross-plugin
  privilege-escalation flaw. Any code constructing an `AccessRule` or calling
  `access()`/`accessPair()` must supply the owning `pluginId`.

  Verified live against an anonymous caller: read pages resolve (qualified match),
  manage actions are denied, manage->read escalation and `*` still work.

- Updated dependencies [56e7c75]
- Updated dependencies [56e7c75]
  - @checkstack/catalog-common@2.3.4
  - @checkstack/common@0.15.0
  - @checkstack/notification-common@1.3.3
  - @checkstack/signal-common@0.2.9

## 1.5.3

### Patch Changes

- @checkstack/catalog-common@2.3.3
- @checkstack/common@0.14.1
- @checkstack/notification-common@1.3.2
- @checkstack/signal-common@0.2.8

## 1.5.2

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1
  - @checkstack/catalog-common@2.3.2
  - @checkstack/notification-common@1.3.2
  - @checkstack/signal-common@0.2.8

## 1.5.1

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0
  - @checkstack/catalog-common@2.3.1
  - @checkstack/notification-common@1.3.1
  - @checkstack/signal-common@0.2.7

## 1.5.0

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

- 9dcc848: Add a deep `validateConfiguration` RPC to the health-check plugin so propose-time validation matches apply-time validation.

  - `validateConfiguration` (`@checkstack/healthcheck-common`): a new mutation procedure gated by `healthcheck.healthcheck.manage`, taking a proposed configuration (reusing the create skeleton) and returning `{ valid, errors: [{ path, message }] }`, mirroring automation's `validateDefinition`. It persists nothing.
  - Shared deep validation (`@checkstack/healthcheck-backend`): `collectConfigurationIssues` resolves strategy + collectors by fully-qualified id then migrate-then-validate-strict each config via `parseStrictAssumingV1`. The GitOps reconcile path is refactored to call the same `validateVersionedConfigStrict`, so create / gitops-apply / the new RPC share one implementation.
  - `healthcheck.propose`'s dry-run (`@checkstack/ai-backend`) now calls `validateConfiguration` as its validation authority, so a wrong config type or a typo'd key surfaces at propose time, bringing it to the same deep-validate level `automation.propose` already has.

  State and scale: no durable state; `validateConfiguration` is a pure read against the in-process registries plus zod validation, identical on every pod.

  This is a beta minor.

### Patch Changes

- 9dcc848: Input-validation and error-mapping hardening found by a fuzzing pass against the built container.

  - backend: a Postgres driver error caused by bad client input no longer surfaces as a `500`. The `/api` and `/rest` dispatchers now map the relevant SQLSTATE classes to the correct status - `22P02`/`22003`/`22001`/`22007` (malformed/out-of-range/over-long/bad-date value), `23502`/`23503`/`23514` (missing/dangling/check-failed) to `400`, and `23505` (unique violation) to `409` - and log them at `warn` (client mistake), not `error`. The client-facing message is generic so column/constraint names are never leaked; genuine unknown faults still log at `error` and 500. Previously a `where id = $1` with a non-uuid `$1` (or an over-long string, or a foreign-key miss in `addSystemToGroup`) reached the driver and 500'd, making routine probing look like a server outage and burying real 500s.
  - slo-common: **fixes a stored cluster-wide DoS.** `windowDays` was accepted up to `2^53`, but the SLO engine derives window boundaries with `Date(now - windowDays * 86_400_000)` - a large value overflows past the max representable `Date` and yields `Invalid Date`. That objective committed fine, then every subsequent read of the system's objectives threw `RangeError: Invalid time value` during serialization (a 500 readable by anyone with SLO read access, on any pod). `windowDays` is now bounded to 1..3650 days at the contract, the GitOps `kind: SLO` spec, and the update path via a single shared `SloWindowDaysSchema`, so the poison row can never be created.
  - slo-common + healthcheck-common: SLO `getDailySnapshots` and the healthcheck history endpoints (`getHistory`, `getDetailedHistory`, `getAggregatedHistory`, `getDetailedAggregatedHistory`, `getRunsForAnalysis`) declared their `startDate`/`endDate` params as `z.date()`, which a `/rest/...` string param can never satisfy - so those endpoints 400'd on the entire REST surface. They now use `z.coerce.date()`, accepting both the REST string shape and the native RPC `Date`.
  - healthcheck-common: `intervalSeconds` was `z.number().min(1)` with no `.int()` and no upper bound, so a fractional or out-of-range value reached the DB and failed at insert (the column is a 32-bit int). It is now `.int().min(1).max(2_592_000)` (1 second .. 30 days), applied to both create and update (the update schema is the create partial).
  - catalog-common: system/group/environment names were bare `z.string()` (environment was `.min(1)` only), so empty, whitespace-only, and 100KB+ names reached the DB - the huge ones surfaced as 500s when parameter binding blew up. Names are now `trim().min(1).max(200)` via a shared schema.

    **BREAKING:** `getSystemContacts` is now `userType: "authenticated"` (was `"public"`). System contacts carry PII (user id, name, email); the public read leaked them to anonymous status-page visitors. Anonymous callers now receive `401` for this one endpoint; the system detail page already renders "No contacts assigned" for anonymous viewers, so the UI degrades gracefully. All other catalog reads remain public.

  - catalog-frontend: the system detail page skips the `getSystemContacts` request entirely for anonymous viewers (it would now `401`) and falls back to the empty state.

  This is a beta release: the breaking contact-visibility change ships as a minor bump per the beta versioning policy, not a major.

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
  - @checkstack/notification-common@1.3.0
  - @checkstack/catalog-common@2.3.0
  - @checkstack/common@0.13.0
  - @checkstack/signal-common@0.2.6

## 1.4.0

### Minor Changes

- 270ef29: Add the health-state provider data contract (automation sensing layer, Wave 2 Phase 13).

  - New `health_check_state_transitions` table records every aggregate health-status transition for a system (all statuses, not just unhealthy), giving a reliable "in current status since" timestamp. Written wherever an aggregate transition is detected. Pruned with raw-run retention, but the single most-recent row per system is always kept so an active streak never blanks.
  - New service-typed RPCs on `HealthCheckApi`: `getHealthState({ systemId, configurationId? })` returns `{ status, inStatusSince, inStatusForMs, latencyMs?, avgLatencyMs?, p95LatencyMs?, successRate?, lastRunAt?, inMaintenance, evaluatedAt }`, and `getBulkHealthState({ systemIds })` (POST) resolves many systems against one shared timestamp.
  - New service-typed RPC on `MaintenanceApi`: `hasActiveMaintenance({ systemId })` reports whether a system is in an active maintenance window regardless of notification-suppression (suppression-agnostic), folded into `getHealthState` as `inMaintenance`.

  All reads are fail-safe: a missing transition row yields `inStatusSince: null`, and a maintenance-plugin error fails open to `inMaintenance: false`.

- 270ef29: Add a windowed transition count to the health provider - the building block for custom flapping rules (Wave 2 Phase 18).

  Flapping is already buildable today via the built-in `healthcheck.flapping_detected` trigger; this phase ships the GENERALIZATION for arbitrary "N status changes in M minutes" rules.

  - `countStateTransitionsInWindow` counts aggregate status transitions for a system over a trailing window (from the Phase 13 `health_check_state_transitions` table - all statuses, generalizing the unhealthy-only flapping detector). Fail-safe to 0.
  - `getHealthState` / `getBulkHealthState` now return `transitionsInWindow` + `transitionWindowMinutes`, and accept an optional `transitionWindowMinutes` input (default 60).
  - The automation definition gains an optional top-level `state_window_minutes` (default 60), threaded through `enrichScopeWithState` so `health.system.transitions_in_window` / `health.system.transition_window_minutes` are folded into scope per evaluation.
  - Operators author custom flapping as a `numeric_state` condition over `health.system.transitions_in_window` - no new condition variant, no editor change. The variable-scope resolver surfaces the new fields for autocomplete.

- 270ef29: Replace the hardcoded auto-incident path with default automations (Wave 2 Phase 20).

  BREAKING CHANGES: Auto-incident is now automation-driven. The hardcoded background path that opened incidents on sustained-unhealthy / flapping and closed them after a cooldown (`auto-incident.ts`, `auto-incident-close-job.ts`) is removed. On upgrade, an idempotent, threshold-preserving migration seeds equivalent default automations from each assignment's existing `NotificationPolicy`, so alerting behaviour is preserved 1:1:

  - `sustainedUnhealthyTrigger.durationMinutes` -> the `for:` dwell on a `healthcheck.system_degraded` trigger -> `incident.create`.
  - auto-close `autoCloseAfterMinutes` -> a `wait_until` (healthy continuously for the cooldown) -> `incident.resolve`.
  - `useNotificationSuppression` -> the incident's `suppressNotifications`.
  - `skipDuringMaintenance` -> a `{{ !health.system.in_maintenance }}` pre-run condition.
  - `flappingTrigger.{transitions,windowMinutes}` -> a second automation on the `healthcheck.flapping_detected` trigger -> `incident.create`.

  Auto-incidents remain ONE OPEN INCIDENT PER SYSTEM, faithful to the old behaviour. `incident.create` gains an opt-in `dedupe_open_for_system` config flag (default false, so existing/custom automations are unaffected): when true, it reuses an existing open incident on the target system instead of opening a duplicate (the old `findActiveAutoIncident(systemId)` semantic), returning the reused incident as the produced `incident` artifact. The seeded default automations set this flag, so a system with several failing checks - sustained and/or flapping - still gets a single open incident; whichever check crosses its threshold first opens it, and the rest dedupe to it. Both sustained and flapping default automations open at `critical` severity (parity with the old path). Per-system run dedup within an automation uses `concurrency_scope: "context_key"` + `mode: "single"`.

  Operators can read, edit, disable, and extend these automations (see the "Customise auto-incident" guide). Seeded automations are tagged via `managedBy` (`auto-incident:<systemId>:<configurationId>:<kind>`) so the migration is a no-op on re-runs; anything unmappable is recorded as a migration-failure row.

  Flapping DETECTION (transition recording + the `healthcheck.flapping_detected` emit) is relocated into `flapping-detector.ts` and survives; the emit now fires unconditionally on a threshold cross (no longer gated on `autoOpenIncidentOnUnhealthy`), matching the hook's documented intent and required for the flapping default automation. The legacy `health_check_auto_incidents` mapping table is no longer written or read (it will be dropped in a follow-up migration); `health_check_unhealthy_transitions` is retained for the flapping detector.

  New service-typed `HealthCheckApi.listAutoIncidentPolicies` RPC exposes each assignment's effective notification policy for the migration. `incident.create` adds the `dedupe_open_for_system` flag (additive, defaults off).

- b995afb: Move health-check flapping configuration from the per-assignment notification policy onto the `healthcheck.flapping_detected` automation trigger.

  Flapping thresholds (`transitions`, `windowMinutes`) are now configured on the trigger itself, next to the automation that reacts to them, instead of on each check assignment. The health-check executor still owns the windowed transition counting (it writes `health_check_unhealthy_transitions` and runs the window query), but it now SOURCES the thresholds from the subscribed automations' trigger config:

  - On a transition-to-unhealthy it records the transition unconditionally (keeping history warm), then looks up the enabled automations subscribed to `healthcheck.flapping_detected`, collects the distinct set of configured windows, counts transitions once per distinct window, and emits one `healthcheck.flapping_detected` per window. The trigger's exact-window `evaluateConfig` gate then fires each automation only for its own window and transition threshold.
  - A missing or partial flapping trigger config defaults to `{ transitions: 3, windowMinutes: 60 }`, so automations created before the trigger carried config keep working unchanged.
  - `automation-backend` exposes a new backend-only, read-only `automationSubscriptionsRef` service ref (`findEnabledByTriggerEvent`) so a plugin that owns a trigger's underlying event can discover its subscribers' trigger config. It is never browser-exposed.

  **BREAKING CHANGES**

  - The per-assignment `notificationPolicy.flappingTrigger` field is removed. `NotificationPolicy` is now `{ suppressDeEscalations }` only. Stored rows that still carry a `flappingTrigger` key parse cleanly - the key is stripped on read - so no data migration is required, but the per-check flapping toggle/threshold in the assignment Notifications tab is gone; configure flapping on the trigger instead.
  - The GitOps `System.healthcheck[].notificationPolicy.flappingTrigger` field is removed. A `flappingTrigger` block in a manifest is ignored. Move the thresholds to the `transitions` / `windowMinutes` config of your `healthcheck.flapping_detected` automation trigger.
  - The standalone `enabled` flag for flapping is gone: flapping is "enabled" precisely when at least one enabled automation subscribes to `healthcheck.flapping_detected`. With no subscriber, the transition is still recorded but nothing is counted or emitted.

- b995afb: Remove the legacy per-assignment auto-incident system. Auto-incidents are now built entirely by user-authored automations; nothing is seeded or hardcoded.

  What was removed:

  - The one-time migration that auto-seeded "sustained unhealthy" and "flapping" default automations from each assignment's notification policy, plus the `listAutoIncidentPolicies` RPC it consumed.
  - The seeder-only notification-policy settings and their UI: `autoOpenIncidentOnUnhealthy`, `useNotificationSuppression`, `skipDuringMaintenance`, `sustainedUnhealthyTrigger`, and `autoCloseAfterMinutes`. The assignment **Notifications** tab now exposes only the two live settings: **Suppress de-escalation notifications** and the **flapping-detection** thresholds.
  - The dead `health_check_auto_incidents` table (no longer written or read; dropped via migration).

  What is preserved: flapping detection (`healthcheck.flapping_detected`) and de-escalation suppression are unchanged. The `flappingTrigger` and `suppressDeEscalations` policy fields stay exactly as before.

  > [!NOTE]
  > One-time cleanup: an automation-backend migration deletes the historically auto-seeded incident automations (`managed_by LIKE 'auto-incident:%'`) from existing databases. This is intentional and destructive - those automations were no longer managed by anything. If you had edited a seeded automation and want to keep it, re-create it as a normal automation before upgrading. See the "Build auto-incident automations" guide for templates.

  > [!IMPORTANT]
  > NARROWING: `NotificationPolicySchema` is narrowed to `{ suppressDeEscalations, flappingTrigger }`. Stored rows that still carry the removed legacy keys parse cleanly - zod strips the unknown keys on read - so no data migration is required for the `system_health_checks.notification_policy` column. GitOps `notificationPolicy` specs that set the removed fields are no longer accepted for those keys.

- 270ef29: Extend in-UI script testing to health-check collectors, and add
  load-from-run replay for automation script tests.

  - Health-check collectors: a new `testCollectorScript` RPC runs the
    inline-script (TypeScript) collector and the shell `script` collector
    against an editable, auto-seeded sample context using the same
    sandboxed runner the real collector uses. Surfaces beneath the
    collector script fields in the collector editor (both marked
    `x-script-testable`). Gated by `healthcheck.configuration.manage`.
  - Automation replay: a new `getRunScopeForReplay` RPC reconstructs an
    editable test context from a real run (trigger + persisted artifacts,
    plus the durable scope snapshot when the run is still in-flight), and
    the script-test panel gains a "Load from run" picker that seeds the
    sample context from a past run.

  Note: health-check executions do not persist the script / config /
  check / system that produced a result, so there is no health-check
  replay - auto-seed is the only context source for collector tests. This
  is by design; see the feature plan.

- 270ef29: Secrets platform Phase 2: secret -> env-var mapping with central resolve, inject, and mask.

  - Script consumers declare a least-privilege `secretEnv` allowlist
    (`{ ENV_NAME: "${{ secrets.NAME }}" }`). The automation `run_script` /
    `run_shell` actions resolve ONLY the declared secrets via
    `secretResolverRef.resolveForRun`, inject them into the runner env for
    that run (memory-only; the ESM runner gained a per-run `env` option), and
    mask their values out of stdout/stderr/result/error via the run-scoped
    masking context. A missing required secret fails the run clearly. No
    ambient secret access.
  - Test panel: `testScript` / `testCollectorScript` inject named
    `__SECRET_<NAME>__` placeholders by default, or user-supplied per-secret
    overrides; real production values are never resolved in the test path,
    and overrides are masked out of the result.
  - Healthcheck collectors carry the `secretEnv` field for authoring +
    the test panel; runtime injection on satellites lands in Phase 3.
  - Editor UX: a new `@checkstack/ui` `SecretEnvEditor` renders `x-secret-env`
    record fields with `${{ secrets.* }}` name autocomplete (from
    `listSecretNames`), wired into the automation action editor and the
    healthcheck collector editor. New `withConfigMeta` helper +
    `x-secret-env` config-meta key in `@checkstack/backend-api`.

## 1.3.0

### Minor Changes

- 35bc682: feat(healthcheck): expose check + system run-context to script collectors

  Script health checks can now read which check and system a run is for.
  Previously shell scripts got only a curated env whitelist and inline
  scripts only `context.config`, so a script had no built-in way to know
  its own check name or the system it was checking.

  - `@checkstack/backend-api`: new `CollectorRunContext` type
    (`{ check: { id, name, intervalSeconds }, system: { id, name } }`) and
    an optional `runContext` param on `CollectorStrategy.execute`. Optional,
    so existing collector implementations are unaffected.
  - Shell-script collector: injects reserved `CHECKSTACK_CHECK_ID`,
    `CHECKSTACK_CHECK_NAME`, `CHECKSTACK_CHECK_INTERVAL_SECONDS`,
    `CHECKSTACK_SYSTEM_ID`, `CHECKSTACK_SYSTEM_NAME` env vars (user-supplied
    `env` still wins on collision).
  - Inline-script collector: exposes `context.check` and `context.system`
    alongside `context.config`; the inline-script editor now types them for
    autocomplete.
  - Shell editors (health-check collectors and automation shell actions) now
    also suggest the user's own `env` (JSON) keys as `$NAME` completions, via
    the new exported `customShellEnvVars` helper. Keys that aren't valid shell
    identifiers are omitted.
  - Fix: the Typefox `CodeEditor` captured a stale `onChange` at editor start,
    so editing one `DynamicForm` field reverted sibling fields changed since
    mount (e.g. typing in a shell `script` field wiped an unsaved `env` value,
    or deleted a sibling automation action added after mount). The change
    handler now routes through a ref to the current `onChange`.
  - Fix: focusing a JSON editor threw "LanguageStatusService.addStatus is not
    supported" because the standalone service set omitted `ILanguageStatusService`.
    That one service is now registered via `serviceOverrides`.
  - Fix: the automation trigger card nested a `<Badge>` (a `<div>`) inside a
    `<p>`, producing a `validateDOMNesting` warning. Switched the wrapper to a
    `<div>`.
  - Local runs (`queue-executor`) and satellite runs both populate the
    context. `SatelliteAssignment` (and the `getAssignmentsForSatellite`
    RPC output) gained optional `configName` / `systemName` so the metadata
    reaches satellite-side execution; `HealthCheckService` resolves the
    system name via the catalog client.

  BREAKING CHANGE: `createHealthCheckRouter` now requires a `catalogClient`
  option (used to resolve system names for satellite assignments). Update
  call sites to pass the catalog RPC client.

### Patch Changes

- Updated dependencies [6d52276]
  - @checkstack/common@0.12.0
  - @checkstack/catalog-common@2.2.3
  - @checkstack/notification-common@1.2.1
  - @checkstack/signal-common@0.2.5

## 1.2.0

### Minor Changes

- ba07ae2: Quiet down notification spam on flapping systems, auto-open incidents when a check goes critical, and let operators land directly on the broken checks.

  Notification policy lives **per healthcheck assignment** (one row per `system × configuration`). Different checks on the same system are fully independent — disabling a setting on one check does not affect the others. Defaults preserve existing behaviour for `suppressDeEscalations`; **auto-incident defaults to on** for new and existing assignments.

  - **`suppressDeEscalations`** (off by default). When on, transitions from a worse state to a better-but-still-failing state (e.g. `unhealthy → degraded`) no longer fire a notification. Escalations and full recoveries to `healthy` are unaffected. Resolved per assignment (the just-ran check is the one driving any aggregate transition).
  - **`autoOpenIncidentOnUnhealthy`** (on by default). Either of two independent triggers can open the auto-incident:
    - **`sustainedUnhealthyTrigger`** (default 30 min) — opens when the check stays continuously unhealthy for the configured duration. Catches real outages.
    - **`flappingTrigger`** (default 3 transitions in 60 min) — opens when the check flips to unhealthy that many times in the window. Catches persistent flapping where each unhealthy phase is too brief for the sustained trigger.
      Each trigger can be individually disabled. One incident per system: triggering checks attach to an existing active auto-incident.
  - **`useNotificationSuppression`** (on by default, only meaningful when auto-open is on). Controls whether the auto-opened incident is created with `suppressNotifications: true` — leaving this off opens the incident but still pings operators on each transition.
  - **`skipDuringMaintenance`** (on by default). No auto-incident is opened while the system has an active maintenance window with suppression. The system is intentionally down and shouldn't trip the on-call.
  - **`autoCloseAfterMinutes`** (default 30). Auto-close cooldown is now per-assignment and snapshotted per-incident at open time — later policy edits don't alter in-flight incidents. Setting `null` ("Never auto-close") leaves the incident for manual resolution.
  - **Require-recovery rule.** After any auto-incident closes (manual or auto), no new auto-incident can open until the check has logged at least one healthy run. Prevents a "operator dismissed but it's still broken" loop.
  - **Auto-close worker** ticks every 60s and resolves auto-opened incidents whose systems have been healthy for their per-row `cooldownMinutes`. Rows with `null` cooldown are skipped entirely. Per-incident: failed close attempts are logged but never abort the sweep.
  - **`incidentResolved` hook subscriber** syncs the auto-incident mapping when an operator manually resolves the incident, so the require-recovery rule sees the close immediately.
  - **Platform-wide defaults.** New admin RPCs `getPlatformNotificationDefaults` / `setPlatformNotificationDefaults` (under the existing `healthcheck.configuration.{read,manage}` access rules) let operators set notification policy once for the whole instance. Per-assignment rows with `notificationPolicy: null` inherit the platform defaults at read time. UI: a "Notification defaults" button in the Assignment IDE opens a modal editor. The per-assignment Notifications panel shows an inheritance banner — "Using platform defaults" (read-only) with an "Override" button, or "Custom override" with a "Use platform defaults" button to revert. The all-or-nothing model keeps the mental model simple: each assignment is either fully inherited or fully overridden.
  - **New service-level RPCs** on the incident plugin (`createAutoIncident`, `resolveAutoIncident`) let other plugins open/close incidents without a user context. Reused by the healthcheck auto-incident flow.
  - **Health-state notification CTA** now deep-links to `?filter=failing` on the system detail page for non-recovery transitions (label changes to "View failing checks"). The system overview gains an `All / Failing / Healthy` segmented filter wired to the same `?filter=…` param.
  - **Notification bell badge** now counts collapse groups instead of raw rows, so the number matches what the user sees in the notifications list. Built on `COUNT(DISTINCT COALESCE(collapse_key, id))` — notifications without a collapse key still each count as one.
  - **`statusFilter` on `getHistory` / `getDetailedHistory`** lets the run-history page and the drawer's Recent Runs panel filter to `All / Healthy / Failing` via shared pills, with the page resetting to the first page on filter change.
  - **Pagination defaults aligned with selector options.** Several pages defaulted to a page size (5 or 20) that wasn't in the dropdown's options (`[10, 25, 50, 100]`), so the page-size `<Select>` rendered empty. The drawer's Recent Runs now defaults to 10; the Run History, History List, and Delivery Logs pages now default to 25.

  Includes Drizzle migrations adding the `notification_policy` jsonb column to `system_health_checks`, plus two new tables: `health_check_unhealthy_transitions` (for threshold counting) and `health_check_auto_incidents` (for mapping back to incident ids during auto-close).

## 1.1.2

### Patch Changes

- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
  - @checkstack/common@0.11.0
  - @checkstack/notification-common@1.2.0
  - @checkstack/catalog-common@2.2.2
  - @checkstack/signal-common@0.2.4

## 1.1.1

### Patch Changes

- Updated dependencies [a06b899]
  - @checkstack/notification-common@1.1.1
  - @checkstack/catalog-common@2.2.1

## 1.1.0

### Minor Changes

- 9016526: Add a `/rest/:pluginId/*` HTTP mount that serves every plugin's oRPC contract
  through the REST/OpenAPI shape described by `/api/openapi.json`. Queries are
  `GET` with query parameters, mutations are `POST` with the input as the raw
  JSON body. The existing `/api/:pluginId/*` mount continues to serve oRPC's
  native wire protocol unchanged, so existing clients are not affected.

  The OpenAPI spec at `/api/openapi.json` now reflects the real mount: every
  `paths` entry is prefixed with `/rest` instead of `/api`.

  Also fixes a SPA-fallback bug: the backend's `/api-docs` route previously
  returned 404 on production deployments because the static-file middleware
  skipped any path starting with `/api`, capturing `/api-docs` along with real
  API routes. The skip now requires a trailing slash (`/api/`, `/rest/`).

  Required access rules are now visible in the API Docs UI. The OpenAPI spec
  generator was reading a non-existent `accessRules` field on procedure
  metadata; the real field is `access: AccessRule[]`. Each procedure's access
  rules are now flattened to fully-qualified IDs (e.g. `catalog.system.read`)
  and emitted under `x-orpc-meta.accessRules`, which the existing
  `Required Access Rules` section in the docs UI already knew how to render.

  The API Docs schema renderer now handles record types (zod `z.record`),
  `$ref`s into `components.schemas`, `oneOf`/`anyOf`/`allOf`, nullable union
  types (`type: ["string", "null"]`), and `format` qualifiers. Previously
  record outputs like `{ statuses: object }` masked the actual value type;
  they now render as `{ [key]: <ResolvedType> { ... } }` with the inner
  schema expanded, capped at 12 levels with cycle detection.

  **REST method conventions.** `proc()` now defaults to `GET` for queries and
  `POST` for mutations on the `/rest` mount, using bracket-notation query
  params (`?filter[status]=active&ids[0]=a`) for GET inputs. Existing
  procedures were updated to follow REST semantics:

  - `update*` mutations → `PATCH`
  - `delete*` / `remove*` mutations → `DELETE`
  - `getBulk*` queries and any query taking a large array input → `POST`
    (because `@orpc/openapi@1.13.x` has no GET→POST URL-length fallback)

  GET endpoints require an `object` input — bare scalars like
  `.input(z.string())` are not valid on GET. `getSystemConfigurations` was
  refactored from `.input(z.string())` to `.input(z.object({ systemId: ... }))`
  to fit the GET shape; the only call-site update was the in-process router
  unpacking `input.systemId` instead of passing `input` directly.

  The API Docs UI now renders query parameters (path/query/header/cookie) in a
  dedicated table for GET endpoints, and the fetch example shows them in the
  URL with `<required>` / `<optional>` placeholders.

### Patch Changes

- Updated dependencies [9016526]
  - @checkstack/common@0.10.0
  - @checkstack/catalog-common@2.2.0
  - @checkstack/notification-common@1.1.0
  - @checkstack/signal-common@0.2.3

## 1.0.2

### Patch Changes

- Updated dependencies [42abfff]
- Updated dependencies [1ef2e79]
  - @checkstack/common@0.9.0
  - @checkstack/catalog-common@2.1.0
  - @checkstack/notification-common@1.0.2
  - @checkstack/signal-common@0.2.2

## 1.0.1

### Patch Changes

- Updated dependencies [50e5f5f]
  - @checkstack/catalog-common@2.0.1
  - @checkstack/common@0.8.0
  - @checkstack/notification-common@1.0.1
  - @checkstack/signal-common@0.2.1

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

- 32d52c6: Bulk notifications affecting multiple systems and collapse lifecycle events into a single card.

  Notifications now carry an optional `subjects` array (the entities they affect) and an optional `collapseKey` (so related notifications collapse into one row per recipient). Incidents, maintenances, anomalies, healthchecks, and dependency-impact events route through these new fields, so an incident affecting three systems produces one in-app notification + one external send per subscriber instead of three. Lifecycle updates for the same entity (created → updated → resolved) also collapse, with an expandable "+N updates" timeline.

  Subject kinds are namespaced as `<pluginId>.<localKind>` and built via type-safe helpers exported from each domain's common package (`createSystemSubject`, `incidentCollapseKey`, etc.). The frontend kind registry (`registerSubjectKind`) lets plugins bind icon + label for their kinds; unknown kinds fall back to a generic chip.

  All notification strategies (SMTP, Slack, Discord, Teams, Telegram, Pushover, Gotify, Webex, Backstage) render the affected subjects natively in their format (HTML cards, Slack blocks, Discord embed fields, adaptive cards, markdown lists, etc.).

### Patch Changes

- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
  - @checkstack/notification-common@1.0.0
  - @checkstack/catalog-common@2.0.0

## 0.13.0

### Minor Changes

- 208ad71: Centralize realtime cache invalidation: signals now carry their owning `pluginId` end-to-end, and a single `SignalAutoInvalidator` mounted near the React Query client invalidates `[[pluginId]]` for every incoming signal automatically.

  **Breaking change to `createSignal`** (`@checkstack/signal-common`): the factory now takes a single object argument with `pluginMetadata`, `event`, and `payloadSchema`. The signal id is constructed as `${pluginMetadata.pluginId}.${event}` and the resulting `Signal` carries a `pluginId` field. The `SignalMessage` wire envelope and `ServerToClientMessage` `signal` variant gained a `pluginId` field so the frontend can route invalidations without parsing the id.

  ```ts
  // Before
  export const ANOMALY_STATE_CHANGED = createSignal(
    "anomaly.state_changed",
    z.object({ ... }),
  );

  // After
  export const ANOMALY_STATE_CHANGED = createSignal({
    pluginMetadata,
    event: "state_changed",
    payloadSchema: z.object({ ... }),
  });
  ```

  **New plugin field**: `FrontendPlugin.foreignSignals?: Signal<unknown>[]` lets a plugin opt its `[[pluginId]]` cache into invalidation when another plugin's signal fires (e.g. `dependency-frontend` declares `[SYSTEM_STATUS_CHANGED]` because dependency payloads embed system status). Same-plugin signals must NOT be listed — they are always auto-invalidated.

  **Removed boilerplate**: per-component `useSignal(X, () => refetch())` and `useSignal(X, () => queryClient.invalidateQueries(...))` calls have been removed across `incident-frontend`, `maintenance-frontend`, `healthcheck-frontend`, `slo-frontend`, `dependency-frontend`, `satellite-frontend`, `announcement-frontend`, `notification-frontend`, and `dashboard-frontend`. The `NotificationBell` unread count is now derived directly from the `getUnreadCount` query (auto-invalidated) instead of a local state mirror.

  **User-visible bug fix**: the system detail page anomaly widget (`SystemAnomalyWidget`) now updates in real-time when anomalies change, with no per-widget signal subscription required. The dashboard status page also stays fresh on `ANOMALY_STATE_CHANGED`, `ANOMALY_BASELINE_UPDATED`, and `ANOMALY_TREND_DETECTED`.

  UI-state consumers that legitimately need a `useSignal` (the dashboard activity terminal, the queue lag alert, and the rolling-preset date refresh in `useHealthCheckData`) keep their handlers; the auto-invalidator runs alongside them.

### Patch Changes

- Updated dependencies [208ad71]
  - @checkstack/signal-common@0.2.0

## 0.12.0

### Minor Changes

- 8d1ef12: ## Downstream consumer bumps for the anomaly detection + cache system rollout

  Packages on this branch were updated as part of the anomaly detection feature (schema annotations on result fields, plugin metadata for the modular cache system) but were not listed in the upstream changesets.

  - **`@checkstack/healthcheck-common`** (minor) — new RPC contract additions and schema changes supporting per-field anomaly metadata.
  - **`@checkstack/cache-memory-common`** (minor) — new package providing access rules + plugin metadata for the in-memory cache backend.
  - **healthcheck plugins** (patch) — adopt the new `x-anomaly-*` schema annotations on their result fields so anomaly detection works automatically against their checks. No public API changes.
  - **integration / notification / auth / queue / collector plugins** (patch) — minor internal updates as consumers of upstream API changes (cache plugin registry, schema additions). No public API changes.

### Patch Changes

- Updated dependencies [8d1ef12]
  - @checkstack/common@0.7.0
  - @checkstack/signal-common@0.1.10

## 0.11.0

### Minor Changes

- 26d8bae: Distributed satellite health checks and Assignment IDE page

  **Satellite System**

  - New `satellite-backend`, `satellite-common`, `satellite-frontend`, and `satellite` agent packages for distributed health check execution
  - WebSocket-based satellite connectivity with authentication, heartbeats, and live configuration push
  - Satellite management UI with create dialog, status badges, and list page

  **Live Configuration Updates**

  - Added `assignmentChanged` hook to `healthcheck-backend` for cross-plugin communication
  - `satellite-backend` subscribes to assignment changes and pushes config updates to connected satellites in real-time

  **Assignment IDE Page**

  - Replaced the 1028-line modal-based `SystemHealthCheckAssignment` component with a full-page IDE layout
  - New modular components: `AssignmentTree`, `GeneralPanel`, `ThresholdsPanel`, `RetentionPanel`, `ExecutionPanel`
  - Added unassign capability and sorted assignment lists for stable ordering

  **Shared IDE Primitives**

  - Extracted `IDETreeNode`, `IDETreeSection`, `IDEStatusBar`, `IDELayout` to `@checkstack/ui` for cross-plugin reuse
  - Migrated existing health check IDE editor to use shared primitives

  **Infrastructure**

  - Added `Dockerfile.satellite` for containerized satellite deployment
  - WebSocket route registry in `@checkstack/backend` and `@checkstack/backend-api`

- 26d8bae: Source attribution and filtering for satellite health checks

  **Source Attribution**

  - Fixed satellite result attribution: runs from satellites now correctly display their source instead of defaulting to "Local"
  - Added `sourceId` and `sourceLabel` to both public and detailed history API responses

  **Source Filtering**

  - Added `sourceFilter` parameter to `getHistory`, `getDetailedHistory`, and `getDetailedAggregatedHistory` RPC endpoints
  - Source filter supports "local" (core-only), specific satellite UUID, or all sources
  - Filter applies to all three aggregation tiers (raw, hourly, daily)

  **Frontend**

  - System detail accordion shows source filter buttons (All / Local / per-satellite) next to date range filter
  - Filter applies to both charts and recent runs table
  - Source column added to the recent runs table with Local/Remote badges
  - Health check history detail page includes per-satellite source filter buttons

## 0.10.1

### Patch Changes

- 3c34b07: Complete SLO Reliability Engine frontend and backend

  **Frontend** — 7 new visualization components:

  - `StreakCounter`: Fire-themed compliance streak counter with color-coded flame and best-streak trophy
  - `AchievementBadge`: Emoji-labeled badges for 9 achievement types with hover tooltip
  - `AttributionChart`: Horizontal stacked bar showing error budget split (self/upstream/remaining)
  - `DowntimeTimeline`: Dot-and-line timeline with attribution badges and timestamps
  - `SloTrendChart`: Pure SVG availability trend line chart from daily snapshots
  - `MilestoneFeed`: Organization-wide milestone feed on the SLO overview sidebar
  - `DependencyExclusionConfig`: Interactive upstream dependency picker for SLO editor

  **Backend** — Weekly digest scheduled integration event:

  - `weekly-digest.ts`: Cron job (Monday 09:00 UTC) emitting SLO performance summary
  - Top/worst performers, breach counts, and streak data delivered via configured notification channels
  - New `sloWeeklyDigest` hook registered as integration event

- Updated dependencies [d1a2796]
  - @checkstack/common@0.6.5
  - @checkstack/signal-common@0.1.9

## 0.10.0

### Minor Changes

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

## 0.9.0

### Minor Changes

- 1f191cf: Add SYSTEM_STATUS_CHANGED signal and dependency-driven notification improvements

  **healthcheck-common:**

  - New `SYSTEM_STATUS_CHANGED` signal that fires only on system-level health status transitions (healthy ↔ degraded ↔ unhealthy), providing a low-noise alternative to `HEALTH_CHECK_RUN_COMPLETED` for coarse-grained reactivity

  **healthcheck-backend:**

  - Broadcast `SYSTEM_STATUS_CHANGED` signal at both status transition code paths in the queue executor

  **healthcheck-frontend:**

  - Switch `SystemHealthBadge` from `HEALTH_CHECK_RUN_COMPLETED` to `SYSTEM_STATUS_CHANGED` to reduce unnecessary refetch noise

  **dashboard-frontend:**

  - Switch `SystemBadgeDataProvider` from `HEALTH_CHECK_RUN_COMPLETED` to `SYSTEM_STATUS_CHANGED` for more efficient badge updates

  **maintenance-frontend:**

  - Clarify that notification suppression toggle also applies to downstream dependency-driven notifications

  **incident-frontend:**

  - Clarify that notification suppression toggle also applies to downstream dependency-driven notifications

## 0.8.4

### Patch Changes

- 67158e2: Standardize package metadata, unify AJV versions to 8.18.0, and enforce monorepo architecture rules via updated ESLint configuration. This ensures consistent package discovery and runtime dependency safety across the platform.
- Updated dependencies [67158e2]
  - @checkstack/common@0.6.4
  - @checkstack/signal-common@0.1.8

## 0.8.3

### Patch Changes

- Updated dependencies [0ebbe56]
  - @checkstack/common@0.6.3
  - @checkstack/signal-common@0.1.7

## 0.8.2

### Patch Changes

- Updated dependencies [f676e11]
  - @checkstack/common@0.6.2
  - @checkstack/signal-common@0.1.6

## 0.8.1

### Patch Changes

- 0b9fc58: Fix workspace:\* protocol resolution in published packages

  Published packages now correctly have resolved dependency versions instead of `workspace:*` references. This is achieved by using `bun publish` which properly resolves workspace protocol references.

- Updated dependencies [0b9fc58]
  - @checkstack/common@0.6.1
  - @checkstack/signal-common@0.1.5

## 0.8.0

### Minor Changes

- d6f7449: Add availability statistics display to HealthCheckSystemOverview

  - New `getAvailabilityStats` RPC endpoint that calculates availability percentages for 31-day and 365-day periods
  - Availability is calculated as `(healthyRuns / totalRuns) * 100`
  - Data is sourced from both daily aggregates and recent raw runs to include the most up-to-date information
  - Frontend displays availability stats with color-coded badges (green ≥99.9%, yellow ≥99%, red <99%)
  - Shows total run counts for each period

## 0.7.0

### Minor Changes

- 1f81b60: ### Clickable Run History with Deep Linking

  **Backend (`healthcheck-backend`):**

  - Added `getRunById` service method to fetch a single health check run by ID

  **Schema (`healthcheck-common`):**

  - Added `getRunById` RPC procedure for fetching individual runs
  - Added `historyRun` route for deep linking to specific runs (`/history/:systemId/:configurationId/:runId`)

  **Frontend (`healthcheck-frontend`):**

  - Table rows in Recent Runs and Run History now navigate to detailed view instead of expanding inline
  - Added "Selected Run" card that displays when navigating to a specific run
  - Extracted `ExpandedResultView` into reusable component
  - Fixed layout shift during table pagination by preserving previous data while loading
  - Removed accordion expansion in favor of consistent navigation UX

### Patch Changes

- 090143b: ### Health Check Aggregation & UI Fixes

  **Backend (`healthcheck-backend`):**

  - Fixed tail-end bucket truncation where the last aggregated bucket was cut off at the interval boundary instead of extending to the query end date
  - Added `rangeEnd` parameter to `reaggregateBuckets()` to properly extend the last bucket
  - Fixed cross-tier merge logic (`mergeTieredBuckets`) to prevent hourly aggregates from blocking fresh raw data

  **Schema (`healthcheck-common`):**

  - Added `bucketEnd` field to `AggregatedBucketBaseSchema` so frontends know the actual end time of each bucket

  **Frontend (`healthcheck-frontend`):**

  - Updated all components to use `bucket.bucketEnd` instead of calculating from `bucketIntervalSeconds`
  - Fixed aggregation mode detection: changed `>` to `>=` so 7-day queries use aggregated data when `rawRetentionDays` is 7
  - Added ref-based memoization in `useHealthCheckData` to prevent layout shift during signal-triggered refetches
  - Exposed `isFetching` state to show loading spinner during background refetches
  - Added debounced custom date range with Apply button to prevent fetching on every field change
  - Added validation preventing start date >= end date in custom ranges
  - Added sparkline downsampling: when there are 60+ data points, they are aggregated into buckets with informative tooltips

  **UI (`ui`):**

  - Fixed `DateRangeFilter` presets to use true sliding windows (removed `startOfDay` from 7-day and 30-day ranges)
  - Added `disabled` prop to `DateRangeFilter` and `DateTimePicker` components
  - Added `onCustomChange` prop to `DateRangeFilter` for debounced custom date handling
  - Improved layout: custom date pickers now inline with preset buttons on desktop
  - Added responsive mobile layout: date pickers stack vertically with down arrow
  - Added validation error display for invalid date ranges

## 0.6.0

### Minor Changes

- 11d2679: Add ability to pause health check configurations globally. When paused, health checks continue to be scheduled but execution is skipped for all systems using that configuration. Users with manage access can pause/resume from the Health Checks config page.

## 0.5.0

### Minor Changes

- ac3a4cf: ### Dynamic Bucket Sizing for Health Check Visualization

  Implements industry-standard dynamic bucket sizing for health check data aggregation, following patterns from Grafana/VictoriaMetrics.

  **What changed:**

  - Replaced fixed `bucketSize: "hourly" | "daily" | "auto"` with dynamic `targetPoints` parameter (default: 500)
  - Bucket interval is now calculated as `(endDate - startDate) / targetPoints` with a minimum of 1 second
  - Added `bucketIntervalSeconds` to aggregated response and individual buckets
  - Updated chart components to use dynamic time formatting based on bucket interval

  **Why:**

  - A 24-hour view with 1-second health checks previously returned 86,400+ data points, causing lag
  - Now returns ~500 data points regardless of timeframe, ensuring consistent chart performance
  - Charts still preserve visual fidelity through proper aggregation

  **Breaking Change:**

  - `bucketSize` parameter removed from `getAggregatedHistory` and `getDetailedAggregatedHistory` endpoints
  - Use `targetPoints` instead (defaults to 500 if not specified)

  ***

  ### Collector Aggregated Charts Fix

  Fixed issue where collector auto-charts (like HTTP request response time charts) were not showing in aggregated data mode.

  **What changed:**

  - Added `aggregatedResultSchema` to `CollectorDtoSchema`
  - Backend now returns collector aggregated schemas via `getCollectors` endpoint
  - Frontend `useStrategySchemas` hook now merges collector aggregated schemas
  - Service now calls each collector's `aggregateResult()` when building buckets
  - Aggregated collector data stored in `aggregatedResult.collectors[uuid]`

  **Why:**

  - Previously only strategy-level aggregated results were computed
  - Collectors like HTTP Request Collector have their own `aggregateResult` method
  - Without calling these, fields like `avgResponseTimeMs` and `successRate` were missing from aggregated buckets

- db1f56f: Add ephemeral field stripping to reduce database storage for health checks

  - Added `x-ephemeral` metadata flag to `HealthResultMeta` for marking fields that should not be persisted
  - All health result factory functions (`healthResultString`, `healthResultNumber`, `healthResultBoolean`, `healthResultArray`, `healthResultJSONPath`) now accept `x-ephemeral`
  - Added `stripEphemeralFields()` utility to remove ephemeral fields before database storage
  - Integrated ephemeral field stripping into `queue-executor.ts` for all collector results
  - HTTP Request collector now explicitly marks `body` as ephemeral

  This significantly reduces database storage for health checks with large response bodies, while still allowing assertions to run against the full response at execution time.

### Patch Changes

- Updated dependencies [db1f56f]
  - @checkstack/common@0.6.0
  - @checkstack/signal-common@0.1.4

## 0.4.2

### Patch Changes

- 8a87cd4: Updated access rules to use new `accessPair` interface

  Migrated to the new `accessPair` interface with per-level options objects for cleaner access rule definitions.

- Updated dependencies [8a87cd4]
  - @checkstack/common@0.5.0
  - @checkstack/signal-common@0.1.3

## 0.4.1

### Patch Changes

- Updated dependencies [83557c7]
  - @checkstack/common@0.4.0
  - @checkstack/signal-common@0.1.2

## 0.4.0

### Minor Changes

- 7a23261: ## TanStack Query Integration

  Migrated all frontend components to use `usePluginClient` hook with TanStack Query integration, replacing the legacy `forPlugin()` pattern.

  ### New Features

  - **`usePluginClient` hook**: Provides type-safe access to plugin APIs with `.useQuery()` and `.useMutation()` methods
  - **Automatic request deduplication**: Multiple components requesting the same data share a single network request
  - **Built-in caching**: Configurable stale time and cache duration per query
  - **Loading/error states**: TanStack Query provides `isLoading`, `error`, `isRefetching` states automatically
  - **Background refetching**: Stale data is automatically refreshed when components mount

  ### Contract Changes

  All RPC contracts now require `operationType: "query"` or `operationType: "mutation"` metadata:

  ```typescript
  const getItems = proc()
    .meta({ operationType: "query", access: [access.read] })
    .output(z.array(itemSchema))
    .query();

  const createItem = proc()
    .meta({ operationType: "mutation", access: [access.manage] })
    .input(createItemSchema)
    .output(itemSchema)
    .mutation();
  ```

  ### Migration

  ```typescript
  // Before (forPlugin pattern)
  const api = useApi(myPluginApiRef);
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    api.getItems().then(setItems);
  }, [api]);

  // After (usePluginClient pattern)
  const client = usePluginClient(MyPluginApi);
  const { data: items, isLoading } = client.getItems.useQuery({});
  ```

  ### Bug Fixes

  - Fixed `rpc.test.ts` test setup for middleware type inference
  - Fixed `SearchDialog` to use `setQuery` instead of deprecated `search` method
  - Fixed null→undefined warnings in notification and queue frontends

### Patch Changes

- Updated dependencies [7a23261]
  - @checkstack/common@0.3.0
  - @checkstack/signal-common@0.1.1

## 0.3.0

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

- f533141: Enforce health result factory function usage via branded types

  - Added `healthResultSchema()` builder that enforces the use of factory functions at compile-time
  - Added `healthResultArray()` factory for array fields (e.g., DNS resolved values)
  - Added branded `HealthResultField<T>` type to mark schemas created by factory functions
  - Consolidated `ChartType` and `HealthResultMeta` into `@checkstack/common` as single source of truth
  - Updated all 12 health check strategies and 11 collectors to use `healthResultSchema()`
  - Using raw `z.number()` etc. inside `healthResultSchema()` now causes a TypeScript error

### Patch Changes

- Updated dependencies [9faec1f]
- Updated dependencies [f533141]
  - @checkstack/common@0.2.0
  - @checkstack/signal-common@0.1.0

## 0.2.0

### Minor Changes

- 8e43507: # Teams and Resource-Level Access Control

  This release introduces a comprehensive Teams system for organizing users and controlling access to resources at a granular level.

  ## Features

  ### Team Management

  - Create, update, and delete teams with name and description
  - Add/remove users from teams
  - Designate team managers with elevated privileges
  - View team membership and manager status

  ### Resource-Level Access Control

  - Grant teams access to specific resources (systems, health checks, incidents, maintenances)
  - Configure read-only or manage permissions per team
  - Resource-level "Team Only" mode that restricts access exclusively to team members
  - Separate `resourceAccessSettings` table for resource-level settings (not per-grant)
  - Automatic cleanup of grants when teams are deleted (database cascade)

  ### Middleware Integration

  - Extended `autoAuthMiddleware` to support resource access checks
  - Single-resource pre-handler validation for detail endpoints
  - Automatic list filtering for collection endpoints
  - S2S endpoints for access verification

  ### Frontend Components

  - `TeamsTab` component for managing teams in Auth Settings
  - `TeamAccessEditor` component for assigning team access to resources
  - Resource-level "Team Only" toggle in `TeamAccessEditor`
  - Integration into System, Health Check, Incident, and Maintenance editors

  ## Breaking Changes

  ### API Response Format Changes

  List endpoints now return objects with named keys instead of arrays directly:

  ```typescript
  // Before
  const systems = await catalogApi.getSystems();

  // After
  const { systems } = await catalogApi.getSystems();
  ```

  Affected endpoints:

  - `catalog.getSystems` → `{ systems: [...] }`
  - `healthcheck.getConfigurations` → `{ configurations: [...] }`
  - `incident.listIncidents` → `{ incidents: [...] }`
  - `maintenance.listMaintenances` → `{ maintenances: [...] }`

  ### User Identity Enrichment

  `RealUser` and `ApplicationUser` types now include `teamIds: string[]` field with team memberships.

  ## Documentation

  See `docs/backend/teams.md` for complete API reference and integration guide.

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

### Patch Changes

- Updated dependencies [8e43507]
  - @checkstack/common@0.1.0
  - @checkstack/signal-common@0.0.4

## 0.1.0

### Minor Changes

- f5b1f49: Extended health check system with per-collector assertion support.

  - Added `collectors` column to `healthCheckConfigurations` schema for storing collector configs
  - Updated queue-executor to run configured collectors and evaluate per-collector assertions
  - Added `CollectorAssertionSchema` to healthcheck-common for assertion validation
  - Results now stored with `metadata.collectors` containing per-collector result data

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

### Patch Changes

- Updated dependencies [f5b1f49]
  - @checkstack/common@0.0.3
  - @checkstack/signal-common@0.0.3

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

## 0.0.2

### Patch Changes

- d20d274: Initial release of all @checkstack packages. Rebranded from Checkmate to Checkstack with new npm organization @checkstack and domain checkstack.dev.
- Updated dependencies [d20d274]
  - @checkstack/common@0.0.2
  - @checkstack/signal-common@0.0.2

## 0.1.1

### Patch Changes

- Updated dependencies [a65e002]
  - @checkstack/common@0.2.0
  - @checkstack/signal-common@0.1.1

## 0.1.0

### Minor Changes

- 4dd644d: Enable external application (API key) access to management endpoints

  Changed `userType: "user"` to `userType: "authenticated"` for 52 endpoints across 5 packages, allowing external applications (service accounts with API keys) to call these endpoints programmatically while maintaining RBAC permission checks:

  - **incident-common**: createIncident, updateIncident, addUpdate, resolveIncident, deleteIncident
  - **maintenance-common**: createMaintenance, updateMaintenance, addUpdate, closeMaintenance, deleteMaintenance
  - **catalog-common**: System CRUD, Group CRUD, addSystemToGroup, removeSystemFromGroup
  - **healthcheck-common**: Configuration management, system associations, retention config, detailed history
  - **integration-common**: Subscription management, connection management, event discovery, delivery logs

  This enables automation use cases such as:

  - Creating incidents from external monitoring systems (Prometheus, Grafana)
  - Scheduling maintenances from CI/CD pipelines
  - Managing catalog systems from infrastructure-as-code tools
  - Configuring health checks from deployment scripts

- ae19ff6: Add configurable state thresholds for health check evaluation

  **@checkstack/backend-api:**

  - Added `VersionedData<T>` generic interface as base for all versioned data structures
  - `VersionedConfig<T>` now extends `VersionedData<T>` and adds `pluginId`
  - Added `migrateVersionedData()` utility function for running migrations on any `VersionedData` subtype

  **@checkstack/backend:**

  - Refactored `ConfigMigrationRunner` to use the new `migrateVersionedData` utility

  **@checkstack/healthcheck-common:**

  - Added state threshold schemas with two evaluation modes (consecutive, window)
  - Added `stateThresholds` field to `AssociateHealthCheckSchema`
  - Added `getSystemHealthStatus` RPC endpoint contract

  **@checkstack/healthcheck-backend:**

  - Added `stateThresholds` column to `system_health_checks` table
  - Added `state-evaluator.ts` with health status evaluation logic
  - Added `state-thresholds-migrations.ts` with migration infrastructure
  - Added `getSystemHealthStatus` RPC handler

  **@checkstack/healthcheck-frontend:**

  - Updated `SystemHealthBadge` to use new backend endpoint

- 0babb9c: Add public health status access and detailed history for admins

  **Permission changes:**

  - Added `healthcheck.status.read` permission with `isPublicDefault: true` for anonymous access
  - `getSystemHealthStatus`, `getSystemHealthOverview`, and `getHistory` now public
  - `getHistory` no longer returns `result` field (security)

  **New features:**

  - Added `getDetailedHistory` endpoint with `healthcheck.manage` permission
  - New `/healthcheck/history` page showing paginated run history with expandable result JSON

### Patch Changes

- Updated dependencies [ffc28f6]
- Updated dependencies [b55fae6]
  - @checkstack/common@0.1.0
  - @checkstack/signal-common@0.1.0
