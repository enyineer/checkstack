# @checkstack/secrets-common

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: Remove the transitional legacy access-rule ids now that the auth migration rewrites stored grants.

  BREAKING CHANGES:

  - `dependencyAccess.map` (`dependency.map.read`) is removed and no longer registered. Use `dependencyAccess.dependency.read`; the "View dependencies" capability covers the dependency map.
  - `LEGACY_SECRET_USE_ACCESS_RULE_ID` is removed from `@checkstack/secrets-common`, and `holdsSecretUseRule` no longer honours `secrets.secret.use.manage`. Use `SECRET_USE_ACCESS_RULE_ID` (`secrets.secret-reference.operate`).

- fe5dedc: Stored secrets are checked in one place, so the helper for it is no longer public.

  BREAKING CHANGES:

  - `holdsSecretUseRule` is no longer exported. Use `authorizeStoredSecretUse` or `authorizeSecretReferences`.

- fe5dedc: Every test-connection RPC (integration, secrets, telemetry, auth strategy, storage probe) now returns `{ ok, message, details?, durationMs? }`.

  BREAKING CHANGES:

  - Integration `testConnection` / `testProviderConnection` return `ok` instead of `success`, and `message` is always present.
  - The shared connection-test panel types come from `@checkstack/common`.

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

- fe5dedc: Hook ids follow the `<plugin>.<noun>.<event>` convention and every hook declares `version` and `description`.

  BREAKING CHANGES:

  - `oncall.on-call-changed` is now `oncall.on-call.changed`, `voice.speechLibrary.changed` is now `voice.speech-library.changed`, `secrets.changed` is now `secrets.secret.changed` and `automation.target.membershipChanged` is now `automation.target.membership-changed`. Each keeps the old id in `legacyIds`, so deliveries queued under it still reach their consumers; the exported hook constants keep their names, so subscribers through them need no change. Anything that matched on the literal id string (an integration event filter, an automation trigger on the hook id) must use the new id.
  - `automation.entity.changed` and `automation.target.membership-changed` are marked `internal` (plumbing of automation-backend, not a plugin contract).

- fe5dedc: @checkstack/secrets-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

  BREAKING CHANGES:

  - No longer exported, because no plugin used them: `INTERNAL_SECRET_PREFIX`, `ROTATION_DUE_FRACTION`, `findAddedSecretReferences`, `formatSecretReferenceDenial`, `toSecretTemplate`.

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

- fe5dedc: The `secrets.changed` hook payload documents that the `change` kinds can grow (`SECRET_CHANGE_KINDS` lists `created`, `rotated`, `deleted` today) and a subscriber must ignore a kind it does not know, so `change` is an open bounded string on the wire.

  BREAKING CHANGES:

  - `secretsChangedPayloadSchema.change` is typed `string` instead of the closed union `"created" | "rotated" | "deleted"`: an exhaustive `switch` on it no longer type-checks. Compare against `SECRET_CHANGE_KINDS` and ignore the rest.

- fe5dedc: Secrets become team-scoped, get a rotation policy and show where they are used.

  - `secrets.secret` is team-scopable (keyed by secret name). New `createSecret` (optional owner `teamId`); `setSecret`, `updateSecretPolicy`, `markSecretRotated` and `deleteSecret` authorize per secret; list reads are type-scoped. Grants and policy rows are removed when a secret is deleted.
  - Per-secret `rotateEveryDays` with `ok` / `due` / `overdue` / `unknown` status, stored in Checkstack's own `secret_policy` table (new migration). Read-through backends such as Vault use Checkstack's recorded `rotatedAt`.
  - New `secretReferenceExtensionPoint`: health checks, automations, integration connections, telemetry sources and GitOps report `${{ secrets.NAME }}` references; `getSecretUsage` lists the ones the caller can see and counts the rest.
  - `getBackendConfig` returns the last connection check (`lastCheck`).
  - The Secrets route declares a team `manageCapability`; Settings > Organization > Secrets is registered as a settings descriptor.
  - GitOps secret procedures are deprecated proxies and excluded from AI exposure.

  BREAKING CHANGES:

  - `deleteSecret` now takes `{ name, force? }` and rejects (CONFLICT) a secret that is still referenced, including references the caller cannot see, unless `force: true`.
  - `setSecret` and `deleteSecret` now authorize against the secret's team grants (`idParam: "name"`); callers without the global `secrets.secret.manage` rule need a grant on that secret.
  - `listSecrets` items gain `rotateEveryDays`, `rotatedAt`, `rotationStatus` and `nextRotationAt`.

