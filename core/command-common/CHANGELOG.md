# @checkstack/command-common

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1

## 1.0.0

### Major Changes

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

- fe5dedc: Settings descriptor model. Plugins describe a settings page once in their `*-common` package with `defineSettingsPage` / `defineSettingsSection` (groups Personal, Organization, Platform; OR-combined gates on a contract procedure, a global rule, a team `manageCapability`, sign-in, team membership or anonymous; fields; deep links `/settings/<page>/<section>#field-<id>`; diacritic-insensitive search) and register it with `registerSearchProvider({ settings })`.

  - `command.search` now also returns `type: "setting"` results for a non-empty query.
  - New `command.findSettings` agent tool: the settings pages and sections the caller may open, with breadcrumbs, deep links and the AI tools for each section.
  - `bun run check:manage-capabilities` now also audits exported settings descriptors (`auditSettingsCapabilities`).
  - command-common's contract moved to `rpc-contract.ts` (re-exported, no import change); `search` and `getCommands` declare `ai.exclude` as palette plumbing.
  - ai-backend contributes "Finding a setting" and "Managing secrets" guidance.

  BREAKING CHANGES:

  - `command.search` results can now have `type: "setting"` (new value of the result `type` union). API clients and code that switch exhaustively over the search result type must handle it.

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

- fe5dedc: Extensibility 1.0, dashboards / command / usage-reporting / tips contracts.

  BREAKING CHANGES:

  - Contracts moved out of the implementation packages. `searchProviderExtensionPoint`, `CommandDefinition`, `createFilterAccessibleIds` and `FilterAccessibleIds` now come from `@checkstack/command-backend-api`; `usageMetricsExtensionPoint` and its definition types from `@checkstack/usage-reporting-backend-api`; `tourChapterExtensionPoint` from `@checkstack/tips-backend-api`. The old exports of `@checkstack/command-backend`, `@checkstack/usage-reporting-backend` and `@checkstack/tips-backend` are removed (no re-exports); depend on the `-api` package.
  - Command palette: `register({ provider })` is now `register({ providers: [...] })` (a plugin may contribute several; a duplicate id throws naming both plugins). A provider's `search(query, context)` is now `search({ query, context })` with `context = { principal, locale, limit, signal, userAccessRules, filterAccessibleIds }`; results gain `score`. `BackendSearchProvider` is now `SearchProviderDefinition`. Titles, subtitles, categories and the provider `name` are `Text`; `COMMAND_CATEGORY` is a `Text` message ref exported from `@checkstack/command-common`. Result `requiredAccessRules` are `AccessRule` objects and are served unchanged (no plugin prefix is added), so a plugin may require another plugin's rule. A dotted result id must start with the contributing plugin id (or a declared `aliasNamespaces` entry). The provider registry is instance-owned instead of module-global.
  - Usage reporting: every metric declares `label` and `description` (`Text`), optional `unit` and `level` (`size` defaults to `basic`; gauges and counters are `usage`), and gauges/counters accept a `labels` allow-list (list or pattern). `size` uses `name` instead of `key`. `collect` takes `{ signal }`. `getStatus` returns `contributedMetrics`, shown under the report preview.
  - Tips: `TourContribution` is branded and can only be built with `defineTourContribution`. `defineTourChapter` accepts `after` / `before` anchors; ordering is done by `orderChapters` on the backend and in the browser.
  - Dashboards: `dashboardBlockExtensionPoint.register` takes an explicit `kind: "dataSource" | "widget"` (no property sniffing) and an optional `aliasNamespaces`. `defineDashboardWidgetSpec` qualifies widget ids; ids are verified against the registering plugin. Stored panel queries and visualization options are versioned: `queryVersion` / `queryMigrations` on `defineDashboardDataSourceSpec`, `optionsVersion` / `optionsMigrations` on visualization specs; the version lives in a reserved `$v` key and an unstamped stored document is version 1 (no data migration needed, existing dashboards keep working). The starter templates no longer name `healthcheck.*` / `slo.*` data sources: plugins contribute template panels through `DashboardTemplatePanelsSlot`; the AI building-blocks example panel is built from the first registered time-series data source.

### Minor Changes