- fe5dedc: Settings links open what they name. A secret has the address `/settings/secrets/secret/<name>` and an integration provider `/settings/integrations/provider/<id>`, so a secret called "storage" and the Storage section no longer hide each other. "About this installation" has the tabs About, Updates and Usage reports, and Backstage is one page with the tabs Setup and Links. Every old address redirects, with its query and hash, so links in sent notifications and bookmarks keep working. Nothing has to be done after the upgrade.

  Pages with the same name got different ones: "Notification settings", "Automation settings", "Health check settings" and "Problem settings" are the settings pages.

  BREAKING CHANGES:

  - The route parameters of the secret and provider pages keep their names, but the paths changed. Build links with `resolveRoute`.
  - The Updates and Usage reporting settings pages are sections of `aboutSettingsPage`. The two Backstage settings pages are one, with the sections `setup` and `links`.
  - A settings page whose own route would hide one of its sections is refused by `bun run check:ia`, which names the route and the section.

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

- fe5dedc: 1.0.0 API sweep of the platform packages (auth, secrets, gitops, integration, notification, automation, ai, announcement, queue, cache, script-packages, plugin manager, api-docs).

  Every caller in the repo (frontends, backends, SDK, screenshots, docs, AI guidance) is updated. Public inputs gained `.max` bounds, `.int().min()` counts and `.describe()` text; `meta.ai` is unchanged except where noted.

  BREAKING CHANGES:

  - auth: `accessRules` is renamed `getMyAccessRules` (REST path `/api/auth/getMyAccessRules`).
  - auth: `deleteUser`, `deleteRole`, `deleteApplication`, `regenerateApplicationSecret` and `deleteTeam` take `{ id }` instead of a bare string.
  - auth: `getEnabledStrategies` no longer returns the legacy `type` field; use `clientFlow`.
  - auth: stricter input bounds (ids max 200, names max 100, descriptions max 500, passwords max 1024, relation and access-rule arrays capped).
  - gitops: removed the deprecated secret proxies `listSecrets`, `createSecret`, `rotateSecret`, `deleteSecret`, `getSecretUsage` and the `gitopsAccess.secret` access rules; use `secrets.*`. Rotating or changing a secret still re-syncs referencing entities through `secretsChangedHook`.
  - gitops-common: removed the `secret-field` compat re-exports; import them from `@checkstack/secrets-common`.
  - integration: `getConnection`, `deleteConnection`, `testConnection` take `{ id }` and `updateConnection` takes `id` instead of `connectionId`.
  - integration: provider info no longer carries `supportedEvents` / `configSchema`; removed the unused webhook subscription, delivery log, event info schemas, signals and status-kind exports from `@checkstack/integration-common`.
  - announcement: `dismissAnnouncement` takes `{ id }` instead of `{ announcementId }`; stricter title (200) and message (5000) limits.
  - pluginmanager: `events` is renamed `listEvents`.
  - notification: removed the unused service procedures `createGroup`, `deleteGroup`, `getGroupSubscribers`, `bulkSubscribe` and the unused schemas for external payloads, preferences and transactional results.
  - ai: `listConversations` takes an optional `{ limit }` (default and max 100/200) and is now bounded.
  - cache: `listEntries` default limit 50 (max 200); queue: `listJobs` default limit 50.
  - api-docs-frontend: removed the deprecated `apiDocsRoutes` re-export; import it from `@checkstack/api-docs-common`.
  - gitops: `listProvenance` is paginated (`limit` 1-100 default 20, `offset`) and returns `{ items, total, limit, offset }` instead of an array; it gained a `kind` filter, and its input is no longer optional. A new `listSyncedProvenance` (not AI-exposed) returns the synced entries for editor lock indicators, capped at 5000 with a `truncated` flag.
  - gitops: provider and provenance string fields are bounded (target 500, path pattern 1000, base URL a URL up to 2000, token 4096, sync interval 60-86400 seconds).
  - integration: `updateConnection` validates the merged config against the provider schema (BAD_REQUEST with per-field issues) and only maps a genuine missing connection to NOT_FOUND; other errors are no longer reported as NOT_FOUND.
  - notification: `markAsRead` and `deleteNotification` take `id` instead of `notificationId`.
  - common: shared `ResourceIdSchema` (`z.string().min(1).max(255)`); every id input in the platform contracts now uses it, so ids longer than 255 characters or empty are rejected.

- fe5dedc: One public id schema, and one status vocabulary in the UI kit.

  Every id in a public contract input is now `ResourceIdSchema` from `@checkstack/common` (a non-empty string of at most 255 characters, `MAX_RESOURCE_ID_CHARS`). The per-package id schemas and ad-hoc `.max(200)` / `.max(255)` / `.max(300)` bounds are replaced, and a repo-wide test (`scripts/id-bounds.test.ts`) fails when any contract input accepts an unbounded id. The in-repo frontends move from the removed tone vocabulary to the status model (`StatusKind` / `StatusOrNeutral`) with unchanged visuals.

  BREAKING CHANGES:

  - @checkstack/common: removed `idSchema` and the `Id` type; use `ResourceIdSchema`.
  - @checkstack/telemetry-common: no longer re-exports `ResourceIdSchema` / `MAX_RESOURCE_ID_CHARS`; import them from `@checkstack/common`.
  - Every id input (`id`, `ids`, `*Id`, `*Ids`) is limited to 1-255 characters. Where a contract allowed up to 200 characters the limit is loosened to 255; an empty or longer id is rejected with `BAD_REQUEST`.
  - @checkstack/ui: removed `StatusPillTone`, `pillToneKind` and `StatusTone` (`ok`, `warn`, `down`, `unknown`, `info`). `StatusPill` takes `status: StatusOrNeutral` instead of `tone` (`ok` -> `up`, `warn` -> `degraded`, `down` -> `down`, `unknown` -> `nodata`, `info` -> `neutral`), and a `DataTableFacetOption` colours its pill with `status?: StatusKind`.