- fe5dedc: Add `meta.docs` (summary, description, side effects, errors) to procedures so the API reference, OpenAPI document and SDK explain every endpoint.
- fe5dedc: Sentence-case the backend-registered display names that users see: automation trigger, action and event names ("Create incident", "System created"), health-check strategy, collector and chart metric names ("Avg response time"), access-rule descriptions, notification group titles and email action labels. The fallback label for an unannotated collector field is sentence case too. The public status page hero and status rows show the status as glyph plus word instead of a coloured stripe or tinted fill. A new unit test (`scripts/check-display-name-case.test.ts`) fails when a backend registers a Title Case display name.

  Upgrade notes (not a breaking change to any package API):

  - display text only; ids, keys and stored values are unchanged. Anything that matches on the old display text (for example automation action names such as "Create Incident", collector names or chart labels) must use the sentence-case text.

- fe5dedc: Every AI tool now has a REQUIRED, plugin-written human title, and the platform no longer guesses a tool's name from its id.

  `ai.title` is required on every contract `ai` exposure (`AiReadTool` and `AiWriteTool`), `AiTool.title` and `AiToolDescriptor.title` are required, and every shipped tool (638 projected from contracts, 33 hand-authored) now names itself ("List systems", "Search documentation", "Propose a health check"). The chat status line, the confirm and applied cards and the MCP `title` show it. The chat resolves titles through the new `getToolTitles` read, and a tool the registry no longer knows (an old stored conversation) shows as "Unknown tool", never its id. Stored conversations still render.

  `bun run check:ai-surface` and `scripts/display-name-required.test.ts` now fail on a tool with an empty title, a title that is just the id (or the id read as words), an identifier-looking title, or a title another tool already uses.

  BREAKING CHANGES:

  - `title` is required on `ai: { effect, ... }` (read, mutate and destructive tools) in every contract, on `AiTool` / `RegisteredAiTool`, and on `AiToolDescriptor`.
  - `defineSettings({ ai })` takes `{ get: { title, description }, update: { title, description } }` instead of two description strings.
  - ai-backend: `humanizeToolName` is removed; `describeMcpTool` uses the tool's own title.
  - ai-frontend: the id-to-label tables (`toolActivityLabel`, `KNOWN_LABELS`, `ACTION_VERBS`) are removed; `ConfirmCardView` and `AppliedCardView` take a required `toolTitle`.
  - ai-common: new `getToolTitles` RPC (`ai.chat.use`).

- fe5dedc: Settings search finds a page by keywords only known at runtime.

  - `searchProviderExtensionPoint` settings contributions take `keywords: () => SettingsKeywordContribution[]` for the plugin's own pages or contributed sections; the palette and `command.findSettings` match them.
  - New `command.getSettingsKeywords` query returns those keywords for the pages and sections the caller can open; the Settings search box merges them with the new `applySettingsKeywords` helper in `@checkstack/common`.
  - Searching "vault" (or the id or name of any registered secret store) finds Settings > Secrets > Storage again. The words come from the secret backend registry instead of the page descriptor.

- fe5dedc: Settings show only what you can change. Organization and Platform settings pages (Teams and access, Secrets, Integrations, GitOps, Telemetry and its stream sections, Queue and cache, Plugins, Satellites, Script packages) now appear in the settings menu, settings search, the command palette, `command.findSettings`, the sidebar and the route guard only for a person who can change something on them: the manage-level rule (or `operate` for a GitOps sync) or a team capability (owner, editor or creator grant, team manager). Read-only callers such as a Viewer no longer see them, and every signed-in user no longer sees Secrets. Opening such a URL shows the standard "Access denied" state with one line saying who can change it, derived from the gate. Read rules and read procedures are unchanged, so secret pickers, integration pickers and sync status keep working.

  - `@checkstack/common`: new `managesAnyTeam` gate clause and principal fact, and `auditSettingsChangeGates` (run by `bun run check:manage-capabilities`) that fails on a read-level, member-level or open gate on an Organization or Platform section.
  - `@checkstack/auth-common`: `getMyAccessRules` also returns `managesAnyTeam`, `getMyTeams` also returns `managedTeams`, and a new service-only `isTeamManager` procedure lets the command palette and agents use the same team-manager gate. Teams and access is gated on managing a team instead of membership. Profile gains a read-only "Your teams" section listing the person's teams and role in each.
  - `@checkstack/command-backend`: the settings principal includes `managesAnyTeam` so `findSettings` and palette settings results match the UI.
  - `@checkstack/frontend-api`: `NavVisibilityContext` and `isNavEntryVisible` carry `managesAnyTeam`.
  - Welcome tour: telemetry and GitOps steps that opened a settings page are now offered at the level that can change it.
  - `@checkstack/common`: `describeWhoCanChange` and `describeWhoCanChangeRoute` derive that line from a settings gate or a route guard (global rule, team capability or procedure gate).
  - `@checkstack/ui`: `AccessDenied` takes an optional `hint` line; new stories for `SchemaTree`, `TimeZoneBoundary`, `CaptionWithDelimiters` and the hinted denied state.

### Patch Changes

- fe5dedc: Every hand-written copy of the access-rule check now uses the shared `isRuleGranted`, so holding a higher level of a rule (for example `foo.bar.manage`) satisfies the lower ones (`foo.bar.read`) everywhere: delegation and service-account bind checks (a caller holding `x.manage` may hand out `x.read`), command search and guest commands, automation run-as checks, health check, secrets, dashboards, telemetry sink, navigation, usage-reporting and notification-strategy gates.
- fe5dedc: The package has a README and a description on npm, and says whether plugin authors compile against it. CI reports a changed signature of every such package.
- fe5dedc: Declare the plugin's display `title` in its plugin metadata and give every registered definition a human name, as the platform now requires. Also regenerates the docs index with the new "Display names for ids" developer guide page.
- fe5dedc: App chrome, navigation and accessibility.

  - Skip to content link, and every page has exactly one h1 (including the sign-in and onboarding screens, and an Access denied screen that replaces a whole page).
  - Sign-in, sign-up and onboarding render with minimal chrome (brand only); the header button says "Sign in".
  - No hook-order error on a deep link (RouteGuard remounts when the access API is swapped).
  - Command palette: one row per page, commands grouped under Actions, unique shortcuts, settings breadcrumbs use ">".
  - Settings search doubles as the page picker; the separate mobile picker is gone.
  - Sentence case in buttons and headings; dates use the shared formatters.

- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
  - @checkstack/common@1.0.0

## 0.4.2

### Patch Changes

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
  - @checkstack/common@0.25.0

## 0.4.1

### Patch Changes

- Updated dependencies [adeafe0]
  - @checkstack/common@0.24.1

## 0.4.0

### Minor Changes

- 88f4333: Show command-palette actions to team-scoped users

  The palette filtered commands against the caller's GLOBAL access rules only, so a
  user whose team holds a create-capability grant - but who holds no global
  `incident.incident.manage` / `maintenance.maintenance.manage` rule - never saw
  "Create Incident" or "Create Maintenance", nor their keyboard shortcuts. The
  palette hid the actions from exactly the people authorized to run them.

  Commands can now declare a `manageCapability` (mirroring the gate routes and nav
  already use). `filterByAccessRules` shows an item when the caller holds the
  global rules OR can create/manage the declared type through a team grant, and the
  command backend resolves that per request via `hasAnyTypeGrant` (with
  `includeCreator`, so a team member who may CREATE the type qualifies before
  owning an instance). It fails closed: an auth error leaves pure global gating.
  The incident and maintenance commands declare their types.

  `useGlobalShortcuts` no longer takes `userAccessRules` and no longer re-checks
  access: the server-filtered list is authoritative. That re-check tested the
  global rules only and would have dropped team-scoped users' shortcuts - both call
  sites already defeated it by passing `["*"]`.

### Patch Changes

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0

## 0.3.12

### Patch Changes

- Updated dependencies [6c8b36b]
  - @checkstack/common@0.23.0

## 0.3.11

### Patch Changes

- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
  - @checkstack/common@0.22.0

## 0.3.10

### Patch Changes

- Updated dependencies [c55d7c6]
  - @checkstack/common@0.21.0

## 0.3.9

### Patch Changes