### Minor Changes

- fe5dedc: Declare capabilities for automation, integration, telemetry, logstream, metricstream, tracestream, satellite, gitops, script-packages, secrets and Jira (`src/capabilities.ts` in each `*-common`, registered with `env.registerCapabilities` in each backend), each with a test that validates the registry and checks every access rule is claimed.

  Scale and storage notes: no new state; capabilities are static declarations.

- fe5dedc: Rename the secret-use rule to `secrets.secret-reference.operate` ("Use secrets in configuration", operate level) and model it as the `useInConfiguration` capability. The legacy id `secrets.secret.use.manage` is still honoured by `holdsSecretUseRule`, so existing role rows keep working until the role migration.
- fe5dedc: Add `meta.docs` (summary, description, side effects, errors) to procedures so the API reference, OpenAPI document and SDK explain every endpoint.
- fe5dedc: Secrets you set through the assistant are no longer kept in readable form.

  The arguments of a proposed change are encrypted while the change waits for your click and removed once it is applied, fails or expires. The confirm card, the audit log and the stored conversation show a mask instead of the value. The upgrade removes the arguments of closed proposals from earlier versions, and the stored tool calls of chat turns that set a secret, a health check or an automation. The text of those turns stays. Which fields of a health check or an action are secrets is read from the plugin's own settings, whatever their names. A card still shows the name of every stored secret a call uses, also when other text stands next to it, so you see what you approve. The assistant can no longer save the mask itself as a value.

  Plugin authors: `maskAroundSecretReferences` and `splitSecretReferences` from `@checkstack/secrets-common` hide a value but keep its `${{ secrets.NAME }}` references. `registryConfig` takes `validatedByOwner` for a config your own procedure validates.

  What you type into the chat yourself is still stored as you typed it. A change that fails is now recorded as failed in the AI audit log.

- fe5dedc: Storage settings do what the page says, and a full disk no longer leaves damaged files.

  - The access keys of S3 storage can be references to named secrets (`${{ secrets.S3_SECRET_KEY }}`). They are read when the storage is used, a missing secret is named in the connection test, and the Secrets page lists the storage as a user of the secret.
  - When you save or test storage settings with a new address, enter the access keys again. Saved keys are only sent to a new address, and a secret can only be named, by people with the permission "Use secrets in configuration".
  - A field that you empty, such as the S3 endpoint or the folder in the bucket, is cleared. Before, the old value stayed.
  - The local folder refuses a file that did not fit on the disk completely. A stored file with the wrong size counts as missing and is stored again.

  For plugin authors: `@checkstack/secrets-common` exports `findAddedSecretReferences`.

- fe5dedc: One shared rule for stored secrets and changed addresses.

  `@checkstack/secrets-common` now has `authorizeStoredSecretUse`, `findStoredSecretRedirects`, `formatStoredSecretRedirects` and `withStoredSecrets`. Plugins use them to ask for a stored secret again when a save or a test changes where it goes, when a reference is moved to another field, or when a script that can read it changes.

- fe5dedc: HashiCorp Vault works as a store for secrets.

  - `${{ secrets.NAME }}` is now read from the entry `NAME` in a folder of the KV version 2 engine. The folder (default `checkstack`) and the key that holds the value (default `value`) are new settings. Before, the names had to be added to the database by hand. Entries added that way keep working. Checkstack now also needs the right to list the folder; the connection test says how many secrets it found.
  - Changing the address, the namespace or the sign-in method asks for the credential again, for a test and for a save. This applies to every store for secrets whose settings mark those fields with `destination: true`, which `field.enum` now accepts too.
  - A new credential is used by all parts of a scaled-out installation at once. Before, the others kept the old one until a restart.
  - When Vault ends a session early, Checkstack signs in again instead of failing until the session would have ended. A session that still works is kept when Vault only refuses one entry.
  - Every request to Vault has a time limit of 10 seconds, so an unreachable Vault no longer blocks other checks for minutes.
  - The secret page shows "Not known" instead of a date when the store does not say when a secret was created or changed (`timesUnknown` in the list of secrets).

- fe5dedc: Stored secrets of a health check stay where they were entered for. Someone who manages a check through a team, without the right to use secrets, now has to enter a secret again, or ask someone who may use secrets, before they save or test a check that:

  - opens another address in a step of an HTTP flow while the check keeps a token or password (as was already the case for the address of a plain request);
  - uses a stored secret in another field, another check item or another type of check;
  - has a changed script, request or browser step that can read a secret from the check item's **Secrets**.

  For plugins, `x-step-destination` marks an address that receives the check's credentials and that the collector fills in while it runs, such as the URL of a step. Use `x-destination` for every other address.

- fe5dedc: Secrets backends are a registry with their own connection forms. Each backend registers:

  - a label and a description;
  - optionally, a `config` with a zod form (credentials as `field.secret`).

  The storage settings drawer renders the chosen backend's form, and the platform packages no longer know about any concrete backend. The Vault form (address, mount, namespace, auth method, role, auth mount and credential) now lives in `secrets-backend-vault`.

  Contract changes:

  - `getBackendConfig` returns `backends` (with `configured` and `configSchema`) and, for managers, `configs` (stored values and `storedSecretFields`, never a credential).
  - `setBackendConfig` takes `{ activeBackend, config? }`, validated against the backend's form, with every issue reported on its field.
  - `testBackend` with a `config` is a dry run that tests the draft without saving it.
  - Stored backend config is unchanged.

  `@checkstack/ui` adds `prepareConfigSubmit` and `configSaveErrors` for editors that render a server-served config form.

- fe5dedc: Adopt the `instanceAccess` union and the `listFilter` read scope.

  Every list and search that used the `listKey` post-filter (34 endpoints) now applies the caller's read scope inside its query, so pages and totals count only readable rows. Health-check and dependency bulk reads keyed by system id (`getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHeartbeat`, `getBulkSystemHealthMatrix`, `getBulkWarnings`) now authorize on `catalog.system` read instead of a type nobody holds grants on, so team-scoped callers see their systems. Redundant `registerAccessRules` calls are gone (the router registers the rules its contract uses). The scaffold templates use the new API. Rule ids and persisted grants are unchanged.

- fe5dedc: Secrets, tokens and URLs are "replaced" everywhere; "rotate" is gone from messages and API descriptions. A refusal to use a secret names the permission as it is called on the role page and says who can help. `@checkstack/secrets-common` exports `SECRET_USE_PERMISSION_NAME` and `secretUseHint` for that text.
- fe5dedc: Migrate to the single `Gate`, synthesized settings routes and typed route placement (route ids, paths and legacy redirects are unchanged; some settings pages gain a `:section` deep-link route).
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

- fe5dedc: Adopts the required plugin titles, access rule labels, automation categories, collector instance nouns and required problem stories (see the BREAKING CHANGES changeset `problem-story-required-names`): every plugin declares a title, a resource label and (where it contributes problems) a story on each bad report, and health-check stories name their entries in the collector's own noun. Stream health checks link to their stream from the problem story.
- fe5dedc: Every AI tool now has a REQUIRED, plugin-written human title, and the platform no longer guesses a tool's name from its id.

  `ai.title` is required on every contract `ai` exposure (`AiReadTool` and `AiWriteTool`), `AiTool.title` and `AiToolDescriptor.title` are required, and every shipped tool (638 projected from contracts, 33 hand-authored) now names itself ("List systems", "Search documentation", "Propose a health check"). The chat status line, the confirm and applied cards and the MCP `title` show it. The chat resolves titles through the new `getToolTitles` read, and a tool the registry no longer knows (an old stored conversation) shows as "Unknown tool", never its id. Stored conversations still render.

  `bun run check:ai-surface` and `scripts/display-name-required.test.ts` now fail on a tool with an empty title, a title that is just the id (or the id read as words), an identifier-looking title, or a title another tool already uses.

  BREAKING CHANGES:

  - `title` is required on `ai: { effect, ... }` (read, mutate and destructive tools) in every contract, on `AiTool` / `RegisteredAiTool`, and on `AiToolDescriptor`.
  - `defineSettings({ ai })` takes `{ get: { title, description }, update: { title, description } }` instead of two description strings.
  - ai-backend: `humanizeToolName` is removed; `describeMcpTool` uses the tool's own title.
  - ai-frontend: the id-to-label tables (`toolActivityLabel`, `KNOWN_LABELS`, `ACTION_VERBS`) are removed; `ConfirmCardView` and `AppliedCardView` take a required `toolTitle`.
  - ai-common: new `getToolTitles` RPC (`ai.chat.use`).