- Updated dependencies [faf98f5]
  - @checkstack/common@0.20.0

## 0.3.8

### Patch Changes

- Updated dependencies [e430fbe]
- Updated dependencies [0d912a3]
  - @checkstack/common@0.19.0

## 0.3.7

### Patch Changes

- Updated dependencies [defb97b]
  - @checkstack/common@0.18.0

## 0.3.6

### Patch Changes

- 2e20792: Declare `sideEffects` (CSS-only) so bundlers can tree-shake these packages' barrel exports

  These packages now declare `"sideEffects": ["**/*.css"]` in their
  `package.json`. This lets a consuming bundle drop unused barrel re-exports
  instead of pulling a whole package's component graph when only one
  provider/hook is imported (e.g. importing `SessionProvider` no longer dragged an
  admin form). It is build metadata only - no runtime behavior change.

  - @checkstack/common@0.17.0

## 0.3.5

### Patch Changes

- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
  - @checkstack/common@0.17.0

## 0.3.4

### Patch Changes

- Updated dependencies [d2077bd]
  - @checkstack/common@0.16.0

## 0.3.3

### Patch Changes

- Updated dependencies [56e7c75]
  - @checkstack/common@0.15.0

## 0.3.2

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1

## 0.3.1

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0

## 0.3.0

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
  - @checkstack/common@0.13.0

## 0.2.14

### Patch Changes

- Updated dependencies [6d52276]
  - @checkstack/common@0.12.0

## 0.2.13

### Patch Changes

- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
  - @checkstack/common@0.11.0

## 0.2.12

### Patch Changes

- Updated dependencies [9016526]
  - @checkstack/common@0.10.0

## 0.2.11

### Patch Changes

- Updated dependencies [42abfff]
  - @checkstack/common@0.9.0

## 0.2.10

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
  - @checkstack/common@0.8.0

## 0.2.9

### Patch Changes

- Updated dependencies [8d1ef12]
  - @checkstack/common@0.7.0

## 0.2.8

### Patch Changes

- Updated dependencies [d1a2796]
  - @checkstack/common@0.6.5

## 0.2.7

### Patch Changes

- 67158e2: Standardize package metadata, unify AJV versions to 8.18.0, and enforce monorepo architecture rules via updated ESLint configuration. This ensures consistent package discovery and runtime dependency safety across the platform.
- Updated dependencies [67158e2]
  - @checkstack/common@0.6.4

## 0.2.6

### Patch Changes

- Updated dependencies [0ebbe56]
  - @checkstack/common@0.6.3

## 0.2.5

### Patch Changes

- Updated dependencies [f676e11]
  - @checkstack/common@0.6.2

## 0.2.4

### Patch Changes

- 0b9fc58: Fix workspace:\* protocol resolution in published packages

  Published packages now correctly have resolved dependency versions instead of `workspace:*` references. This is achieved by using `bun publish` which properly resolves workspace protocol references.

- Updated dependencies [0b9fc58]
  - @checkstack/common@0.6.1

## 0.2.3

### Patch Changes

- Updated dependencies [db1f56f]
  - @checkstack/common@0.6.0

## 0.2.2

### Patch Changes

- Updated dependencies [8a87cd4]
  - @checkstack/common@0.5.0

## 0.2.1

### Patch Changes

- Updated dependencies [83557c7]
  - @checkstack/common@0.4.0

## 0.2.0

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
- Updated dependencies [f533141]
  - @checkstack/common@0.2.0

## 0.0.4

### Patch Changes

- Updated dependencies [8e43507]
  - @checkstack/common@0.1.0

## 0.0.3

### Patch Changes

- Updated dependencies [f5b1f49]
  - @checkstack/common@0.0.3

## 0.0.2

### Patch Changes

- d20d274: Initial release of all @checkstack packages. Rebranded from Checkmate to Checkstack with new npm organization @checkstack and domain checkstack.dev.
- Updated dependencies [d20d274]
  - @checkstack/common@0.0.2

## 0.0.3

### Patch Changes

- Updated dependencies [a65e002]
  - @checkstack/common@0.2.0

## 0.0.2

### Patch Changes

- Updated dependencies [ffc28f6]
  - @checkstack/common@0.1.0