- fe5dedc: The secrets storage backend is now set up on its own page, `/settings/secrets/backend/setup`, built on the shared connector setup kit, instead of in a drawer on the secrets page. The secrets page keeps a compact status strip (active backend, last check, and a "Change backend" or "Edit settings" link). The setup page lists the backends as cards (the active one badged "Active"), shows the chosen backend's settings in sections, and can test the draft without saving it. Saving an untested draft is allowed (the save bar says "Not tested yet") and a failed test only warns. Picking another backend adds a Switch section that explains what happens to existing secrets (they are not copied, they stay in the old backend, and every `${{ secrets.NAME }}` reference resolves in the new one) and needs an explicit confirmation before the switch can be saved. After a save the new backend is checked once and the page returns to the secrets list.

  `@checkstack/secrets-common` declares the new `backendSetup` sub-route on the secrets settings page.

- fe5dedc: Add a secret detail page at `/settings/secrets/<name>` (metadata, rotation policy and due state, the full Used by list with links, and set value, rotation policy and delete actions) and name the items in the list's Used by chips ("API probe, DB check +2 more" with a popover). The value is never shown.
- fe5dedc: Settings show only what you can change. Organization and Platform settings pages (Teams and access, Secrets, Integrations, GitOps, Telemetry and its stream sections, Queue and cache, Plugins, Satellites, Script packages) now appear in the settings menu, settings search, the command palette, `command.findSettings`, the sidebar and the route guard only for a person who can change something on them: the manage-level rule (or `operate` for a GitOps sync) or a team capability (owner, editor or creator grant, team manager). Read-only callers such as a Viewer no longer see them, and every signed-in user no longer sees Secrets. Opening such a URL shows the standard "Access denied" state with one line saying who can change it, derived from the gate. Read rules and read procedures are unchanged, so secret pickers, integration pickers and sync status keep working.

  - `@checkstack/common`: new `managesAnyTeam` gate clause and principal fact, and `auditSettingsChangeGates` (run by `bun run check:manage-capabilities`) that fails on a read-level, member-level or open gate on an Organization or Platform section.
  - `@checkstack/auth-common`: `getMyAccessRules` also returns `managesAnyTeam`, `getMyTeams` also returns `managedTeams`, and a new service-only `isTeamManager` procedure lets the command palette and agents use the same team-manager gate. Teams and access is gated on managing a team instead of membership. Profile gains a read-only "Your teams" section listing the person's teams and role in each.
  - `@checkstack/command-backend`: the settings principal includes `managesAnyTeam` so `findSettings` and palette settings results match the UI.
  - `@checkstack/frontend-api`: `NavVisibilityContext` and `isNavEntryVisible` carry `managesAnyTeam`.
  - Welcome tour: telemetry and GitOps steps that opened a settings page are now offered at the level that can change it.
  - `@checkstack/common`: `describeWhoCanChange` and `describeWhoCanChangeRoute` derive that line from a settings gate or a route guard (global rule, team capability or procedure gate).
  - `@checkstack/ui`: `AccessDenied` takes an optional `hint` line; new stories for `SchemaTree`, `TimeZoneBoundary`, `CaptionWithDelimiters` and the hinted denied state.

- fe5dedc: A secrets backend can show its own logo: `SecretsBackendInfo` serves the backend's optional `icon` (a `PluginIcon`), and the backend picker renders it instead of the fixed disk and cloud glyphs.

### Patch Changes

- fe5dedc: Every hand-written copy of the access-rule check now uses the shared `isRuleGranted`, so holding a higher level of a rule (for example `foo.bar.manage`) satisfies the lower ones (`foo.bar.read`) everywhere: delegation and service-account bind checks (a caller holding `x.manage` may hand out `x.read`), command search and guest commands, automation run-as checks, health check, secrets, dashboards, telemetry sink, navigation, usage-reporting and notification-strategy gates.
- fe5dedc: Real names instead of raw plugin ids in the access UI. A plugin's display name is now declared once as `title` on its metadata (`definePluginMetadata`) and flows through `defineCapabilities` (`CapabilityDefinition.pluginTitle`), `auth.getCapabilities` group titles, the Guest access page, the Access checker and AI output, so group headings read "Health checks" and "GitOps" instead of "Healthcheck" and "Gitops". Resource types get a `label` / `labelPlural` on their access rule pair (`accessPair(..., { label })`), served by `auth.getResourceKinds` (`labelPlural` is new and additive), so the team page lists "Health checks" instead of "Healthcheck (healthcheck)". `bun run check:capabilities` reports a plugin with capabilities but no title. The frontend keeps no label map.
- fe5dedc: Deleting an object no longer leaves team grants behind. A procedure declares `deletes: { resourceType, idParam | resultsKey }` in its contract metadata and `autoAuthMiddleware` releases the grants after the handler succeeds, for every caller (users, applications, other plugins) and for bulk deletes (only ids reported `deleted` or `notFound`). It is declared on the delete procedures of every team-scoped type (systems, groups, environments, incidents, maintenances, health checks, SLOs, dependencies, dashboards, status pages, automations, telemetry sources, trace/log/metric streams, secrets); a conformance test fails when one is forgotten. `AuthService.deleteObjectRelations` is added to the S2S auth interface (mocked in test utils, a no-op in the dev auth fake).

  The auth plugin also sweeps orphan grants at boot and every six hours under an advisory lock: only object types with a registered resolver are examined, only ids the owning plugin did not return are deleted, a resolver that is missing or throws never deletes anything, type-level grants and tuples younger than ten minutes are kept, and a second run finds nothing. Telemetry sources now register a resource resolver. `auth.resolveResourceNames` returns the unknown ids in an additive optional `missing` list, and the team page and the user access sheet show such a grant as "Deleted incident" (type-aware) with a remove button instead of a raw id.

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: The assistant asks before it tests something or takes something away.

  - Tools that contact an address you did not configure, or that run code the assistant wrote, are no longer "reads" that run without a question: trying a health check draft, testing a connection, a sign-in method, a phone provider or a telemetry source, probing a URL and testing a script now show a card in approve mode. The assistant reads the outcome after you approve and continues with your question.
  - A health check test that uses a stored secret, runs a script or tries a change to a saved check always needs your yes, also in auto mode.
  - Changes that delete data, take access away or install code always need your yes, for example replacing a user's roles, shortening how long data is kept, installing a plugin or a script package, and replacing a secret's value. They are not available to unattended AI actions or to MCP connections limited to "Create and change".
  - Plugin authors can mark single inputs of a tool this way with `destructiveWhen` on the `ai` metadata, built with `whenInput` from `@checkstack/common`; `aiCallEffect` gives the effect of one call. `defineSettings` accepts an `effect` for its update tool.
  - An AI action in an automation no longer has the "Probe a URL" tool.

- fe5dedc: The package has a README and a description on npm, and says whether plugin authors compile against it. CI reports a changed signature of every such package.
- fe5dedc: A saved secret is no longer used with a new address. Changing where a
  connection, a notification channel or a team channel points now asks for its
  stored secrets again, on save and on test, and the form shows this at the secret
  field. Saving unchanged settings works as before.

  The assistant's confirm card for a team channel now says when the address
  changes, also when the shown destination reads the same. The notification
  settings switch shows the saved state after a failed change, and the channel
  matching form no longer stays unsaved after saving.

- fe5dedc: Migrated to `defineHook`, branded artifact and entity ids, entity-driven triggers, and `meta.gitops`. gitops-backend provides the lock service the RPC pipeline enforces. No persisted id, trigger, tool name or migration changed.
- fe5dedc: Migrated to the unified `ConfigService` object signature, the `secret()` marker and the `{ id, label, config }` registry definition shape. Stored configs, secrets and registry ids are unchanged.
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

- fe5dedc: Secrets speak of replacing a value instead of rotating it: "Replace value", "Replacement schedule", "Mark as replaced" and "Last replaced". The page of a secret has one main button, and everything else sits behind "...".

  "Storage backend" is now "Where secrets are kept". The local encrypted store has no connection, so nothing offers to test it or says "Not tested yet." any more.

  Deleting a secret asks the same question everywhere and lists what still uses it. When Checkstack could not find out where a secret is used, the question says so instead of "Nothing uses it".

- fe5dedc: Times, durations, file sizes and names read the same on every page: "5 min ago", "1 min 30 s", "12.4 MB", the 12 or 24 hour clock of the viewer. Every background job of the platform has a readable name in the job table, and every kind of thing has a proper plural.
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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

## 0.5.0

### Minor Changes

- 49cf0c7: Expose every user-facing secrets procedure to AI agents (chat, MCP, automation) through contract-level `ai` metadata, with calm descriptions and read/mutate/destructive effects.

### Patch Changes

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
  - @checkstack/common@0.25.0

## 0.4.0

### Minor Changes

- b946952: Harden secret use and related write paths. Existing configurations, automations and assignments keep saving and running unchanged; only newly added references and newly attached configurations are checked.

  - `secrets-common`: new access rule `secrets.secret.use.manage` ("Reference secrets in configurations you author"), NOT granted by default, plus the pure `authorizeSecretReferences` write-time decision. Adding a `${{ secrets.NAME }}` reference (or a bare name in a `secretEnv` mapping) that the stored version did not already contain now requires the global manage rule of the resource being saved or `secrets.secret.use.manage`; otherwise the save fails with `FORBIDDEN` naming the secret. Wildcard admins and trusted services (GitOps apply) are unaffected. To let a team-scoped manager add secret references, grant their role `secrets.secret.use.manage`. `maskSecretsDeep` no longer flattens non-plain objects (such as `Date`) while masking.
  - `healthcheck-backend`: enforces the rule on `createConfiguration`, `updateConfiguration` and `createAndAssign`. `associateSystem` now also requires read access to the attached configuration (global configuration read/manage or a team grant on it) when it attaches a configuration not yet assigned to that system; updating an existing assignment is unchanged. `getHistory` / `getRunStats` omit runs of team-private systems and configurations the caller cannot read (public data unchanged). Strategy and collector config secrets inflated for a run are now masked out of stored run results and error messages, like `secretEnv` values.
  - `automation-backend`: enforces the rule on `createAutomation` / `updateAutomation`. `updateAutomation` now re-checks bind authority for the automation's existing `runAs` service account when the definition changes (name / group / status edits and unchanged definitions are not affected), so a caller who could not bind that account can no longer rewrite what it runs.
  - `secrets-backend`: `getBackendConfig` returns the Vault connection metadata (address, mounts, role, namespace) only to `secrets.secret.manage` holders, wildcard admins and services.
  - `healthcheck-common` / `automation-common`: `accessNote`s document the handler-enforced rules.

### Patch Changes

- Updated dependencies [adeafe0]
  - @checkstack/common@0.24.1

## 0.3.4

### Patch Changes

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0

## 0.3.3

### Patch Changes

- Updated dependencies [6c8b36b]
  - @checkstack/common@0.23.0

## 0.3.2

### Patch Changes

- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
  - @checkstack/common@0.22.0

## 0.3.1

### Patch Changes

- Updated dependencies [c55d7c6]
  - @checkstack/common@0.21.0

## 0.3.0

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
  - @checkstack/common@0.20.0

## 0.2.8

### Patch Changes

- Updated dependencies [e430fbe]
- Updated dependencies [0d912a3]
  - @checkstack/common@0.19.0

## 0.2.7

### Patch Changes

- Updated dependencies [defb97b]
  - @checkstack/common@0.18.0

## 0.2.6

### Patch Changes

- 2e20792: Declare `sideEffects` (CSS-only) so bundlers can tree-shake these packages' barrel exports

  These packages now declare `"sideEffects": ["**/*.css"]` in their
  `package.json`. This lets a consuming bundle drop unused barrel re-exports
  instead of pulling a whole package's component graph when only one
  provider/hook is imported (e.g. importing `SessionProvider` no longer dragged an
  admin form). It is build metadata only - no runtime behavior change.

  - @checkstack/common@0.17.0

## 0.2.5

### Patch Changes

- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
  - @checkstack/common@0.17.0

## 0.2.4

### Patch Changes

- Updated dependencies [d2077bd]
  - @checkstack/common@0.16.0

## 0.2.3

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
  - @checkstack/common@0.15.0

## 0.2.2

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1

## 0.2.1

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0

## 0.2.0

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

## 0.1.0

### Minor Changes

- b995afb: Fix the automation Run Script action's `secretEnv` (secret → env mapping) test wiring and tolerate bare secret names.

  - `@checkstack/ui` `ScriptTestPanel` now accepts the script field's declared `secretEnv` and renders an optional per-secret test-override input. The `ScriptTestRenderer` callback (DynamicForm) receives the SIBLING `x-secret-env` mapping value, located by annotation (not by field name), so a testable script field forwards it to the panel. Previously the test path never sent `secretEnv`, so `buildTestSecretEnv` got `undefined` and `process.env.<env>` was undefined in an in-UI test. Now an override-less test injects `__SECRET_<NAME>__` placeholders, and any operator override is masked from the output. Real secret values are still NEVER resolved in the test path.
  - `@checkstack/automation-frontend` forwards the action's `secretEnv` and the collected overrides to `testScript`.
  - `@checkstack/secrets-common`: the `secretEnv` mapping VALUE now accepts EITHER a `${{ secrets.NAME }}` template OR a bare secret name, normalizing a bare name to the canonical `${{ secrets.NAME }}` template on parse. This is a forgiving / NARROWING input change (more inputs accepted; stored/output form is unchanged and still the template), not a breaking change. Existing data and YAML shorthand like `secretEnv: { secret: SECRET }` now pass config validation instead of failing with "Must contain a ${{ secrets.NAME }} reference". Partial inline interpolation (e.g. `u:${{ secrets.pw }}@host`) keeps working unchanged; values that are neither a secret reference nor a valid secret name are still rejected.
  - `@checkstack/ui` `parseSecretName` tolerates a legacy bare secret name for display so the picker shows the same name for both the template and the bare form.

  The healthcheck collector test panel was checked: its config has no `x-secret-env` field, so it needed no secret wiring (only the `onRun` signature change, which is backward compatible).

- 270ef29: Add the Secrets platform (Phase 1): a central, plugin-agnostic secret manager with a pluggable backend extension point, a cross-plugin resolver service, and a universal Jenkins-style masking layer.

  - New packages: `secrets-common` (schemas, contract, `secrets.read`/`secrets.manage`, masking utils), `secrets-backend` (`SecretBackend` extension point, `secretResolverRef`/`secretAdminRef` services, run-scoped masking context, RPC router), `secrets-backend-local` (default AES-256-GCM backend, owns the `secrets` table promoted from gitops), `secrets-frontend` (admin Settings page).
  - Resolution machinery (`resolveSecretsBySchema`, `SecretStore`, `${{ secrets.NAME }}` / `x-secret`) is promoted out of `gitops-backend` into `secrets-backend`. GitOps now resolves and manages secrets through the platform's service refs (single source of truth); its secret table is migrated without loss.
  - Universal masking seam wired at the central script-output boundaries: automation `run_script` / `run_shell` artifacts and the in-UI test panel redact run-scoped secret values from `result`/`stdout`/`stderr`/`error` before persist/return. Phase 1 resolves no run-scoped secrets yet, so masking is a no-op until Phase 2; the seam guarantees the boundary exists.
  - No endpoint returns a secret value to a browser: DTOs expose only name/metadata/`hasValue`.

  BREAKING CHANGES: `gitops-backend` now depends on `secrets-backend` and resolves/manages secrets through it. The `secrets` table is owned by `secrets-backend-local`; the gitops `secrets` table is retained as a migration source but is no longer the source of truth.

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

- 270ef29: Secrets platform Phase 4: HashiCorp Vault backend + backend selection.

  - New `@checkstack/secrets-backend-vault`: a read-through `SecretBackend`
    against Vault. Token, AppRole, and OIDC/JWT auth (session cached to the
    lease TTL, capped); KV v2 reads mapped via the backend's own
    `secret_index` table (name → path/key); read-through value cache with a
    capped TTL (rotated values re-read). `list()` returns metadata only,
    never values. Minimal typed HTTP client (no extra dependency), injectable
    fetch for testing.
  - Backend selection: the active backend is persisted via `ConfigService`
    and switchable in Settings → Secrets; switching re-routes resolution.
    New `setBackendConfig` / `testBackend` RPCs (manage-gated, status-only)
    and `getBackendConfig` now returns Vault connection metadata
    (`hasCredential`, never the credential). `SecretBackend` gains optional
    `test` / `configure` / `getConfigMeta`.
  - The Vault auth credential is stored as an `x-secret` config field
    (encrypted at rest with the AES-GCM master key, redacted on read) —
    bootstrapping it WITHOUT putting it in Vault. It is write-only over the
    API and never logged.
  - Admin UI: backend selector + Vault connection form + "Test connection".

  Satellite-direct-Vault (a satellite reading Vault itself) is deferred to a
  follow-up; core-mediated delivery already routes through the Vault backend.

- 270ef29: Secrets platform Phase 5: internal-secret consolidation (registry token) + connection-credential leak hardening.

  - New `internalSecretsRef`: platform-internal secrets (not user-managed
    named secrets) stored under a reserved `__internal__:` prefix, ALWAYS on
    the local (always-writable, AES-GCM) backend so internal writes never
    break when Vault is the active backend. Excluded from the user-facing
    Secrets list.
  - The script-package registry auth token is consolidated onto
    `internalSecretsRef`. The `authSecretRef` column now holds a stable
    marker; a one-time, idempotent, parity-verified migration moves legacy
    inline ciphertext into the platform and only rewrites the column once the
    platform copy reads back identically (legacy value never dropped early).
    Resolution stays backward-compatible with legacy ciphertext.
  - Integration: `createConnection` / `updateConnection` now return the
    redacted connection preview instead of echoing the submitted credential
    fields back in the response (leak hardening). Non-breaking — the frontend
    refetches the redacted list and ignores the returned preview.

  NOTE: integration connection-credential STORAGE is intentionally NOT
  migrated onto the secrets platform. Connection creds are co-mingled
  secret/non-secret config stored per-provider via `ConfigService` (which
  already uses the same AES-GCM crypto + per-field redaction); splitting them
  out would require per-provider schema-walking and a lossy migration across
  live integrations for no real gain. The `ConnectionStore` API + storage are
  unchanged.

- b995afb: Hide secret write controls when the active backend is read-through.

  When a read-through backend (e.g. Vault) was active, the Secrets admin page still showed the "Add a secret", Rotate, and Delete controls even though the backend correctly rejects writes (`set` / `delete` are intentionally unimplemented), so every attempt errored.

  The active backend now reports a capability flag and the UI gates its write affordances on it instead of any hardcoded backend id, so other read-through backends are handled the same way.

  Changes:

  - `@checkstack/secrets-common`: add a `writable: boolean` field to `BackendConfigDto` (returned by `getBackendConfig`). It carries no sensitive data - a capability boolean only.
  - `@checkstack/secrets-backend`: populate `writable` in the `getBackendConfig` handler by inspecting the resolved active backend (true only when it implements both `set` and `delete`; `false` for read-through backends or an unresolved active id). Exposes a small `isBackendWritable` helper.
  - `@checkstack/secrets-frontend`: hide the create form, per-row Rotate / Delete buttons, and adjust the empty-state and helper text when the active backend is not writable, plus show a short "read-through" explainer. The local backend stays fully writable.

  State & scale: `writable` is derived on read from the resolved active backend's capabilities (durable config selects the backend), so every pod computes the same answer; no new state is introduced.
