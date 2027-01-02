# @checkstack/ai-backend

## 1.0.1

### Patch Changes

- 6ffa508: Refresh the bundled docs index with the Backstage plugin documentation at @checkstack/backstage-plugin-catalog-backend-module@0.1.2 (commit e0d8b5505093 of enyineer/checkstack-backstage).
- 20d9252: Record the types a test helper passes on from Playwright or Testing Library by
  name in the API report, so that an update of those libraries is not reported as
  a breaking change. The docs index covers this too. The migration check of the
  plugin doctor no longer leaves `drizzle-kit`'s additions visible on arrays.
- 20d9252: Work with the current versions of the AI SDK and samlify. A call keeps the
  answer and the token count of a model that replies without the requested tool
  call. A model answer that is cut off while it is read names the reason again. A
  SAML sign-in whose assertion also confirms another endpoint stays accepted.
- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/ai-backend-api@1.0.1
  - @checkstack/ai-common@1.0.1
  - @checkstack/auth-common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/cache-api@1.0.1
  - @checkstack/integration-backend-api@1.0.1
  - @checkstack/secrets-common@1.0.1
  - @checkstack/usage-reporting-backend-api@1.0.1
  - @checkstack/voice-backend-api@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: Every registry is built on the owned registry: duplicate ids throw naming both plugins, spoofed namespaces are rejected where contributors pass qualified ids (embed, status-page, command, problems, tips, dashboards), and an uninstalled plugin's contributions are removed.

  BREAKING CHANGES:

  - A duplicate registration now throws instead of overwriting or keeping the first (queue and cache backends, secret backends, storage adapters, auth strategies, readiness probes, satellite capabilities, status-page widgets, voice engines, AI system scope, health-state provider, template filters).
  - Integration providers implement `testConnection({ config })` and return `ConnectionTestOutcome`.
  - Registry classes take `{ ..., owner }` object arguments; the extension point handles are unchanged.

- fe5dedc: Remove the unused `ai.deleteConversation` procedure and its store method. Conversations are archived, never hard-deleted.

  BREAKING CHANGES:

  - `ai.deleteConversation` is removed from `aiContract` (and the SDK). Use `ai.archiveConversation`.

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

- fe5dedc: `operationType` is derived from `ai.effect`, and a mutate or destructive `ai` block now generates the AI mutation tool.

  `proc()` resolves `operationType` (read -> query, mutate/destructive -> mutation) and stores it, so the REST verb, the SDK, the API snapshots and the frontend hooks are unchanged. A mutate/destructive procedure gets a generated tool: a dry run that validates the input against the procedure schema (every issue at once), a readable confirm card shaped by the optional declarative `ai.preview`, then the call as the user with the procedure's own access rules.

  BREAKING CHANGES:

  - `ai: { coveredBy: "<tool name>" }` is removed. Use `ai: { handTool: <AiToolRef> }` with a ref from `defineAiToolRef` (declared in the owning `*-common` package and named by the backend when it registers the tool).
  - `operationType` is no longer written next to an `ai.effect`; a value that contradicts the effect is a type error. It stays required for `ai: { exclude }`, `ai: { handTool }`, `service` and `anonymous` procedures, and for a read that must be a `POST`.
  - `ProcedureMetadataBase.operationType` is optional on the type (the resolved value is always present at runtime); `proc()` takes `ProcedureMetaInput` and returns the resolved metadata.
  - `AiProcedureExposure` is `AiReadTool | AiWriteTool | { exclude } | { handTool }`.
  - ai-backend: `danglingCoveredBy` on the contract tool sync report is `danglingHandTools`; `collectContractExposures` returns `handTools` instead of `coveredBy`.

- fe5dedc: The automation AI action is metered like chat and the call assistant. `createAgentRunner` takes a required `meter` (spend cap, spend ledger, tool budget): the connection's per-principal spend cap is enforced before the run, the tokens of the tool loop and of every structured-output attempt are written to the shared `ai_spend` ledger (also when the run fails or is cut off), and every tool call counts against the per-principal tool budget, whose breach aborts the whole run. The run is billed to its `runAs` principal; a service principal has no ledger identity and is refused. The conversation title call is metered too (its usage goes to the ledger and it is capped at 60 output tokens).

  A guard test (`metering-guard.test.ts`) scans ai-backend for every file that imports a model function and fails unless it is a registered entry point (chat, call assistant, AI action runner: spend cap, ledger and tool budget) or a turn helper whose usage chat-service records, so a new unmetered model call cannot ship.

  State and scale: no new state; the limits read and write the existing shared `ai_spend` and `ai_tool_calls` tables, so they hold across pods.

  BREAKING CHANGES:

  - `createAgentRunner` requires a `meter: AgentRunnerMeter` (`enforceSpendCap`, `recordSpend`, `enforceToolBudget`). A caller that built a runner without it must pass the platform's limits (see how `index.ts` wires them). `AgentRunnerMeter`, `AgentRunUsage` and `meteringPrincipal` are new exports.
  - An AI action run as a `service` principal is refused (it has no spend ledger identity); runs as a user or an application are unchanged.

- fe5dedc: Follow the notification contract's move from subscriptions to follows: the generated SDK
  exposes `setFollow`, `unfollow`, `listMyFollows`, `getFollowStates`,
  `listAlertTypes` and `notifyFollowers`. A one-time ai-backend migration
  rewrites the removed tool names (`notification_subscribe`,
  `healthcheck_notifySystemSubscribers`, ...) in stored AI memories, skills and
  conversations to their replacements.

  The SDK's `notification.subscribe`, `unsubscribe`, `getSubscriptions`, `getGroups`, `getMySubscriptionStatus`, `listSubscriptionSpecs`, `resolveSubscriptionInheritance` and `notifyForSubscription` are gone with the contract procedures (listed in the follow-notifications changeset). Use `setFollow`, `unfollow`, `listMyFollows`, `getFollowStates`, `listAlertTypes` and `notifyFollowers`.

  BREAKING CHANGES:

  - The AI tools `healthcheck.notifySystemSubscribers` / `notifySystemGroupSubscribers` are now `healthcheck.notifySystemFollowers` / `notifySystemGroupFollowers`. MCP clients and saved prompts must call the new names (stored AI memories, skills and conversations are rewritten by the migration).

- fe5dedc: BREAKING CHANGES:

  - ai-backend no longer builds the `system.issues` tool. It is now the AI projection of `triage.getIssues` (still named `system.issues`, still a core tool) and returns triage's result shape: `groups` per system with `issues` (one per failing check and environment, incident, objective, anomaly, stream event or automation), the acknowledgement and downstream systems, plus `checkedSources`, `inaccessibleSources` and `failedSources`. `systemSignalsExtensionPoint`, `SystemSignalsContributor` and `createGatedSystemSignalsContributor` are deprecated; triage still adapts legacy contributors, but new code should contribute a `TriageIssueSource`.

  Also regenerated the docs index for the new triage developer page and the rewritten `system.issues` page.

- fe5dedc: Branded ids, `defineHook`, entity-driven triggers, framework-enforced GitOps lock.

  BREAKING CHANGES:

  - `createHook` is removed. Use `defineHook({ id, payload })` from `@checkstack/common`: the payload is a zod schema, so the type and the runtime check are one definition. Hook ids are unchanged.
  - `ArtifactTypeId`, `EntityKind` and `ToolName` are branded. Mint them with `defineArtifactType`, `defineEntity` and the tool registry; a plain string no longer type-checks. `produces` and `consumes` of an action take artifact type definitions (not strings), and `registerResource({ inherits: { parent } })` takes the parent resource definition. Persisted ids and tool names are byte-identical.
  - `defineEntity` takes `triggers` and `toPayload`; the extension point registers each trigger and derives the Stage-1 routing ids from the entity change. `registerChangeDeriver` and hand-written entity-driven trigger setups are removed. Trigger ids are unchanged (`${pluginId}.${id}`).
  - The AI tool registry is keyed by `ToolName`: `getTool`, `hasTool` and `unregister` take one, `resolveName` returns `ToolName | undefined`. Use the new `registry.findTool(anySpelling)` to resolve a name from outside.
  - GitOps lock: declare `gitops: { kind, idParam }` in a procedure's `meta`; the RPC pipeline rejects a write on a GitOps-managed object with FORBIDDEN before the handler runs. Hand-written `enforceNotGitOpsLocked` checks and the `GitOpsApi` client they used are removed. New `coreServices.gitopsLock`, `GitOpsLockService` and `assertNotGitOpsLocked`.
  - Every backend uses one shared drizzle config and `checkstack-migrate-generate` for `bun run generate`; the per-package `drizzle.config.ts` is removed. Migration folders are unchanged.

- fe5dedc: One init phase and scoped extension-point handles for backend plugins.

  BREAKING CHANGES:

  - `env.getExtensionPoint(ref)` returns a handle bound to the calling plugin and may only be used from `init` (or later); calling it in `register()` throws. Calls made before the owner registers are buffered and replayed in order.
  - Extension-point registrations take ONE argument. The trailing `pluginMetadata` parameter is removed from every `register*`, `add*`, `contribute` and `registerKind*` method; the owner receives the contributing plugin from its factory.
  - `env.registerExtensionPoint(ref, ({ plugin }) => handle)` registers a per-contributor factory.
  - `init` may return a value that `afterPluginsReady` receives as `initResult`. Replace module-level holders with it.
  - `registerSearchProvider` from `@checkstack/command-backend` is now `searchProviderExtensionPoint`.
  - Subscription specs are declared once in `init` via `notificationSubscriptionExtensionPoint.registerSubscriptionSpec(spec)`. `env.registerSubscriptionSpecs` and the RPC `registerSubscriptionSpec` call are removed.
  - `rpc.implement` / `implementContract(contract)` returns the oRPC builder with correlation and auth middleware applied; `autoAuthMiddleware` and `correlationMiddleware` are no longer exported.

- fe5dedc: Every registry takes one definition shape and every extension point one verb, `register`.

  Registries (`RegistryDefinition`: `id`, `label`, `description`, `icon`, `config: Versioned`): health-check strategies and collectors, queue and cache backends, notification strategies, automation actions and triggers, telemetry source types, status-page widget types, dashboard blocks, integration providers. Auth strategies keep their flat config fields but register on the same verb. Registered ids and stored configs are unchanged (pinned by `scripts/registry-id-stability.test.ts` and `scripts/registry-stored-config-compat.test.ts`); no data migration.

  BREAKING CHANGES:

  - `displayName` is `label` on every registry definition; a bare `configSchema` is `config: new Versioned({ version: 1, schema })` for telemetry source types and status-page widget types.
  - The verbs `addStrategy`, `addProvider`, `registerTrigger`, `registerWidgetType`, `registerSourceType`, `registerTool`, `registerSkill`, `registerChapters`, `registerSearchProvider`, `registerSink`, `connectTap`, `registerKind`, `registerBlobStore`, `registerSecretBackend`, `registerAudienceSink`, `registerResourceAccessResolver`, `registerSubscriptionSpec`, `registerCapability`, `registerCheckBridge`, `registerScope`, `registerWallView`, `registerSystemScope`, `registerHealthStateProvider`, `registerResolver`, `registerPublicPath`, `registerAction` and `contribute` on extension points are all `register(definition)`. Use `register`.
  - `usageMetricsExtensionPoint`: `registerSizeMetric`, `registerFeatureGauge` and `registerFeatureCounter` are `register({ kind: "size" | "gauge" | "counter", ... })`.
  - `dashboardBuildingBlocksExtensionPoint`, `dashboardSnapshotExtensionPoint` and `dashboardWidgetSnapshotExtensionPoint` are replaced by `dashboardBlockExtensionPoint.register({ ...spec, snapshot })`. A snapshot reader no longer carries `dataSourceId` or `widgetId`.
  - `betterAuthExtensionPoint` is `authStrategyExtensionPoint`; the `providerExtensionPoint` alias of `integrationProviderExtensionPoint` is removed.
  - Queue and cache backends and the health-check strategy and collector registries are extension points (`queueBackendExtensionPoint`, `cacheBackendExtensionPoint`, `healthCheckStrategyExtensionPoint`, `healthCheckCollectorExtensionPoint`); `coreServices.queuePluginRegistry` and `coreServices.cachePluginRegistry` are removed, and `healthCheckRegistry` / `collectorRegistry` are read-only.
  - Extension point ids are `<owner>.<noun>` (for example `auth.strategy`, `integration.provider`, `notification.audience`, `secrets.backend`, `triage.issues`). They are in-process only and persisted nowhere.
  - In development and test, notification strategy, automation action and trigger, telemetry source and auth strategy configs are audited with `enforceConfigBounds` at registration: describe every field and bound every string, number and array.

- fe5dedc: Everything an installed plugin names belongs to its own namespace. The ids built-in plugins stored before this rule (`memory`, `bullmq`, `redis`, the speech library entries) stay valid as they are, so no stored setting changes.

  BREAKING CHANGES:

  - Services have one owner. A plugin cannot provide a service of the platform or of another plugin, and the services and extension points of a plugin that does not ship with the platform start with its plugin id.
  - Queue and cache backends, speech library entries and AI script contexts of such a plugin are `<pluginId>.<id>`.
  - A plugin emits only hooks that start with its own plugin id, plus the shared `core.resource.*` events.
  - A top-level HTTP segment (`registerHttpHandler({ mount })`) starts with `<pluginId>-`.
  - `createOwnedRegistry`: the new id mode `"legacy"` keeps the bare ids of built-in plugins, and `"global"` requires `notNamespaced`.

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

- fe5dedc: Every AI tool now has a REQUIRED, plugin-written human title, and the platform no longer guesses a tool's name from its id.

  `ai.title` is required on every contract `ai` exposure (`AiReadTool` and `AiWriteTool`), `AiTool.title` and `AiToolDescriptor.title` are required, and every shipped tool (638 projected from contracts, 33 hand-authored) now names itself ("List systems", "Search documentation", "Propose a health check"). The chat status line, the confirm and applied cards and the MCP `title` show it. The chat resolves titles through the new `getToolTitles` read, and a tool the registry no longer knows (an old stored conversation) shows as "Unknown tool", never its id. Stored conversations still render.

  `bun run check:ai-surface` and `scripts/display-name-required.test.ts` now fail on a tool with an empty title, a title that is just the id (or the id read as words), an identifier-looking title, or a title another tool already uses.

  BREAKING CHANGES:

  - `title` is required on `ai: { effect, ... }` (read, mutate and destructive tools) in every contract, on `AiTool` / `RegisteredAiTool`, and on `AiToolDescriptor`.
  - `defineSettings({ ai })` takes `{ get: { title, description }, update: { title, description } }` instead of two description strings.
  - ai-backend: `humanizeToolName` is removed; `describeMcpTool` uses the tool's own title.
  - ai-frontend: the id-to-label tables (`toolActivityLabel`, `KNOWN_LABELS`, `ACTION_VERBS`) are removed; `ConfirmCardView` and `AppliedCardView` take a required `toolTitle`.
  - ai-common: new `getToolTitles` RPC (`ai.chat.use`).

- fe5dedc: Deleting a chat with the assistant now really deletes it, together with its messages. Before, "Delete" only archived it. Chats that an earlier version archived are kept by the upgrade: the chat list shows "Archived chats" as long as there are any, and each one can be restored or deleted for good. No data migration is needed.

  - A failed answer is shown once, in full, under the question. "Try again" asks the same question without storing or showing it twice. It is not offered when the failed answer already changed something.
  - A proposed change is described in the words of the screens: "Changes data" or "Deletes data", and "Runs every: 1 minute, 2 minutes" with old and new below each other on a phone.
  - On a phone and in the side panel the chat starts at the top of the screen; the old chats and the settings open with one tap, and no select cuts its label.
  - An answer that is still coming in no longer lands in another chat that was opened in the meantime, and going back to a chat after "New chat" opens it again.
  - Errors of a single step are shown in full.

  BREAKING CHANGES:

  - `ai.archiveConversation` is removed. Use `ai.deleteConversation`, which deletes the chat and its messages. The 0.x API refuses `archiveConversation` with an explanation instead of deleting anything.
  - `ProposeResult.diff` and the `diff` of the confirm and applied cards in the chat stream are now `changes`: rows of `{ label, before, after, multiline }` in words. A tool still returns `diff` from its dry run, and may add `label` and `schema` to a field.

- fe5dedc: Remove the legacy system-signals surface (replaced by `triage.getIssues` and the triage issue sources).

  BREAKING CHANGES:

  - `@checkstack/catalog-common`: removed `SystemSignalsSlot` and `SystemSignalsSlotContext` (slot id `plugin.catalog.system-signals`), together with every in-tree filler and registration. Nothing rendered the slot since Home and the System health widget moved to `triage.getIssues`. Third-party plugins must drop their `createSlotExtension(SystemSignalsSlot, ...)` and contribute a `TriageIssueSource` from the backend instead (`triageIssuesExtensionPoint` in `@checkstack/triage-backend`).
  - `@checkstack/ai-backend`: removed `systemSignalsExtensionPoint`, `SystemSignalsExtensionPoint`, `SystemSignalsContributor`, `SystemSignalsContribution`, `createGatedSystemSignalsContributor`, `mergeSystemSignalsMaps`, `collectSystemSignals`, `createSystemIssuesTool`, `toSystemIssuesOutput`, `SystemIssuesInputSchema`, `SystemIssuesOutputSchema` and their input/output types, and the triage adapter for them (`draftsFromLegacyMap`, `LegacySystemSignalsContributor`, `LegacySystemSignalsMap`). Contribute a `TriageIssueSource` to triage instead. The `system_issues` AI tool keeps its name but is the projection of `triage.getIssues` and returns triage's result shape (`groups` per system with `issues`, plus `checkedSources`, `inaccessibleSources` and `failedSources`). `createSystemAccessResolver` and `principalGrantedRuleIds` stay.
  - `@checkstack/telemetry-frontend`: removed `useLinkedStreamSignals` (and `UseLinkedStreamSignalsOptions`). `@checkstack/healthcheck-common`: removed `deriveHealthcheckSignals`. Their only consumers were the removed fillers. The `SystemSignal` / `SystemSignalsMap` value types and the other shared signal derivers stay.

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

### Minor Changes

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

- fe5dedc: Per-plugin API contract versions. Every plugin contract now carries its own version (default `1`, declared as `apiVersion` on the plugin metadata or `{ version }` on a second `createClientDefinition` / `rpc.registerRouter`) and is served at `/api/<pluginId>/v<N>/...` and `/rest/<pluginId>/v<N>/...`. The unversioned `/api/<pluginId>/...` and `/rest/<pluginId>/...` paths are a permanent alias of v1, so every existing client, 0.x URL and OAuth redirect URI keeps working. An unknown version returns a 404 that lists the versions the plugin serves.

  - OpenAPI (`/api/openapi.json`) is one document with versioned paths and `deprecated: true` flags.
  - The frontend client, backend `rpcClient.forPlugin`, the generated SDK and the AI/MCP tool calls address the versioned path of the contract they were built against.
  - New `meta.deprecated` on procedures, surfaced in OpenAPI, the SDK (JSDoc `@deprecated`), the API docs page and AI tool descriptions.
  - New `check:api-stability` / `generate:api-snapshots` guard (`api-snapshots/`) that fails when a procedure is removed or an incompatible schema change lands inside an existing contract version.
  - New policy page `developer-guide/architecture/api-versioning` and rule `.claude/rules/api-stability.md`; changesets are major-bump after 1.0.

- bbd7a96: Phone calls answer faster and behave better in conversation. The call assistant asks the model for no hidden reasoning (falling back to what the server accepts), "please hang up" and similar now end the call without acknowledging anything, an answer the model was unsure about is still said, and remarks get a short natural reply. A test call can be about a real problem, like the try-out. Turn details show reasoning tokens.
- fe5dedc: Spoken conversations with the call assistant work better, and callers hear a quiet sound while Checkstack thinks.

  - Answers in ordinary prose are spoken, and the assistant knows what was said earlier on the call.
  - The assistant treats the announced problem as real and no longer reports that a system does not exist.
  - An answered question no longer uses up the step's retries, and the call asks "Anything else?" instead of repeating the whole prompt.
  - When the assistant has no answer, the call says so and asks again; the call history shows why.
  - A thinking sound is played while an answer is worked out (Settings > Voice calls > Assistant).
  - Speech recognition is told the names that occur in the call.
  - The default time for the assistant is 12 seconds (was 6).
  - The flow builder warns when "Not understood" of a phrase-only Listen step hangs up.
  - Providers: `CallConversationEngine.respond` receives `history`, `VoiceProviderHost` has `thinkingSound()`, `PlaceCallArgs` carries `thinkingSound`, and `FlowNodeRunContext.messages` has three new messages (the flow node scaffold test includes them). The Twilio provider adds the `wait` and `thinking.wav` webhooks and a database column.

- fe5dedc: The phone call assistant answers faster and tells the right time.

  - It reads the situation of the system, the problem and who is on call before it answers, so most questions take one model request. A read tool takes part by declaring `callAssistantFacts` in its `ai` metadata.
  - It is told the current time, and lookup results say how long ago something happened and the local time of the person called. Set your time zone in the phone channel settings.
  - It no longer adds "Anything else?" to an answer that ends with a question, and it says statuses in natural words.
  - A notification can carry `references` and a `timeZone` for channels that look things up.

- fe5dedc: The phone assistant answers reliably with models that think before they answer, and sounds more natural.

  - The model now hands over its answer with a tool call, so its thinking is never read to the person or taken as a decision. A model or server that does not call it is asked once more, and narration is never spoken.
  - It answers normal questions like a colleague (what else is affected, who else is on call, what an error means, what to check first, small talk), says general knowledge as such, asks back when unclear, and looks things up without an extra step. A read tool can set `callAssistantFirst` for that. Answers may be 45 words long, and a step answers up to 30 questions.
  - "Anything else?" is said once per call. A technical failure is no longer announced as "I don't have an answer"; "I did not understand" and "something went wrong" are different sentences.
  - Every assistant turn keeps details: model, requests, HTTP status and the provider's own message, lookups, what the model wrote and why it was not spoken. Only the person called can read them.
  - New "Try the conversation" in the call flow builder and `voice.tryConversation`, which run a listen step's conversation without a phone call.
  - A reply may use up to 1500 tokens instead of 400.
  - The builder's preview writes in the flow's language instead of always in English.

- fe5dedc: AI confirm and applied cards are readable. Instead of the raw payload (ids,
  `strategyId`, an empty `config`, an escaped YAML string) every card shows rows
  such as "Type: HTTP", "HTTP request > URL: https://..." and "Assigned to:
  Checkout API"; the raw JSON is behind a "Raw" toggle.

  - `@checkstack/ai-common`: `AiProposalPreview.details` and `AiPreviewDetail`,
    `buildPreviewDetails` / `collectResourceIds` (rows from a payload and its
    input JSON Schema), and an optional `details` on the `proposeTool` result.
  - `@checkstack/ai-backend`: every proposal carries `details`. A tool's own rows
    win; for every other mutate tool (projected ones included) they are derived
    from the payload, with resource ids resolved to names as the calling user.
  - `@checkstack/ai-frontend`: the confirm and applied cards render the rows.
  - `@checkstack/healthcheck-backend`: `healthcheck.propose` lists the check's
    type, interval, each collector's settings, rules and the assigned system by
    name. It also rejects a draft that would probe nothing: a strategy config key
    the current schema does not declare (the HTTP strategy's old `config.url` was
    silently dropped by the v1 migration, creating a check with no target) and an
    HTTP draft without its request collector.

- fe5dedc: `dashboards.getBuildingBlocks` no longer gets cut off for MCP clients. Without arguments it now returns a compact overview (every panel type with its option names and allowed values, every data source, every widget) that fits the per-result budget; pass `visualization` for a panel type's full options schema or `dataSourceId` for a data source's query schema, example and how to find its ids. Before, the full catalogue exceeded the 12,000-character budget used when the client's context window is unknown, so panel types and data sources were silently dropped. `@checkstack/ai-backend` exports `MAX_TOOL_RESULT_CHARS` so tools can test against that budget.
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

- fe5dedc: The AI dry run now validates the opaque plugin configs a contract carries. `integration.createConnection` / `updateConnection`, `notification.updateDeliveryStrategy`, `auth.updateStrategy` and `telemetry.createSource` / `updateSource` mark their config with `registryConfig`, and the owning backends contribute a validator through the new `configRegistryValidatorExtensionPoint` (`@checkstack/backend-api`). A drafted config is checked against the provider, strategy or source type schema before the confirm card, and every issue (unknown type, unknown field, wrong type, out-of-range value) comes back at once with its path and a fix. New exports: `integrationProviderRegistry`, `notificationStrategyRegistry`, `authStrategyRegistry`, `telemetrySourceTypeRegistry`.
- fe5dedc: `registryConfig` accepts `typeKey` (a sibling key naming the part) for configs inside array items, and the AI dry run validates such configs per item. `field.duration` accepts `integer: true` to keep a whole-unit field whole. `DynamicForm` accepts `idPrefix`.
- fe5dedc: Resource deletion is one generic, typed foundation hook, and the platform-to-catalog dependency exception is gone.

  BREAKING CHANGES:

  - `catalogHooks` (`catalog.system.deleted`, `catalog.group.deleted`, `catalog.environment.deleted`) is removed from `@checkstack/catalog-backend-api`. Subscribe to `coreHooks.resourceDeleted` (`core.resource.deleted`) from `@checkstack/backend-api` instead: the payload is `{ resourceType, ids }` (a qualified resource type and at least one id, validated by zod). A domain plugin filters on the owner's exported constant (`catalogResourceTypes.system`, `.group`, `.environment` from `@checkstack/catalog-common`); a platform plugin removes what it stores for the ids and imports no catalog package. Deliveries queued under the old hook ids at upgrade time are not drained; the cleanups are idempotent and the existing dangling-reference migrations cover rows left behind.
  - `PLATFORM_ALLOWED_DOMAIN_CONTRACTS` is removed from `@checkstack/scripts`: `check:dependency-direction` now has no allow-list, and problems, triage, ai and status-page no longer depend on `@checkstack/catalog-backend-api`.

- fe5dedc: Call flows have a language: English or German. A call speaks and listens in the language of the flow it runs, and every text of a flow is written in it. **New call flow** can start from the alert call in German, and the editor says when a German voice or a speech model is missing. Existing flows stay English and say what they said before.

  The **Language** setting of the phone channel is gone (a stored value is ignored).

  The interpreter's own sentences ("Sorry, I can't answer that.", "Anything else?") are spoken in German in a
  German flow, and the call assistant never says a German sentence that claims it acknowledged, escalated or
  changed something.

  BREAKING CHANGES:

  - `SUPPORTED_LOCALES` is removed from `@checkstack/voice-common`. Use `FLOW_LANGUAGES`.

- fe5dedc: MCP write tools are chosen per connection. The admin `writeTools` setting of `ai.mcp-oauth` is now a CEILING (the most any connection may change); on the OAuth consent screen the user picks the level for that one connection, from the levels at or below the ceiling, defaulting to `none` (read-only). The choice is stored with the grant as a write-level scope (`checkstack:write:none`, `checkstack:write:safe`, or `checkstack:write`) and enforced by the MCP server as `min(choice, ceiling)` on tool listing and tool calls. A token issued before this change carries no level scope, reads as `all`, and keeps its previous, ceiling-capped level. `getMcpConnectionInfo` now also returns `writeToolsCeiling`.
- fe5dedc: Automations page tabs and the page-aware Assistant panel.

  **Automations.** The Automations page now has four tabs, each at its own URL: Automations (`/automations`), Runs (`/automations/runs`, new: every automation's runs with an automation column and a status filter), Templates (`/automations/templates`, the template gallery) and Playground (`/automations/playground`). The palette gains an "Automation runs" command.

  **Assistant.** The Assistant right-hand panel (top bar, `Ctrl+J` / `Cmd+J`) is now a full conversation instead of a placeholder. Each user turn sends a `pageContext` (path, route id, breadcrumb trail, route params, declared subjects) so "is anything wrong here?" needs no ids; a chip names the page and lets the user stop sending it. "Open full view" continues the conversation at `/assistant?conversation=<id>`. The chat UI moved into a shared `AssistantConversation` component used by both views, restyled to Porcelain (no gradients or shadows). The backend adds the page to the system prompt as an untrusted-data block after the stable prefix; it grants nothing, since every tool call is still authorized as the user.

  - ai-common: new `ChatPageContextSchema`, `clampPageContext` and `PAGE_CONTEXT_LIMITS`.
  - ai-backend: `/api/ai/chat` accepts an optional `pageContext` on a user turn; new `buildPageContextPreamble`.

  Upgrade notes (not a breaking change to any package API):

  - `automationRoutes.routes.create` moved from `/automations/new` to `/automations/templates` (the old URL redirects). `automationRoutes.routes.playground` is now a child page of the Automations page instead of a sidebar entry, and a new `automationRoutes.routes.allRuns` route exists.
  - The `/assistant` full view is no longer a sidebar entry (`ia.listed: false`); reach it from the panel or the palette. Its page title is now "Assistant".
  - automation-frontend no longer exports page modules `AutomationListPage`, `AutomationTemplatePickerPage` or `TemplatePlaygroundPage` (they were internal lazy-loaded pages).

  State and scale: no new state. The page context is per turn and never stored; the panel's open conversation id lives in the browser tab's sessionStorage; conversations stay in shared Postgres as before.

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
- fe5dedc: Settings descriptor model. Plugins describe a settings page once in their `*-common` package with `defineSettingsPage` / `defineSettingsSection` (groups Personal, Organization, Platform; OR-combined gates on a contract procedure, a global rule, a team `manageCapability`, sign-in, team membership or anonymous; fields; deep links `/settings/<page>/<section>#field-<id>`; diacritic-insensitive search) and register it with `registerSearchProvider({ settings })`.

  - `command.search` now also returns `type: "setting"` results for a non-empty query.
  - New `command.findSettings` agent tool: the settings pages and sections the caller may open, with breadcrumbs, deep links and the AI tools for each section.
  - `bun run check:manage-capabilities` now also audits exported settings descriptors (`auditSettingsCapabilities`).
  - command-common's contract moved to `rpc-contract.ts` (re-exported, no import change); `search` and `getCommands` declare `ai.exclude` as palette plumbing.
  - ai-backend contributes "Finding a setting" and "Managing secrets" guidance.

  BREAKING CHANGES:

  - `command.search` results can now have `type: "setting"` (new value of the result `type` union). API clients and code that switch exhaustively over the search result type must handle it.

- fe5dedc: Agents build and edit status pages through `statuspage.propose`.

  - `statuspage.listWidgetTypes` now serves a complete `exampleConfig` and the `resourceFields` (resource-id fields with their type) for every widget type. `defineWidgetType` takes an optional `example`; the built-in content widgets declare one.
  - `statuspage.propose` validates the whole draft (title, slug, slug in use, unknown widget types, invalid configs, unreplaced id placeholders) with every issue at once, shows a before -> after diff for an edit, and applies through `createStatusPage` / `updateStatusPage` with the same authorization. The generated `statuspage_createStatusPage` / `statuspage_updateStatusPage` tools are replaced by it; a forward-only ai-backend migration rewrites the old names in stored memories, skills and conversations.
  - New guidance section `statuspage.pages` ("Building status pages").
  - ai-backend: new `integration.connections` guidance section, `deriveTeamGate` is exported for hand-authored tools, and the MCP task guide index is shorter so the instructions stay under the 4096-character client limit.

- fe5dedc: Deleting a catalog system now cleans up the two platform plugins that kept its id.

  - ai-backend: the system-scoped memories of a deleted system are deleted. `aiSystemScopeExtensionPoint` gains `provideSystemDeletions(subscribe)` (the catalog contributes the deletions, ai-backend never imports it) and the memory store gains `deleteForSystem`. A migration deletes the memories of systems that no longer exist.
  - status-page-backend: the id leaves every email subscriber's system filter. New `statusPageSystemDeletionExtensionPoint` and `SubscriberService.removeSystemReferences`. An empty filter means "all systems", so a subscriber whose filter named only the deleted system is deleted instead of silently widened to every system. A migration cleans the ids that dangled before.
  - catalog-backend: contributes both deletions through the tombstone listener.

  Behaviour change: `AiSystemScopeExtensionPoint` has a new required method `provideSystemDeletions`; a plugin that implements the extension point itself (only tests do) must add it.

- fe5dedc: System hub follow-ups.

  - Automations tab on the system page: the automations that acted on the system and their latest runs, linking to the run page. It reads `automation.listRunsForSystem` (post-filtered per automation, so team-scoped readers only see automations they can read) and is only shown when there is something to see.
  - Shared "add the first X" empty state for configurable hub tabs: `SystemTabMetadata.emptyState` (title, description and an `actionId` naming a `SystemActionsSlot` entry as the call to action, gated by that action's own access check). Health checks and SLOs declare it, so a manager never sees a blank tab.
  - Breadcrumb names the system's group (Systems > group > system; the first group by browse order) through the new `useBreadcrumbInsert` hook. (Not breaking, new in 1.0: `PageContextController` gained a required `setInsertedCrumbs`.)
  - `?kind=maintenance` on the Incidents tab scrolls to and focuses the Maintenance section.
  - The hub's banner status now comes from triage on the backend too: `catalog.getSystemSituation` uses the system's triage group status when the caller may read it (contributors keep per-environment statuses and stay in charge when triage has no opinion or is denied). `SystemHubPlatformClients` gained `triage`; `SituationStatusSource.read` now receives `clients` and may return `null`.
  - The Assistant receives a one-line situation summary (status, open incident, breaching SLOs) with the page subject (`PageSubject.summary`, `ChatPageSubject.summary`).

- fe5dedc: Contribute opt-in usage reporting metrics (bucketed sizes, health checks by strategy, incidents opened, automation runs, AI tool calls by tool name) through `usageMetricsExtensionPoint`. `backend-api` gains `coreServices.platformInfo` and an unhandled-error listener the backend notifies on genuine 500s; the backend registers the platform info service. Everything is inert unless a platform admin opts in.

  State and scale: counters live in Postgres (usage-reporting-backend), written write-behind in batches; one report per cluster per day from a scheduled queue job.

  Only first-party identifiers leave the installation: counter keys, gauge labels, page ids and error fingerprints that name a third-party plugin are dropped or folded into `other` / `third_party` / `unknown`, error classes are reduced to an allowlist, and `platformInfo.listLoadedPlugins` now returns both backend and frontend plugin rows (`type`). The report schema is versioned (`usageReportSchemas`) so the ingest Worker keeps accepting older versions, `basic.version`, runtime and infrastructure fields are strictly validated, and the unmeasured `nodes` field is removed. The consent level can no longer be changed by an AI agent.

- fe5dedc: Frontend half of opt-in usage reporting. `@checkstack/frontend-api` gains two tiny generic buses so the shell never imports the plugin that measures it: a navigation-source marker (`markNavigationSource`, `markNavigationSourceFromClick`, `consumeNavigationSource`: the sidebar, breadcrumbs and command palette tag the navigation they cause) and a caught-errors bus (`reportCaughtError`, `subscribeCaughtErrors`: the shell and plugin error boundaries report the render errors they contain). `FindabilityEvent` gains `page.legacyRedirect`, emitted by the shell's legacy redirect route; the navigation plugin ignores it. All of it is a no-op without a subscriber.

  `@checkstack/ai-backend` contributes the "Usage reporting" guidance section (how an agent answers "what does Checkstack send?", always previews first and cannot change the level; consent is a human decision) with the other platform guidance, because `usage-reporting-backend` sits below it.

  The consent dialog is a required choice: it has no "Decide later" and cannot be dismissed until an administrator picks a level or "Don't share". Cross-origin "Script error." events with no error object are no longer fingerprinted.

- fe5dedc: Voice calls understand spoken answers and can have the assistant write what they say.

  Contract changes inside the unreleased voice packages (nothing published breaks): `VoiceProvider.placeCall` now also receives `stt` (speech to text) and `assistant` (decides what a transcript means); `CallConversationEngine` gained `isAvailable()` and `respond` takes the step's `prompt` and `maxWords` and no longer returns a `goto` target; the `speech` call event can carry the assistant's `reply`; `VoiceProviderHost` gained `respond` (for webhook providers); `getVoiceStatus` returns a `speech` block.

  - **Speech to text**: a built-in whisper.cpp engine (subprocess, English models). The model is not in the image: an administrator clicks **Enable speech recognition** in Settings > Organization > Voice calls, and Checkstack downloads the pinned model into the data volume (`CHECKSTACK_DATA_DIR/voice/models`) from its official source and verifies its SHA-256 (a mismatch is deleted and reported). Status: not installed, downloading with progress, ready, or failed with the reason. Transcription runs off the request path with bounded concurrency and a timeout. A missing binary or model is a clear configuration state: `listen` steps fall back to key presses and nothing crashes. The runtime images (`Dockerfile`, `Dockerfile.satellite`) now install `espeak-ng` and `whisper.cpp` (together about 114 MB, measured on linux/arm64).
  - **SIP listen**: a `listen` step records the caller after the prompt with energy-based end-of-speech detection (silence hangover, the step's maximum length, a pre-roll), decodes G.711, transcribes and reports a `speech` event; key presses still win.
  - **Assistant in calls** (`ai-backend` contributes the `CallConversationEngine`): assistant-written `say` steps and `listen` steps in assistant mode. It acts as the person called, with read-only tools of operational plugins only, the usual result redaction, plain-speech output within a word limit and a latency budget. A transcript can only select one of the step's own actions or get a short spoken answer; it is untrusted input. Without an AI connection the engine reports itself unavailable and calls use their fallbacks.
  - **Builder**: "Preview with a recent problem" for assistant-written steps (shows the composed text and marks the fallback), phrase hints and an assistant mode switch with explanations on listen steps, and a Speech recognition section on the settings page.

  State and scale: the choice of speech model is shared platform config and every pod keeps and fetches its own copy of the file (see the closeout changeset); transcription concurrency is bounded per pod because it bounds that process's CPU; everything the assistant decides is carried in the call events, so any pod replays the same outcome.

- fe5dedc: Voice calls: AI cost controls, a choice of speech model, time budgets per step and multi-pod speech.

  Contract changes inside the unreleased voice packages (nothing published breaks): `CallConversationEngine.isAvailable({ connectionId })`, `compose` and `respond` take the chosen `connectionId`, and the engine gained `listConnections()`; `SpeechTranscriber.transcribe` takes an optional `timeoutMs`; compiled `listen` steps carry `transcribeSeconds` and `assistantSeconds`, compiled assistant `say` steps carry `budgetSeconds` (defaults keep an older compiled call readable); `getSpeechRecognition` returns a list of `models` with `selectedModelId`, `cpuCount` and a per-model `recommended` flag instead of one `model`; new RPCs `removeSpeechModel`, `getAssistantSettings` and `setAssistantSettings`; `previewAssistantText` accepts the step's `budgetSeconds`. A page with `callFlowId` now plays that flow.

  - **AI connection for calls**: a new setting, Settings > Organization > Voice calls > Assistant, picks the one AI connection that assistant-written speech and assistant-mode listen steps use. Calls no longer take "the first connection": with none chosen (or a deleted one) the assistant is off and calls speak their fixed texts.
  - **Spend caps and tool budgets**: calls are metered like chat, for the person called. The connection's per-user spend cap is enforced before each request and the tokens of every finished model step (also of a run cut off by a time budget) are written to the shared `ai_spend` ledger; the per-user tool budget is checked before the run and before every tool call, and a breach ends the run; one request writes at most 400 output tokens per step. The three limits are required dependencies of the call assistant.
  - **A plain "yes" no longer costs an AI request on Twilio**: the Twilio webhook asked the assistant about every spoken answer; it now matches the step's phrases first, like every provider (`understandSpeech`).
  - **Speech models**: `whisper-base.en` (148 MB, about 3 times faster, for servers with 1 or 2 cores) next to `whisper-small.en` (488 MB), both pinned by commit and SHA-256; the settings page recommends one for the server's CPU count, can switch between them and has **Remove the model**. Measured latencies are in the voice platform developer guide.
  - **Time budgets per step**: `budgetSeconds` for assistant-written speech (default 4 s), `transcribeSeconds` (default 10 s, was a fixed 25 s) and `assistantSeconds` (default 6 s) for listen steps, editable in the builder; the preview is held to the step's budget.
  - **Several pods**: the chosen model is shared platform config; each pod keeps its own copy of the file, downloads it by itself when it lacks it (also a pod that joins later, a failed attempt is retried after 5 minutes) and deletes the files of a model nobody chose. A shared volume needs no change. State and scale: the file and the progress of a download are pod-local by design (the file is what the pod's whisper process opens), the decision is shared, so a call on any pod transcribes once that pod has its copy.
  - Form hints for the SIP and Twilio provider settings (durations with units, labelled choices).

- fe5dedc: Deleting a connection says what uses it.

  - The question lists the automations, on-call schedules, synced tools and voice calls that use the connection, by name: "3 automations and 1 on-call schedule use it and stop working." It names only what you may see and counts the rest. When that cannot be read, it says so.
  - New read `integration.getConnectionUsage`, also for the assistant and other AI tools.
  - New extension point `integration.connectionUsage` (`connectionUsageExtensionPoint`): a plugin that stores connection ids reports its uses.
  - A provider can say what uses its connections with `usedBy` (default "Automations"). GoAlert says "On-call schedules" instead of promising automations.
  - A connection says **Not tested yet**, **Working** or **Not working** with the reason.

  BREAKING CHANGES:

  - `IntegrationProviderInfo` has the new required field `usedBy`. Add it where you build such entries yourself, for example in test data. A provider definition may leave `usedBy` out and then says "Automations".

- fe5dedc: The MCP `initialize.instructions` are now a short index with comfortable headroom under the 4096-character limit some clients apply (budget 3000, enforced by a test with ten guides on the compact toolset). The finding-tools, investigating and ids sections are one-liners; their full text, plus the date rule, moved to a new `platform.working-rules` guide read with `ai_getGuidance`. As a result `ai_getGuidance` is now also listed for principals who hold `ai_findTools` or `system_issues`. Chat and the headless agent keep the full sections.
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

- fe5dedc: One durable, cluster-wide deletion contract replaces five ad-hoc callback seams, and the hook contract gains versioning.

  The catalog now emits `catalog.system.deleted` (`catalogHooks.systemDeleted`) and `catalog.group.deleted` (`catalogHooks.groupDeleted`) from the `catalog-system` / `catalog-group` entity tombstones, so every delete path (admin API, GitOps, automation) is covered, once per cluster. Problems, triage, status pages, AI memories and maintenance subscribe with `onHook` in work-queue mode; every subscription is unsubscribed when its plugin is uninstalled. The catalog hook `catalog.environment.removed` is renamed `catalog.environment.deleted` to match its export name (`environmentDeleted`); deliveries queued under the old id are still drained into the same consumer groups.

  `Hook` gains optional `version`, `description` and `legacyIds` (`defineHook`). The event bus drains the queues of a hook's `legacyIds`. `core.plugins.ready` carries `{}` and `core.accessRules.registered` a serializable access-rule schema (both travel over a durable bus).

  The system hub: a source id must be the contributing plugin's id or start with `<pluginId>.` (verified at registration), and a source can return open `sections` (titled lists of generic rows, qualified by the contributing plugin) in `readSituation`, so a new domain shows its part of a system without a catalog change. `SystemSituation` gains `sections`.

  The dependency-direction guard allows platform packages to depend on `@checkstack/catalog-backend-api` for these hooks only (`PLATFORM_ALLOWED_DOMAIN_CONTRACTS`).

  BREAKING CHANGES:

  - Removed `problemsExtensionPoint.provideSystemDeletions`, `statusPageSystemDeletionExtensionPoint` (and `@checkstack/status-page-backend`'s `system-deletion` exports), `aiSystemScopeExtensionPoint.provideSystemDeletions` and `AiSystemDeletedListener`, and triage's directory `onSystemDeleted`. Subscribe to `catalogHooks.systemDeleted` instead.
  - The hook id `catalog.environment.removed` is now `catalog.environment.deleted`; subscribers import `catalogHooks.environmentDeleted` and need no change.
  - `EntityHandle.inStateSince` / `inStateForMs` take `{ id, field }`.

### Patch Changes

- fe5dedc: Regenerate the docs index for the new `createTestPlugin`, `callRouter` and `renderPlugin` testing documentation.
- fe5dedc: Regenerate the docs index for the single-package plugin documentation (plugin distribution, packages vs plugins, plugin development, doctor, plugin templates).
- fe5dedc: Tools are offered to a caller who could call the procedure through a team grant, matching the frontend gate. Adds `teamGate` to `AiTool`. The vestigial `ai.mcp.manage` rule is no longer registered.
- fe5dedc: Security fix: procedures scoped by a parent (`instanceAccess.parentScope`, for example "incidents for system X") now enforce their own access rule. Before, anyone who could read the system could call `incident.getIncidentsForSystem` (and the maintenance, SLO, health, dependency, anomaly and acknowledge equivalents) without holding `incident.incident.read`.

  A call is now allowed when the caller holds the procedure's own rule (anonymous: in the Anonymous role) and has access to every parent, or, for users and applications, when a team grants them the matching action on every parent (a team that can read system S may read S's incidents; a team that can manage S may do manage-level things on S's attached data). The bulk (`recordKey`) variant applies the same check per record. The frontend gate (`resolveProcedureGate`, `useProcedureAccess`) and the AI tool visibility follow the same rule.

  Callers who relied on system access alone now need the feature rule or a team grant, for example health-check configuration and association reads on a system need `healthcheck.healthcheck.read`.

- fe5dedc: Regenerate the AI assistant docs index to reflect the capability-based role model: built-in presets, custom roles, guest presets, the 1.0 role conversion and the merged access rules.
- fe5dedc: Docs index now reflects the new role editor, Guest access page and Access checker sections of the Teams and access guide.
- fe5dedc: Regenerate the docs index for the access UI fixes: real names for plugins and resources, accurate preset descriptions, guest access wording, ownership wording, the Teams list Systems column, orphan grant cleanup and the access checker advice.
- fe5dedc: Regenerate the docs index for the access redesign (waves 1 and 2): the new rule ids and levels (users, roles and skills merges; operate rules for incidents, maintenance, health checks, anomalies, automations, gitops, integrations, telemetry, logstreams and triage), read-only Integrations and Script packages pages, guest triage Home and dependency map, the status page publication rule, the dashboards home rule, the telemetry credential rule, notification send, private-system propagation and explicit dashboard data source capabilities.
- fe5dedc: AI tool offering follows the same team verdicts as the API: an `operate`-level tool is offered to a team Responder (not only to managers), and the docs index is regenerated for the team roles, inheritance and `auth.explainAccess` documentation.
- fe5dedc: Regenerate the docs index with the team inheritance documentation for dependencies, system dashboards, streams, status pages and automations.
- fe5dedc: Regenerate the docs index for opt-in guest access: the Anonymous role holds no data rules by default (upgrade notes, roles, public dashboards), signals reach anonymous sockets only with a declared access rule, and the usage-ingest CI row.
- fe5dedc: Docs index: the CI and security-maintenance pages now describe when PR Checks runs zizmor's online audits and the daily online workflow audit.
- fe5dedc: Regenerated the docs search index for the confirmation helpers, `ShownOnceDialog`, dialog footers, sheet focus and popover padding.
- fe5dedc: Regenerate the bundled docs index for the new dependency-direction architecture page and the satellite / sensing-layer updates.
- fe5dedc: Regenerate the docs index for the `CHECKSTACK_RUNTIME_PLUGINS_DIR` and `CHECKSTACK_DATA_DIR` configuration entries and the dev-state folders section.
- fe5dedc: Regenerate the docs index for the new Dialogs page (the `anchor` prop of `DialogContent`).
- fe5dedc: Regenerate the docs index for the system hub page (downstream check health follows the situation's environment).
- fe5dedc: Regenerate the docs index for the pages describing derived `operationType`, the generated AI mutation tools, `ai.preview` and the typed `handTool` reference.
- fe5dedc: Regenerates the docs index for the redesigned Home page (verdict bar, bands, coverage gaps, keyboard shortcuts), the connector setup pages, the real-protocol test lane and the Problems navigation move.
- fe5dedc: Regenerate the bundled docs index for per-user Home preferences (Home user guide, triage developer page, Home view slot).
- fe5dedc: Regenerate the bundled docs index for Home's follow-up, maintenance and on-call task strip (Home user guide, triage developer page).
- fe5dedc: Regenerate the bundled docs index for the Informational incident severity label and the settings empty-state single call to action.
- fe5dedc: Regenerate the docs index: the CI page now says npm publishing runs in the `npm-publish` environment.
- fe5dedc: Regenerate the docs index for the status model, system hub and dashboard wall snapshot pages (one resolved status on every surface, downstream status in `catalog.getSystemSituation`, `readIssues` for wall snapshot readers).
- fe5dedc: Regenerate the bundled docs index for the status model page listing the rail sections and the dashboards Health status panel as surfaces that resolve the one system status.
- fe5dedc: Docs index: the CI page now describes the `check:plugin-pack` repository check.
- fe5dedc: Regenerate the docs index for the runtime plugin store layout and versioned frontend asset URLs.
- fe5dedc: Regenerate the bundled docs index for the secret detail page and named Used by chips.
- fe5dedc: Regenerate the bundled docs index for the Secrets settings page description.
- fe5dedc: Regenerate the bundled docs index for the app shell follow-ups (Starred reordering, palette Recent, right panel sheet and access gate).
- fe5dedc: Regenerate the bundled docs index for the status model and theming pages describing the status text tokens and border-strong contrast guard.
- fe5dedc: Regenerate the docs index for the stored-config bound tolerance (config service and "Upgrading to 1.0" pages) and the newly documented `blobStoreExtensionPoint` and `telemetryDeriveTapExtensionPoint`.
- fe5dedc: Regenerate the bundled docs index for stream environments and the Signals tab counts (Signals explorer user guide, log stream concept page, stream backend and Signals explorer developer pages).
- fe5dedc: Regenerate the docs index for the stream environment validation, deletion cleanup and Settings list column.
- fe5dedc: Regenerate the bundled docs index for the system hub Overview parity (environment words agree with the system status, heartbeat strips, SLO cards, rail rows).
- fe5dedc: Regenerate the docs index: the usage-report Worker now deploys with stable releases only.
- fe5dedc: Regenerate the docs index: the usage-report Worker's public page and its private metrics endpoint are now documented.
- fe5dedc: Regenerate the docs index: the usage-report Worker's rate-limiting rule is now code, applied by its deploy workflow.
- fe5dedc: Regenerate the docs index for the usage reporting pages (user reference and developer guide) and the configuration and upgrade notes that mention its environment variables.
- fe5dedc: Regenerate the docs index for the dashboard wall pages: summary readers for logs and traces, widget readers, and the wall layout on a TV.
- fe5dedc: Regenerate the bundled docs index for the wall screen and wall links (Home user guide), the triage wall and timeline contracts, and the bulk heartbeat read.
- fe5dedc: Regenerate the bundled docs index for the collector `checkDuplicate` hook, the pattern alert duplicate guard, the automations system filter and the group crumb menu.
- fe5dedc: The `ai.tool.called` hook is best-effort: when the queue is unavailable, the event is logged and dropped, and the tool call is not affected. The assistant's docs index says so too.
- fe5dedc: The announcement editor is a full page instead of a dialog: **New announcement** opens `/settings/announcements/new` and a row's edit action opens `/settings/announcements/<id>/edit` (new `create` and `edit` sub-routes of the Announcements settings page, under it in the breadcrumbs). The page has four sections: **Message** (title, Markdown message, severity with a short explanation of each level), **Where it shows** (placement and audience), **Schedule** (show or hide, start and end time, and the status it will have once saved) and a live **Preview** of the banner and the Home card. Save is never disabled: missing title or message, an end before the start or an unparseable time are listed in the save bar with jump links. Placement and audience read the same everywhere now: **Banner and Home**, **Banner only**, **Home only**, and **Everyone** or **Signed-in users**. Reordering, deleting and dismissing are unchanged. The docs index now reflects the new labels and editor.

  The announcement editor can now remove a saved start or end time: `updateAnnouncement` accepts `null` for `startsAt` / `expiresAt` to clear it (omitting a field still keeps the saved value).

- fe5dedc: Regenerate the docs index for the anomaly sensitivity levels (concepts, GitOps reference and developer guide).
- fe5dedc: Give the integration and script-package contracts their own packages, so a plugin never depends on another plugin's runtime

  `@checkstack/integration-backend-api` holds what an integration provider or an action with a stored connection needs. `@checkstack/script-packages-backend-api` holds `scriptPackageRootRef`, the service that tells a script runner where the installed npm packages are, on a core instance and on a satellite. A plugin loaded by a satellite can now depend on that service; a dependency the satellite does not have fails the load with the service's name instead of handing `undefined` to `init`.

  BREAKING CHANGES:

  - `integrationProviderExtensionPoint`, `connectionStoreRef`, `ConnectionStore`, `IntegrationProvider`, `ConnectionOption`, `GetConnectionOptionsParams`, `ProviderDocumentation`, `TypedProviderConnection`, `parseConnectionConfig` and `ConnectionConfigInvalidError` moved from `@checkstack/integration-backend` to `@checkstack/integration-backend-api`.
  - `TestConnectionResult` is removed: use `ConnectionTestOutcome` from `@checkstack/common`.
  - `defineIntegrationProvider` and the `Erased*` / `Registered*` provider types are no longer exported. Pass the provider to `integrationProviderExtensionPoint.register(...)`.
  - `ResolutionRootStatus` is now `ScriptPackageRoot` in `@checkstack/script-packages-backend-api`. A plugin asks `scriptPackageRootRef` instead of calling `resolveResolutionRoot*`.
  - `EMPTY_MASKING_CONTEXT` and `SecretMaskingContext` are exported by `@checkstack/backend-api` only.
  - The unused `automationRegistriesRef` and `automationArtifactStoreRef` services are removed.

- fe5dedc: Update the docs the assistant searches with the final names of the plugin contracts, and how to write an id
- fe5dedc: Write a local id at every extension point

  Some extension points asked for `nats`, others for `acme-nats.nats`. Now every one of them takes the local id and the platform adds your plugin id. An id that already starts with your own plugin id is taken as it is, so code that wrote the full id still works. The stored ids are the same as before.

  BREAKING CHANGES:

  - An id with a dot must start with your own plugin id. Any other dotted id is refused at registration, with the plugin and the id in the error.
  - The `contributions.ids` setting of `createExtensionPoint` is `"local"`, `"qualified"`, `"legacy"` or `"given"`. `"either"` is removed.

- fe5dedc: Regenerate the docs index for the new API reference page and the updated REST, SDK, versioning and MCP pages.
- fe5dedc: The assistant's docs search knows the corrected registries and SDK pages and the `/host` entries of the shared packages.
- fe5dedc: Regenerate the bundled docs index for artifact identity and lifecycle, the `find_artifact` and `close_artifact` steps, "Continue work across runs", the Artifacts tab and system "Automation records", and integration tests built from real migrations.
- fe5dedc: Docs index: the assertion model v2 upgrade notes, Test now, run captures, the degraded verdict and transport stage, run history and run detail on the result viewer, and the result viewer slot.
- fe5dedc: Refresh the generated docs index after the audience sink idempotency doc update.
- fe5dedc: Refresh the generated docs index after the audience sink retry doc update.
- fe5dedc: The assistant asks before it tests something or takes something away.

  - Tools that contact an address you did not configure, or that run code the assistant wrote, are no longer "reads" that run without a question: trying a health check draft, testing a connection, a sign-in method, a phone provider or a telemetry source, probing a URL and testing a script now show a card in approve mode. The assistant reads the outcome after you approve and continues with your question.
  - A health check test that uses a stored secret, runs a script or tries a change to a saved check always needs your yes, also in auto mode.
  - Changes that delete data, take access away or install code always need your yes, for example replacing a user's roles, shortening how long data is kept, installing a plugin or a script package, and replacing a secret's value. They are not available to unattended AI actions or to MCP connections limited to "Create and change".
  - Plugin authors can mark single inputs of a tool this way with `destructiveWhen` on the `ai` metadata, built with `whenInput` from `@checkstack/common`; `aiCallEffect` gives the effect of one call. `defineSettings` accepts an `effect` for its update tool.
  - An AI action in an automation no longer has the "Probe a URL" tool.

- fe5dedc: Assistant memories follow the access of the system they belong to.

  - Memories of a private system are only visible to people who can see that system, also when somebody holds a platform-wide rule for systems.
  - Saving a memory only replaces a similar one that you may change: your own, or any memory of a system you manage. Otherwise it is stored next to it. An unattended AI action never replaces a memory that always applies.
  - An update keeps the tags and the "always apply" mark it does not mention, and the card shows the text before and after.

- fe5dedc: Secrets you set through the assistant are no longer kept in readable form.

  The arguments of a proposed change are encrypted while the change waits for your click and removed once it is applied, fails or expires. The confirm card, the audit log and the stored conversation show a mask instead of the value. The upgrade removes the arguments of closed proposals from earlier versions, and the stored tool calls of chat turns that set a secret, a health check or an automation. The text of those turns stays. Which fields of a health check or an action are secrets is read from the plugin's own settings, whatever their names. A card still shows the name of every stored secret a call uses, also when other text stands next to it, so you see what you approve. The assistant can no longer save the mask itself as a value.

  Plugin authors: `maskAroundSecretReferences` and `splitSecretReferences` from `@checkstack/secrets-common` hide a value but keep its `${{ secrets.NAME }}` references. `registryConfig` takes `validatedByOwner` for a config your own procedure validates.

  What you type into the chat yourself is still stored as you typed it. A change that fails is now recorded as failed in the AI audit log.

- fe5dedc: Closing the browser tab no longer loses an assistant answer.

  The answer is finished and stored in the conversation, and the tokens it used count toward the spend cap. When the server restarts in the middle of an answer, the steps that were already finished are kept. The assistant also no longer makes the same change twice when the model asks for it twice at once.

- fe5dedc: Requests are held to a size limit that fits what they carry.

  - Every path accepts a request body of up to 5 MiB unless it declares another limit. Before, `/api` accepted 128 MiB and `/rest` up to the upload ceiling. A larger body gets `413 Payload Too Large`.
  - Plugin uploads, speech uploads and telemetry ingestion keep their higher limits. The LDAP sign-in form accepts 64 KiB, chat platform callbacks 256 KiB and Twilio webhooks 64 KiB.
  - The MCP server answers a request without a valid token before it reads the body, so that answer carries no request id.
  - `/rest` responses carry the same security headers as `/api` responses.

  BREAKING CHANGES:

  - A raw handler registered with `rpc.registerHttpHandler` accepts 5 MiB instead of 128 MiB. Pass `maxBodyBytes` for a route that takes more.

- fe5dedc: Access checks over many items are complete, and bulk actions respect privacy.

  - A bulk delete, resolve or close leaves out private items the caller has no team role on, also for a holder of the global rule, exactly as the action on a single item does. They are reported as forbidden.
  - Lists of more than 500 items no longer come back empty: the access check asks in parts.
  - When the access check itself fails, the call now fails with `SERVICE_UNAVAILABLE` instead of answering as if nothing were there. This includes every list a team can see parts of. `context.auth.listAccessibleObjectIds` and `context.auth.resolveReadScope` throw in that case, and so do the shared helpers `filterReadableObjectIds` and `filterCatalogIdsForCaller`. Run history, SLOs, dashboards, anomalies, incidents and maintenances of a system therefore show an error instead of an empty list.
  - A request that names many systems is checked in one step instead of one call per system. Repeated ids count once, and a request that names more than 10,000 is refused.

- fe5dedc: The limits a user sets for a connected app now hold on every route, and an access token can no longer change the account it belongs to.

  - A connected app (OAuth / MCP) may use what your teams give you only as far as the scopes you granted cover it, and its write level (read-only, create and change, everything) applies on the RPC and REST routes as it does over MCP. The administrator's limit is applied on every call.
  - A connected app that was granted read access only can no longer be treated as allowed to write because it carries no write level.
  - Your sessions and your tokens can no longer be listed with an access token or by a connected app. The Backstage team sync and the confirmation of Backstage identity matches need a signed-in person too; the previews stay open.
  - Procedures that change sign-in credentials, the contact address, sessions, tokens, notification channels or the members of a team answer `403` to a personal access token or a connected app. Do these signed in to Checkstack. A script that manages team members needs an application (API key) with the right role. Personal access tokens work as before for everything else.
  - A connected app opens the MCP server, not the chat of the app, and gets no private live updates.

  For plugin authors: declare `interactiveOnly: true` on a procedure only the person themselves may call (`defineSettings` takes `updateInteractiveOnly`, a hand-written AI tool takes `interactiveOnly`). `context.auth` applies the limits of the token by itself. Code that asks the auth service directly calls `credentialCoversRule`, and an HTTP handler that writes calls `credentialAllowsEffect`, both from `@checkstack/backend-api`.

- fe5dedc: Update the documentation the assistant searches: modes, retries and restarts of automations, resources managed in Git, and cleaning up after a deleted system.
- fe5dedc: Regenerate the docs index for the CI workflows page: how to repeat or complete a release, and which commit a release tag names.
- fe5dedc: Regenerate the docs index for the backend test utilities page: how to test code that runs real scripts.
- fe5dedc: Regenerate the docs index for the new "Connect sign-in methods" guide and the updated authentication strategies reference, LDAP and SAML guides, custom auth plugin page and 1.0 upgrade notes (no email-based account linking, link requests, email verification, lockout guard and break-glass CLI).
- fe5dedc: The role editor is now a full page instead of a dialog. **New role** opens `/settings/access/role/new`, **Duplicate** opens it with a copy (`?from=<role id>`) and **Edit** opens `/settings/access/role/<role id>`, each gated by the procedure its save calls (`createCustomRole` / `updateCustomRole`). The page groups the editor into Basics, Starting point (with a preview of what the chosen preset is for and how many capabilities it includes), Capabilities (searchable matrix) and Extra access rules (collapsed unless the role has some), with a sticky save bar that summarizes the role, jumps to a missing name and still opens the diff review before anything is saved. Cancel and leaving with unsaved changes ask first, Ctrl or Cmd + S saves, and a saved role returns to the roles list. Opening a built-in preset offers to duplicate it, the Anonymous role points to Guest access, and an unknown role says so instead of showing an empty form.

  `@checkstack/auth-common`: `accessSettingsPage` declares the `roleCreate` and `roleEdit` sub-routes.

  `@checkstack/ai-backend`: the docs index reflects the updated "Teams and access" page (custom role editor).

  Internal changes: `RoleDialog` (and `RoleDialogMode` / `RoleDialogProps`) is removed from `@checkstack/auth-frontend`, and `RolesTab` no longer takes `accessRulesList`; the editor page loads the access rules itself.

- fe5dedc: Regenerate the docs index for the automation action-config secrets docs: the Secrets developer page now describes how automation step credentials ride the extraction channel, and the Automations concept page explains typed values versus `${{ secrets.NAME }}` references in step credential fields.
- fe5dedc: Add contextual help to the config fields of every built-in automation action.

  - Each action field that needs more than its label now carries `x-help` (what it does, an example, how `{{ }}` templates apply, a common mistake). The automation editor shows it behind the "i" button and AI agents read the same text from `automation.getCapabilitySchema`.
  - `DynamicForm` now renders the help button for every field kind: pickers (with or without the template toggle), multi-type editors, secrets, booleans, arrays and JSON records, not only plain text, enum and number fields.
  - `getConfigMeta` merges metadata registered on an `.optional()` / `.default()` wrapper over the inner schema's metadata, so `withConfigMeta(requestTimeoutMs(), { ... })` no longer drops it.
  - The docs index reflects the extended `x-help` section of the config schema guide.

- fe5dedc: Deleting a user now also deletes their assistant conversations and their personal memories.
- fe5dedc: Regenerate the docs index for the automation artifact docs: produced-artifact validation, how `consumes` correlates with and without a context key, what "open" artifacts mean, and automation run retention (developer guide and Retention and limits).
- fe5dedc: Shortening a long chat no longer loses older messages: an empty or cut-off summary keeps the full history, and every message that is left out has been read by the summary.
- fe5dedc: The AI chat now refuses people who do not have the permission to use it.
- fe5dedc: Regenerate the docs index for the automation guide updates (help buttons, field picker examples, sample event filter test, guided empty state) and the `x-help` config schema extension.
- fe5dedc: Regenerate the docs index for the automation dry-run documentation (how to add a dry run to an action, which steps support it).
- fe5dedc: Regenerate the docs index for the automation user guide's updated description of draft validation.
- fe5dedc: The MCP server now answers unusual JSON-RPC messages correctly: batches from clients on protocol 2025-03-26, client responses, messages without an id and bodies that are no message, which used to fail with a server error.
- fe5dedc: A model service can no longer fill the memory of the server with its answer: an answer over 64 MB ends the turn with a clear error. An answer that breaks off while it streams is now reported and logged like other errors of the service.
- fe5dedc: The chat, the AI analysis step and the call assistant now only use connections of the AI integration.

  The dry run of the AI analysis step now accepts the same connections as a real run: the service account needs no integration permission for it.

- fe5dedc: Refresh the docs search index: automation modes and waiting runs.
- fe5dedc: Regenerate the docs index for the outcome-based automation templates: the auto-incident recipes on "System becomes unhealthy", the templates note in the targets and outcomes guide, outcome targets in the templates developer guide, and `wait_for_trigger` on entity-driven triggers.
- fe5dedc: Regenerate the docs index for the rewritten automation templates developer guide (what a template is for, ownership rule, `defineAutomationTemplate`, derived requirements, `validateTemplateContributions`), the template tip in the auto-incident guide the templates note in the automations concept page, the SLO digest subscription (SLO concept page, notification families table, existing targets and specs in the subscriptions developer guide).
- fe5dedc: Regenerate the docs index for the typed-object foundation helpers, the bound event bus, `Text` labels and the required integration-provider `config`.
- fe5dedc: Migrate to the 1.0 backend-api surface: import zod from `"zod"` (with `zod` as a runtime dependency), call the `env` and `rpc` registration methods with typed objects, take privileged services from `hostServices`, and use the new resource-resolver, extension-point and pinned-artifact shapes. No behaviour change.
- fe5dedc: Regenerate the docs index for the backend-api hygiene documentation: the typed-object `env` API, async `register`, `registerReadinessCheck`, host services and the new resource-resolver, extension-point and pinned-artifact shapes.
- fe5dedc: Regenerate the docs index for the new Integrations > Backstage page (install, Checkstack setup, scopes, annotations, import, widgets, link review and troubleshooting for the Checkstack Backstage plugins).

  Also covers the Backstage page's new entity card, entity tab and scaffolder action sections.

- fe5dedc: Regenerate the docs index for the Backstage guide's exact `excludedTopics` topic strings (the alert's own `checkstack.<plugin id>.<alert id>` topic and the fixed `checkstack.update`).
- fe5dedc: Regenerate the docs index for the Backstage interface documentation (home widgets resolve against the viewer's own user entity ref).
- fe5dedc: The bundled docs index now includes the Backstage plugin documentation, which the docs site pulls from the plugin repository at a pinned commit.
- fe5dedc: Regenerate the docs index for the new "Load speed" section of the app boot page (HTTP caching, inlined common chunks, boot preloads and early session, lazy heavy dependencies).
- fe5dedc: Regenerate the docs index: the new "Boot rules and errors" page, plugin upgrades, plugin id ownership and the updated plugin guides.
- fe5dedc: Regenerate the docs index for the new "Browser check steps" reference page.
- fe5dedc: Regenerate the docs index for the updated browser check screenshots guide (limits and the "No screenshot" tiles).
- fe5dedc: Regenerate the bundled docs index after adding the Backstage interface page under `developer-guide/integrations`.
- fe5dedc: The embed and Backstage settings pages (phase P1a).

  - `@checkstack/embed-frontend`: the Embeds settings page (Settings > Organization), which toggles each host surface and its widgets.
  - `@checkstack/backstage-frontend`: the Backstage links review (Settings > Organization), where a system manager sees the annotation claims, the suggestions and the ignored list, and can reject, restore or accept a link.
  - `@checkstack/common`: `/settings` reserves the `embed` and `backstage` mount nouns for the two new pages.
  - `@checkstack/ai-backend`: the bundled docs index follows the Backstage interface page.

- fe5dedc: The bundled docs index follows the new Backstage import, teams and identity page.
- fe5dedc: The bundled docs index follows the Backstage import, teams and identity page.
- fe5dedc: The bundled docs index follows the Backstage import, teams and identity page (display names, group-to-team map, same-IdP method, the inline setup status).
- fe5dedc: Regenerate the docs index for the Backstage team sync wording.
- fe5dedc: Regenerate the docs index: the access-gating guide explains reading global-only procedures with `useGatedQuery` (and the guard that enforces it) and that a `listFilter` call is gated record-scoped.
- fe5dedc: Regenerate the docs index: the problems developer guide documents the mute source `noun` and how the timeline names a mute.
- bbd7a96: Refresh the docs index: how calls end in words, unclear answers, reasoning effort, and test calls about a real problem.
- fe5dedc: The docs search index includes how the phone assistant answers and what a turn's details show, including trying a conversation without a call.
- fe5dedc: Phone calls sound right at the start and while Checkstack thinks.

  - A SIP call starts speaking 1.2 seconds after the phone is answered instead of 0.2, so the first words are not lost. It lets a greeting finish, for at most 3 seconds. Twilio calls start with a pause of 1 second.
  - The sound while thinking no longer stutters or freezes. The natural voices synthesize on a thread of their own and SIP audio is sent from another, so speech synthesis cannot delay the audio or the rest of the server.
  - The sound no longer appears as a short blip and fades out more gently.
  - `assertSpeaksAfterPickup` now allows 2 seconds of silence after the answer instead of 1.
  - The docs index reflects the new timing of calls.

- fe5dedc: The assistant's docs index covers how the phone call assistant reads ahead, which time zone it uses and what a notification's references are for.
- fe5dedc: Asked on a call since when a problem exists, the assistant no longer gives the start of another anomaly on the same
  system. A call that only knows the title of its problem now finds and reads exactly that problem before answering, and
  the assistant says that it does not know a start time instead of borrowing one.
- bbd7a96: Phone calls cope with people talking near the phone. A turn is held open for at
  most about 6 seconds after the caller's first words, voices much quieter than
  the caller neither extend, interrupt nor join an answer, and after a turn that
  ran into the limit or two false interruptions the call stops reacting to voice
  while it thinks or talks. A step not understood twice in a row names its keys.
  Waiting phrases are neutral and are said only when an answer takes about 1.8
  seconds. Ringing and answered are stored in order without holding the call up.
  Words heard while the call waits or talks are no longer cut to their last 0.3
  seconds for speech engines that transcribe whole recordings.
  The documentation index reflects the new call pages.
- b70153d: A phone call no longer acknowledges an alert by mistake. A spoken answer takes
  an alert only when the words plainly say so: a refusal or indifference leaves it
  open, a request to hang up ends the call, and anything unclear gets the one
  question "Shall I mark the alert as taken?". Hanging up is understood in natural
  wording in English and German.

  Calls also answer faster and more to the point: the lookups start while the
  phone rings, a slow lookup is reused instead of repeated, a turn has at most two
  rounds of lookups, days are worded in the person's time zone, and the assistant
  answers only what was asked.

  Conversation engines may implement the new optional `prepare` method to read
  ahead for a call. The docs index reflects the updated call flow and voice pages.

- fe5dedc: Catalog systems and environments get full-page editors instead of dialogs.

  - **New system** (`/systems/new`) is one page with Basics (name, description, the "one system, many environments" hint), Custom fields (with an inline preview of the `{{ system.metadata.<key> }}` expression each field is read as) and Ownership, and one **Add system** in a sticky save bar that lists what blocks the save and jumps to it. **Clone** opens the same page seeded from the source (`?cloneFrom=<id>`). Saving returns to the Systems configure mode, which offers "Add a health check" for the new system (`?created=<id>`).
  - A system is edited on its hub's **Settings** tab: the About section is now an inline form (name, description, custom fields) with one **Save changes** bar that appears once something changed and guards leaving with unsaved changes. A row's **Edit** in configure mode opens that tab.
  - Environments get `/systems/environments/new` (and `?cloneFrom=<id>`) and `/systems/environments/:environmentId`: Basics, Custom fields (with an `{{ environment.<key> }}` preview), Ownership when creating, Team access when editing, a GitOps lock banner and read-only page for managed environments, and a save summary naming how many attached systems read the fields. Saving returns to the Environments list.
  - The create, clone and edit routes sit under Systems and Environments in the breadcrumbs. `?configure=1&action=create` and the retired `/systems/config?action=create` now open the New system page.
  - `@checkstack/catalog-common`: new routes `createSystem`, `createEnvironment`, `editEnvironment`, and hrefs `catalogCreateSystemHref`, `catalogEditSystemHref`, `catalogCreateEnvironmentHref`, `catalogEditEnvironmentHref`, plus `CATALOG_CLONE_FROM_PARAM` and `CATALOG_CREATED_PARAM`. `catalogConfigureHref({ create: true })` now returns `/systems/new` and accepts `created`.
  - The AI docs index reflects the updated systems, environments and getting-started docs.

  Internal changes: `catalog-frontend` no longer has the internal `SystemEditor` and `EnvironmentEditor` dialogs, and `CustomFieldsEditor` takes `id` and `scope` (its own label and description moved to the editor section). `?configure=1&action=create` no longer opens a dialog; it redirects to `/systems/new`.

- fe5dedc: Regenerate the docs index: what each notification channel receives (What to send here), why a phone did not ring, and the `stage` and `defaultFilter` fields for plugin authors.
- fe5dedc: Regenerate the docs index for the new "Send alerts to Backstage" guide, the personal channel (`personal` hook) developer docs, the `thread.key` and `alertType` payload fields, and the Backstage upgrade notes.
- fe5dedc: Team channels and personal channel identities work together.

  - `NotificationStrategy` takes both address types: `NotificationStrategy<TConfig, TUserConfig, TLayoutConfig, TTeamAddress, TPersonalAddress>`. A strategy can declare `team` and `personal` side by side and serve people and teams through the same `send()`.
  - Backstage serves teams: a team channel's address is a Backstage group entity ref (`group:<namespace>/<name>`), and the picker searches the catalog's groups. Backstage delivers each alert and the verification code to every member's inbox.
  - Team delivery now passes `alertType` and `thread.key` on the payload like personal delivery, so channels with topics or in-place updates (Backstage `topic` and `scope`) behave the same for teams.
  - "Send me a code" during account linking can also deliver to a personal channel address (for example a Backstage user), but only one the person proved themselves by signing in or typing a code. Admin-vouched, imported or guessed addresses do not count.
  - Docs index regenerated for the Backstage team channel section and the combined strategy generics.

- fe5dedc: Regenerate the docs index for the multi-series chart, palette and display time zone documentation.
- fe5dedc: Regenerate the docs index for the updated health-check charts page (axes, units, Storybook coverage).
- fe5dedc: Regenerate the docs index for the network, Kubernetes and preset health check pages.
- fe5dedc: Regenerate the docs index for the satellite strategy readiness, browser image CI lane and Chromium pin documentation.
- fe5dedc: Regenerate the docs index for the new HTTP flow reference page, the HTTP health check additions (mTLS, body hash, body must not contain) and the multi-step collector notes.
- fe5dedc: Regenerate the docs index for the browser check guide, the browser check model reference and the script sandbox page.
- fe5dedc: Regenerate the docs index for the HTTP flow step editor instructions and the step editor developer guide additions (field renderer `onFormChange` and `secretNames`, the health check editor host).
- fe5dedc: Regenerate the docs index for the browser check editor pages (recording import review, element targets, Playwright check steps, test results, element picker) and the step editor and result viewer developer guides.
- fe5dedc: Regenerate the bundled docs index for the CI page's Node 26 setup.
- fe5dedc: Regenerate the bundled docs index for the new CI workflows page and the
  security-maintenance page's description of the shared Trivy scan.
- fe5dedc: Regenerate the docs index: the CI page explains when a check reuses an earlier green result.
- fe5dedc: The docs index reflects the error code for a missing `plugin` argument (CSP317), the guard for scaffolded plugins and the `doneText` toast in the frontend plugin guide.
- fe5dedc: The waiting sound of a call is easier to hear on a phone: as loud as the voice, in the middle of the range a phone line carries, and without long quiet gaps. The docs index of the assistant includes the updated description.
- fe5dedc: Confirm cards of hand-written assistant tools no longer show ids either. "Unknown <thing>" now only means that a record does not exist or you may not see it: records on later pages of a list are found, and a lookup that failed says that the name could not be loaded.

  Additive: `getTeamChannel` reads one team channel, `listPatterns` and `listAccountLinkRequests` accept `ids`, and `ai.names` supports `paging`, `partial` and `$ids`.

- fe5dedc: The assistant's confirm cards name records instead of showing their ids. This covers every write tool: a missing record, or one you may not read, reads "Unknown <thing>". Incidents are named by reference and title, also in pickers and team grants.

  A plugin can declare `ai.names` on a write procedure for id fields the platform cannot name by itself.

- fe5dedc: Docs index reflects the owned-registry, qualified-id and connection-test documentation.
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

- fe5dedc: Regenerate the docs index: contributed triage issue kinds, slot metadata gates, one duration formatter, the folded health-check quick start, audience sink resource types and the dependency-direction classification.
- fe5dedc: The automation definition column is typed from `AutomationDefinition`, so no cast erases it, and the definition upgrade writes only a definition that validates (a row that does not is logged and left unchanged). `@checkstack/common` adds `toRecord`, which replaces every `as unknown as Record<string, unknown>` cast.
- fe5dedc: Docs now match the code, and the AI docs index reflects them: the GitOps pages list the registered kinds (Environment, Group and Automation, no `View`) and no longer claim webhook-triggered sync; the script sandbox page names `fail` as the default `onUnavailable`, describes the metadata block as a default-on toggle and lists every rootless egress host requirement; the Docker, Docker Compose and Kubernetes installation guides carry the seccomp profile and `/proc` unmask the sandbox needs; the first health check guide quotes the real default thresholds (degraded after 2 failed runs, unhealthy after 5); the status page and AI propose/apply pages describe the one status rule and readable confirm cards.

  The sandbox no longer offers the rootless egress path on a host without `/dev/net/tun` (Docker's default), so an allow-listed script run reports the unenforceable layer instead of failing at spawn.

- fe5dedc: A public status page shows one overall verdict. The page header and the banner widget now use the same rollup (`rollupOverallStatus`) and the same words, and a page with a banner widget no longer shows a second, different banner above it (it said "Major outage" over "Partial system outage").

  Messages that tell you where a page is now name real settings pages: the API reference and the OpenAPI description point to Settings > Teams and access > Applications, the sandbox readiness hint to Settings > Script packages > Sandbox. `check:docs-ui-paths` now also checks such locations in source text. The docs index reflects the updated status page and UI guard docs.

- fe5dedc: Regenerate the docs index for the host compatibility (`checkstack.engines`) and doctor `compatibility` / `shared-deps` documentation.
- fe5dedc: Regenerate the docs index for the persona testing section of the frontend testing guide (gate matrix, Playwright persona fixtures).
- fe5dedc: Regenerate the docs index for the new wall links guide and the dashboard wall snapshots developer page.
- fe5dedc: Regenerate the docs index: the integration system and integration events pages now describe automation-based delivery (providers, connections and automation actions), the filter extension point is documented as `register(...)`, the chat page documents `decideToolDisposition` and archive-only conversations, and the upgrade guide lists the removed catalog views, `getSystemGroupIds` and `trigger.eventId` alias.
- fe5dedc: Regenerate the docs index: the theming page no longer lists the removed density tokens, routing no longer mentions `usePluginRoute`, the health-check charts page no longer lists `RequestWaterfall`, the forms page documents `useLocalResourceSource`, and the UI guards page describes story coverage without an allowlist and typechecked stories.
- fe5dedc: Regenerate the docs index: pages that described removed APIs now match the code (integrations, notification strategies, extension points, testing utilities, anomaly detection, status page URLs), source links point at GitHub, and the CI, settings form, tour and SDK guard pages describe the current checks.
- fe5dedc: Register resources with `env.registerResource`: the access rules, the resource resolver and the inheritance edge are declared together, and the read rule id of a resolver is derived instead of repeated. No behaviour change; persisted rule ids, resource types and grants are identical. Catalog group and environment resolvers now also carry a read rule id.
- fe5dedc: Regenerate the docs index for the `defineResource` / `registerResource` access documentation.
- fe5dedc: Regenerate the docs index for the dev-server page: dev personas (`--as`) and the embedded Postgres fallback.
- fe5dedc: Developer tools (API reference and Kind registry) now sit in the personal settings section next to API tokens instead of the admin-only Platform section, since every signed-in user can open them. The URL `/settings/developer` is unchanged. The docs index reflects the new location.
- fe5dedc: Regenerate the docs index for the access-gating page, which now documents `AccessApiReady`.
- fe5dedc: Regenerate the AI assistant docs index: the slimmed account menu and where Show tips again now lives, side panels staying open across navigation, 1.0 semver and scaling statements, log/metric/trace streams in the overview, shell health-check exit codes as assertable metrics, the real public REST procedure names, trace deep links and the RLAC `instanceAccess` examples.
- fe5dedc: Regenerate the docs index for the new Container images page (the four server and satellite images, with and without a browser) and the browser image notes on the Docker, Docker Compose, Kubernetes, satellite and browser-check pages.
- fe5dedc: Regenerate the docs index for the Home section `fallback` and the shell gate that now waits for bundled plugins and access facts.
- fe5dedc: The docs index covers the AppArmor setting of the script sandbox in the installation, satellite and browser check guides.
- fe5dedc: The assistant's docs search knows how to put controls side by side in a form or filter row.
- fe5dedc: The assistant's docs search knows how the app refreshes a list that was still loading when its data changed.
- fe5dedc: Update the docs index: the CI page names the test that keeps a public package from staying on 0.x in the 1.0 release.
- fe5dedc: Regenerate the docs index for the new "Form layout" page and the updated "Forms and fields" page.
- fe5dedc: Regenerate the docs index for the new information architecture pages (information architecture, IA route migration guide, rewritten frontend routing page) and the updated app URLs across the user and developer guides.
- fe5dedc: Regenerate the docs index for the system hub live updates, secret usage indexing and health-check change log docs.
- fe5dedc: Regenerate the docs index for the renamed lucide icon in the information-architecture guide.
- fe5dedc: Regenerate the docs index for the navigation docs sweep. User and developer docs now describe the redesigned app: the six sidebar areas and the Settings sections, the Systems table with Configure mode, the system page tabs, Home triage, the Signals explorer and the new `/settings/...` addresses, in place of the old sidebar groups, catalog pages and URLs. New pages: a glossary of object names (`user-guide/reference/glossary`), a map of old to new locations (`user-guide/reference/navigation-changes`) and the global scope API (`developer-guide/frontend/global-scope`). The upgrading guide gains an old to new location map.
- fe5dedc: The docs index now reflects the on-call pages in their new words: on-call alerts, steps of an escalation policy, reading a schedule from another tool and sending alerts to one.
- fe5dedc: Regenerate the docs index for the platform-frontend dependency inversion: the plugin-system page's new "The same rule in the frontend" section, the status-page "Builder scope pickers" section, the automation `AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER` note, and the updated Assistant Memories button wiring.
- fe5dedc: Regenerate the bundled docs index for the new "Compatibility check in CI" section of the plugin distribution guide.
- fe5dedc: The docs index covers how an integration provider marks the address its credentials are sent to.
- fe5dedc: The assistant's docs search knows the updated examples for integration providers and on-call schedule providers.
- fe5dedc: Regenerate the docs index: the upgrade guide, capabilities page and API versioning page no longer mention the removed `createRole` / `updateRole` procedures and document the v1 deprecation guard.
- fe5dedc: Regenerate the docs index for the settings and secrets work: the new "Settings descriptors" developer page, the new "Personal access tokens" reference page, the Secrets platform page's team ownership, rotation policy and "Reporting secret references" sections, the "Managing named secrets" section of the secret encryption reference, and the updated Secrets location on the GitOps concept page.
- fe5dedc: Regenerate the docs index: the settings developer guide now explains that sub-routes of a settings page keep their own title in `SettingsPageLayout`.
- fe5dedc: The docs search index covers the speaking speed of voices and the `speedRange` of text to speech engines.
- fe5dedc: Regenerate the docs index for the system hub: the new "System hub" developer page (situation and activity reads, merge rules, contributing a source, live updates, the health-check change log, the frontend slot contract), the system hub slots in the frontend extension points page, the system page section in "Systems and groups", `INC-<n>` references in "Incidents" and the configuration change log in "Health checks".
- fe5dedc: The assistant's docs search knows the touch size classes for small controls and standalone links.
- fe5dedc: Regenerate the docs index for the UI guards work: the new "UI guards" developer page (Porcelain style lint and budget, story coverage, Storybook render and accessibility checks, docs UI-location check), the `@checkstack/eslint-plugin` setup note for plugin authors, the performance page's pointer to the Porcelain rule, and the corrected notification link example path (`/catalog/system/...`).
- fe5dedc: Regenerate the docs index: the extension catalog is split into per-plugin parts and per-kind listings so no page exceeds the index's size budget, the settings page docs describe `createAction`, and the disclosure docs describe the clickable-element rule and the sidebar group toggles.
- fe5dedc: Regenerate the docs index for the interface preferences: the performance page's new "When isLowPower is true" section (Reduce motion or the OS setting, no FPS probe), the theming page's "Interface preferences: density and reduce motion" section, and the reduce-motion wording in the list-states and extension-points pages.
- fe5dedc: The assistant's docs index reflects the corrected developer documentation: every page of the developer guide was checked against the 1.0 code, with new pages for the internals, test examples and a table of all config schema markers.
- fe5dedc: Regenerate the docs index for the developer guide pass before 1.0: every code block compiles against the current API, the contribution index covers every slot and extension point, access rules have their real ids, and the plugin API overview replaces the old upgrade page. The upgrade guide names the bugs of earlier versions that 1.0 fixes.
- fe5dedc: Regenerate the docs index for the new release-candidates section of the CI docs.
- fe5dedc: Docs index: routing guide explains sharing one `load` between routes that render the same page.
- fe5dedc: Refresh the documentation index: the sidebar has seven areas (the upgrade and navigation pages said six), the upgrade rewrites an untouched default call flow, and write tools can declare how their confirm card names records.
- fe5dedc: Regenerate the docs index for the plugin-author guide "Upgrading to 1.0 for plugin authors" (what a plugin looks like in 1.0) and the trimmed operator upgrade page.
- fe5dedc: The assistant's documentation search knows the 1.0 plugin API for reads and writes, API factories, sign-in providers and the signed-in user.
- fe5dedc: `RealUser` declares every field it has. It used to accept any property, so a misspelled `user.accessRule` compiled as `unknown` and read as "not set" in authorization code. The one thing the platform kept in undeclared properties, which token signed a request in, is now the typed field `credential`.

  BREAKING CHANGES:

  - `RealUser` has no index signature. Reading or setting a field it does not declare is a type error, and the user record's other columns (`image`, `emailVerified`, `createdAt`, `updatedAt`) are no longer on the principal.
  - `principal.viaOAuthToken` is `principal.credential?.kind === "oauth-token"` (with the granted `scopes`), and `principal.personalAccessTokenId` is the `tokenId` of `{ kind: "personal-access-token" }`.
  - `MCP_WRITE_TOOLS_MARKER` is removed from `@checkstack/auth-common`. Use `writeToolsLevelFromScopes(credential.scopes)`.

- fe5dedc: The assistant's documentation index covers the rewritten pages about stored configs, secrets, services, versioned configs and renaming a plugin.
- fe5dedc: Secrets are protected wherever a config schema puts them.

  SECURITY: a secret below the top level of a stored config, or behind an `.optional()` or `.default()` group, could be stored in the clear and returned by reads. In shipped plugins this affected the custom CA certificate of the LDAP sign-in method (`tlsOptions.ca`), a legacy Vault credential in the settings of the secrets platform, and the pre-migration backup of integration connections, which held whole configs with their credentials in the clear.

  One walk now encrypts, decrypts, redacts, merges and lists the secrets of every stored config, in nested objects, arrays, records, tuples, unions, intersections, pipes and every wrapper. It fails closed: a value that does not fit its schema is left out of a read and refused by a write.

  What happens on upgrade: nothing has to be entered or saved again. Values stored in the clear keep working and are encrypted in place shortly after the start (ten minutes later, so pods of the previous version keep working during a rolling upgrade). Backups of integration connections are encrypted at the start and deleted with their connection.

  An array item keeps its secret when it has the same `id` or is unchanged. Otherwise the save asks for the value again instead of guessing: one item's secret is never attached to another. Switching a sign-in type or another variant asks again, too.

  BREAKING CHANGES:

  - `@checkstack/common`: `secretFieldNames` is removed. Use `topLevelSecretFields({ schema, label })`, which refuses a nested secret, or `secretSchemaPaths(schema)`.
  - `@checkstack/backend-api`: `storedSecretFieldsOf` returns dotted paths (`auth.password`, `hooks.0.token`), not only top-level names. `ConfigService.set` takes `complete: true` to store data as given; without it an unclear secret throws a `SecretReentryError`. `ConfigService` implementations (test doubles) should use `createMemoryConfig` from `@checkstack/test-utils-backend`.
  - `@checkstack/secrets-backend`: `mergeSecretFields` and `listPopulatedSecretKeys` are removed. Use `mergeConfigSecrets` and `storedSecretFieldsOf` from `@checkstack/backend-api`.
  - `@checkstack/auth-backend-api`: `mergeStoredSecrets` is removed. Use `mergeConfigSecrets({ schema, incoming, stored })` from `@checkstack/backend-api`.

- fe5dedc: The assistant's docs index reflects the reworked plugin guides: developing plugins in isolation, the first plugin tutorial, plugin families, the plugin doctor, plugin distribution, database schema, and backend and frontend testing.
- fe5dedc: A new plugin always gets one copy of what it shares with the platform.

  `react`, `react-dom`, `react-router` and `@tanstack/react-query` are peer dependencies with a caret range now, instead of dependencies pinned to one version. A plugin that installed a newer React 19 got a second copy, and its first test failed with "Invalid hook call". The `@orpc/*` and `better-auth` packages are pinned to the exact version the platform is tested with, so a new release of one of them cannot break new plugins.

  For plugin authors: scaffolded plugins need no change. A package that imported React without declaring it has to add it to its own dependencies.

- fe5dedc: The docs index reflects the new "Automation needs attention" problem kind and the batched settings read in the config service guide.
- fe5dedc: Regenerate the docs index for the Home page docs (the "Home" title and open problems a guest or a team member without a system sees).
- fe5dedc: Polish the remaining editor and dialog error handling.

  - `SchemaForm` takes an optional `formId`, set as the `id` of its `<form>`. A submit button outside the form (a dialog footer with `saveBar="none"`) submits it with `<Button type="submit" form={formId}>`, running the form's validation, and Enter in a single-line field submits as in any form.
  - The shared create-stream dialog (log, metric and trace streams) submits through `formId` instead of a manual Enter handler.
  - Adding a user no longer shows a failure toast on top of the inline error in the dialog.
  - Rotating a secret and saving its rotation policy show a failure inside the dialog instead of a toast; the error clears when the dialog closes.
  - The GitOps provider editor's blockers jump to the nested field that is invalid (or its nearest rendered parent) instead of the top-level field.
  - The docs index reflects the `formId` note on the forms and fields page.

- fe5dedc: Regenerate the docs index for the instance-scope embed widgets and the Backstage overview page documentation.
- fe5dedc: Regenerate the docs index for the automation docs that now describe how structured conditions are explained part by part.
- fe5dedc: Regenerate the bundled docs index for the extensibility 1.0 contract freeze: the new `*-backend-api` contract packages and the dependency-direction table, the health-check strategy and collector contract, the reshaped GitOps, AI, problems, triage, automation, status-page, secrets, storage, queue, cache, outbound-proxy and voice extension points, qualified ids, open flow node types and the regenerated extension catalog.
- fe5dedc: Add the "Extending Checkstack" guidance section that points the assistant at the generated extension catalog (every frontend slot and backend extension point), and refresh the bundled docs index with the new catalog pages under `developer-guide/reference/extension-catalog`.
- fe5dedc: Regenerate the docs index for the new "Forms and fields" developer guide and the updated options-resolver, resource picker and automation picker documentation.
- fe5dedc: The docs index reflects the new words for the health of a system, the name of the logs, metrics and traces tab, `latestInstanceFor` of an automation outcome and `nameSchedules` of a worker.
- fe5dedc: The docs index reflects the pages on team channels, the navigation structure, tab counts and the way back from a closed page.
- fe5dedc: The progress bar of a file move has a name for screen readers, the section links of the GitOps file reference are easier to hit, and the instructions for AI clients fit their size limit again.
- fe5dedc: Regenerate the docs index: the metered AI action, the CPU quota and per-instance speech status, and the on-call policy warning pages, and two page descriptions whose YAML frontmatter was invalid. It also reflects the wording of health check notifications ("is down" instead of "is unhealthy") and what the Viewer role shows.
- fe5dedc: Home, embeds and the health check editor say a status in the same words as the rest of the app.

  - The folded Reliability section on Home says "2 SLOs missed" for missed SLOs. It called them "at risk", next to rows and problems that said missed.
  - Its maintenance count reads "2 maintenance windows", counts every window and not only the two it lists, and says when a window starts with the same rounding as the task list. One window read "in 1 h" and "in 2 h" on the same page.
  - A failing check on Home reads "Down from Frankfurt (1 of 2 locations)", not "Unhealthy from ...".
  - Embedded widgets show a check as Up or Down and a run as Passed or Failed.
  - The summary of a health check draft, also in the assistant's confirm card, says "a run fails unless ..." and "Down at 5 failed runs", and "an LDAP directory check".
  - The badge of a system in a running maintenance window says "Maintenance", as its status does.
  - The documentation index follows the changed pages.

- fe5dedc: A run "passes" everywhere, and a failing scrape target says so first.

  - The overview of a system's checks reads "25/25 passed", and a failed run is compared with the "last good run". Both said "healthy", next to a list that calls the same runs "Passed".
  - The problem of a scrape target reads "Scrape target failing: checkout-api:9100 (metric stream Checkout API metrics)". Before, "is failing" came last and was cut off in lists.
  - The help text of an SLO's period and of the SSH host key read as sentences, without stray backticks.
  - The docs index of the AI assistant reflects the changed button name.
  - "Runs of" a health check has one way back: the page showed "Back to the health check" below a link with the same target.

- fe5dedc: Fix slow regular expressions on user- and config-supplied input (CodeQL js/polynomial-redos). `@checkstack/common` exports `trimTrailingSlashes`, a linear replacement for `value.replace(/\/+$/, "")`, now used everywhere that pattern was. `stripUnsafeMarkdownLinks` in notification-backend parses links with a linear scanner instead of a backtracking regex, with the same results.
- fe5dedc: Settings > Following links each item to its page and gives every row the full Follow menu (alert types, importance, mute, unfollow) instead of a lone Unfollow / Unmute button. Rows are grouped under plural headings ("Systems", "Health checks"), names sorted.

  A notification target may declare `linkOf: (resourceKey) => path`; it is stored as a template (new nullable `link_template` column) and returned as `href` by `listMyFollows`. Every built-in target declares one. The docs index is regenerated for the updated follows pages.

- fe5dedc: Regenerate the docs index for the move from notification subscriptions to follows: the new "Follows and alert types" developer page, the Following section of the notifications concepts page, the upgrade note, and the updated guides, troubleshooting and extension catalog pages.
- fe5dedc: Regenerate the bundled docs index for the wall link re-validation, the per-client limit, the picker and the triage sweep.
- fe5dedc: Regenerate the docs index for the wall-link docs updates (dashboard wall links in the settings reference, empty dashboard picker behaviour).
- fe5dedc: Docs index: the automations concept page describes the labelled concurrency pickers and the duration inputs of the automation editor.
- fe5dedc: Finish the form refactor wave. The `maintenance.add_update` status change, `dependency.create` impact, `catalog.update_metadata` strategy and `notification.send` importance automation configs now carry enum labels, and `maintenance.set_system` edits its window length with the duration input (stored in minutes as before). `@checkstack/maintenance-common` exports `MAINTENANCE_STATUS_LABELS`. The form guards are strict (no baseline) and also audit actions registered after plugins are ready. The AI docs index reflects the updated forms and fields guide (settings pages, hand-built forms, GitOps specs derived from forms, and the guard list).
- fe5dedc: Config forms show labelled choices for the AI model family, DNS record type, HTTP authentication and method, Redis command and the SNMP version, security level and protocols, and duration inputs for the AI spend cap window, the in-memory cache sweep and queue heartbeat intervals and the webhook timeout. Stored values are unchanged. The settings developer guide now describes the `SettingsForm` hints, deep links and guards.
- fe5dedc: Regenerate the docs index for the gated-read docs: "Query error vs empty" (list states), reads in access gating, declaring what a contribution reads (extension points), the read guards (UI guards) and the updated read examples across the developer guide.
- fe5dedc: Regenerate the docs index for the testing docs: the opt-in test lanes the integration job runs (network e2e, load guards, satellite telemetry, MCP conformance, external plugin install, script sandbox), the guard that every gated test runs in CI, and the rule that shell components remount when the access API is swapped in.
- fe5dedc: The docs search index covers German call flows, the German voice and the multilingual speech models.
- fe5dedc: Regenerate the docs index for the rewritten GitOps kind reference and entity kinds pages.
- fe5dedc: The GitOps provider editor is now a full page instead of a dialog: Settings > GitOps > New provider (`/settings/gitops/provider/new`) and the provider's own page (`/settings/gitops/provider/:providerId`), declared as `gitopsRoutes.routes.providerCreate` / `providerEdit` sub-routes gated on `createProvider` / `updateProvider`. "Add provider", the empty state's "Add Git provider" and the row's "Edit provider" navigate there.

  The page is reorganized by task: the provider type comes first as cards with the host's logo (locked when editing), then the type's own form sections (for GitHub and GitLab: Repository, Access, Sync) each get their own collapsible card with a one-line summary (a secret only reads "stored" or "set"). One sticky save bar says what the save does, lists every blocker with a jump link (Save jumps to the first instead of saving), offers Discard and Cancel, and supports Ctrl/Cmd+S; leaving with unsaved changes asks first. After a save the page returns to the providers list.

  Internal change: the internal `ProviderEditor` dialog component is removed (it was not exported from the package).

  The docs index now reflects the updated GitOps quickstart (the provider editor page).

- fe5dedc: Regenerate the docs index for the GitOps documentation on provider ownership and conflicts, sync locking, the provenance read filter, enforced reference kinds, collector entry ids, Automation validation and the rule that kinds write through their domain service.
- fe5dedc: Regenerate the docs index for the GitOps pages: `apiVersion: checkstack.dev/v1`, kind namespaces, references that name their `apiVersion`, and the deprecated spelling.
- fe5dedc: End active AI chat streams cleanly on a graceful backend shutdown: each stream gets a final "server restarting" event and `[DONE]` instead of being cut after the request drain. Also stop the proposal-expiry sweep timer.
- fe5dedc: Home's existing sections move to the new bands. Queue lag is now a warning chip in the verdict bar ("Queue lag · 1,204 pending", filled by the queue plugin) instead of a banner; the dashboards plugin no longer renders it. Announcements, the welcome tour and the pinned dashboards are lower-band sections that fold to one line while Home is red and can be hidden from Customize home. The docs index reflects the rewritten Home pages.
- fe5dedc: Regenerate the docs index for the health check pages on check-level defaults with per-system overrides, the GitOps `assignmentDefaults` reference and strategy templates.
- fe5dedc: Regenerate the docs index for the health-check recovery time, health-check problems, the system Problems tab and registering problem kinds from `init()`.
- fe5dedc: Regenerate the docs index for the health-check problem story, the required `symptom` on assertable fields, the required strategy `category` and the health-check display-name namespaces.
- fe5dedc: Regenerate the docs index for the health check editor, HTTP plugin, script check and automation validation docs.
- fe5dedc: Regenerate the docs index for the health check quick start, the Settings > Platform > Health checks page, the anomaly sections in the health check editor and the new editor extension slots.
- fe5dedc: Docs index: the health checks concept page now describes the rule editor (groups, severity, Optional, Compare as, live verdicts, validation timing, JSON body rules), the result viewer guide documents the pick popover (`describePick`, Shift+click / Shift+Enter) and its keyboard model, and the collectors guide says the rule editor reads the result contract.
- fe5dedc: The docs search index reflects the updated description of run history aggregation.
- fe5dedc: Regenerate the docs index: Home's expanded row no longer repeats the primary button, and a row you opened or closed keeps its state across refreshes.
- fe5dedc: Regenerate the docs index for the Home one-status fix and the triage labels wording (the capability references now read "View problems" and "Acknowledge problems").
- fe5dedc: Regenerate the docs index for pinning dashboards to Home (system dashboards "Pin dashboards to Home", catalog and dashboards, the dashboards developer guide, the 1.0 upgrade notes and navigation changes).
- fe5dedc: Regenerate the docs index for the Home problems wording (the tour chapter example now says "problems").
- fe5dedc: Regenerate the docs index for the Home section frame (`SectionCard`) documentation in the frontend extension points guide.
- fe5dedc: Regenerate the docs index for the Home triage table (summary filters, expandable rows, the `TriageSummarySlot` / `TriageGroupActionsSlot` / `TriageGroupDetailSlot` slots) and the Home preferences without a saved view.
- fe5dedc: Regenerate the bundled docs index for the Home view `accessRule` docs.
- fe5dedc: Regenerate the docs search index for the new Hooks reference page and the per-plugin hook and lifecycle sections.
- fe5dedc: Incidents are now reported and edited on a full-page editor instead of a dialog.

  - New routes `incidentRoutes.routes.create` (`/incidents/new`, under the Incidents list) and `incidentRoutes.routes.edit` (`/incidents/:incidentId/edit`, under the incident, so the breadcrumbs read Incidents > incident > Edit). The create route is gated on `createIncident`, the edit route on `updateIncident`.
  - The editor groups the fields by what a responder decides first: What happened (title, severity, description), Affected systems (systems and their health while the incident is open), Notifications (suppression) and Ownership (create only). Severity and the health override are now segmented choices with a live explanation, sections collapse to a one-line summary, and one sticky save bar lists what blocks the save and jumps to it (Ctrl/Cmd+S saves).
  - Every entry point navigates to the editor: "Report incident" on the list (pre-selecting the list's system filter), the row's Edit action, a new Edit button on the incident page, "Declare incident" on a system, "Open incident" on a problem (title, severity, system and the linked problem travel as `?system=`, `?title=`, `?severity=`, `?problem=`), and the command palette's "Create incident". Old `/incidents?action=create[&system=]` links forward to `/incidents/new`.
  - Saving a new incident opens it (replacing the editor in history); saving an edit returns to the incident. Cancel goes back where you came from and asks before discarding changes.
  - The `IncidentEditor` dialog component was removed (it was internal to the package).

  The AI assistant's docs index reflects the updated incident guides (open and resolve an incident, silence alerts, the incidents concept page and the command palette guide).

- fe5dedc: Regenerate the docs index for the `instanceAccess` union, `listFilter` and `rule.qualifiedId` documentation, and read `qualifiedId` instead of `qualifyAccessRuleId` in the AI tools.
- fe5dedc: Integration connections are created and edited on a full page instead of a dialog: `/settings/integrations/:providerId/new` and `/settings/integrations/:providerId/:connectionId` (`integrationRoutes.routes.connectionCreate` / `connectionEdit`, gated on `createConnection` / `updateConnection`), placed below the provider's connection list in the breadcrumbs (Integrations / Jira / Prod Jira). "New connection" and the row's "Edit" navigate there.

  The page has three sections: Connection (the name, with a hint to say where it points), the provider's settings (secrets stay blank to keep the stored value) and a new Test section. "Test connection" tries a new connection as drafted without saving it (`testProviderConnection`); while a stored secret is kept it tests the saved connection and says when your unsaved changes are not covered. The sticky save bar lists every blocker with a jump link instead of a silently disabled button, supports Ctrl/Cmd+S, and asks before leaving with unsaved changes. Server field errors still show inline. After a save the page returns to the connection list.

  `@checkstack/common`: a settings sub-route can name another sub-route as its breadcrumb `parent` (declared before it), so a full-page editor sits below the list it edits.

  The docs index now reflects the updated integrations concept page and the settings sub-route `parent` option.

- fe5dedc: Regenerate the AI docs index for the integration-lane guide's new section on building test tables from real migrations and `withTestDb`'s `openPool()`.
- fe5dedc: Regenerate the docs index for the prop names of the UI kit: the rules on the UI kit page, the old-to-new table in the 1.0 upgrade guide and the updated examples.
- fe5dedc: Regenerate the docs index: the Kubernetes guide and the example Deployment set `hostUsers: false`, without which current Kubernetes versions reject them.
- fe5dedc: The instructions an MCP client receives fit its limit of 4096 characters again, so the last task guides are no longer cut off. The API description of `testAdapter` has a one-line summary.
- fe5dedc: The assistant's docs index has the updated pages about status pages, SLOs, satellites, secrets and problem kinds.
- fe5dedc: Regenerate the docs index for linking problems from the `incident.create` automation action, the atomic verification code rate limits, the four messages of a flapping problem, and extension point examples that contribute from `init`.
- fe5dedc: Regenerate the docs index: the name "Search statistics", the surfaces of `DataTable`, `SectionCardError`, and the guards of the settings pages.
- fe5dedc: Regenerate the docs index for the per-check visibility note on system-gated health status reads (teams guide).
- fe5dedc: Regenerate the docs index for the team channel edit, quiet hours, digests and channel pickers, problem automation triggers, SLO availability evidence, evidence renderer tests, bounded `deferProblemKind`, scale-safe satellite offline detection, the health checks intro and the 1.0 upgrade notes (problems, anomaly alerts, SAML NameID, recovery time, parent-governed team channel targets).
- fe5dedc: Regenerate the docs index for the updated automation upgrade notes, triage access model, result viewer, Storybook accessibility check and strategy diagram docs.
- fe5dedc: Regenerate the docs index: the connect sign-in methods guide now explains that the waiting browser shows "This request was declined" after "This wasn't me" or an administrator denial.
- fe5dedc: Regenerate the docs index for approving account link requests with a code. Updated pages: the connect sign-in methods guide, verification codes, custom auth plugins, the upgrading notes and the auth extension catalog.
- fe5dedc: Regenerate the docs index for the new "Alert when a log pattern appears" guide and the updated Signals explorer and log stream pages.
- fe5dedc: Regenerate the docs index: the Docker guide checks a running instance at `/.checkstack/ready`, and the FAQ explains how to set a new administrator password in the database and how to take the access of an account away without deleting it, including the secrets of API applications the person may know.
- fe5dedc: The docs index covers how webhook addresses are stored and who may finish connecting a notification account.
- fe5dedc: The docs search index covers the origin check of custom sign-in plugins and of the signal WebSocket.
- fe5dedc: Scheduling and editing a maintenance window now happens on a full-page editor instead of a dialog: `/maintenance/new` (with `?system=<id>` to pre-select a system) and `/maintenance/<id>/edit`. `maintenanceRoutes` gains the `create` and `edit` routes (in the breadcrumbs under Maintenance and under the window). The page groups the fields into **What**, **When**, **Affected systems**, **Notifications** and (on create) **Ownership**, with one Save in a sticky save bar that lists what blocks the save and jumps to it, reads back what the save does, and supports Ctrl or Cmd + S. The **When** section keeps the duration chips and "moving the start keeps the duration", adds **Start now**, and previews the window in words (for example "Today 04:21 to 05:21 (1 hour)"). New windows default to the first quarter hour at least an hour out, lasting one hour. The maintenance page gains an **Edit** button for managers; the list's edit action, "Schedule maintenance" buttons, the system page action and the command palette command now navigate to the editor, and an old `/maintenance?action=create` link forwards to it. After a save the window's page opens.

  Internal changes: the `MaintenanceEditor` dialog component is removed (it was internal to `@checkstack/maintenance-frontend`), and `scheduleMaintenanceHref` is replaced by `scheduleMaintenancePath({ systemId? })`, which returns the editor route.

  The AI docs index reflects the updated maintenance guides (schedule a maintenance window, silence alerts, maintenances concept, UI tour).

- fe5dedc: Docs index regenerated: the MCP pages describe the per-connection write level (the admin setting is a ceiling, the user picks the level on the consent screen) and the write-level scopes.
- fe5dedc: Integrate the one-page health check editor with the team-scoped gating fixes.

  - The AI docs index reflects the merged health check editor and settings docs.
  - The provenance lock is never "loading" on a create page that has no entity yet.
  - Environment labels report loading until the access verdict is known.
  - The health checks list and landing stat read status only through the gated status query.

- fe5dedc: Regenerate the docs index for the result-viewer merge: collectors declare their assertable fields in the result contract (`defineCollectorResult`), and the runs viewer filters verdict and failing rule on the server.
- fe5dedc: Regenerate the docs index for the new "Full-height surfaces and safe areas" section of the app shell page.
- fe5dedc: Regenerated the docs index for the guidance on naming records and correcting problem wording.
- fe5dedc: Messages, lists, exports, automation templates and assistant answers no longer show a record's id when its name cannot be read; they say "Unknown system" (user, team, stream and so on) instead.
- fe5dedc: Regenerate the docs index for the natural voices (Kokoro, Kitten TTS), streaming synthesis, the clip cache, prerendering, normalization and pronunciations pages.
- fe5dedc: Regenerated the docs index for the guidance on keeping record ids out of messages and on the `notFound` wording.
- fe5dedc: Messages no longer show a record's id. Errors, dry-run summaries and confirm cards say the record's name where it is at hand, and else say it without the id ("This system no longer exists."). The id stays in the error's `data` or `cause` and in log lines.

  - `notFound({ what, id })` now reads "This <what> no longer exists." and carries `data: { id }`.
  - A dependency that would close a circle reports the systems as `data.systemIds` (`DependencyCycleErrorDataSchema`) instead of inside the message.
  - A maintenance window that an automation creates without a title is named after its system.
  - New: `noLongerExistsText({ thing })` in `@checkstack/common`.

- fe5dedc: Regenerate the docs index for the new "No raw ids in the UI" section of the UI guards page.
- fe5dedc: A procedure with no access rule no longer crashes a page. `resolveProcedureGate` threw for such procedures, so in rc.5 the system Checks tab ("Plugin contribution healthcheck.system-tab.checks failed to load") and the guest Home section crashed. It now returns a typed rule-less gate that every caller must handle, and the real access API agrees with the test persona API: a rule-less procedure admits every caller its userType admits, and a post-filtered read that needs sign-in no longer admits a guest.

  BREAKING CHANGES:

  - `resolveProcedureGate` and `resolveCallGate` return `ResolvedProcedureGate` (`ProcedureGate | NoRuleGate`) instead of throwing for a procedure with no access rule. Narrow on `kind === "noRule"` before reading `accessRule`.

- fe5dedc: Regenerate the docs index for the quiet hours, digests, acknowledge buttons and threaded notification pages.
- fe5dedc: Regenerate the bundled docs index for the updated notification channel and inbox documentation.
- fe5dedc: Server addresses of connections, channels and the Vault store are marked as
  destinations, so changing one asks for the saved secret again. A refused Vault
  save now says this at the credential field.
- fe5dedc: The description of the connection update says when a secret has to be given
  again. The docs index reflects the new notes about changed addresses and paused
  personal addresses.
- fe5dedc: Regenerate the docs index for the collector `describeInstance` guide: an old run's item is named from the CURRENT config through `resolveInstanceText` when the result lacks the value.
- fe5dedc: Refresh the docs index for the on-call pages on which problems a policy alerts for.
- fe5dedc: Regenerate the docs index for the new on-call pages (user guide concept and developer guide) and the updated Home and system page descriptions.
- fe5dedc: Regenerate the docs index for the on-call documentation: service key authorization, acknowledging a page you were paged on, policy warnings and editing a mirrored schedule.
- fe5dedc: The docs index now includes the guide "Connect GoAlert schedules to on-call", the developer page "Writing an on-call schedule provider" and the on-call updates for mirrored schedules and user mapping.
- fe5dedc: Regenerate the docs index for paging and escalation, responders, page urgency and the notification, problems and triage developer pages.
- fe5dedc: Docs index regenerated content for the on-call provider contracts: the reshaped schedule provider guide, the new paging-sync provider guide and the user guide for mirroring pages to an incident system.
- fe5dedc: Regenerate the bundled docs index for the one-status-per-system model documented in the status model and triage pages.
- fe5dedc: Regenerate the docs index for the per-attached-system policy warnings (developer guide) and the speech recognition CPU limit and instance list wording (user guide).
- fe5dedc: Regenerate the docs index: the "Running in a corporate network" guide, the outbound network developer reference, and the updated updates and outbound proxy guide.
- fe5dedc: Following a link in the notification bell now closes it. On a phone the bell covers the whole screen, so the page changed behind it and you could not tell that you had moved.

  The same fix applies to every dialog, sheet, popover and menu: when the app goes to another page (a link, a button, the browser's Back), an open overlay closes. It also closes when you tap a link to the page you are already on. Filters and tabs inside it, links that open a new tab and external links leave it open. `Dialog`, `Sheet` and `Popover` take `closeOnNavigate={false}` for the rare overlay whose open state is part of the address.

  The developer docs describe the behavior, and the assistant's docs index reflects it.

- fe5dedc: Regenerate the docs index for the rewritten plugin-author guides (backend and frontend plugin development, contributing, packages vs plugins, plugin distribution and plugin system architecture).
- fe5dedc: Docs: the Backstage interface page lists the default embed widgets per surface and documents the annotation link's readable `source` / `sourceUrl`.
- fe5dedc: Regenerate the docs index for the new Home user-guide page (triage list, scopes, acknowledge, snooze, tasks, Dashboard view), the `HomeViewSlot` developer docs, the triage frontend section and the favicon source change.
- fe5dedc: Regenerate the docs index for the user guide pages on health checks, SLOs, anomalies, incidents, maintenance, status pages and the UI tour.
- fe5dedc: Regenerate the bundled docs index for the new Signals explorer pages (user guide concept and developer guide frontend page), and the updated system dashboards (ad-hoc queries, wall mode), navigating the app, log and metric streams, dashboards developer, and logstream / metricstream / tracestream backend pages (multi-stream reads).
- fe5dedc: Regenerate the docs index for the Signals explorer follow-ups (linked-pattern panel, tab counts, lazy filter options, grouped severity reads).
- fe5dedc: Regenerate the docs index for the settings pages: the new Settings pages user reference, the extended settings descriptor author guide (frontend registration, contributed sections, old URLs), the Queue and cache settings page, and updated UI locations for GitOps, satellites, notifications and access.
- fe5dedc: Regenerate the docs index for the status page "Link colour" note (brand colour = link colour) and the Porcelain email layout notes in the notification strategies guide (ink header, outlined importance label, cobalt links, ink button, `EMAIL_COLORS`).
- fe5dedc: Regenerate the bundled docs index for the updated Backstage integration pages
  (the annotation-link reporter and the home-widget identity resolution).
- fe5dedc: Regenerate the bundled docs index for the findability telemetry reference page (what is collected, retention, how to turn it off), the findability events developer page, and the Settings > Platform page lists.
- fe5dedc: Regenerate the bundled docs index for the removal of the pre-hub system page slots, `HomePageSlot` and `pillToneStyles` from the developer guide.
- fe5dedc: Regenerate the docs index for the app shell scrolling contract (document scrolling below `lg`, the shell-scroll helper and the full-height page pattern).
- fe5dedc: Refresh the docs index: the "Phone calls are not working" problem and the failure classification of phone providers.
- fe5dedc: Regenerate the docs index for the plugin doctor and frontend plugin federation pages and the updated plugin distribution page.
- fe5dedc: Regenerate the docs index for the new defineHook, defineArtifactType, entity-driven trigger, meta.gitops and GitOps lock documentation.
- fe5dedc: Regenerate the docs index for the new plugin job, worker, clients, user-deletion, signal scope and mock RPC client documentation. The package also gains a dev dependency on `@checkstack/test-utils-backend` for its tests.
- fe5dedc: Regenerate the docs search index for the new "Write your first plugin" tutorial, the "How to contribute X" extension index, and the trimmed plugin-development reference page.
- fe5dedc: Consume the single `Gate` in the shell, palette and settings; regenerate the docs index for the updated plugin-authoring docs; scaffold templates use `gate` and `icon`.
- fe5dedc: Migrated to the unified `ConfigService` object signature, the `secret()` marker and the `{ id, label, config }` registry definition shape. Stored configs, secrets and registry ids are unchanged.
- fe5dedc: Regenerate the docs index for the registry and extension point pages (one `register` verb, `<owner>.<noun>` ids, dashboard blocks, queue and cache backend extension points).
- fe5dedc: Regenerate the docs index for the new frontend plugin shape (extension scope, `tour` and `mentions` fields, slot context stability).
- fe5dedc: Regenerate the docs index for the new Plugin UX hooks page and the updated query invalidation, list states, optimistic updates, extension points and 1.0 upgrade pages.
- fe5dedc: Plugin UX hooks. `useMutation` / `useGatedMutation` take `toast: { ok?, fail }` and every in-repo mutation toast uses it. `@checkstack/ui` adds `useConfirm` with `ConfirmProvider` (mounted once by the host), `useEditorForm` and `QueryBoundary`; confirmation dialogs, editor pages and list ladders across the frontends are migrated to them, and redundant same-plugin `refetch()` calls after mutations are removed. `@checkstack/catalog-common` adds `defineSystemTab` and `defineSystemTabSection`, and every system hub declares its tab from one typed query procedure with the read access derived from the contract (the dependencies tab is now gated by its query's read rule). `@checkstack/frontend-api` exports `createRegisteredContext`, the mutation feedback context and the typed query procedure helpers. `@checkstack/ui` also adds `withToast`, `useUnsavedChangesGuard` and the `QueryBoundary` `queries` / `idle` / `isMissing` props; `toast.fail` is optional. Nothing public was removed or changed incompatibly (additive only), so the bumps are minor. `DashboardView` (not exported from the package) loses its unused `deleting` prop.
- fe5dedc: Polish the small form dialogs so they read and behave alike: Add user, New application, Add secret (plus rotate and rotation policy), Add / Edit satellite and Rotate satellite token, the New log / metric / trace stream dialogs, New pattern, New dashboard and Dashboard settings, Add / Edit group, the AI skill editor, New wall link and Check an event.

  - Every dialog has a one-line description, labels tied to their inputs, helper text on non-obvious fields and focus on the first field.
  - The primary button names the action ("Create stream", "Add secret", "Create wall link", "Apply settings") and is disabled only while the request runs. Pressing it with something missing shows the reason inline next to the field instead of a dead button.
  - Enter submits (Ctrl or Cmd + Enter in the event checker's JSON box). Cancel is a ghost button left of the primary.
  - Server errors (a duplicate name, a refused create) show inside the dialog instead of only as a toast.
  - Dialogs whose height changes while open are pinned to the top (`anchor="top"`), and widths use the `size` prop.
  - The AI skill editor moved from an inline card at the top of the page into a dialog, so editing a skill from its details opens in place.
  - The three create-stream dialogs are now one shared dialog, so they look the same.

  The `@checkstack/ai-backend` docs index reflects the updated wall-link guide (the submit is now "Create wall link").

  BREAKING CHANGES:

  - `@checkstack/telemetry-frontend` no longer exports `CreateStreamForm` / `CreateStreamFormProps`. Use the new `CreateStreamDialog` (`CreateStreamDialogProps`), which renders the whole create dialog (title, owner team, details form, inline server error and footer) for a stream kind.

- fe5dedc: Regenerate the docs index for the theming page (Storybook accessibility baseline) and the removed `StatusIconChip` entry.
- fe5dedc: Tighten the "Finding tools" and "Investigating issues" prompt sections so the MCP instructions stay under the 4096-character client limit as new task guides are added. The guidance is unchanged.
- fe5dedc: Regenerated the docs index for the Automations tabs (Runs, Templates, Playground), the Assistant panel and its page context, and the new locations of Assistant memory and skills.
- fe5dedc: Regenerate the bundled docs index for the status model page (StatusIconChip deprecated, system state badges use StatusBadge).
- fe5dedc: Sentence-case the backend-registered display names that users see: automation trigger, action and event names ("Create incident", "System created"), health-check strategy, collector and chart metric names ("Avg response time"), access-rule descriptions, notification group titles and email action labels. The fallback label for an unannotated collector field is sentence case too. The public status page hero and status rows show the status as glyph plus word instead of a coloured stripe or tinted fill. A new unit test (`scripts/check-display-name-case.test.ts`) fails when a backend registers a Title Case display name.

  Upgrade notes (not a breaking change to any package API):

  - display text only; ids, keys and stored values are unchanged. Anything that matches on the old display text (for example automation action names such as "Create Incident", collector names or chart labels) must use the sentence-case text.

- fe5dedc: Regenerated the docs index for the Porcelain theming rewrite, the new status model page and the updated frontend performance guidance.
- fe5dedc: Regenerate the docs index for the Porcelain docs rework: the user and developer guides now describe the new sidebar, Settings sections, flat URLs, button names and design tokens, so the assistant's docs search returns the current UI.
- fe5dedc: Sentence-case the remaining Title Case UI labels (dialog titles, buttons, form labels, card titles, assertion operators, command palette titles, notification action labels, health-check strategy names for log, metric and trace streams) and update the docs, e2e specs and unit tests that match on them. The Satellites settings section is titled "Satellites" instead of "Fleet". Check-location wording is consistent ("location", not "vantage point"). The status-model docs list the values that stay neutral (plugin runtime and core, queue pending, audit moderate and low, announcement scheduled and expired, info and monitoring). The leftover grey-stripe comments are removed.

  BREAKING CHANGES:

  - `@checkstack/ui` no longer exports `neutralToneStyle` (it was unused and carried the grey `bg-border` accent stripe class). The health-check strategy display names are now "Log stream", "Metric stream" and "Trace stream".

- fe5dedc: Regenerate the bundled docs index for the new App shell (developer guide) and Navigating the app (user guide) pages, and the updated extension points, plugins, mentions and performance pages (shell slots replace the Navbar slots; new account menu order).
- fe5dedc: Regenerate the docs index: the UI guards page now says the Porcelain visual rules lint runs at `error` and drops the retired style budget section.
- fe5dedc: Porcelain visual sweep for dashboards.

  - Threshold colours render on the status scale: `ok` = up, `warn` = degraded, `down` = down, `info` = neutral, `primary` = ink, `muted` = muted ink. The editor labels them Up / Degraded / Down / Neutral / Ink / Muted. Stored values are unchanged.
  - Bar gauge display mode `gradient` (stored value kept) now renders **Segmented**: one flat segment per threshold band the value crosses, no blended gradient.
  - Values written in a threshold colour use the AA-safe `-text` status tokens; Stat background mode uses the matching on-fill foreground token instead of white.
  - Status and table status cells render with `StatusBadge` (glyph + word, via `dashboardStatusToKind`); the status tile's left stripe is gone. Log rows show a status glyph for error / warn levels instead of a coloured bar.
  - Dashboard cards and panels are flat (no shadow); the chart tooltip uses the floating-layer shadow, and the drag-to-zoom selection uses the selection (link) colour.
  - AI parity: the `building-dashboards` guidance, `dashboards.getBuildingBlocks` (new `thresholds` entry) and the threshold / bar gauge option schema descriptions describe thresholds as up / degraded / down / neutral and the bar gauge as segmented.
  - Docs: the system dashboards page describes the status threshold colours and segmented bar gauges; the AI docs index is regenerated.

- fe5dedc: Regenerated the docs index for the extended Porcelain visual rules (UI guards page).
- fe5dedc: Regenerate the docs index for the problem-based alert silencing (silence alerts guide, alert silencing developer page, incidents, maintenances, notifications and problems concepts) and for opening incidents from problems.
- fe5dedc: Regenerate the docs index for the new Problem kinds reference, the Open problems from automations guide, init registration and test helpers in the problems platform guide, and the problem flow on the satellite, anomaly, SLO, script package and Home pages.
- fe5dedc: Regenerated the docs index for the problems page note that the in-memory test harness stores report stories.
- fe5dedc: Regenerate the docs index for the stories of the platform problem kinds (queue, satellite, script packages, GitOps, automation, webhook).
- fe5dedc: Regenerate the docs index for the problem story contract (`report(story)`, `StoredText`, `diffStories`, story link resolvers and display-name namespaces) added to the problems platform page.
- fe5dedc: List the problem triggers (Problem opened, escalated, flapping, recovered, closed) on the Outcomes tab of the automation editor's Add trigger dialog, under Problems, instead of under Advanced: events.

  A trigger definition can now declare `pickerGroup: "outcomes"` (surfaced as the optional `TriggerInfo.pickerGroup` from `listTriggers`) so its plugin, not the editor, decides that a plain trigger belongs with the outcomes. Such a trigger is offered as a trigger only, never as a condition, and is hidden while a target is picked on the Outcomes tab. The docs search index reflects the updated automation, problems and extending-automation pages.

- fe5dedc: Regenerate the docs index for the new problems pages (developer guide and user guide concept) and the follow environments docs.
- fe5dedc: An automation that names something that does not exist is reported when you save it.

  - Saving refuses a template that can never resolve (an unknown trigger, step, artifact or variable) and warns about a field the trigger does not list. Before, the text was silently empty when the automation ran.
  - The health-check number trigger refuses a field that is not part of a check result, such as `p95LatencyMs`, which never fired. Use `latencyMs` or a collector value, or a condition on `health.system.p95_latency_ms`.
  - Automations you already have keep running, and can be edited even when they contain such a reference.
  - Health-check triggers now carry the system name, the check name and the environment, so `{{ trigger.payload.systemName }}` works.

  For plugin authors: a trigger can declare `validateConfig`, a numeric trigger `describeInvalidField`, and an entity trigger's `toPayload` may be async.

  BREAKING CHANGES:

  - `automation.createAutomation` and `automation.updateAutomation` answer the automation with an optional `warnings` list.
  - Declare every field your payload can carry in `payloadSchema`: a reference to an undeclared field is shown to the author as a warning.

- fe5dedc: The assistant's docs search covers the updated pages: access gates and team roles, the command palette, partial updates, checks when an automation is saved, delivery retries, sending signals to people who may read an object, and the current hook ids.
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

- fe5dedc: Regenerate the docs index for the new "Monitor cron jobs and scheduled tasks" guide and the push-strategy developer documentation.
- fe5dedc: Regenerate the docs index for the renamed source types (Send logs, Send metrics) and the renamed health check notification default.
- fe5dedc: Regenerated the docs index for the status page docs, which now say "address", "blocks" and "color".
- fe5dedc: Regenerate the docs index for the renamed findability settings.
- fe5dedc: The assistant's docs index reflects the American English copy sweep and the final QA wording changes.
- fe5dedc: The docs index reflects the American English spelling pass over the docs prose.
- fe5dedc: Second plain-language and layout pass: the call flow list names the owning team ("Team: Payments", "Default for Payments") and wraps long names, a call step that loops back to itself reads "Repeats this step" instead of drawing a box around the card, flow editor units sit beside their fields, the problem list is a card and the language switch is labelled, the On-call pages empty state offers to set up an escalation policy (the page and its menu entry are now "On-call pages"), skill chips say "Built-in" and what a skill is used by, the assistant's example prompts wrap on phones, the automation event data scrolls instead of clipping, and the Artifacts state filter matches the Runs filter.

  The voice provider settings view now lists which secret fields hold a stored value (`storedSecretFields`), so a fresh SIP provider no longer claims a password is already stored. The notifications inbox shows unread conversations next to the total, styles its action links as links and no longer paints the delete button red on every card.

- fe5dedc: Plain-language pass over automation, integrations, notifications, the assistant, on-call and voice, from the pre-release visual QA.

  - Phone providers (SIP, Twilio) and the OpenAI-compatible connection are grouped into sections with plain labels and help; protocol fields sit under "Advanced". Settings validation messages are plain sentences.
  - Notification channel setup shows the real Acknowledge button address with a Copy button instead of a plugin-id placeholder. Failed sends use one shared wording (`egressErrorText`), so a DNS or connection failure never reaches a person as `getaddrinfo ENOTFOUND`.
  - Email: the SMTP username is a plain field instead of a masked secret. A data migration (version 3) decrypts the stored username; nothing is lost. `@checkstack/backend-api` exports `withDecryptedField` for such migrations.
  - Automation run detail: readable timestamps, no `trigger.payload` or step-id jargon, a breadcrumb that names the automation. Editor summaries read as sentences.
  - On-call: unified timeline order and time format, readable time zones, clearer escalation labels, the page notification says "View on-call page" and never falls back to a raw system id.
  - Voice: call script preview describes steps in words, "step" replaces "node", settings sections are reachable through tabs.
  - Assistant: labeled change mode, a "Connect an AI provider" action when no connection exists, "Assistant skills" title.
  - American English throughout ("canceled", "organization", "behavior").

- fe5dedc: Regenerate the docs index for the tab-title, empty-state and automation walkthrough wording changes.
- fe5dedc: Refresh the docs index: the rewritten queue system page (jobs, workers, guarantees, writing a queue backend with the contract suite), delivery modes and idempotency on the hooks page, and the removed queue patterns and boot-time hook policy pages.
- fe5dedc: Nobody is told about the past after a downtime or an upgrade.

  Work that was due while no instance ran, or that an earlier release left in Redis, used to run whenever it was found. Now messages, on-call pages and automations about something more than an hour old are left out (a phone call after 15 minutes, "recovered" and held digests after a day). Cleanups and syncs always run. A problem that is still there is reported as soon as a check confirms it. Automation runs whose next step is that late end as failed and say why. The queue page shows what was left out in the last week.

  BREAKING CHANGES:

  - `staleAfterSeconds` is required on `registerWorker`, on `onHook` and `eventBus.subscribe` with `mode: "work-queue"`, and on `onEntityChanged` with work-queue delivery. Use `OUTWARD_STALE_AFTER_SECONDS` for work that tells somebody or starts something, `"never"` for cleanups.
  - A queue backend sets `dueAt` on `QueueJob` and `PendingJob`. Keep it across retries and moves.
  - Implementations of `QueueManager` add `recordSkippedJob` and `listSkippedJobs`.

- b70153d: The docs index reflects that the system hub page warns about sources it could
  not read.
- fe5dedc: Add TinyASR speech recognition for phone calls in 75 languages, and recognize answers while the caller speaks.

  - Add TinyASR language packs under Voices; each pack is installed and removed on its own. Where a pack for a call's language is installed, it is used unless you chose another engine for that language. Installations with Whisper do not change until a pack is added.
  - A finished answer ends after half a second of quiet instead of 0.9 seconds when the speech engine hears the end of a sentence.
  - Speech engines can now implement `openStream` and `prepare`, and speech library entries can declare `packs` and `gz` files.
  - The docs index now reflects the speech recognition pages.

- fe5dedc: Run explanations name the systems and environments a filter mentions instead of showing their ids.

  Notifications, triggers and templates say that something "keeps failing" or "keeps coming back" instead of "flapping"; the ids stay the same.

  The grouped systems list orders each group worst first, like the table, and shows its size as "6 systems".

- fe5dedc: The docs index reflects the updated pages on status pages, GitOps, sign-in, health checks and queues.
- fe5dedc: Harden regular expressions against polynomial ReDoS (CodeQL js/polynomial-redos). Every regex that could backtrack super-linearly on long user or external input (chat titles, template spans, filter expressions, markdown links and tags, email checks, GitHub `Link` headers, YAML comment lines, syslog and log-number parsing, update messages, stack frames, RCON status lines, Telegram markdown, base64 padding and slugs) is rewritten as an equivalent linear regex or a small scanner. Results are unchanged for the input each call site receives; each rewrite is pinned against the original regex by differential tests and guarded by a timing test on a long adversarial input.

  `@checkstack/common` adds `trimChars`, `trimCharsStart`, `trimCharsEnd` (linear trimming of a character set) and `replaceMarkdownLinks` (a linear `[label](target)` replacer). `@checkstack/usage-reporting-common` adds linear stack-frame helpers (`lineColumnTailStart`, `lastLineTerminatorBefore`, `isRegexWhitespace`, `isLineTerminator`).

- fe5dedc: A new installation starts with registration off: only administrators create accounts until one turns it on under Settings > Organization > Sign-in > Registration. This also covers the first sign-in through GitHub, LDAP or SAML, and the setup page of such a method says so.

  An installation that already has users and never saved the setting keeps it on. The first start stores that, so an upgrade changes nothing.

  BREAKING CHANGES:

  - The default of `registrationSettings` is `{ allowRegistration: false }`. Automated setups of a new installation that rely on open sign-up call `auth.setRegistrationStatus` first.

- fe5dedc: Regenerate the docs index for the release preflight, the manual release candidate flow and the unpinned Chromium in the browser images.
- fe5dedc: Docs index: the CI page now describes the release workflow's ungated `version` job (Version Packages PR) and the approval-gated `release` job that only runs when a package version is missing from npm.
- fe5dedc: The docs search index reflects the AI tool pages that now document the required tool `title` and the chat's plugin-owned tool names.
- fe5dedc: Declare the plugin's display `title` in its plugin metadata and give every registered definition a human name, as the platform now requires. Also regenerates the docs index with the new "Display names for ids" developer guide page.
- fe5dedc: The `core.resource.deleted` listener of each consumer is extracted into a testable `createResourceDeletedListener` (behaviour unchanged) and covered by unit tests for exact removal, type filtering and idempotent redelivery.
- fe5dedc: Regenerate the docs index: the forms guide documents `field.resource`'s `within` option for narrowing a picker to the children of a sibling field's resource.
- fe5dedc: Regenerate the docs index for the new "Result viewer" developer guide page (the `ResultEnvelope` contract, `ResultViewer` and `ResultVerdictLine`).
- fe5dedc: The docs search knows what a replica of the older version can miss during a rolling update to 1.0, and that stored settings must stay readable by it.
- fe5dedc: Regenerate the docs index for the run detail explanation (check item names, rules in field labels, pattern evidence) and the collector `describeInstance` guide.
- fe5dedc: Regenerate the docs index for the corrected runtime frontend hot-load description (package-name signals decided from the `plugins` row), the `pluginInstalled` / `pluginDeregistered` hook payloads and the library scaffold type.
- fe5dedc: Regenerate the docs index for the script sandbox page, which now explains how the rootless egress launcher loads the nftables filter.
- fe5dedc: Regenerate the docs index for the updated contributing, monorepo tooling, packages-vs-plugins and plugin guides (`bun run create` flags, removed `sync` tool).
- fe5dedc: Docs: the assistant's docs index now reflects the API conventions section (null for a missing record, null clears on a partial update, idempotent deletes) and the system-deleted cleanup table.
- fe5dedc: Regenerate the docs index: the short page for people who run Checkstack ("Upgrading to 1.0"), the new pages "API changes in 1.0" and "Upgrade notices", and the updated pages about API versioning, stored configuration, health check rules, satellites and upgrading.
- fe5dedc: Scripts, pipelines and SDK clients written for Checkstack 0.x keep working. The unversioned paths (`/api/<plugin>/...`, `/rest/<plugin>/...`) answer the way 0.x did: a renamed procedure is still found, a renamed input field is still understood and a response still holds the fields it had. A procedure whose feature is gone answers `410` with what to use instead. The versioned paths (`/api/<plugin>/v1/...`) are unchanged.

  - New in `@checkstack/backend-api`: the `LegacyApi` type with `legacyRename`, `legacyInputFields`, `legacyBareId`, `legacyOutput`, `legacyWholeList` and `legacyGone`, passed as `rpc.registerRouter({ router, contract, legacyApi })`.
  - A test compares the recorded 0.149.0 contracts with the current ones, so a difference cannot ship without a translation.

- fe5dedc: Regenerate the docs index for the Connect browser binding, admin-set password removal, delegated link approval, case-insensitive email and two-sided team channel chat-link documentation.
- fe5dedc: Regenerate the docs index for the rate limiter core service, capture and header masking, sealed satellite test runs, the system hub access modes, private incident and maintenance filtering on status pages, and what a private system hides.
- fe5dedc: Regenerate the docs index: SAML Connect requires the assertion answering its own AuthnRequest, cross-repository GitOps references are allowed by design, and a changed SLO `systemRef` / `healthcheckRef` is rejected on sync.
- fe5dedc: Regenerate the docs index: instance-access modes that check the rule's own type need a `defineResource` rule, and `getAggregatedHistory` is scoped on its system.
- fe5dedc: Regenerate the bundled docs index for the settings follow-ups (sentence-case labels, the `aiTools` check in `check:ai-surface`, script packages access for sandbox-only users, troubleshooting fixes).
- fe5dedc: Regenerate the docs index: Settings is its own sidebar mode, editors hide a section index with fewer than three sections, and the settings pages have one tab row.
- fe5dedc: Regenerate the docs index: the settings page documents `find` / `findRedacted`, `readScope`, `SettingsForm` and which stores stay on `ConfigService`, and the 1.0 upgrade guide lists the settings and input-bounds changes.
- fe5dedc: Regenerate the docs index for runtime settings search keywords in the settings developer guide.
- fe5dedc: Settings pages list their sections again in the command palette and settings search, including sections other plugins contribute (for example Log streams on Telemetry). Route paths of settings pages are joined without a regular expression. The docs index reflects the settings and routing docs, which now describe generated settings URLs with examples.
- fe5dedc: Regenerate the docs index for the "settings show only what you can change" rule (settings developer guide, information architecture, Teams and access, Settings pages and UI tour).
- fe5dedc: Signals explorer: every tab now shows its count as soon as the page loads, not only after you open it. Each count is already one cheap backend COUNT (`count*AcrossStreams`), so the page runs them all at once instead of waiting for the open tab's count first, and low-power devices no longer skip the other tabs.

  The docs index is regenerated for the updated Signals explorer page.

  BREAKING CHANGES:

  - `SignalsTabCountArgs` no longer has `enabled`: a tab's `useTabCount` hook now always runs on page load, so keep it a single COUNT read and drop any `enabled` handling.
  - `tabsToCount` is removed from `@checkstack/telemetry-common`; there is no replacement, every visible tab is counted.

- fe5dedc: The docs search index now covers how the SIP provider finds a server, its sign-in messages and how speech is prepared for a call.
- fe5dedc: The SLO editor is a full page instead of a dialog. **New SLO** opens `/slos/new` (`?system=<id>` preselects the system) and **Edit** opens `/slos/<id>/edit`, with new `sloRoutes.routes.create` and `sloRoutes.routes.edit` routes (edit sits under the objective in the breadcrumbs). The page groups the fields in the order you decide them: **What to measure** (system and health check, read-only when editing), **Target** (with the downtime it allows, for example "about 43 minutes"), **Error budget** and, for a new SLO, **Ownership**. Each section collapses to a one-line summary, and one sticky save bar lists what blocks the save with jump links. A new SLO opens its own page after saving, an edit returns to it, and the objective's page gains an **Edit SLO** button. The system hub's **Add SLO**, the command palette's **New SLO** and the tour's create step open the editor; `/slos?action=create` forwards to it. The SLO dialog component is removed. The docs index now covers the SLO editor.
- fe5dedc: Regenerate the docs index for the online index builds docs (a column added by the same pending migrations is added first, then the index is built online), the signals socket docs (one socket per page load) and the Home sections docs (`pageTitle`).
- fe5dedc: Regenerate the docs index for the structured speech languages: the speech provider contract (`languages` as BCP-47 tags, voice languages) and the user guide (language filter, British Kokoro voices).
- fe5dedc: Regenerate the docs index: whisper models as library variants, uploading pinned files for air-gapped installs, the init-container prefetch with the platform's network settings and storage, and the lease time zone fix.
- fe5dedc: Regenerate the docs index for the new "Verifying with real downloads" section of the corporate network guide. `@checkstack/test-utils-backend` gains `openExistingTestSchema` so a second process can attach to a test schema another process created.
- fe5dedc: Spoken answers of the call assistant are said to their end. Before, everything after 45 words was left out, often the
  answer to the second half of a question. When a very long answer is still shortened, the call's details say what was
  left out.

  The assistant no longer names a clock time while the time zone of the person is not known. Such an answer is asked for
  again and says how long ago something happened. It also keeps the start of the problem apart from how long the whole
  system has been degraded.

  German refusals and changes of mind are understood: "ich übernehme das nicht" or "ich übernehme das, ach nein, geben
  Sie es weiter" no longer acknowledges the alert. Only a short, plain answer is taken by its phrase alone; a longer one
  is decided by the assistant, when the flow uses it.

  Answers come faster with models that used to write their answer as plain text first, because the first request already
  requires a proper one. A test call no longer mixes sample data the flow never mentions into the assistant's answers.

- fe5dedc: **New status page** now opens a full-page create editor at `/status-pages/new` (new route `statusPageRoutes.routes.create`, under Status pages in the breadcrumbs) instead of a dialog. The page groups the fields into Basics (title and URL slug, with a live preview of the full public address), Environments (optional, newly offered at creation) and Ownership (owning team), uses the shared editor save bar (blockers jump to their field, Ctrl/Cmd+S creates, leaving with unsaved input asks first) and lands in the existing builder once the draft is created. The create dialog on the status pages list is removed.

  `@checkstack/ai-backend`: the docs index reflects the new "Creating a page" section of the status pages concept page.

- fe5dedc: Regenerate the docs index: the storage platform developer page, the "Choose where Checkstack stores files" guide, and the updated script packages, settings, upgrade and extension pages.
- fe5dedc: Regenerate the docs index for the storage guide section on turning large-file storage off.
- fe5dedc: Regenerate the docs index: the settings and information-architecture guides now say that a page placed under an Organization or Platform settings page follows "settings show only what you can change", and that stream detail pages sit under the Signals explorer.
- fe5dedc: Regenerated the docs index for the UI kit page changes (ListboxOption, OptionCard action mode, Chip tone, RowButton, SegmentedControl radio semantics) and the UI guards page.
- fe5dedc: Regenerate the docs index for the system-deletion cleanup and GitOps declarative-clear documentation.
- fe5dedc: Regenerate the docs index for the system page, Systems landing and configure mode (Systems and groups user guide) and the system hub slot reference (frontend extension points, routing, system links).
- fe5dedc: Regenerate the docs index for the system hub follow-ups (triage-backed banner status, automation runs per system, hub empty states, breadcrumb inserts and the Assistant situation summary).
- fe5dedc: Regenerate the docs index for the new "Sideways scrolling" section of the data table guide.
- fe5dedc: Regenerate the docs index for the new team channel pages (user guide "Send a team's alerts to a shared channel" and developer guide "Team channels") and the updated notifications, teams, verification codes, strategies and extension catalog pages.
- fe5dedc: Regenerate the docs index for the team page, system Access section, inherited access and status page picker documentation.
- fe5dedc: Telemetry sources are now created and edited on a full-page source editor instead of the "Add source" and "Edit source" dialogs.

  - New settings sub-routes `telemetryRoutes.routes.sourceCreate` (`/settings/telemetry/source/new`, gated on `createSource`) and `telemetryRoutes.routes.sourceEdit` (`/settings/telemetry/source/:sourceId`, gated on `updateSource`), shown below Settings > Telemetry in the breadcrumbs.
  - The editor groups the fields into sections in the order you decide them: Source type (create only), Name, Connection (config, where it runs, Test connection), Streams, Schedule (pull types) and Ownership (create only), with one-line summaries, a section index and one sticky Save. Save jumps to the first blocker instead of failing.
  - The create route takes a prefill: `?signal=&stream=` presets a stream binding and narrows the type catalog to that signal, `?type=` preselects a type, and `?returnTo=` is where the editor returns after saving or cancelling. A stream's Sources section uses it, so adding or editing a source from a stream comes back to that stream.
  - Webhook secrets and push tokens are revealed once, in place, right after creating.
  - Unsaved changes are guarded; the edit page seeds its draft once from `getSource`.
  - `@checkstack/ai-backend`: the docs index reflects the updated telemetry sources developer guide and the ship-logs and ship-metrics guides.

  The removed `AddSourceDialog`, `EditSourceDialog` and `SourceConfigFields` components were internal (never exported from the package entry).

- fe5dedc: Labels and descriptions on plugin definitions (routes and IA, settings pages and sections, slots, registry definitions, access resources, rules and capabilities, tour chapters, dashboard blocks, GitOps spec docs) are now `Text`: a plain string or a `MessageRef` made with the new plugin-scoped `defineMessages`. Adds `resolveText`, `resolveOptionalText` and `isMessageRef` to `@checkstack/common` and `useText` / `TextResolverProvider` to `@checkstack/frontend-api`. Consumers (sidebar, breadcrumbs, command palette, settings search, tour, API and AI output) resolve Text; persisted ids and API output stay unchanged. The incident, maintenance, catalog and navigation plugins declare their labels with `defineMessages`. The docs index is regenerated for the new Translatable labels sections.
- fe5dedc: Add `TightText` to `@checkstack/ui`: renders a short value ("9 s", "04:21 PM") with a narrow gap also in a monospace face, where a thin space alone still rendered as a wide gap. The system page's "Down for" value and the wall clock use it. The Home tasks strip no longer shows a grey block in an unfilled last-row slot. The docs index reflects the new theming note.
- fe5dedc: Regenerate the docs index for the tour and right-panel documentation: the bottom dock on narrow screens, "Show me where" revealing navigation entries, and the `useShellNavigation` capability.
- fe5dedc: Regenerate the docs index: the triage, Home, system hub and extension point pages now describe how team members without global rules read triage issues.
- fe5dedc: Regenerate the docs index for the corporate-network guide, which now lists which connections honor the "Trust Checkstack's certificates" option.
- fe5dedc: Regenerate the bundled docs index for the typed registry helpers (`defineAction`, `defineTrigger`, `defineEntityType`, `defineOutcome`, `defineWidgetType`, `defineNotificationStrategy`, `defineIntegrationProvider`), typed queue job payloads, typed migration chains, artifact validation and run retention, and the run subject ("this run's system").
- fe5dedc: Integration connection configs are typed from and parsed through the provider's own schema instead of being cast to hand-written types.

  - New `connectionStore.getConnectionForProvider({ provider, connectionId })` returns a connection of that provider with its config parsed through the provider's versioned connection schema; the config type is inferred from `provider.config`. A connection of another provider reads as not found, and a stored config that no longer matches throws `ConnectionConfigInvalidError` (field paths only, never values).
  - New `defineIntegrationProvider` erases a provider at the registry boundary. The extension point calls it for you: `testConnection` and `getConnectionOptions` now receive configs parsed through the provider's schema (an invalid submitted test config is reported as a failed test, not handed to the provider).
  - Jira, Teams and Webex read their connections through the typed accessor (no `connection.config as ...` casts); the Jira dry run parses the redacted preview with a schema derived from the connection schema.

  BREAKING CHANGES:

  - `RegisteredIntegrationProvider` is no longer generic; it is the erased form (`ErasedIntegrationProvider` plus `qualifiedId` / `ownerPluginId`). Use `IntegrationProvider<TConnection>` for typed definitions.
  - `GetConnectionOptionsParams` takes the connection type (`GetConnectionOptionsParams<TConnection>`, default `unknown`) and its `getConnectionWithCredentials` returns only a parsed connection of the same provider. Annotate the parameter with your connection type instead of casting `connection.config`.
  - `IntegrationProviderRegistry.register` takes the erased provider returned by `defineIntegrationProvider`.

- fe5dedc: Regenerate the docs index for the queue worker payload schemas and the typed migration chains (`migrationChain`, declared examples) in the backend developer guide.
- fe5dedc: Add the `EditorPage` kit to `@checkstack/ui`: `EditorSection`, `EditorSectionIndex`, `EditorBody`, `EditorSaveBar`, `useEditorSections`, `useSaveShortcut` and their pure rules (`editorSaveState`, `issueCountsBySection`, `editorSectionAnchor`). Rich create and edit forms use it to become full-page editors with sections, a section index and one sticky Save, like the health-check editor. The docs index now includes the new "Editor pages" developer guide.

  `EditorBody` draws the section index itself and its `index` prop (the `indexProps` of `useEditorSections`) is required, so every full-page editor shows the same section sidebar.

- fe5dedc: Regenerate the docs index for the UI guards page (IdText kind, no id as a row subtitle).
- fe5dedc: Regenerate the docs index for the new UI kit page ("use these instead of raw elements") and the UI-kit consistency guard section of the UI guards page.
- fe5dedc: Finish the Porcelain restyle of the UI primitives.

  - Table, DataTable, Accordion, IDELayout, EmptyState, Skeleton, Stepper and the status update timeline use flat token surfaces, 1px borders, `bg-hover` / `bg-selection`, and square 4px step indicators. Clickable `DataTable` rows are now keyboard reachable (Enter).
  - `StatTile` renders its value through `KpiValue`; a tone now adds a status glyph next to the coloured number.
  - Every interactive primitive (Button, Badge, Input, Textarea, Select, Toggle, SegmentedControl, Slider, Tabs, Tooltip, Dialog and Sheet close buttons, menus, links, clickable rows) uses the shared `focusRing`.
  - `TabItem.href` renders a tab as a link (`<a role="tab">`) with the same keyboard and ARIA behaviour.
  - New `formatCompactAgo` in the shared formatting module; `FreshnessIndicator` uses it. `formatAgo` stays as a deprecated alias.
  - New Storybook "Foundations" page showing the design tokens.
  - The AI tool card shell is flat (no gradient or shadow).
  - Docs index regenerated for the theming page.

- fe5dedc: Regenerated the docs index for the disclosure, one-create-action and clickable-row guidance (developer guide: list states, data table, home sections).
- fe5dedc: An unattended AI agent run checks a change with the tool's dry run before it writes, like chat and MCP do. An invalid draft (for example a dashboard with an unknown data source) is rejected with its issues so the model can correct it.
- fe5dedc: Regenerate the docs index: lists by slots, row actions by kind, the shared save bar, the environment switch per route and the new UI guards.
- fe5dedc: Regenerate the docs index for the pages about Home, the welcome tour, tour chapters, triage and the app shell.
- fe5dedc: The docs index reflects the new words for problems, incidents and maintenance ("Acknowledge", "On and off", "Hold back alerts") and the typed values of a problem story.
- fe5dedc: The assistant's docs search reflects the updated pages about the health check editor, check types, templates and what a satellite can run.
- fe5dedc: The assistant's docs search reflects the updated pages about health check runs, searchable table filters, tips and the new collector and strategy hooks.
- fe5dedc: The assistant's docs search reflects the updated pages about logs, metrics and traces, their streams and their sources.
- fe5dedc: The docs index covers the updated pages about automations: results, the new editor layout, "Run now" and runs that finished with errors.
- fe5dedc: The docs index reflects the new words of the voice call settings, the call flow editor and the speech library.
- fe5dedc: The docs index reflects the new words for roles, teams, visitors, AI tools and sign-in methods.
- fe5dedc: The docs index reflects the first setup page, the `isConfigured` option of sign-in methods and how a sign-in method sends its message to the error page. It also says what sign-up tells about existing accounts.
- fe5dedc: Regenerate the docs index: the satellite guide with the ready-made command, "Replace token" and "Replace value", and where secrets are kept. The guide for managing secrets uses the same words.
- fe5dedc: Regenerate the docs index for the runtime uninstall documentation: the package name versus plugin id section, the updated plugin lifecycle hook payloads and the uninstall teardown description.
- fe5dedc: Regenerate the docs index for the new "Updates and outbound proxy" user-guide page.
- fe5dedc: The docs index reflects how the release upgrade test runs: split over matrix jobs, with its paths and checks at the same time and a duration for each.
- fe5dedc: Usage reporting closes its known gaps. The Home page is now counted (page id `home`, a closed shell id next to `<pluginId>.<routeName>`). The browser sends its last batch with a `keepalive` request when the page is hidden or closed. Keys dropped by the per-day caps or a full buffer are counted and reported in the new optional `usage.dropped` field (older Workers and clients stay compatible). The per-day key caps in the Postgres store are enforced atomically under a per-day advisory lock, so several pods cannot exceed them. The docs index reflects the updated usage reporting pages.

  State and scale: the counters, the caps and the dropped counter all live in the shared Postgres tables, so every pod reads the same answer; nothing new is pod-local.

- fe5dedc: Docs index: health-check Test now grading (a failed check item and its message), the resizable test drawer, the check Status panel and Runs page, the merged timing and `itemErrors` in the result viewer, and the plain notification default on Settings > Health checks.
- fe5dedc: Regenerate the docs index for the UX re-check docs: create verbs, the placeholder boundary, one request per read, run history under health checks, unfinished rules in Test now and Home counts.
- fe5dedc: Regenerate the docs index for the UX fixes: Home counts and announcements, the welcome tour and first steps, Follow without a channel, notification routing cards, navigation and accessibility, sign-in changes applying at once, the dependency map toolbar and layout, the status page preview and link colour, create verbs, outcome keywords, `NavBadge`, shared date formatting and `ProblemsList.emptyVariant`.
- fe5dedc: Regenerate the docs index for the new verification codes page, the code-based chat-account linking in the Acknowledge-from-chat guide and the notification interactions page, and the internal JWT claim rules.
- fe5dedc: Regenerated the docs search index: what visitors can open by default, what "Nothing" closes, and how public defaults of plugins behave.
- fe5dedc: Regenerate the docs index for the new "What Decline does" section of the call flows page, the on-call paging and timeline wording, and the `oncall.page.declined` hook.
- fe5dedc: Regenerate the docs index: the new voice platform pages (call flows and the call builder, voice platform developer guide).
- fe5dedc: A phone call now says a short phrase such as "One moment, let me check." when the assistant needs more than a second for its answer, and one more when it takes much longer. The phrases are prepared ahead in the voice and language of the call, are never cut off by the answer, and can be turned off with **Say a short phrase first** under Settings > Voice calls > Assistant. Third-party phone providers get them as the optional `PlaceCallArgs.fillers`. The docs index of the assistant includes the description.
- fe5dedc: Regenerate the docs index for the call flow pages: Hang up nodes end calls (no more end ports on outputs) and the call-flow canvas draws routed connections with a Tidy up action.
- fe5dedc: Regenerate the docs index: the call flow graph and flow editor pages (call flows and the call builder, the voice platform developer guide, the SIP and Twilio provider pages).
- fe5dedc: People may speak while a phone call thinks or talks. Words added before the
  answer join the turn and the assistant is asked once with everything, actions
  wait until the caller is quiet, and callers can speak over answers and
  questions (new "Let callers interrupt" switch, on by default). The call never
  acts on the echo of its own words.

  `VoiceProviderHost` gained `bargeIn`, `CallResponder.respond` takes an optional
  `signal`, `PlaceCallArgs` has an optional `bargeIn`, and the `speech` event may
  carry `matchText` and `turn`.

- fe5dedc: Regenerate the docs index: the speech library pages now explain that a voice must be installed or connected before voice calls can be activated.
- fe5dedc: Regenerate the docs index for the new SIP trunk guide and the direct-SIP voice provider developer page.
- fe5dedc: Regenerate the docs index: choosing a speech model and removing it, the AI connection and cost controls for calls, per-step time budgets, speech latency measurements and how the speech model works with several pods.
- fe5dedc: Regenerate the docs index: speech answers and assistant-written speech in call flows, enabling speech recognition for voice calls, and the speech and call assistant sections of the voice platform and SIP provider developer guides.
- fe5dedc: Regenerate the docs index for the speech provider library pages (user guide and developer guide).
- fe5dedc: Regenerate the docs search index for the Twilio voice provider pages (admin guide and developer note) and the voice platform's provider host and stuck-call sweep.
- fe5dedc: The docs index covers how failed reads, retries, lost connections and loading frames work.
- fe5dedc: The docs search knows how lists choose their layout, how columns are described by meaning, and how empty and filtered lists differ.
- fe5dedc: The assistant's docs search covers the new form pages: what a failed save shows, why opening a record changes nothing, `leadingIcon` and `useFormErrors`. The spending limit of the OpenAI-compatible provider explains itself without the word "Optional".
- fe5dedc: Regenerate the docs index for the chart kit, dashboard frame notices and the metric split by label.
- fe5dedc: The assistant's docs search and its guide to the platform know the new settings addresses, the names of the settings pages and the parts of the page frame.
- fe5dedc: Regenerate the docs index: the UI kit page covers links, touch size and which card or label to use, and the UI guards page covers the new rules.
- fe5dedc: Times, durations, file sizes and names read the same on every page: "5 min ago", "1 min 30 s", "12.4 MB", the 12 or 24 hour clock of the viewer. Every background job of the platform has a readable name in the job table, and every kind of thing has a proper plural.
- fe5dedc: The docs index has the new text about names for jobs, plurals, relative times, measured values and the glossary, and the user guide headings without internal words.
- fe5dedc: The docs index covers how stories show the state they are named after, and the script test panel as it is now.
- fe5dedc: Regenerated the docs search index for the confirmation helpers, the shared sentences and the new button and page names.
- fe5dedc: Regenerate the docs index for the docs UI-location check update (legacy paths, plugin mounts, breadcrumb validation against the IA tree), the scaffold's generated lint config, and corrected breadcrumb and path references in several guides.
- fe5dedc: Regenerate the docs index: the dependency map and its list, dependency wording, "Edit list" on Systems, one status per system on every list and page, and the empty state every system tab declares.
- fe5dedc: Regenerate the docs index: SLO and anomaly pages use the new words, a missed SLO makes a system Degraded and never Down, and the dashboards page describes `labelKey` of a status column.
- fe5dedc: The docs index of the assistant covers the updated pages on dashboards and wall links.
- fe5dedc: The documentation the assistant searches covers the new status page builder, what visitors see, and the answers of the subscription links.
- fe5dedc: The docs index reflects the pages about notification channels, following, team channels, integration connections and what uses them.
- fe5dedc: The docs index reflects the GitOps file reference, the "No longer in Git" list and the preview of the Backstage team sync.
- fe5dedc: Regenerate the docs index: storage options and moving files, script packages, script safety, and too many waiting jobs.
- fe5dedc: Regenerate the docs index: installing plugins, the corporate network guide, and the search and navigation statistics use the new names of the pages.
- fe5dedc: Every button that opens the assistant says "Ask the assistant", and the service it uses is an "AI connection" everywhere. The built-in skills and the assistant's docs index use the same words.
- fe5dedc: Regenerate the bundled docs index for the rewritten catalog and dashboards page, the Slack, satellite, environment and navigation-changes corrections, the removed `SystemSignalsSlot` and legacy contributor docs, and the new large-table upgrade procedure.
- fe5dedc: Regenerate the docs index for the new online index build documentation (migrations developer guide) and the simplified upgrade guide.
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

- fe5dedc: Regenerate the docs search index for the plugin-author API sweep: the `coreServices` reference in the backend services guide, the removal of the deprecated frontend route options from the routing and IA migration guides, and the `usePerformance` page.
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

- fe5dedc: Regenerate the docs index for the removed GitOps secret proxy documentation.
- fe5dedc: 1.0 API sweep of the telemetry platform and the log, metric and trace stream plugins.

  Hardening (no procedure was renamed or removed):

  - Every request id (`id`, `streamId`, `patternId`, `sourceId`, `systemId`, `systemIds`, `satelliteId`, binding `streamId`, `teamId`, trace ids) is now a bounded string: 1 to 255 characters (`ResourceIdSchema` from `@checkstack/telemetry-common`; trace ids up to 128). Stream plugins export `LogStreamIdSchema`, `LogPatternIdSchema`, `MetricStreamIdSchema`, `TraceStreamIdSchema`, `TraceIdSchema`, `ServiceNameSchema` and `SpanNameSchema`.
  - `intervalSeconds` on telemetry sources is limited to 1..86400; the log search `text` to 1024 characters; `severityBands` / `bands` filters to the six bands; trace `serviceName` / `spanName` filters to 256 / 1024 characters; the Kubernetes events `namespace` to 253, selectors to 2048 and `apiServerUrl` to 2048 characters.
  - Docs index regenerated (telemetry sources input-limits section, OTLP wire codec import note).
  - Every field an API or AI caller sets on telemetry source create/update/test and on the stream id inputs now carries a description. The stream contracts' `environmentId` descriptions and AI tool text state that the id must be an environment that exists in the catalog (find it with `catalog.listEnvironments`) and that omitted or null (on update) means all environments; the multi-stream scope filter says the same.

  BREAKING CHANGES:

  - `@checkstack/ingest-utils`: removed the `export * from "@checkstack/otlp-wire"` re-export (import the OTLP wire codec, e.g. `encodeExportServiceResponse`, from `@checkstack/otlp-wire`).
  - `@checkstack/telemetry-backend`: `TelemetrySinkContribution.streamResourceType` is now required (was optional "during rollout"); a sink must declare the qualified ReBAC type of its streams.
  - `@checkstack/telemetry-common`: removed unused exports `WIRE_RECORD_SCHEMAS` and `WireRecordMap`.
  - `@checkstack/metricstream-common`: removed unused exports `MAX_SCRAPE_INTERVAL_SECONDS` and `METRICSTREAM_TOKEN_DISPLAY_PREFIX_LENGTH`.
  - RPC inputs of `telemetry`, `logstream`, `metricstream` and `tracestream` now reject ids longer than 255 characters and the other new bounds listed above (a request that used to pass with an oversized value now fails validation with BAD_REQUEST).

- fe5dedc: Regenerate the docs index for the new "Upgrading to 1.0" page (every breaking change of 1.0 by plugin) and the corrected navigation-changes and upgrading pages.
- fe5dedc: Regenerate the docs index for the health check collector config bounds section and the paginated incident and maintenance lists.
- fe5dedc: Regenerate the docs index for the completed 1.0 upgrade guide and the pagination guide (`useAllPagesQuery`, `collectAllPages`).
- fe5dedc: Regenerate the docs index with the team inheritance documentation for maintenances, health checks, SLOs and anomalies.
- fe5dedc: Regenerate the docs index for the welcome tour pages (user guide and Adding a tour chapter).
- fe5dedc: Regenerate the docs index for the new "Step editors" developer guide page and the updated forms and fields page.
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

- fe5dedc: Extensibility 1.0, dashboards / command / usage-reporting / tips contracts.

  BREAKING CHANGES:

  - Contracts moved out of the implementation packages. `searchProviderExtensionPoint`, `CommandDefinition`, `createFilterAccessibleIds` and `FilterAccessibleIds` now come from `@checkstack/command-backend-api`; `usageMetricsExtensionPoint` and its definition types from `@checkstack/usage-reporting-backend-api`; `tourChapterExtensionPoint` from `@checkstack/tips-backend-api`. The old exports of `@checkstack/command-backend`, `@checkstack/usage-reporting-backend` and `@checkstack/tips-backend` are removed (no re-exports); depend on the `-api` package.
  - Command palette: `register({ provider })` is now `register({ providers: [...] })` (a plugin may contribute several; a duplicate id throws naming both plugins). A provider's `search(query, context)` is now `search({ query, context })` with `context = { principal, locale, limit, signal, userAccessRules, filterAccessibleIds }`; results gain `score`. `BackendSearchProvider` is now `SearchProviderDefinition`. Titles, subtitles, categories and the provider `name` are `Text`; `COMMAND_CATEGORY` is a `Text` message ref exported from `@checkstack/command-common`. Result `requiredAccessRules` are `AccessRule` objects and are served unchanged (no plugin prefix is added), so a plugin may require another plugin's rule. A dotted result id must start with the contributing plugin id (or a declared `aliasNamespaces` entry). The provider registry is instance-owned instead of module-global.
  - Usage reporting: every metric declares `label` and `description` (`Text`), optional `unit` and `level` (`size` defaults to `basic`; gauges and counters are `usage`), and gauges/counters accept a `labels` allow-list (list or pattern). `size` uses `name` instead of `key`. `collect` takes `{ signal }`. `getStatus` returns `contributedMetrics`, shown under the report preview.
  - Tips: `TourContribution` is branded and can only be built with `defineTourContribution`. `defineTourChapter` accepts `after` / `before` anchors; ordering is done by `orderChapters` on the backend and in the browser.
  - Dashboards: `dashboardBlockExtensionPoint.register` takes an explicit `kind: "dataSource" | "widget"` (no property sniffing) and an optional `aliasNamespaces`. `defineDashboardWidgetSpec` qualifies widget ids; ids are verified against the registering plugin. Stored panel queries and visualization options are versioned: `queryVersion` / `queryMigrations` on `defineDashboardDataSourceSpec`, `optionsVersion` / `optionsMigrations` on visualization specs; the version lives in a reserved `$v` key and an unstamped stored document is version 1 (no data migration needed, existing dashboards keep working). The starter templates no longer name `healthcheck.*` / `slo.*` data sources: plugins contribute template panels through `DashboardTemplatePanelsSlot`; the AI building-blocks example panel is built from the first registered time-series data source.

- fe5dedc: Docs index regenerated for the SMTP, IMAP, POP3, LDAP, MQTT, WebSocket and mail delivery health check pages and the protocol checks developer page.
- fe5dedc: Regenerate the bundled docs index for the frontend extension surface freeze: the slot id convention, the ordering vocabulary (`order` and `precedence`), optional slot metadata, deterministic filler order, extension, api and settings page id ownership, the per-plugin error boundary for eager fillers, `AppBannerSlot`, `defineTourChapters`, the reserved mount nouns and the loader's default-export contract.
- fe5dedc: Regenerated the docs search index for the WP8 documentation (plugin API report and `checkstack.apiVersion`, frontend remote names, the dependency-direction guards, the satellite contract package, plugin families and the status-page owner renderers).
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

- fe5dedc: The problem lifecycle moment "it is over" is now called `resolved` everywhere, matching the incident wording. The hook is `problems.problem.resolved` (the old id `problems.problem.closed` stays a `legacyIds` entry and the delivery queue stays pinned to it, so queued deliveries drain); `problems.problem.flapping` is announced as `problems.problem.flapped` the same way. The automation trigger is `automation.problem_resolved` ("Problem resolved"); `problem_closed` stays an alias, and migration 0022 of `@checkstack/automation-backend` rewrites every stored reference (saved automations, runs, wait locks, dwell timers, window events, run state), so saved automations keep working without any action. The timeline event and the problem state stay `closed`.

  BREAKING CHANGES:

  - `problemHooks.closed` and `ProblemTriggerEvent` `"closed"` are now `problemHooks.resolved` and `"resolved"` (`@checkstack/problems-common`); `trigger.payload.event` is `"resolved"` for that moment.
  - `automationPrimitiveIds.problemClosed` is `automationPrimitiveIds.problemResolved` (`automation.problem_resolved`).

- fe5dedc: The docs index will reflect the status-page extension docs: domain widget renderers and public detail pages are contributed by the owning plugin's lean public remote.
- fe5dedc: A connected app can change things with only the rules it names. It asks for `checkstack:level:safe` or
  `checkstack:level:all` together with its rules (for example `catalog.system.manage`). Before, every level that allowed
  changes also stood for every rule, so an app that asked for a few rules only got a read-only connection. The consent
  page and the list of connected apps say that such an app is limited to what it named.
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
- Updated dependencies [bbd7a96]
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
  - @checkstack/backend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/drizzle-helper@1.0.0
  - @checkstack/ai-common@1.0.0
  - @checkstack/auth-common@1.0.0
  - @checkstack/secrets-common@1.0.0
  - @checkstack/ai-backend-api@1.0.0
  - @checkstack/usage-reporting-backend-api@1.0.0
  - @checkstack/integration-backend-api@1.0.0
  - @checkstack/voice-backend-api@1.0.0
  - @checkstack/cache-api@1.0.0

## 0.13.0

### Minor Changes

- 664bcd2: Make the MCP server much cheaper on an AI client's context window.

  - **Compact toolset.** Connect with `/api/ai/mcp?toolset=compact` to list only the core tools plus two gateway tools, `ai_callTool` (reads, `readOnlyHint`) and `ai_callWriteTool` (changes, `destructiveHint`). The agent finds the rest with `ai_findTools`, whose results then include each tool's `inputSchema`. A gateway call goes through exactly the same authorization, write policy, budget, propose/apply and audit as a direct call. Use it for clients that load every listed tool into context up front (Claude on the web and desktop): the full list is several hundred tools and tens of thousands of tokens.
  - **Guides on demand.** `initialize.instructions` now lists the domain guides by id and title instead of inlining them (Claude Code truncated the long instructions mid-guide). The model reads a guide with the new MCP-only `ai_getGuidance` tool.
  - **Bounded results.** Tool results are sent only as the clamped, untrusted-data-wrapped text block, as compact JSON. Chat and headless results are compact JSON too, which cuts their size by roughly a third.

  BREAKING CHANGES: `tools/list` no longer advertises `outputSchema` and `tools/call` no longer returns `structuredContent`. Clients such as Claude Code showed the full, unclamped `structuredContent` to the model, bypassing the per-result size clamp and the untrusted-data wrapper, and the output schemas were the largest part of `tools/list`. Read the result from the text content block instead.

  Also regenerates the AI docs index for the updated "MCP server" and "Connect an MCP client" pages.

### Patch Changes

- 8b8bc53: Regenerate the docs index: the error-rate guide has a new "Alert on the worst group" section for `groupBy` ratios, and the metric stream developer guide documents how grouped ratios are read and evaluated.
- 8b8bc53: Regenerate the docs index: a new guide explains how to alert on an error rate from Prometheus counters with a Metric Window ratio check, the metric streams concept page covers ratios and the "no data reads as 0" trap, and the collector developer guide documents the optional `validateConfig` hook.
- 8b8bc53: Regenerate the docs index for the new "Alert on a message that has not happened yet" section of the log streams guide and the updated log stream developer guide.
- 8b8bc53: Regenerated the AI docs index to include the `healthcheck.propose` "Create, assign and tune in one approval" section (per-assignment `stateThresholds` and `notificationPolicy`).
- 664bcd2: Show the compact MCP endpoint in the UI. The **MCP Server** settings tab lists both the full endpoint and the compact endpoint (`?toolset=compact`), and the **Connect an AI agent** setup gives each client the right one: Claude Code keeps the full endpoint (it loads tool definitions on demand), while opencode, Codex, VS Code, Claude on the web and desktop, and other clients get the compact endpoint so connecting Checkstack does not fill their context window. Each client's setup says which toolset it uses and why. `@checkstack/auth-common` now exports the shared `mcpToolsetSchema`, `McpToolset` and `MCP_TOOLSET_PARAM`, which the MCP server uses too.
- Updated dependencies [664bcd2]
- Updated dependencies [8b8bc53]
  - @checkstack/auth-common@0.21.0
  - @checkstack/backend-api@0.38.0
  - @checkstack/catalog-common@2.10.2
  - @checkstack/sdk@0.147.1
  - @checkstack/integration-backend@0.7.18

## 0.12.2

### Patch Changes

- d82df87: Regenerate the docs index: the metric streams developer guide now explains that counter rates are differenced per series and summed, and that chart buckets expose this as `increase`.

## 0.12.1

### Patch Changes

- 4df3788: Regenerate the bundled docs index so the assistant's docs search covers the new dashboards concept page (global dashboards, the home dashboard and who can view a dashboard), the developer guide for contributing dashboard data sources, visualizations and widgets, and the `DashboardSlot` widget metadata and `HomePageSlot` on the extension points page. It also covers dashboard layout and sizing (widget height modes, section headers, dividers) and making widgets responsive with container queries.

  It also covers building dashboards with the AI assistant, data source specs and the `dashboardBuildingBlocksExtensionPoint`, and making every UI surface usable by AI agents.

  It also covers letting agents check a dashboard in a browser (`dashboards.inspect` and sign-in links that return to the dashboard).

- e70475a: Regenerate the docs index for the new "Where to edit the catalog" section on the Systems and groups concept page.
- 422a2c4: Regenerate the docs index for the log stream pattern-mining docs: how lines are grouped (depth-4 tree, first two tokens as exact keys, 0.5 similarity threshold, quoted-string and generated-id masking, first-line mining), advice for shaping shipped log lines, and stable pattern ids through refinement.
- f47e471: Regenerate the docs index for the reorganized sidebar: the routing guide's canonical `NavGroups` sections and "one entry per feature" guidance, the UI tour's new sidebar layout table, and updated sidebar paths in the SLO, dependency map, log/metric stream and telemetry-sources pages.
- 422a2c4: Fix the MCP `ai_getDoc` tool failing with "Tool ai_getDoc has an output schema but did not return structured content" for long pages such as `user-guide/concepts/log-streams` (59 of 169 pages were affected). A result over the 12,000-character tool-result clamp was replaced by a truncation envelope, so the MCP server omitted `structuredContent` while still advertising an `outputSchema`, which strict MCP clients reject. `getDoc` now pages long content instead: it takes an optional `offset` and returns `offset`, `nextOffset` (while more follows) and `totalChars`, keeping every result under the clamp. A test reads every generated docs-index page through the MCP handler and the production clamp. The docs index is regenerated for the updated context-tools page.
- 54bff58: MCP `tools/call` now always returns `structuredContent` for a tool that advertises an `outputSchema`, even when the result is larger than the model-output size clamp. Previously an oversized object result (e.g. a large list or search) dropped `structuredContent`, so strict MCP clients such as Claude Code failed with "Tool X has an output schema but did not return structured content". The full result is sent as `structuredContent`; the text content block stays clamped with its `_truncated` hint. The docs search index is regenerated to reflect the updated MCP server docs.
- Updated dependencies [422a2c4]
- Updated dependencies [4df3788]
  - @checkstack/ai-common@0.8.0
  - @checkstack/auth-common@0.20.0
  - @checkstack/backend-api@0.37.1
  - @checkstack/sdk@0.145.1
  - @checkstack/catalog-common@2.10.1
  - @checkstack/integration-backend@0.7.17

## 0.12.0

### Minor Changes

- 49cf0c7: Calmer, platform-wide assistant prompts; tool results are untrusted data; domain prose moves to the plugins.

  BREAKING CHANGES (ai-backend): `buildChatSystemPrompt` no longer takes `automationTools`, `onboardingTools` or `modelFamily` (the "Calibration" section is gone), and the chat prompt no longer carries the automation-building and onboarding playbooks. `AUTOMATION_BUILDING_INSTRUCTION` and `ONBOARDING_INSTRUCTION` moved out of `chat/system-prompt.ts` into `@checkstack/automation-backend` and `@checkstack/healthcheck-backend`, which contribute them through `aiGuidanceExtensionPoint`. `buildHeadlessSystemPrompt` takes optional `availableNames` and no longer embeds the date line (the runner adds a "Current time" section).

  - Every tool result the chat loop and the headless agent feed back to the model is wrapped as an `<untrusted_data source="<tool>">` block through the SDK `toModelOutput` hook; the raw value still reaches the UI, audit and persisted history, and confirm cards, applied results and duplicate notices keep their structure. The chat prompt now includes `UNTRUSTED_DATA_INSTRUCTION`.
  - The prompts were rewritten in calm prose with the reason behind each rule and no all-caps emphasis. The scope line covers the whole platform, the prompt explains tool discovery (`ai.findTools`), and every tool reference is a `{{tool:...}}` placeholder resolved against the available tools; sections drop out when the tools they rely on are unavailable.
  - New `prompt-sections.ts` exports the generic sections (access scope, untrusted data, discovery, investigation, ids, dates) so the MCP server can build its instructions from the same text.
  - Hand-authored tool descriptions across ai, automation, catalog, healthcheck, incident and maintenance use placeholders, drop all-caps shouting, and disambiguate the health-check and automation `listCapabilities` / `getCapabilitySchema` / `getScriptContext` / `testScript` pairs. The `automation-author` builtin skill no longer duplicates the playbook.
  - ai-common: the ai contract exposes `listSkills`, `createSkill`, `updateSkill`, `deleteSkill`, `listMemories` and `setMemoryAlwaysInject` as tools, covers `deleteMemory` with `ai.deleteMemory`, and gives every remaining exclusion a specific reason.

- 49cf0c7: AI tools are now auto-projected from contract `ai` metadata and run through one transport-agnostic executor.

  BREAKING CHANGES (ai-backend): `aiToolProjectionExtensionPoint`, `deferredProjectionExecute` and `ProjectToolInput.execute` were removed, together with the exposedProjections routing, the chat `ChatReadInvoker` and the MCP `McpToolInvoker`. Declare `ai: { effect, description }` (or `exclude` / `coveredBy`) on the contract procedure instead. `createChatService` no longer takes `readInvoker` / `readRouting`; the MCP request handler now takes `registry`, `resolver` and an `executor`.

  - `executeTool` is the single executor for chat reads, propose/apply, auto-apply, the headless agent runner and MCP. It always runs as the user. Projected mutate/destructive tools get a generic zod-validating `dryRun`.
  - `RegisteredAiTool` gained `transports?` and `core?`; `resolveTools` / `isAllowed` accept a `transport` filter. `ai.askOperator` is chat-only; the docs tools, `system.issues` and `ai.searchMemory` are core.
  - New core read tool `ai.findTools`. Chat and headless runs start with core tools only and activate discovered tools via `prepareStep` / `activeTools`; activation is persisted on the conversation (new migration `0010_robust_wildside` adds `ai_conversations.activated_tools`).
  - New `aiGuidanceExtensionPoint.contribute({ id, title, body, tools })` and `buildGuidanceSections({ principalTools })`. `{{tool:...}}` placeholders resolve in guidance and tool descriptions; an unresolvable placeholder is a validation error.
  - ai-common: `AiTool` / `AiToolDescriptor` gained `transports` and `core`, new `find-tools` schemas, and the ai contract now declares `ai` exclusions.

- 49cf0c7: Hardening of the AI tool surface.

  - Every contract-projected tool answers to `<pluginId>.<procedureKey>` (kept as an alias when `ai.name` overrides the name), and the `<pluginId>.<procedureKey>` of a `coveredBy` procedure is an alias of its hand-authored tool, so `{{tool:...}}` placeholders resolve in either form. `resolveName` now prefers a real tool name over an alias. The registry gained `addAlias`, `removeAlias` and `listAliases`.
  - A procedure whose input is a bare value (`deleteRole(id)`) or `z.void()` is exposed with an object schema (`{ value }` / `{}`) and unwrapped before the call, so every tool input is a JSON object schema as providers and MCP require. This fixes the `auth` delete tools and `pluginmanager.list`.
  - `projectResult` now applies to mutate and destructive results as well (executor, headless runner, MCP mutator and the chat auto-apply result the model sees), so a write result can redact one-time secrets. The UI and audit keep the raw result. New exported `shapeResultForModel`.
  - New `bun run check:ai-surface` drift guard (also in the PR checks) that builds the real tool set and fails on unresolved placeholders, dangling `coveredBy`, unsafe or duplicate names and non-object input schemas.
  - `logstream.setPatternMuted` and `system.issues` no longer name tools in plain text or placeholders inside schema field descriptions.

- 114acf5: MCP server: admin settings UI, and OAuth that works with real MCP clients (Claude Code, Claude Desktop, Cursor, the MCP SDK).

  - **Admin UI.** New **Settings -> Authentication -> MCP Server** tab (shown only with `auth.strategies.manage`, the rule that gates `getMcpOAuthSettings` / `setMcpOAuthSettings`) to enable the MCP server and Dynamic Client Registration and tune the DCR rate limit. It shows the MCP endpoint URL with a copy button, a ready-made `claude mcp add` command, and a warning while DCR is open. Saving reflects the new state without a reload. Command palette entry "MCP Server Settings".
  - **auth-common:** exports `mcpOAuthSettingsSchema`, `McpOAuthSettings`, and `MCP_OAUTH_SETTING_DESCRIPTIONS` (field help text, now shared with the persisted `ai.mcp-oauth` config schema so it cannot drift). The RPC wire shape is unchanged.
  - **OAuth discovery at the origin root.** New `RpcService.registerWellKnownHandler(handler, path)` (backend-api) serves `/.well-known/<path>` and its path-suffixed variants. auth-backend uses it for `oauth-protected-resource`, `oauth-authorization-server` and `openid-configuration`, which MCP clients fetch from the root and previously fell through to the SPA (HTML) or 404. Unmatched `/.well-known/*` paths now return a JSON 404 instead of the SPA shell. BREAKING (for custom `RpcService` implementations only, e.g. test doubles): the interface has a new required method.
  - **MCP 401 challenge.** Every unauthenticated MCP request, `initialize` included, now gets `401` with `WWW-Authenticate: Bearer resource_metadata="<BASE_URL>/.well-known/oauth-protected-resource/api/ai/mcp"`. Previously an anonymous `initialize` succeeded, and the challenge had no header, so clients could not start OAuth. BREAKING: `initialize` without a token is now refused.
  - **DCR for CLI clients.** Loopback redirect URIs (`http://127.0.0.1:<port>/callback`) without `application_type` are now accepted (`clientRegistrationDefaultApplicationType: "infer"`); they were rejected under the OIDC `web` default.
  - **Scopes.** Discovery advertises only the identity scopes and the `checkstack:read` / `checkstack:write` bundles, so clients no longer request (and the consent screen no longer lists) every access rule. Every rule id stays a valid scope.
  - **Login and consent.** The login page now resumes a pending OAuth authorization after sign-in, and the consent page uses Better Auth 1.7's signed `oauth_query` (it still sent the pre-1.7 `consent_code` and could not complete). The consent page shows the client's registered name.
  - **tools/list with the MCP SDK.** Tools whose output is not an object no longer advertise an `outputSchema` (or `structuredContent`); MCP requires object schemas and the SDK rejected the whole tool list.
  - **Disabling MCP cuts off issued tokens.** While the MCP server is disabled, OAuth bearer tokens authenticate nothing.

  State and scale: the MCP settings live in the shared `ai.mcp-oauth` config row (Postgres). Each pod derives its "MCP enabled" flag and the Better Auth plugins from that row on every auth rebuild, which already propagates cross-pod (reload notification plus the one-minute reconcile), so every pod answers the same once the reload lands. Nothing is duplicated; no new pod-local source of truth.

- 49cf0c7: The MCP server now exposes every tool the caller may use, not only reads. `tools/list` returns read, mutate and destructive tools over the `mcp` transport (plus `ai.findTools`) with cursor pagination, a humanized `title`, `annotations` (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) and JSON schemas generated from each tool's zod schemas. Mutating and destructive calls apply directly (the MCP client's own approval is the consent) through the same propose and apply service chat auto mode uses, so they are audited with transport `mcp` and re-check authorization live. Invalid arguments return `isError` with the zod issues, and result text is wrapped as untrusted data. `initialize` returns `instructions` built from the shared prompt sections and the domain guidance sections, and advertises the `prompts` (AI skills) and `resources` (docs pages as `checkstack-docs://<slug>`) capabilities.

  A new `writeTools` setting (`none`, `non-destructive` or `all`, default `all`) in the `ai.mcp-oauth` settings caps what MCP clients may change; it is shown in Settings -> Authentication -> MCP Server and read by ai-backend through the new service procedure `getMcpWriteToolsPolicy`.

  BREAKING CHANGES: the MCP server is stateless. It no longer sends or requires `Mcp-Session-Id`, so clients that relied on the header being present must stop expecting it (spec-compliant clients are unaffected). Write tools are now exposed over MCP by default, so existing deployments should set **Write tools** to `none` if clients must stay read-only. `createMcpRequestHandler` takes `mutator`, `getWriteToolsPolicy` and optional `listSkills`, `docs` and `getGuidanceSections`, and no longer takes `connections`; the MCP connection registry was removed. `mcpOAuthSettingsSchema` and the `setMcpOAuthSettings` input gained a required `writeTools` field.

### Patch Changes

- 49cf0c7: Regenerate the bundled docs index so the assistant's docs search reflects the contract-driven AI tool pages (contract `ai` metadata, the unified tool executor, `ai.findTools`, plugin guidance), the stateless MCP server with write tools, prompts and resources, and the new optional `query`/`limit` list filters.
- 49cf0c7: Regenerated the AI docs index for the new "Limited lists and the `listAccess` pre-handler hook" section in the Teams developer guide.
- 49cf0c7: Regenerate the docs index: the AI overview page now says the MCP server exposes reads and (capped by `writeTools`) changes, not a read-only tool surface.
- 114acf5: Regenerated the AI docs index for the new "Connect an AI client over MCP" guide, the MCP Server settings tab and client-compatibility notes in "OAuth and scopes", the 401 challenge and object-only `outputSchema` in "MCP server", and `registerWellKnownHandler` in the backend plugins page.
- 16015f0: Regenerated the AI docs index for the new "reading the startup log" note in the installation troubleshooting guide's "Database connectivity" section.
- 49cf0c7: Regenerated the AI docs index for the tool-name aliases, non-object input wrapping, the `check:ai-surface` drift guard, secret-safe write results and the "Expose a create that returns a secret" section in the AI developer guide.
- 49cf0c7: Regenerate the docs index: the AI tool-registry, MCP server and config-schema pages now document input-mode tool schemas and transport-neutral tool descriptions.
- 49cf0c7: Make `{{tool:...}}` placeholder matching linear-time. Placeholder names are now limited to tool-name characters (letters, digits, `.`, `_`, `-`, up to 200 characters), which removes a polynomial-backtracking (ReDoS) pattern flagged by CodeQL. Adds `replaceAiToolPlaceholders` to `@checkstack/common` as the single placeholder primitive; ai-backend and the `check:ai-surface` guard now use it instead of their own regex copies.
- 49cf0c7: Add `toInputJsonSchema` (zod input mode; `toJsonSchema` gains an optional `io`). AI tool input schemas (serializer, MCP `tools/list`, the `check:ai-surface` guard) now use it, so fields with a `.default()` are no longer advertised as required and strict MCP clients can omit them. Output schemas are unchanged. The `check:ai-surface` guard now also rejects chat-only approval wording in tool descriptions.
- 49cf0c7: Show every signed-in user how to connect their own AI agent to the MCP server.

  - New `getMcpConnectionInfo` query for any signed-in user, returning only whether the MCP server is enabled (the admin settings stay behind `getMcpOAuthSettings`). It is also an AI read tool.
  - New **Connect an AI agent** card on the Profile page, shown while the MCP server is on, with copyable setup for Claude Code, opencode, Codex, VS Code, the Claude apps and other clients. The admin **Connect a client** card on the MCP Server tab now shows the same per-client setup.
  - `CopyableValue` gains a `multiline` prop that keeps line breaks and indentation, for config files, and single-line values now wrap at spaces first (a command keeps its URL on one line) instead of breaking anywhere.
  - The "Connect an AI client over MCP" guide now covers each client, and the docs index reflects it.
  - Profile page: every section (account details, connect an AI agent, sessions) is now a plain card of the same width and header style under a page header, top-aligned so the page scrolls normally. Before, the cards had mismatched styles, and once they were taller than the screen the profile form was squashed to nothing and the top of the page could not be scrolled into view.

- 4a4dce4: Regenerate the docs index: the custom auth plugins page now lists `notification` as an allowed caller of `getUserById`.
- 712a51d: Regenerate the docs index: the log streams user guide gains a "Muting patterns" section (mute vs hide), and the logstream developer guide documents muted patterns, the `setPatternMuted` procedure and the new AI tools.
- 9a881b7: Regenerated the AI docs index for the new "Manage sessions and connected apps" guide, the token lifetime and disconnect sections in "Connect an AI client over MCP", and the token lifetime, revocation and cookie-cache notes in "MCP server".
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
- Updated dependencies [114acf5]
- Updated dependencies [49cf0c7]
- Updated dependencies [4a4dce4]
- Updated dependencies [9a881b7]
  - @checkstack/auth-common@0.19.0
  - @checkstack/common@0.25.0
  - @checkstack/backend-api@0.37.0
  - @checkstack/catalog-common@2.10.0
  - @checkstack/ai-common@0.7.0
  - @checkstack/sdk@0.143.1
  - @checkstack/integration-backend@0.7.16

## 0.11.11

### Patch Changes

- b946952: Regenerate the AI assistant docs index to reflect the security hardening docs: SSRF redirect and IPv6 handling, DNS-pinned guarded fetch and notification egress, secret-reference authorization (`secrets.secret.use.manage`) and the destination-change re-entry rule, external-login account linking, LDAP/SAML protections, the per-email sign-in throttle, the opt-in `CHECKSTACK_TRUSTED_PROXY_HOPS` and `CHECKSTACK_CONTAINER_SOCKET_ALLOWLIST`, SSH host-key and database TLS verification options, anonymous visibility of private objects, command-palette entity visibility, notification subscription access, satellite auth deadline, telemetry webhook limiting and AI memory/untrusted-data handling.
- e05cf0f: Regenerate the docs index for the environments concept page: who can read an environment's custom fields (callers who could attach a system to it), the read-only **View fields** action, and a warning that custom fields are not secret.
- adeafe0: Regenerated docs index for the reworked user docs on automations: the Automations concept page (a worked first example, what a run knows, templates vs expressions, artifacts, context, modes, and building/testing/debugging), the new "Build your first automation" guide, and the "React to Jira issues" guide (Jira Issue Lifecycle trigger, deletion detection, the "Mirror Jira issues as incidents" template, a step-by-step ticket timeline). Also the earlier-run artifacts and editor-reference sections of the automation primitives reference, and the trigger `connectionProviderId` / `projectPayload` / `title` / `automationTriggerConfigsRef` sections of the automation extending guide. Also the new pick-or-template, field-label and entity-picker sections of the config-schemas guide and the `AutomationOptionsResolverSlot` section of the extending guide, plus the user docs' coverage of pickers, Run now, readable runs and the Last run column.
- b946952: Security hardening across notifications, OAuth, AI, satellites, telemetry webhooks and templates. No configuration changes are needed.

  - `backend-api` / `notification-backend`: the OAuth `state` is now HMAC-signed (keyed from `BETTER_AUTH_SECRET`, falling back to `ENCRYPTION_MASTER_KEY`), carries a nonce and a 10 minute expiry, and is bound to the strategy. The callback rejects forged, tampered, expired or legacy unsigned states, and rejects a callback whose signed-in session belongs to a different user. `returnUrl` must be a same-site relative path, otherwise the default settings page is used. New exports: `signOAuthState`, `verifyOAuthState`, `sanitizeOAuthReturnUrl`. A linking flow that was in progress during the upgrade has to be started once more.
  - `notification-backend` / `notification-common` / `catalog-backend`: notification groups tied to a resource are now only listed (`getGroups`, `listNotificationResources`), subscribable (`subscribe`, otherwise `NOT_FOUND`) and delivered (`notifyForSubscription` fan-out) for users who can read that resource. Read access is contributed by the owning plugin through the new `notificationResourceAccessExtensionPoint`; catalog contributes it for systems and groups (global read rule plus team grants, including private systems). Subscribers who lost access stop receiving notifications; users who can read keep working with no action. Groups with no owning resource and targets without a resolver are unchanged.
  - `ai-backend`: the unattended agent wraps the automation run context in a delimited `<untrusted_data>` block and its baseline prompt says block content is data, never instructions (new optional `untrustedContext` runner input). Saving a `system` memory with `alwaysInject` now requires manage on the system, unattended runs can no longer set `alwaysInject`, and always-injected memories are rendered as attributed, quoted data. Existing memories keep working.
  - `satellite-backend` / `satellite-common`: a malformed `clientId` is answered with `auth_failed` instead of crashing the handler (new `SatelliteClientIdSchema`), message handling errors never escape the socket callback, each socket gets one token verification, and an unauthenticated socket is closed after 30 seconds.
  - `backend`: a throwing plugin WebSocket handler can no longer cause an unhandled rejection. In production, startup logs a prominent warning (it does not refuse to start) when `ENCRYPTION_MASTER_KEY` is a single repeated character or `BETTER_AUTH_SECRET` is the `.env.example` placeholder or shorter than 32 characters.
  - `telemetry-backend`: webhook deliveries are verified before they count against the per-source rate limit, so unauthenticated requests can no longer exhaust a source's budget; failed verifications are bounded separately per source and client IP.
  - `template-engine`: member access to `__proto__`, `constructor` and `prototype` resolves to `undefined`.

- b946952: Harden outbound-request SSRF guards. No configuration changes are needed; legitimate targets (including internal RFC1918 hosts) keep working.

  - `backend-api`: the shared egress guard (`ipInCidr` / `findBlockingCidr`, used by `resolveAndValidateHost`, `createGuardedFetch` and notification egress) now recognizes IPv6 addresses that embed an IPv4 address (IPv4-mapped `::ffff:a9fe:a9fe`, IPv4-compatible, NAT64 `64:ff9b::/96` and `64:ff9b:1::/48`, 6to4, Teredo) and also checks the embedded IPv4 against the IPv4 deny ranges, so a blocked IPv4 target can no longer be reached through its IPv6 spelling. `createGuardedFetch` now rewrites the method on redirect exactly like native `fetch` (only POST becomes GET on 301/302; HEAD stays HEAD on 303).
  - `ai-backend`: `ai.probeUrl` now matches private ranges through the shared guard (fixing the hex-normalized `[::ffff:169.254.169.254]` bypass) and issues the request through `createGuardedFetch` (redirects still not followed).
  - `healthcheck-http-backend`: redirects are still followed (up to 20 hops), but now manually, re-validating every hop against the same egress denylist; `Authorization`/`Cookie` are dropped on a cross-origin hop. Behind a configured proxy, behavior is unchanged.
  - `satellite`: the Prometheus pull executor follows redirects through `createGuardedFetch`, re-validating every hop and dropping the bearer token on a cross-origin hop.
  - `integration-webhook-backend`: the "Send Webhook" automation action now applies the same default egress policy as the HTTP health check (cloud-metadata, link-local, IPv6 ULA blocked; RFC1918 and loopback still allowed) and re-validates every redirect hop.
  - `healthcheck-ping-backend`: a host starting with `-` is rejected (after templating) instead of being passed to `ping`, where it would be parsed as an option.

- f99ca21: Trigger filters get a condition builder and immediate autocomplete.

  - **Fix:** the trigger `filter` and `wait_for_trigger` `filter` fields only offered suggestions after typing `{{`, yet reject `{{ }}` as invalid. They now autocomplete bare payload paths as soon as the field is focused or typed into, and never insert `{{ }}`.
  - **New:** filters are edited as conditions by default: pick a payload field (the list opens immediately), an operator (equals, does not equal, is one of, is none of, contains, does not contain, less/greater than, is set, is not set) and a value. Value inputs follow the field's schema (dropdowns for enums and booleans, number inputs for numbers). Conditions combine with "all" or "any".
  - The builder writes an ordinary bare expression, so the stored definition / YAML / GitOps shape is unchanged. Existing filters load into the builder when they fit it; anything else (nested groups, field-to-field comparisons, other filters) opens in the **Expression** tab and is kept verbatim.
  - A `wait_for_trigger` filter's field list now comes from the awaited event's payload, which is the only scope it is evaluated against.
  - `@checkstack/template-engine`: new `contains` filter (`value | contains(needle)`): substring match for strings, membership for arrays, `false` (never an error) for anything else.
  - `@checkstack/ai-backend`: regenerated docs index for the condition builder and `contains` filter documentation.

- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [e05cf0f]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
  - @checkstack/backend-api@0.36.0
  - @checkstack/auth-common@0.18.0
  - @checkstack/catalog-common@2.9.0
  - @checkstack/common@0.24.1
  - @checkstack/integration-backend@0.7.15
  - @checkstack/sdk@0.142.1
  - @checkstack/ai-common@0.6.9

## 0.11.10

### Patch Changes

- Updated dependencies [34f82c1]
  - @checkstack/backend-api@0.35.4
  - @checkstack/integration-backend@0.7.14

## 0.11.9

### Patch Changes

- b8a00da: Adapt to the access-rule consistency fixes: regenerated docs index for the corrected notification strategy access-rule format (`{ownerPluginId}.strategy.{id}.manage`), and the plugin manager UI now gates install and uninstall actions on the single `pluginManagerAccess.manage` rule.
- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
  - @checkstack/backend-api@0.35.3
  - @checkstack/integration-backend@0.7.13
  - @checkstack/sdk@0.140.1

## 0.11.8

### Patch Changes

- c972254: Upgrade Better Auth to 1.7.1, adopt the OAuth Provider MCP plugin, and enforce
  shared PostgreSQL rate limits atomically. Preserve legacy OAuth tables during
  the schema migration so existing clients can be re-registered safely.
- Updated dependencies [68ef4b2]
- Updated dependencies [c972254]
  - @checkstack/backend-api@0.35.2
  - @checkstack/auth-common@0.17.1
  - @checkstack/integration-backend@0.7.12
  - @checkstack/catalog-common@2.8.4
  - @checkstack/sdk@0.139.1

## 0.11.7

### Patch Changes

- c83d0d1: Regenerate the docs index for the updated status pages and markdown editor pages

  The status-pages architecture guide now documents which markdown renderer a
  public surface must use for operator-authored content and the shared
  `UpdatesTimeline` behind the event history. The markdown-editor guide gains the
  general rule - render a saved editor value with `MarkdownBlock`, never the
  inline `Markdown` - and why the wrong choice passes review unnoticed.

## 0.11.6

### Patch Changes

- c38551f: Regenerate the docs index for the updated mentions page

  The frontend mentions guide now documents the shared `filterMentionCandidates`
  ranking (active-first, and why closed records are offered at all), the
  `isActive` field on `MentionSuggestion`, and the picker's portal behaviour.

  - @checkstack/catalog-common@2.8.3
  - @checkstack/sdk@0.137.1
  - @checkstack/backend-api@0.35.1
  - @checkstack/integration-backend@0.7.11

## 0.11.5

### Patch Changes

- 88f4333: Resolve `#` mentions on public status pages, and check viewability in the admin UI

  Cross-entity mentions previously resolved only in the admin UI, and did so
  without asking whether the reader could actually open the target. Public
  surfaces resolved nothing at all. Three changes, one per delivery context.

  **The admin UI now checks viewability.** `useMentionResolution({ documents })`
  collects the references a page is about to render and asks each owning plugin -
  in ONE batched request - which of them this viewer may read. A mention to a
  deleted or unreadable record now renders as plain text instead of a link to a
  not-found page or an access gate. Backed by new `resolveIncidentRefs` /
  `resolveMaintenanceRefs` procedures, which return ids only (so an unreadable
  record is indistinguishable from a deleted one) and carry the same `listKey`
  read post-filter as their list procedures. They are deliberately not a filter
  over the authoring search list, which hides resolved incidents and would
  silently downgrade valid references.

  **Public status pages now resolve mentions.** A reference becomes a link to the
  target's public detail page when - and only when - the same page publishes that
  target, which is exactly the anti-enumeration gate the detail pages already
  apply. So an operator writing "caused by #Database upgrade" in a public update
  gets a working link, while a mention of an internal-only incident stays plain
  text rather than becoming a link that confirms it exists. Widgets opt in by
  declaring a `mentionType`, so the status-page packages take no dependency on any
  domain plugin.

  **BREAKING CHANGE (behavioural, no API change):** the in-app public status page
  at `/statuspage/view/<slug>` now builds detail-page hrefs. Previously it passed
  none, so incident and maintenance titles rendered as plain text there while the
  same page on a custom domain linked them. Both now behave identically.

  **Notification bodies no longer leak the internal scheme.** `checkstack:` is
  meaningless outside a Checkstack renderer, and channels leaked it differently:
  the email sanitiser stripped the href and left a dead anchor, while Slack's
  mrkdwn emitted `<checkstack:maintenance/9f1c-abc|Database upgrade>` straight to
  the recipient (Discord, Telegram and Teams render markdown natively and would
  have passed it through too). `sanitizeUpdateMessage` now flattens every mention
  to its label before the body reaches any channel, so no channel has to know the
  scheme exists. Flattening also happens before the length bound, so the excerpt
  budget is spent on visible text rather than on an internal URI.

- 56e5375: Migrate the frontend from react-router-dom v7 to react-router v8

  Resolves GHSA-qwww-vcr4-c8h2 (HIGH): React Router before 8.3.0 has an RSC-mode
  CSRF bypass that lets an action execute before the 400 response. Checkstack runs
  a client-side SPA (`<BrowserRouter>`) and does not use RSC mode, so the platform
  was not exploitable through it - but the advisory kept the dependency-graph
  security gate red on every pull request, and the fix is only available in the 8.x
  line, which the auto-remediation deliberately will not reach (it refuses major
  bumps).

  `react-router-dom` has no v8: it was folded into `react-router` in v7 and v8
  ships as `react-router` only. So this is a package swap rather than a range bump:

  - 31 packages now depend on `react-router@^8.3.0` instead of
    `react-router-dom@^7.16.0`, and 97 source files import from `react-router`.
  - The Module Federation host share, `optimizeDeps` and `dedupe` entries move to
    `react-router` (shared singleton `requiredVersion` `^8.0.0`). Remotes never
    shared the router, so the remote contract is unchanged.
  - The syncpack unified-range group tracks `react-router`, keeping the enforced
    single-range guarantee that a past four-range regression motivated.

  The API surface Checkstack uses is unchanged between v7 and v8 - `BrowserRouter`,
  `MemoryRouter`, `Routes`, `Route`, `Link`, `NavLink`, `useLocation`,
  `useNavigate`, `useParams` and `useSearchParams` are all exported by v8 with the
  same signatures - so no routing code changed beyond the import specifier. v8
  requires React >= 19.2.7, which the workspace already pins.

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0
  - @checkstack/auth-common@0.17.0
  - @checkstack/backend-api@0.35.0
  - @checkstack/ai-common@0.6.8
  - @checkstack/catalog-common@2.8.2
  - @checkstack/integration-backend@0.7.10
  - @checkstack/sdk@0.136.1

## 0.11.4

### Patch Changes

- be74b01: Make filtering part of the column contract

  Filtering now joins sorting and searching on `DataTableColumn`: providing
  `filterValue` is what makes a column filterable, with no separate boolean flag,
  exactly as `sortValue` makes it sortable.

  A status column already reads the row for `sortValue` and renders it in `cell`;
  declaring the filter there too means the value is stated ONCE, so the badge, the
  sort and the filter cannot drift apart. Previously the same value had to be
  repeated in a standalone facet.

  ```tsx
  {
    id: "severity",
    header: "Severity",
    cell: (a) => <SeverityBadge severity={a.severity} />,
    sortValue: (a) => severityRank[a.severity],
    filterValue: (a) => a.severity,
    filterOptions: SEVERITY_OPTIONS,  // omit to derive from the data
  }
  ```

  `filterOptions` is optional: omitted, the options are derived from the distinct
  values present in the data, sorted and labelled by the raw value. Declare them
  when the raw values are not what a person should read, when the order carries
  meaning (severity by impact, which deriving would sort alphabetically into
  critical / info / warning), or when an option must stay on offer even though no
  row currently has it.

  Options are derived from the FULL row set, never from what is currently visible.
  Reading them off the filtered rows would let selecting one option delete every
  other option, leaving no way back - the same reason a cell cannot simply publish
  its value upward: rows excluded by a filter never render.

  The standalone `facets` prop keeps its place for a dimension no single column
  owns - the catalog's group and tag filters match several values per row and
  narrow two different row types. Column-derived facets render first, in column
  order, followed by those.

  The announcements table is converted: its severity, status and visibility
  filters now live on the columns that display them.

- be74b01: Migrate the catalog and health-check filters onto the shared filter bar

  Completes the consolidation. Every faceted list surface now renders one control
  set over one state model.

  `@checkstack/ui` gains what those two surfaces genuinely needed:

  - `DataTableFacetControl` splits the PRESENTATIONAL half of a facet from its row
    accessor. The catalog's matching cannot be a `value(row): string` - a system
    belongs to several groups and carries several tags, its health lives in a
    separate status map, and the same three controls also narrow GROUPS, a
    different row type entirely. Such a surface can now use the shared bar and keep
    its own matching, instead of being shut out or supplying fake accessors.
  - `disabled` / `disabledReason` keep a control visibly present-but-unavailable
    (the catalog's health filter before a health source is installed). Preferred to
    dropping the control: present-but-disabled says the capability exists and what
    would unlock it. It also keeps the parameter declared, so a selection arriving
    on a shared link still constrains rather than silently widening the list.
  - A facet option may carry a `tone`, applied while that option is selected. This
    is reserved for a dimension that genuinely IS a status: the health-check run
    filter's green "Healthy" / red "Failing" is the product's vocabulary, and a
    shared control that could not express it would be a downgrade on the one
    surface where colour carries the most meaning. Tone never affects matching.

  Migrated:

  - **Catalog** - `CatalogBrowseToolbar` becomes a thin wrapper over the shared
    bar; the density toggle rides in its `children` slot, since it narrows nothing
    and as a facet would sit behind Clear, where "clear filters" would silently
    reset row height. One toolbar still drives the browse grid and all three manage
    tabs, and `GroupsTab`'s reorder arrows are still gated on the filtered state.
    Environments were filtered by an ad-hoc substring match in the page; they now
    go through the shared logic and match descriptions too.
  - **Health checks** - the list toolbar (a self-declared copy of the catalog's)
    and both hand-rolled pill groups are deleted. The run-history filters gain URL
    persistence, so a filtered run view is now shareable, and both pill groups gain
    the `aria-pressed` and labelled group they were missing.

  All existing URL parameters are preserved, guarded by tests, so links shared
  before the migration still reopen the same view - including the catalog's
  per-system "view health checks" link, whose server-side authorization path is
  deliberately kept as a control without a row accessor.

- be74b01: Move every table's filters into the table itself

  The earlier migration unified how filter controls are BUILT but left several
  rendering above their table as a detached bar, justified by the filtering
  running server-side. That justification was wrong: where the narrowing runs says
  nothing about where the control belongs, and a bar floating above a card reads
  as unrelated to the list under it.

  Now in the table's own bar:

  - **Incidents** and **maintenances** - the Status column declares `filterValue`,
    so the control sits with the column it filters. The selection still narrows
    the list query, which is what actually reduces the fetch; the column filter
    re-applying it over already-scoped rows is a harmless no-op.
  - **Automation run history** - same, with the status pills.
  - **Health-check list** - search, strategy and status move onto their columns.
    The assigned-system control has no row to read (selecting a system swaps the
    data source, which is what makes the catalog's per-system link work without
    health-check grants), so it rides in as a control-only facet.
  - **Health-check drawer** - the run-status control moves into the runs table.

  `DataTable`'s `facets` now accepts a control WITHOUT a row accessor, rendered but
  not applied. That is what lets a server-applied dimension stay in the table's bar
  instead of forcing a second bar onto the page.

  Fixes a trap the move exposed: with server-side filtering an empty `data` means
  either "none exist" or "none match", and three of these pages rendered their
  onboarding empty state either way - automation's run history replaced the whole
  table, taking the filter controls with it, so a filter matching nothing could not
  be cleared. Each now suppresses its `emptyState` while a filter is active and
  offers a "no matches, clear filters" state instead.

  Three surfaces deliberately keep an external bar, each narrowing more than one
  list: the catalog toolbar (a browse grid plus three manage tabs), the automation
  list (one table per accordion group), and the health-check drawer's source
  control (it scopes the charts as well as the runs). The history detail page's
  list is not a `DataTable` at all.

- be74b01: Add native facet filtering to DataTable, with URL-persisted state

  Search and "narrow by status/severity/type" had no home in `DataTable`, which
  owned only a free-text box whose query lived in internal state a page could not
  observe. So every surface that needed to know what was filtered - to gate a
  control, to render its own empty state, to put the view in a shareable link -
  abandoned the built-in search entirely and hand-rolled the lot. Across the repo
  that produced 18 surfaces rendering filter UI outside `DataTable` against 17
  using only its built-in search, with six different renderings of the same select
  and three different "show everything" sentinels.

  `DataTable` now accepts:

  - `facets` - declarative `{ id, label, options, value }` filters rendered beside
    the search box, ANDed with each other and with the search, with a Clear
    affordance and a `noResultsState` that fires on facet emptiness.
  - `filters` / `onFiltersChange` / `onClearFilters` - the state is controllable,
    so a page can observe it. Omit them and the table owns it internally.
  - `surface={false}` now also insets the filter bar with a separating rule, so a
    table nested full-bleed in a page's own Card no longer has its controls flush
    against the card's edges.

  New exports:

  - `useDataTableFilters` persists filter state to the URL, so a filtered view is
    shareable, survives a reload, and returns intact from a row's detail page. It
    exposes `active` (for gating controls a filtered view makes ambiguous) and a
    `debounced` variant for server-side query inputs, plus `paramPrefix` for two
    filtered tables on one page.
  - `DataTableFilterBar` renders the same controls for a list surface that is not
    a table, so a card grid filters identically to one.
  - `useDebouncedValue`, which had been copied verbatim into six plugin packages,
    each carrying a comment noting that no shared version existed.

  The announcements manage table is migrated onto it as the first consumer,
  dropping its local filter module in favour of facet declarations.

- be74b01: Regenerate the docs index for the per-location health-check documentation: the
  environments guide and the satellites concept page now describe slices as
  (environment, location) pairs and explain that the worst location decides a
  check's status.
- be74b01: Regenerate the docs index for the status-pages architecture page

  The status-pages developer-guide page gained a `resolveDetail` section (per-item
  detail pages return the full update timeline + description) and a note on
  `X-Forwarded-Host` host resolution behind an edge proxy. The checked-in docs
  index that backs the AI assistant's docs search is regenerated to reflect it.

- be74b01: Regenerate the docs search index for the updated team-access documentation

  The "Teams and access" concept page and the "Create a team" guide were updated
  to describe team-scoped visibility (a member or manager sees and manages their
  own team without the global `auth.teams.read` rule, and the Teams page is open
  to any signed-in user). The AI assistant's docs index now reflects that wording.

- be74b01: Regenerate the docs index for the notification-strategies guide, which now
  documents that a user-authored update message is embedded as markdown via
  `buildUpdateMessageSuffix` and that active-content safety comes from the
  renderer (`markdownToHtml`), not from escaping the notification body.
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

- be74b01: Let teams that manage a resource administer its team access (delegation)

  Editing a resource's team access on the "Who can change this" editor (add/remove
  teams, toggle Manage, toggle Private) was gated on the GLOBAL `auth.teams.manage`
  rule on both the frontend and backend, so only a platform admin could do it -
  even a member of a team that already manages the resource saw the editor
  read-only.

  `writeRelation`, `removeRelation` and `setObjectPublic` now authorize per-object:
  the caller may edit a resource's team access when they can MANAGE that specific
  resource - a global `auth.teams.manage` admin, a holder of the resource's own
  `<type>.manage` rule (e.g. `catalog.system.manage`), or a member of a team that
  holds an editor/owner grant on it. A team that only reads the resource (viewer
  grant), or has no grant and no global rule, is read-only and CANNOT elevate its
  own or another team's access. The check reuses the existing ReBAC engine
  (`tupleStore.check({ action: "manage" })`), so team-only (private) resources are
  respected: a global resource-manager who is not on a granted team cannot reach a
  private resource - only a `teams.manage` admin or a granted team can. The first
  grant on an otherwise-unscoped resource still requires one of the global rules.

  A new `canManageObjectAccess` query runs the SAME authorization, and the
  `TeamAccessEditor` gates its write controls on it instead of the global rule, so
  the UI shows exactly the controls a write would accept (no frontend/backend
  drift). The backend re-checks on every write, so it remains the security
  boundary.

  BREAKING CHANGE: granting/revoking a team's access to a resource is no longer
  admin-only - it is delegated to whoever can manage that resource. If you relied
  on only `auth.teams.manage` holders being able to change resource team-access,
  note that members of a team that manages the resource can now do so too (a
  read-only team still cannot).

- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
  - @checkstack/auth-common@0.16.0
  - @checkstack/catalog-common@2.8.1
  - @checkstack/sdk@0.135.1
  - @checkstack/backend-api@0.34.1
  - @checkstack/integration-backend@0.7.9

## 0.11.3

### Patch Changes

- 6c8b36b: Regenerate the AI docs search index to reflect the team-scoping of catalog
  Groups and Environments and the new `create.alsoAcceptCreatorOf` sibling
  create-capability seam (Teams and access, Systems and groups, and Environments
  concept pages, plus the backend Teams reference).
- 6c8b36b: Regenerate the docs index for the Phase 5 source-ecosystem documentation:
  the rewritten satellite-telemetry pull model, the telemetry-sources
  listener/derive/reference-type sections, the migrated Prometheus and
  syslog flows in the metric/log guides and concepts, and the satellite
  capability updates.
- 6c8b36b: Regenerate the docs index for the new stream-to-system links developer
  guide page and the tool-registry output-slimming (`projectResult`)
  convention section.
- 6c8b36b: Regenerate the docs index to include the new "Telemetry sources and sinks"
  developer-guide page (the platform-level source/sink abstraction, source
  types, sinks, RLAC and satellite execution), including the webhook
  signature-verification section's note that adding a signature descriptor to an
  already-shipped source type requires rotating each existing instance's webhook
  secret.
- 6c8b36b: Regenerate the docs index for the new trace-correlation developer guide
  page and the correlation sections added to the logstream and tracestream
  pages.
- 6c8b36b: Regenerate the docs index to include the new "Trace streams" developer-guide
  page (OTLP ingestion, tail-based sampling, storage tiers, query API and the
  traces telemetry sink).
- 6c8b36b: Regenerate the docs index for the tracestream health-integration and
  satellite-forwarding sections and the satellite-telemetry trace-receiver
  documentation.
- 6c8b36b: Promote the user-scoped cross-plugin RPC client into
  `@checkstack/backend-api` (`createUserScopedRpcClient` +
  `forwardableAuthHeadersFrom`): the caller-identity re-entry used by
  "cannot expose what you cannot see" gates (catalog readability on stream
  links, satellite binding auth, AI deferred tool routing, status-page
  publish) now has ONE implementation instead of six near-verbatim copies.
  Only the session cookie and bearer Authorization are ever forwarded, and a
  request without them re-enters anonymous (fail closed). ai-backend,
  status-page-backend and telemetry-backend migrate to the shared export;
  behavior is unchanged.
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
  - @checkstack/auth-common@0.15.0
  - @checkstack/backend-api@0.34.0
  - @checkstack/catalog-common@2.8.0
  - @checkstack/common@0.23.0
  - @checkstack/sdk@0.133.1
  - @checkstack/integration-backend@0.7.8
  - @checkstack/ai-common@0.6.7

## 0.11.2

### Patch Changes

- 56af572: Regenerate the docs index for the hidden-patterns documentation: the
  user-guide log-streams page now describes hiding noisy patterns (raw-line
  skip, aggregates keep counting, unhide via the Patterns tab), and the
  developer guide documents the engine's hidden-id set and its propagation.
- 56af572: Regenerate the docs index for the updated log-stream masking documentation:
  the pattern engine's number rule now keeps letter-attached digits (`S3`,
  `utf8`, `sha256`) literal and only masks numbers behind a non-alphanumeric
  separator.
  - @checkstack/ai-common@0.6.6
  - @checkstack/auth-common@0.14.0
  - @checkstack/backend-api@0.33.0
  - @checkstack/catalog-common@2.7.3
  - @checkstack/common@0.22.0
  - @checkstack/integration-backend@0.7.7
  - @checkstack/sdk@0.132.0

## 0.11.1

### Patch Changes

- 6540703: Regenerate the docs index for the config-schemas guide update: dynamic
  dropdowns now document `configNumber` fields with `x-options-resolver`
  (numeric value coercion) and the requirement to declare same-form sibling
  reads in `x-depends-on`.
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

## 0.11.0

### Minor Changes

- d00e099: Make a catalog System's free-form `metadata` (custom fields) genuinely usable
  end to end, mirroring how Environment custom fields already work. Previously a
  System's `metadata` column was writable but nothing consumed it - it did not
  surface in templating, could not be set via GitOps, and had no UI editor, so
  models (and users) had no way to understand what it was for.

  Now a system's custom fields are surfaced everywhere an environment's already
  are:

  - **Config templating**: a system's fields render as
    `{{ system.metadata.<key> }}` in templatable health-check config (e.g. an
    HTTP URL). They are namespaced under `.metadata` so a field named `id`/`name`
    can never shadow the structural `{{ system.id }}` / `{{ system.name }}`.
  - **Satellites**: the fields ride the satellite assignment
    (`SatelliteAssignment.systemMetadata`) so satellite runs template
    `{{ system.metadata.<key> }}` identically to local runs.
  - **UI**: the System editor gains a free-form key/value custom-fields editor
    (extracted into a shared `CustomFieldsEditor` used by both the System and
    Environment editors).
  - **GitOps**: the `System` kind accepts optional `spec.fields`, replaced on
    every reconcile (same shape as the `Environment` kind).
  - **Script collectors**: inline TS collectors read `context.system.metadata`
    (SDK editor types updated), and shell collectors get one
    `CHECKSTACK_SYSTEM_<FIELD>` env var per field, mirroring
    `CHECKSTACK_ENV_<FIELD>`. A field that normalizes to a reserved name
    (`CHECKSTACK_SYSTEM_ID`/`_NAME`) is now skipped with a warning rather than
    clobbering the built-in; the same reserved-name guard was added to the
    environment shell-env builder (previously a custom field named `id`/`name`
    could shadow the structural var).
  - **Editor autocomplete/preview**: the health-check editor offers
    `{{ system.metadata.<key> }}` completions and previews their values when a
    concrete system is in context.

  The AI assistant is corrected on two fronts:

  - The catalog create/update-system (and create-environment) tool schemas now
    `.describe()` their `metadata` field, so a model knows it is free-form custom
    fields that surface in templating - not a tagging/labeling mechanism - and
    should only set keys the user explicitly asks for.
  - A new "Acting on requests" chat system-prompt rule tells the assistant to
    perform a requested change via its tool instead of deflecting to a manual
    GitOps/UI how-to, and to name the missing permission when a tool is genuinely
    unavailable. (This entry also covers the regenerated docs index reflecting the
    updated GitOps/templating docs.)

  State & scale: a system's metadata continues to live solely in the
  `catalog.systems.metadata` Postgres column and is read via the existing
  `getSystem` RPC, so every pod reads the same value. The satellite assignment
  carries a per-dispatch snapshot for the duration of that run (ephemeral,
  re-read on the next dispatch), not a second source of truth. No new table or
  migration.

### Patch Changes

- 4568dcc: Regenerate the bundled docs index so the assistant's docs search reflects the
  new satellite telemetry documentation: the satellite concept page's telemetry
  forwarding and scraping section, the ship-logs and ship-metrics satellite
  sections, the connect-a-satellite telemetry env-flag reference, and the new
  developer-guide "Satellite telemetry" reference page (capability extension
  point, protocol envelopes, backpressure, just-in-time secrets, and
  binding-based authorization).
- a74fa01: Redesign the assertion builder for readability by non-technical operators.
  Conditions now read as sentences with inline controls -
  "[Response Time] must [be less than] [500] ms" - driven by the collector
  metadata that already powers the auto-charts:

  - Field names come from `x-chart-label` (with a humanized fallback) instead
    of machine-derived paths like "Body → Status"; nested fields compose as
    "TLS › Days Left".
  - Numeric values render their `x-chart-unit` suffix; boolean conditions use
    the collector's `x-chart-true-label`/`x-chart-false-label` prose ("must be
    successful" instead of "Is True").
  - The field picker sorts by `x-chart-priority` and groups JSONPath fields
    under "Advanced" (with an inline expression input and example help);
    "Add condition" seeds the highest-priority field instead of the first one.
  - Incomplete conditions (missing value, invalid regex, blank JSONPath) show
    an inline explanation and block Save through the editor's existing
    validity plumbing; duplicate conditions get a hint.
  - Persisted data is untouched: field paths, operator strings, and the
    `CollectorAssertion` shape are byte-for-byte unchanged, so existing checks
    round-trip as-is. The builder is now typed against `CollectorAssertion`
    directly (the duplicated local `Assertion` type and its casts are gone),
    and the dead `CollectorList` component was removed.

  The `@checkstack/ai-backend` patch is the regenerated docs index for the
  documentation pages updated in this release (assignment flow, assertions,
  and the slimmed system/incident/maintenance edit dialogs).

- d9f2771: Regenerate the assistant's docs index to cover the new security-maintenance
  content: Renovate `lockFileMaintenance`, the `bunfig.toml` supply-chain
  cooldown, why the lockfile PR needs a changeset to rebuild the production
  image, and the PR-time split between the dependency-graph gate
  (`security_deps`, full npm graph incl. devDependencies) and the container gate
  (`security`, OS/apk packages only).
- 4568dcc: Regenerate the assistant's docs index to cover the new log-streams content: the
  Log streams concept page (tiered storage, Drain patterns, important events,
  source tokens, log health checks, absence, retention), the Ship logs to a stream
  guide (OTel Collector, Fluent Bit, Vector, curl, and rsyslog configs plus
  backpressure and size limits), and the Log streams backend architecture
  reference (ingestion pipeline, state-and-scale answers, Drain convergence, health
  integration, retention jobs, RLAC, and the token cache convention).
- 4568dcc: Regenerate the docs index for the new Metric Streams documentation (concept
  page, ship-metrics guide, and the backend architecture reference).
- 4568dcc: Regenerate the assistant's docs index to cover the new "Realtime signals: scope
  to a resource when a signal is high-frequency" section of the query-invalidation
  developer guide: declaring a signal `resourceKey`, registering resource-scoped
  signals on a frontend plugin, how a query is matched (input-keyed detail queries
  vs the `signalScopeMeta` opt-in for resource-agnostic lists), per-resource
  coalescing, and why foreign signals stay blanket.
- Updated dependencies [a74fa01]
- Updated dependencies [d00e099]
  - @checkstack/catalog-common@2.7.3
  - @checkstack/backend-api@0.33.0
  - @checkstack/sdk@0.130.1
  - @checkstack/ai-common@0.6.6
  - @checkstack/auth-common@0.14.0
  - @checkstack/common@0.22.0
  - @checkstack/integration-backend@0.7.7

## 0.10.12

### Patch Changes

- 1f20b5a: chore(ai-backend): regenerate docs index

  Picks up the anomaly-detection page's updated state-machine and signals
  sections, which now document the `cleared` transition emitted when an
  unconfirmed suspicious anomaly row is deleted.

- 5e704cd: chore(ai-backend): regenerate docs index

  Picks up the frontend extension-points and plugins pages, which now document a
  single `UserMenuItemsSlot` ordered by `priority`, in place of the removed
  `UserMenuItemsBottomSlot` and a `group`-based grouping system that was never
  implemented.

  - @checkstack/sdk@0.129.1
  - @checkstack/catalog-common@2.7.2
  - @checkstack/backend-api@0.32.1
  - @checkstack/integration-backend@0.7.6

## 0.10.11

### Patch Changes

- bd41130: docs(ai): regenerate the docs search index for the cache-system architecture updates

  The `cache-system` developer-guide page now documents the shipped Redis backend
  and a "Distributed caching and horizontal scale" section (why the platform
  caches use the shared `CacheManager` instead of pod-local caches, and that a
  horizontally-scaled deployment must select a distributed backend). Regenerated
  `core/ai-backend/src/generated/docs-index.ts` so the assistant's docs search
  reflects the new content.

- bd41130: Regenerate the docs search index for the status-pages architecture page (which
  now documents the per-category and per-environment-origin gates on status-page
  email subscription fan-out) and the frontend extension-points page (the catalog
  badge-data boundary is now used by the management systems table too).
- Updated dependencies [bd41130]
  - @checkstack/backend-api@0.32.0
  - @checkstack/auth-common@0.14.0
  - @checkstack/integration-backend@0.7.5
  - @checkstack/catalog-common@2.7.1
  - @checkstack/sdk@0.128.1

## 0.10.10

### Patch Changes

- 43e4484: Regenerate the docs search index to reflect the "monitor across environments"
  guide note that disabling an environment for a health-check assignment clears
  its status from the system rollup immediately.
- 43e4484: Regenerate the AI docs index to reflect the new "Resolve in bulk, never per
  item" guidance in `developer-guide/architecture/status-pages`, which documents
  the status-page bulk-by-id endpoints (`getBulkRunStats`,
  `getBulkIncidentUpdates`, `getBulkMaintenanceUpdates`) resolvers use to avoid
  N+1 RPC fan-outs.
- 43e4484: Add a database query profiler to the OpenTelemetry/Prometheus metrics layer.

  Two new scoped-db duration histograms answer "how long do queries take, and how long is a connection held", labelled by BOUNDED attributes only:

  - `checkstack.db.query.duration` (`schema`, `operation`) — wall-clock of a standalone scoped query (`BEGIN` + `SET LOCAL search_path` + query + `COMMIT`), recorded at the scoped-db proxy seam for every `.then`/`.execute`/`$count` path.
  - `checkstack.db.transaction.duration` (`schema`) — connection-hold time of a `withScopedTransaction` batch, the guard against a batch pinning a pooled connection (e.g. slow non-DB work wrapped in a transaction).

  For the per-statement drill-down (which exact SQL is hot, not just which operation kind), the host optionally exports Postgres' `pg_stat_statements` view: `checkstack.db.statements.{calls,exec_time_ms,rows}` counters plus a `mean_exec_time_ms` gauge, bounded to the top-N statements by total execution time (`CHECKSTACK_DB_STATEMENTS_TOP_N`, default 25). It is self-disabling: when metrics are enabled the backend probes the connected database once and, if `pg_stat_statements` is not active (extension absent or the role cannot read the view), registers nothing and logs a single info line — a clean no-op with zero cost. The whole layer remains off unless `CHECKSTACK_METRICS_ENABLED` is set.

  The `@checkstack/ai-backend` bump is the regenerated docs search index reflecting the expanded observability page.

- 43e4484: Regenerate the AI docs index to reflect the updated
  `CatalogSystemActionsSlot` contract documentation (the slot now passes
  `visibleSystemIds` so per-row fillers can bulk-fetch per-system data without an
  N+1) in `developer-guide/frontend/extension-points`.
- 43e4484: Regenerate the AI docs search index to cover the new SNMP health-check page
  (strategy/collector config, result metrics, transport-failure vs assertable-metric
  semantics, and Counter64 handling) and the rewritten "connect a satellite" step
  that sets execution per assignment via Catalog -> system -> Health Checks ->
  Execution, rather than on the check template.
- 43e4484: Regenerate the bundled docs search index to reflect updated documentation:
  SLO downtime now counting incident-forced health overrides
  (user-guide/concepts/slo), granular status-page email subscriptions
  (developer-guide architecture + notifications/subscriptions), and status-page
  environment publishing (user-guide/concepts/environments + status-pages
  architecture).
- 43e4484: Regenerate the AI docs search index to cover the new webhook notification
  channel page (stable JSON payload contract, HMAC-SHA256 request signing, and the
  SSRF egress guard on user-supplied webhook URLs) and the strategies-page best
  practice on guarding user-supplied URLs against SSRF with `validateWebhookUrl`
  plus `redirect: "error"`.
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

- 43e4484: Batch hot-path scoped-db reads/writes into single transactions to cut per-query round-trips.

  The scoped-db proxy wraps every standalone query in its own `BEGIN → SET LOCAL search_path → query → COMMIT`, so a path issuing N sequential queries paid N round-trips and checked out a connection N times. These reads/writes now run under one `withScopedTransaction`, collapsing the batch to a single `SET LOCAL` on one connection. Behavior is unchanged:

  - healthcheck: `getSystemHealthOverview`'s `1 + N·(2+E)` read fan-out.
  - incident/maintenance: `getIncident`/`getMaintenance` (4 reads), `getManyEntityStates`, `listOpenIncidentsBySystem` / `getActiveMaintenancesBySystem`, `getMaintenanceWindowsForRange`; the `list*` / `*ForSystem` per-row `N+1` system lookups collapsed to a single set-based `inArray` read; maintenance `transitionStatus` update+insert made atomic; `addUpdate`/`editUpdate`/`addLink` use `.returning()` instead of a follow-up re-select.
  - ai: `appendMessage`, memory `saveOrUpdate`.
  - notification: `resolveInheritedGroups`.
  - status-page: subscriber `verify` (4 reads) and `unsubscribe` (3 reads).
  - announcement: `getActiveAnnouncements` / `dismissAnnouncement` / `createAnnouncement`.
  - gitops: `upsertProvenance`.

- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
  - @checkstack/catalog-common@2.7.0
  - @checkstack/backend-api@0.31.1
  - @checkstack/sdk@0.127.1
  - @checkstack/integration-backend@0.7.4

## 0.10.9

### Patch Changes

- f93ee7a: Regenerate the in-app docs search index for the contract-derived access-gating docs.

  The bundled docs index (`generated/docs-index.ts`) is regenerated so the rewritten
  `developer-guide/frontend/access-gating` page and the updated
  `developer-guide/backend/teams` reference (now recommending the gate-fused
  `useGatedMutation` / `useProcedureAccess` / `useSurfaceAccess` hooks instead of the
  removed `useCanCreate`) are searchable by the in-app AI assistant. Generated content
  only; no code behavior change.

- 8aae4e2: Regenerate the in-app docs search index for the environment fan-out UI docs.

  The bundled docs index (`generated/docs-index.ts`) is regenerated so the updated
  "Monitor a service across staging and production" guide (per-(check, environment)
  overview rows, the last-healthy stamp, the environment-slice "X of Y checks
  failing" count, and the deduplicated per-environment notification) and the
  Notifications concept page (no duplicate rollup notification for fanned-out
  systems) are searchable by the in-app AI assistant. Generated content only; no
  code behavior change.

- d0eddc9: Regenerate the AI docs search index to cover the new health-check execution and
  scheduling page (per-environment recurring jobs, the convergence reconciler, the
  event-driven rollup consumer, and the slow-check bulkhead) and the
  `checkstack.healthcheck.deferred` metric added to the observability reference.
- d0eddc9: Regenerate the AI assistant docs index to reflect the new
  "Batching queries with `withScopedTransaction`" section in the Drizzle schema /
  scoped-database developer guide, the new
  "Metrics (OpenTelemetry + Prometheus)" section on the backend observability
  page, and the `startDelay` phase-offset / de-clustering guidance added to the
  queue-system recurring-scheduling section.
- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [d0eddc9]
- Updated dependencies [d0eddc9]
- Updated dependencies [d0eddc9]
- Updated dependencies [f93ee7a]
  - @checkstack/common@0.22.0
  - @checkstack/catalog-common@2.6.3
  - @checkstack/backend-api@0.31.0
  - @checkstack/auth-common@0.13.0
  - @checkstack/sdk@0.126.1
  - @checkstack/ai-common@0.6.6
  - @checkstack/integration-backend@0.7.3

## 0.10.8

### Patch Changes

- 390d9cf: Regenerate the docs search index to include the new "Monitor containers" guide,
  the container health-check documentation, and the integration-lane note about
  the Docker-backed socket-proxy test, so the AI assistant can surface the secure
  socket-proxy setup and the Container strategy/collectors.
- fc64fad: Regenerate the docs search index to reflect the updated dependency
  documentation: scoping a dependency to a specific check and/or environment with
  per-cell severity, the dependency-aware automatic map layout (layered
  arrangement, center-on-box, reset layout), and the read-only up/downstream
  dependency panel on system detail pages. This lets the AI assistant answer
  questions about all of it.
- 9d30324: Regenerate the AI docs search index for the incident health-override docs: the
  Incidents concept page now documents "Override system health" and the Health
  checks page notes that a system's worst-wins rollup folds in active incident
  overrides.
- b218e3e: Regenerate the bundled docs index to reflect the new "Data tables" frontend
  guide and the updated list-states page (DataTable replaces the removed
  ResponsiveTable/MobileCardList pattern).
- Updated dependencies [390d9cf]
  - @checkstack/backend-api@0.30.0
  - @checkstack/integration-backend@0.7.2
  - @checkstack/sdk@0.125.1

## 0.10.7

### Patch Changes

- c55d7c6: Regenerate the docs index for the healthcheck metrics refactor: the rewritten
  health-check charts guide (unified `@checkstack/ui` chart kit, prioritized
  auto-chart tile grid), the new master-detail frontend pattern page
  (`SplitPane` / `VirtualList`), the new chart metadata keys
  (`x-chart-priority`, `x-chart-good-direction`), and the assertion outcomes
  and analytics documentation (per-run outcomes, per-bucket pass/fail counts,
  ingest-time satellite evaluation, rollup survival).
- a83bcc2: Move the assistant memory UI onto a system's About sidebar.

  The **Assistant Memories** button now lives in the About card of a system's
  detail page (catalog `SystemMetaSlot`), where it belongs, instead of on the
  platform "About Checkstack" page. Clicking it opens a Sheet listing the memories
  the assistant has saved about that specific system. As before, the button hides
  entirely - and fires no `listMemories` request - for users without
  `ai.memory.read`; delete and always-apply remain server-enforced
  (`ai.memory.manage`).

  The platform `AboutSectionsSlot` (`plugin.about.sections`) remains available as
  a general extension point for plugins to contribute self-gating section cards to
  the About page; it just no longer hosts the memory button, and its About-page
  comment no longer references the memory feature.

  The `@checkstack/ai-backend` bundled docs index is regenerated to reflect the
  updated `ai/memory.md` and `frontend/extension-points.md` content.

- Updated dependencies [c55d7c6]
  - @checkstack/common@0.21.0
  - @checkstack/backend-api@0.29.1
  - @checkstack/sdk@0.123.1
  - @checkstack/ai-common@0.6.5
  - @checkstack/auth-common@0.12.2
  - @checkstack/catalog-common@2.6.2
  - @checkstack/integration-backend@0.7.1

## 0.10.6

### Patch Changes

- faf98f5: Regenerate the assistant docs index for the config-secrets documentation: the
  "three secret mechanisms" distinction and the "Config-secret extraction channel
  (`configSecret`)" section in the secrets platform page, the updated strategy and
  integration-provider examples (`configSecret({ id })`), and the health-checks
  concept page.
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

- Updated dependencies [faf98f5]
  - @checkstack/backend-api@0.29.0
  - @checkstack/common@0.20.0
  - @checkstack/integration-backend@0.7.0
  - @checkstack/sdk@0.122.1
  - @checkstack/ai-common@0.6.4
  - @checkstack/auth-common@0.12.1
  - @checkstack/catalog-common@2.6.1

## 0.10.5

### Patch Changes

- e819276: Update the generated docs index to reflect the new "Asserting on JSON response
  bodies" section in the health-checks concept page.
- Updated dependencies [e819276]
  - @checkstack/backend-api@0.28.0
  - @checkstack/integration-backend@0.6.10

## 0.10.4

### Patch Changes

- b4e0832: Update the generated docs index to reflect the new HTTP health check
  authentication documentation (the Authentication picker in the first-health-
  check guide).

## 0.10.3

### Patch Changes

- 0cac684: Update the generated docs index to reflect the access-gating documentation
  changes (anonymous behavior of the capability hooks, the new "Gate
  affordances, not structure" section, and the dependency map's signed-in-only
  note).
  - @checkstack/sdk@0.119.1
  - @checkstack/backend-api@0.27.1
  - @checkstack/integration-backend@0.6.9

## 0.10.2

### Patch Changes

- 7c18b25: Update the generated docs index to reflect the rewritten "Script styles"
  section of the script health-checks reference (renamed heading + new
  content clarifying the top-level `return` vs `export default` rule).
- Updated dependencies [e430fbe]
- Updated dependencies [eab80e3]
- Updated dependencies [0d912a3]
  - @checkstack/common@0.19.0
  - @checkstack/backend-api@0.27.0
  - @checkstack/auth-common@0.12.0
  - @checkstack/catalog-common@2.6.0
  - @checkstack/sdk@0.118.1
  - @checkstack/ai-common@0.6.3
  - @checkstack/integration-backend@0.6.8

## 0.10.1

### Patch Changes

- baf9b6e: Regenerate the in-app docs search index for the updated script health-check
  reference (the editor now surfaces the assigned environment).

  The bundled docs index (`generated/docs-index.ts`) is regenerated so the
  revised `user-guide/reference/script-health-checks` page is searchable by the
  in-app AI assistant. Generated content only; no code behavior change.

## 0.10.0

### Minor Changes

- defb97b: feat(ai): clickable answer options in chat (askOperator)

  Add an `askOperator` tool the assistant calls to ask a question with clickable
  answer chips (plus an optional free-text box) instead of a plaintext list.
  Clicking a chip sends that answer as the operator's next message. The chat
  renders the chips from a `__question` tool-output card, mirroring the existing
  confirm-card pattern, and calling the tool ends the turn (the operator's choice
  arrives as their next message).

  The system prompt now steers the model to use `askOperator` for discrete-choice
  clarifications (which system, which protocol, how often, which environment),
  reserving prose questions for free-form values like a URL.

- defb97b: feat(ai): add an onboarding playbook to the chat assistant

  When a monitoring-setup tool is in scope this turn (creating a system, proposing
  a health check, or managing environments), the chat system prompt now injects an
  onboarding section that steers the model to prefer the HTTP strategy for a URL,
  ask before guessing, create-and-assign a check in one step, and use environments
  instead of cloning a system per deployment stage. Like the automation playbook,
  it stays out of the always-on prompt on pure read turns.

### Patch Changes

- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
  - @checkstack/catalog-common@2.5.0
  - @checkstack/common@0.18.0
  - @checkstack/sdk@0.116.1
  - @checkstack/ai-common@0.6.2
  - @checkstack/auth-common@0.11.2
  - @checkstack/backend-api@0.26.1
  - @checkstack/integration-backend@0.6.7

## 0.9.1

### Patch Changes

- 2e20792: Regenerate the in-app docs search index for the new "App boot" frontend guide

  The bundled docs index (`generated/docs-index.ts`) is regenerated so the new
  `developer-guide/frontend/app-boot` page is searchable by the in-app AI
  assistant. Generated content only; no code behavior change.

- Updated dependencies [2e20792]
- Updated dependencies [2e20792]
  - @checkstack/backend-api@0.26.0
  - @checkstack/ai-common@0.6.1
  - @checkstack/auth-common@0.11.1
  - @checkstack/catalog-common@2.4.3
  - @checkstack/common@0.17.0
  - @checkstack/integration-backend@0.6.6
  - @checkstack/sdk@0.115.1

## 0.9.0

### Minor Changes

- 748dc50: Fix automation expression fields and harden the Jira search action so actions are reliable to author.

  - **Expression fields reject `{{ }}` at save time.** `when` / `conditions` / a `condition` guard / `wait_until.condition` / a trigger or `wait_for_trigger` `filter` / `repeat.for_each|while|until` / `numeric_state.value` are BARE expressions and reference fields directly. Wrapping one in `{{ }}` (template syntax) used to pass validation and then throw a parse error at dispatch time. A new schema refinement (`collectExpressionDelimiterIssues`) now blocks the save (create / update / GitOps / editor) with a clear message. The misleading "Template returning truthy/falsy" schema descriptions are reworded to say "bare expression (no `{{ }}`)".
  - **Fixed three built-in templates** that wrapped their `when` condition in `{{ }}` (`ai-triage-file-jira-bug`, `jira-comment-transition-on-recovery`, `ai-severity-escalation`) and the webhook-subscription migration that emitted a `{{ }}`-wrapped `systemFilter` condition.
  - **The artifact-wiring validator now scans bare expression conditions**, not just `{{ }}` template spans, so a dropped `<artifactType>` segment (e.g. `artifacts.find.found` instead of `artifacts.find.issue_search.found`) is still caught in a `when` / `condition`.
  - **Jira `search_issues` correlation overhaul.** `statusCategory` is now a dropdown (`new` / `indeterminate` / `done`) instead of free text. A new `labels` filter (`labels in (...)`, AND of all labels) is the reliable way to find the ticket for a specific system, and the two Jira built-in templates now tag issues with a stable `checkstack-sys-<systemId>` label on create and search by it instead of fuzzy `summaryContains`. A search whose CONFIGURED filter renders empty now fails loudly instead of silently broadening to "every ticket in the project". Results are ordered `created DESC` so `firstIssueKey` is deterministic.
  - **Fixed `{{ }}` autocomplete hiding upstream artifacts in raw config fields.** The raw multi-type editor (used by Jira `summary` / `description` and every other `["raw"]` action-config field) matched its autocomplete query without trimming the leading space after `{{`, so typing `{{ arti` produced the query `" arti"`, which matched nothing — the popup emptied the instant a letter was typed and `artifacts.*` (and all other fields) never appeared. The query is now trimmed before matching (the autocomplete logic was extracted to a pure, unit-tested helper). This was most visible on an action nested in a `choose` branch, where upstream artifacts are exactly what you reference. The popup rows also now keep the distinguishing leaf segment (`…analysis.summary`) visible instead of end-truncating every deep path to an identical shared prefix.
  - **Editor UX: expression vs template is now visible.** `TemplateValueInput` gains a `mode` prop; in `expression` mode it shows a focus hint ("reference fields directly, without `{{ }}`") and an inline error the moment a `{{ }}` delimiter is typed, instead of failing only at save / run time. Every expression-field editor (conditions, trigger / `wait_for_trigger` filters, `repeat` for_each/while/until, `window.partitionBy`) now runs in expression mode, and their misleading "Filter template" / "Condition template" labels and `{{ }}` placeholders are corrected.
  - **AI assistant guidance corrected.** The `building-automations` doc (bundled into the AI docs index) no longer tells the model to wrap a condition in `{{ }}`.
  - **Jira provider docs corrected.** The setup help advertised a fabricated nested `payload.system.name`; platform events expose flat `systemId` / `systemName`, so the example payload and template-syntax snippet now use the real flat shape.

  BREAKING CHANGE: An automation definition that wrongly wrapped a condition / filter in `{{ }}` is now rejected on save. These definitions already failed at run time; re-save them with the braces removed (e.g. `artifacts.find.issue_search.found != true`).

### Patch Changes

- @checkstack/sdk@0.113.1

## 0.8.0

### Minor Changes

- 8cad340: Stop the assistant from exposing its internal tools as a user how-to.

  Asked "how do I add a system to the catalog?", the chat assistant answered with
  the internal tool name (`catalog.createSystem`) and its input JSON schema - but
  the operator cannot call tools and never sees them; that is the assistant's own
  mechanism, not a workflow. The chat system prompt now instructs the model that
  tools are its own (not a public API), and that a how-to must be answered in
  product terms (the UI, grounded in docs) and/or by offering to do it for the
  operator - never by presenting tool names, tool input JSON, or parameter schemas
  as steps to follow. Chat-only; the headless runner is unchanged.

- 8cad340: Tell the assistant to re-fetch when resuming an idle conversation.

  The chat loop replays earlier tool results verbatim with no age annotation, and
  the system prompt injects "current time" but never how long the thread has been
  idle. So resuming an old chat, the model answered from stale captured data (a
  check's old name, a "failing" status) instead of the current state.

  The turn now measures the idle gap before the message (the conversation's
  last-activity timestamp, captured before the new message is appended) and, once
  it exceeds 10 minutes, folds a "Data freshness" directive into the system prompt
  instructing the model to re-call the relevant read tools for current state
  rather than trust results from earlier in the thread. The directive sits at the
  volatile end of the prompt (next to the time line), so the cache-friendly stable
  prefix is unaffected; an active back-and-forth never sees it.

- 8cad340: Improve AI chat/agent steering, MCP conformance, doc grounding, and provider seams.

  - Tool feedback self-correction: a validation failure or duplicate tool call now surfaces as a thrown tool error (a distinct AI-SDK `tool-error` result part) instead of an ordinary success value, so the model is told the call failed and retries. Confirm cards remain success results and carry a structured `status: "awaiting_operator"`. The headless agent runner surfaces tool failures the same way instead of returning `{ error }` as data.
  - System prompts are now sectioned (clear `##` headings, blank-line separation) with the safety-critical access-scope and investigation rules near the top. The ~600-token automation-building playbook is no longer always-on: it loads only when an automation tool is in scope (or via the `automation-author` skill). Headless author overrides are wrapped in an `<author_instructions>` delimiter.
  - Model-family seam: connections may declare `modelFamily` (`anthropic` | `openai` | `generic`, default `generic`). The transport stays `@ai-sdk/openai-compatible` for every value; capable families get a lighter-touch prompt-calibration note. Per-turn volatile preambles (memory/skill/summary) now follow the stable base prompt for prompt-cache friendliness on caching-capable gateways.
  - MCP Streamable-HTTP conformance (spec `2025-06-18`): `tools/list` advertises `outputSchema` and `tools/call` returns `structuredContent` for tools that declare an output; `Mcp-Session-Id` is required and validated on post-initialize requests; the negotiated `protocolVersion` is echoed; cross-site `Origin` requests are refused.
  - Doc grounding relevance is now a corpus-size-stable relative signal (top-hit gap to the runner-up) instead of an absolute BM25 threshold. The per-read result clamp budget derives from the connection's `contextWindowTokens` instead of a hardcoded constant.
  - The topical pre-classifier round-trip can be disabled per connection (`disableTopicalClassifier`); the in-prompt off-topic decline then carries it.
  - Steering de-duplication: the "when to call this / pass a UUID, not a name" trigger guidance now lives only in the tool `description` (where it travels with the tool), and the chat system prompt's investigation section keeps only cross-tool strategy and the universal id-discipline rule, so the two can no longer drift.
  - Tool descriptions are now stable across permission modes: the per-mode note ("(auto-applied...)", "(requires human confirmation...)") is no longer appended to a tool's `description` at wire time. The conversation's mode is conveyed once by the system prompt's permission-mode line, keeping tool identity decoupled from conversation state.

- 8cad340: Keep an active chat Skill's voice in force through the final answer.

  A user Skill (e.g. "write like a redneck") held during tool-calling steps but
  normalized back to professional tone in the synthesized reply. Cause: the
  multi-step loop's forced final-answer step (`prepareFinalAnswerStep`) REPLACES
  the whole system prompt with a tool-less "write your final answer now, be
  concise" instruction - dropping the skill preamble on the exact step that writes
  the user-visible answer.

  The final-answer step now carries the active skill guidance through (appended
  after the base final-answer instruction, so the style is the last thing the model
  reads), so the skill's voice governs the synthesized reply too instead of being
  silently dropped after tool calls.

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
  - @checkstack/ai-common@0.6.0
  - @checkstack/backend-api@0.25.0
  - @checkstack/common@0.17.0
  - @checkstack/drizzle-helper@0.0.6
  - @checkstack/auth-common@0.11.0
  - @checkstack/integration-backend@0.6.5
  - @checkstack/catalog-common@2.4.2
  - @checkstack/sdk@0.112.1

## 0.7.2

### Patch Changes

- Updated dependencies [2ec8f64]
  - @checkstack/backend-api@0.24.1
  - @checkstack/integration-backend@0.6.4

## 0.7.1

### Patch Changes

- b1a5f3c: Status pages: first-class custom domains with a locked-down public surface.

  A published status page can now be served on its own host (e.g. `status.acme.com`),
  isolated from the admin UI at three layers:

  - **Data.** A new platform extension point (`publicHostResolverExtensionPoint` in
    `@checkstack/backend-api`) lets the owning plugin map an incoming `Host` to a
    published page. On a matched custom domain, a core host-routing middleware
    serves ONLY the single public read (`getPublishedStatusPage`), `/api/config`,
    the public bundle's assets, and the on-demand-TLS hook. Every other `/api/*`,
    all of `/rest/*`, the admin docs, and the platform endpoints
    (`/.checkstack/*`, `/.well-known/jwks.json`) return 404. `/api/config` returns
    the custom domain itself as `baseUrl`, so the bundle's RPC client can only
    call back into the same locked-down origin - never the admin origin.
  - **Code.** The custom-domain host loads a separate minimal public bundle that
    ships none of the admin app (no sidebar, auth, signals, command palette, or
    plugin loader). The frontend entry checks `/api/config` first and dynamically
    imports only the public bundle on a public host, so the admin chunk is never
    fetched there.
  - **Ownership.** Domains are added in the builder, verified via a DNS TXT record
    (`_checkstack-verify.<domain>`), and route only once verified AND published.
    An `/.well-known/checkstack/authorize-domain` hook lets an on-demand-TLS edge
    (Caddy, Cloudflare for SaaS, cert-manager automation) mint certificates only
    for verified domains. TLS is terminated at the edge, matching how the platform
    already serves its primary domain.

  Builder gains a Custom domain panel (set / verify / remove + DNS instructions).

  Widget renderers are now pluggable too. A plugin that contributes a backend
  widget type can ship its frontend renderer with `defineStatusWidgetRenderer`
  (in `@checkstack/status-page-common`) via its `extensions[]`; the status-page
  frontend resolves each block's renderer by id, merging built-ins (which win on a
  clash) with plugin-contributed ones. Previously only the built-in renderers
  existed, so a third-party widget type had no way to draw on a page.

  Third-party renderers work on custom domains too. A backend widget type can
  declare `rendererRemote` (its frontend npm package); the published-page response
  then lists exactly the renderer remotes that page needs, and the minimal
  custom-domain bundle loads only those on demand via Module Federation. The set
  is derived from the page's widget types (operator-controlled, never visitor
  input) and the loaded code is the operator's own trusted plugin, so it does not
  widen the data surface (the only reachable data endpoint on a public host is
  still the single public read).

  Hardening (from review): WebSocket upgrades are gated on custom-domain hosts
  (they bypass the HTTP middleware), so no socket endpoint is reachable there;
  custom domains route ONLY `public`-visibility published pages (an
  `authenticated` page never routes nor leaks its slug); `setCustomDomain` rejects
  the platform's own host, IP literals, and internal suffixes; and the host-lookup
  cache is size-bounded against unique-host floods. The host-routing decision is
  unit-tested.

  NOT breaking. New `status-page-common` contract procedures (`setCustomDomain`,
  `verifyCustomDomain`, `removeCustomDomain`) and `customDomain*` columns on the
  `status_pages` table (additive migration).

  (`@checkstack/ai-backend` is a patch only: its generated docs index now includes the custom-domain documentation.)

- Updated dependencies [b1a5f3c]
  - @checkstack/backend-api@0.24.0
  - @checkstack/integration-backend@0.6.3
  - @checkstack/catalog-common@2.4.1
  - @checkstack/sdk@0.109.1

## 0.7.0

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

- Updated dependencies [551eaa9]
- Updated dependencies [d2077bd]
- Updated dependencies [5c6393f]
  - @checkstack/ai-common@0.5.0
  - @checkstack/auth-common@0.10.0
  - @checkstack/backend-api@0.23.0
  - @checkstack/common@0.16.0
  - @checkstack/catalog-common@2.4.0
  - @checkstack/sdk@0.108.1
  - @checkstack/integration-backend@0.6.2

## 0.6.1

### Patch Changes

- bb6f0fe: Fix REST query-parameter coercion. Query-string values arrive as strings, but
  contract input schemas declare real types (e.g. `listIncidents`'
  `includeResolved: z.boolean()`), so `/rest/...?includeResolved=true` was
  rejected with "expected boolean, received string". The REST handler now wires
  oRPC's `SmartCoercionPlugin`, which reads each procedure's JSON schema and
  coerces query/path/header strings to the declared type before validation -
  correctly mapping the string `"false"` to the boolean `false` (rather than the
  `Boolean("false") === true` trap). Booleans, numbers, and ISO-8601 dates now
  work as query params across every plugin's REST surface. The native oRPC
  surface is unaffected (it already carries real JSON types).

  Also regenerates the bundled docs index (`@checkstack/ai-backend`) to pick up
  the new "Typed query parameters" section in the public REST API reference.

  - @checkstack/sdk@0.107.1

## 0.6.0

### Minor Changes

- 4134ed9: Add persistent "operator memory" for the AI assistant: it can save a durable
  finding and recall it in later conversations, for knowledge the platform does
  not otherwise store. Memories are scoped `user` (a private preference/policy) or
  `system` (a fact about one system, shared with anyone who can read it), and the
  model picks the scope at save time. Recall is on-demand via a `searchMemory`
  tool; `saveMemory` is proposed (confirmed in chat, capped per run for the
  unattended automation agent) and deduplicates by updating a near-match instead
  of duplicating; `deleteMemory` is destructive (always confirmed, never offered
  to the agent). Each memory carries an `alwaysInject` flag (the model proposes it,
  the operator can flip it in the UI): an always-inject memory is prepended to the
  system prompt every turn, so an always-apply preference (e.g. a writing-style
  rule) takes effect during generation instead of waiting to be recalled. A new
  `ai_memory` table backs it; `user` memories are owner-scoped and `system`
  memories are gated by the same per-system team grants the catalog applies. New `ai.memory.read` / `ai.memory.manage` access rules
  (default-on, admin-revocable) gate the tools. Memory content is treated as data
  (never instructions), secret-scrubbed on save, and never used to cache live
  state. A Memories settings page and a per-system memory card let operators view
  and prune what the assistant has saved.
- 6005271: Add AI "skills" - reusable prompt templates for the chat assistant and the
  `ai_analyze` automation action. A skill bundles a system-prompt fragment, an
  optional starter prompt, and (for analyze) suggested output fields, tagged with
  the surfaces it targets.

  Skills come from two sources merged into one catalogue: builtin skills
  contributed by core/plugins via the new `aiSkillExtensionPoint`, and GLOBAL
  user skills authored by operators (new `ai_skill` table) and visible to everyone
  who can read skills. New access rules `ai.skill.read`, `ai.skill-create.manage`
  (a dedicated create permission), and `ai.skill.manage` (edit/delete, author-only
  with admin moderation) gate the feature - all default-on, admin-revocable.

  The chat composer gains a skill picker (its system prompt seeds the turn, its
  starter prompt seeds the message box); the `ai_analyze` action gains an optional
  `skillId` that seeds the system prompt, prompt (when blank), and output fields
  (when none) - explicit config always wins. A new "AI skills" settings page lets
  operators browse, view full details (prompts + output fields), publish, edit,
  and delete their global skills. Ships six builtin skills across chat and analyze.

  To support rich pickers, `@checkstack/ui`'s `DynamicForm` gains a `catalog`
  options style (`x-options-style: "catalog"`, with resolver options carrying an
  optional `description`) that renders a browsable modal of cards instead of a
  plain Select, and `@checkstack/backend-api` propagates the new annotation. The
  shared `PageHeader` now wraps a long subtitle beside its actions instead of
  letting them overlap.

### Patch Changes

- 079369a: Fix the AI analyze action's structured output (`outputFields`) failing on
  OpenAI-compatible providers without native structured-output support (OpenRouter,
  DeepSeek, Ollama, ...). The JSON schema sent via `responseFormat` is silently
  dropped by those providers, and the prompt never described the schema, so the
  model was never told which fields were required and omitted them ("No object
  generated: response did not match schema"). The structured-output pass now
  embeds the JSON Schema in the prompt, so it works on any OpenAI-compatible model.
  The repair loop is also more effective: on a failed attempt it now feeds back the
  specific field-level validation errors and the model's rejected output (instead
  of the generic "did not match schema" message) and reinforces the schema more
  firmly on repeated misses.
- 4134ed9: Stop the chat assistant from dead-ending on a guessed documentation slug. The
  `getDoc` tool now tells the model the slug must come from a `searchDocs` /
  `listDocs` result, and when an unknown slug is requested its error names the
  closest real pages (matched on the slug's own words) so the model recovers in
  one step instead of guessing another slug.
- Updated dependencies [4134ed9]
- Updated dependencies [6005271]
- Updated dependencies [4134ed9]
- Updated dependencies [4134ed9]
  - @checkstack/ai-common@0.4.0
  - @checkstack/backend-api@0.22.0
  - @checkstack/auth-common@0.9.1
  - @checkstack/integration-backend@0.6.1
  - @checkstack/sdk@0.106.1
  - @checkstack/catalog-common@2.3.6

## 0.5.0

### Minor Changes

- ebef442: feat(automation): gate integration actions on the runAs service account's permissions

  **BREAKING.** Integration automation actions resolve credentials through a
  trusted service rather than the bounded `runAs` client, so they previously
  bypassed the runAs least-privilege model entirely: anyone able to author an
  automation could create Jira tickets, send Teams/Webex messages, etc. on any
  configured connection, with a zero-permission service account. This closes that
  gap.

  - **Actions declare `requiredAccessRules`** and the dispatch engine enforces
    them against the resolved `runAs` principal BEFORE the action runs (failing
    the step if missing) - the authorization point integration actions lacked.
  - **Each integration plugin defines per-action access rules**, e.g.
    `integration-jira.create_issue.manage` / `search_issues.read` /
    `transition_issue.manage` / `add_comment.manage`,
    `integration-teams.post_message.manage`,
    `integration-webex.post_message.manage`.
  - **`automation.propose` checks the same up front**, surfacing a per-action
    missing-permission error on the review card; `listActions` now exposes each
    action's `requiredAccessRules`, and `getBindableApplications` now returns each
    app's effective `accessRules`.
  - **New `integration.read` rule** gates `listConnectionSummaries` /
    `resolveConnectionOptions` (previously open to any authenticated user), so
    discovering connections and resolving their field options requires a grant.
  - **The AI assistant picks a capable runAs up front.**
    `automation.listServiceAccounts` now returns each account's `accessRules` and
    `automation.getCapabilitySchema` returns each action's `requiredAccessRules`,
    so the model selects a service account whose permissions cover the actions it
    uses instead of proposing and being rejected. When the operator did not name a
    runAs and more than one account qualifies, it ASKS which to use rather than
    choosing the automation's identity itself; when none has the needed rules it
    says which rule(s) to grant.

  **Migration:** existing automations whose service account does not hold the new
  rules will fail at the gated action until an admin grants the matching rule(s)
  to the service account's role (e.g. add `integration-jira.create_issue.manage`).
  Admin (`*`) service accounts are unaffected. Grant `integration.read` to roles
  that author integration-using automations so the editor's connection pickers and
  dropdowns keep working for non-admins.

### Patch Changes

- Updated dependencies [ebef442]
- Updated dependencies [ebef442]
  - @checkstack/integration-backend@0.6.0
  - @checkstack/auth-common@0.9.0
  - @checkstack/ai-common@0.3.0
  - @checkstack/sdk@0.105.1
  - @checkstack/catalog-common@2.3.5
  - @checkstack/backend-api@0.21.7

## 0.4.0

### Minor Changes

- c4bebbb: feat(ai): close the agent feedback loop and harden boundary awareness

  Tighten the agentic workflows so the model understands its context, grounds
  itself in the docs, asks instead of guessing, and never surfaces unvalidated
  output to the user.

  - **Propose validation feedback loop.** A proposable tool's `dryRun` now throws
    the shared `ToolValidationError` (exported from `@checkstack/ai-backend`) when
    the model's drafted input is semantically invalid (fabricated `runAs`, unknown
    `connectionId`, unwired/wrong-typed artifact reference). Chat catches it and
    returns the structured `issues` to the MODEL as the tool result so it
    self-corrects and re-proposes, instead of throwing a raw "the assistant hit an
    error" at the operator and losing the proposal. Holds in both modes: in `auto`
    mode a draft that fails validation is fed back, never auto-applied, so a broken
    automation is never created. The failed attempt is not counted by the per-turn
    duplicate guard, so the corrected retry is allowed.
  - **Headless AI action hardening.** The unattended agent runner now injects a
    shared baseline prompt stating its boundaries (bounded service account;
    changes apply immediately and irreversibly; an empty result may be a
    permission boundary, not "nothing exists"; ground concepts in the docs; never
    fabricate). An author-supplied `systemPrompt` now APPENDS to this baseline
    instead of replacing it, so an override can never silently drop a safety line.
    The structured-output pass gained a bounded repair loop: on a schema miss it
    feeds the validation error back and retries before failing, so a recoverable
    near-miss self-corrects while a malformed object still never reaches a
    downstream `choose`/`condition`.
  - **Chat prompt clarity.** The chat system prompt now names the `searchDocs` /
    `getDoc` tools and tells the model to ground concept/how-to answers in the
    docs, to ASK the operator a clarifying question rather than invent a missing
    value, that an empty/short result may be its own access scope (never assert a
    definitive all-clear), and which permission mode the conversation is in.
  - **Schema polish.** `system.issues` `systemIds` and `automation.propose`
    `runAs` now carry field-level `.describe()` guidance steering the model to real
    ids from `catalog_listSystems` / `automation.listServiceAccounts` (never a name
    or an invented value). The propose-time connection check now emits a soft
    "could not verify" issue when the action catalog cannot be loaded, instead of
    silently skipping the check and letting a fabricated `connectionId` through.

- c4bebbb: feat(ai): teach the chat assistant how to build working automations

  The AI assistant fabricated values it should have sourced from the platform -
  an invented `runAs`, a hand-rolled HTTP fetch with a placeholder URL/token, or
  a script return value that was never wired downstream - so its proposed
  automations failed to save or run.

  The chat system prompt now carries an automation-building playbook that tells
  the model to discover before drafting: introspect capabilities and schemas,
  pick a real `runAs` from `automation.listServiceAccounts` (never invent one),
  reference a real `connectionId` from `automation.listConnections` for
  integrated systems (never hand-roll an HTTP fetch), model decisions and gates
  as a side-effect-free `choose`/`condition` over a prior query action's
  artifact, fall back to a fetch script with `secretEnv` secrets plus
  `variables`-sourced URL/params for non-integrated systems (and tell the
  operator to allowlist egress to that host), give every output-producing action
  an id and wire it downstream with the full
  `{{ artifacts.<actionId>.<artifactType>.<field> }}` path (the `<artifactType>`
  segment is required and easy to drop, which silently resolves to `undefined`),
  and validate any script with `automation.testScript` before proposing.

- c4bebbb: feat(ai): add a docs sitemap and stop the assistant looping on doc search

  On an under-documented conceptual question the assistant burned dozens of tool
  calls re-running near-identical `searchDocs` queries: the BM25 ranker returns
  hits for any query that shares a common word ("system", "health"), so "nothing
  found" never looked like nothing, and the model had no map of what pages exist.

  Two changes:

  - **New `ai.listDocs` tool** returns the documentation sitemap (every page's
    slug, title, description; optional `section` filter). The model can see what
    IS and ISN'T documented and jump straight to the right page with `getDoc`,
    instead of fuzzing `searchDocs` - and when no page fits, conclude the docs do
    not cover the topic.
  - **`ai.searchDocs` now returns a `note`** alongside the hits: empty results and
    weak-scoring hits tell the model to consult `listDocs` or say the docs do not
    cover it, rather than reword and retry. The system prompt's docs-grounding
    guidance leads with `listDocs` and forbids the re-search loop.

  Verified end-to-end: the conceptual question that previously took ~54 calls
  (mostly repeated junk searches) now resolves in ~21 distinct, purposeful calls
  (sitemap + a handful of distinct page reads) and returns a more precise,
  docs-grounded answer.

- c4bebbb: fix(ai): guarantee the agent turn always ends with an answer

  The chat loop and the headless AI action cap tool-call rounds with
  `stepCountIs(MAX_STEPS)`. A model that kept calling tools right up to the cap
  made the loop terminate on a tool-call step with NO final text - the operator
  got a blank reply and the AI action an empty summary. This was acute with
  reasoning models (e.g. DeepSeek-R1 style), which put their work in the hidden
  reasoning channel and "keep thinking about searching" indefinitely when a doc
  search does not surface a clean answer.

  The final allowed step is now a forced answer: `prepareStep` removes all tools
  for that step (`activeTools: []`) and overrides the step system prompt to tell
  the model its tool budget is spent and it must answer now from what it gathered
  (saying so plainly if the docs do not cover the question, rather than guessing).
  The same guard runs in the headless agent runner.

  `activeTools: []` is used deliberately instead of `toolChoice: "none"`: with some
  OpenAI-compatible models the latter makes the model emit its raw tool-call markup
  as the answer text. Verified end-to-end against a reasoning model: a hard
  conceptual question that previously returned an empty reply now returns a
  grounded answer that correctly distinguishes what the docs cover from what they
  do not.

- c4bebbb: feat(ai): allow more tool-call rounds per turn

  The agent loop's per-turn step budget was tight enough that a thorough
  investigation (resolve ids, fan out across signal sources, read several docs)
  could exhaust it before answering. Raise the budgets:

  - Chat: `MAX_STEPS` 8 -> 16 (the final step is the forced answer, so ~15 rounds
    of actual tool use).
  - AI action (headless runner): default `maxSteps` 8 -> 12, and the per-action
    config cap 20 -> 30 so authors can dial it higher for deep tasks.

  The per-principal tool rate-limit budget and the optional per-connection spend
  cap remain the real cost ceilings, so this only widens how much investigating a
  single turn may do, not how much a principal may spend overall.

### Patch Changes

- 0ffe357: fix(ai): make the chat off-topic classifier a deny-list (fewer false refusals)

  The topical pre-classifier refused legitimate operations questions such as
  "analyze the problems <system> has in <environment>" with "That looks outside
  my scope". The system prompt was an allow-list that enumerated resources and
  CRUD verbs, so anything phrased with an unlisted verb (analyze, investigate,
  diagnose, ...) or about an unlisted concept could fall through to OFF_TOPIC.

  The classifier is now a deny-list: everything is ON_TOPIC by default and only a
  few clearly-unrelated categories (general-purpose coding help, creative
  writing, math/homework, general trivia/world knowledge) are rejected. It no
  longer enumerates resources, tools, or verbs, so adding new tools/resources
  never requires a prompt edit. The fail-open parser is unchanged.

- Updated dependencies [c4bebbb]
- Updated dependencies [c4bebbb]
  - @checkstack/ai-common@0.2.0
  - @checkstack/integration-backend@0.5.0
  - @checkstack/sdk@0.104.1

## 0.3.0

### Minor Changes

- 0b6f01b: feat(ai): add the system.issues aggregator tool and system-signals extension point

  `ai-backend` gains a new read tool, `system.issues`, that returns ALL current
  system issues - failing health checks, breaching or at-risk SLOs, active
  anomalies, open incidents, active maintenances, and dependency problems -
  aggregated across every system in ONE call. The assistant is steered to reach
  for it FIRST whenever asked whether there are issues, what is down, or for an
  overall health overview, instead of polling each per-domain tool. The tool is
  gated by `catalog.system.read`.

  The tool owns no domain knowledge. A new backend `systemSignalsExtensionPoint`
  lets any plugin register ONE `SystemSignalsContributor` from its own `init`; the
  tool fans out across every contributor and merges their per-system maps. Each
  contributor enforces its OWN per-source access gate - returning an empty map
  (never throwing) when the principal lacks access - and reads from shared, durable
  storage so the answer is identical on every pod. `ai-backend` imports no
  capability plugin's `*-common` to collect signals; the dependency direction stays
  plugin -> `@checkstack/ai-backend`.

  The maintenance plugin now registers a `system.issues` contributor (sourceId
  `maintenance`) from its backend `init`, surfacing in-progress maintenances
  alongside the other sources. The contributor enforces its own
  `maintenance.read` gate and reads active maintenances for all systems globally
  via a new `getActiveMaintenancesBySystem` service method. The row->signal mapping
  is extracted into a new pure `deriveMaintenanceSignals` deriver in
  `@checkstack/maintenance-common`, shared by the backend contributor and the
  frontend `MaintenanceSignalsFiller` so the two surfaces stay in lockstep.

  The new `systemSignalsExtensionPoint`, `SystemSignalsContributor`,
  `SystemSignalsExtensionPoint`, and the `system.issues` tool factory plus its
  pure helpers (`mergeSystemSignalsMaps`, `collectSystemSignals`,
  `toSystemIssuesOutput`, schemas) are exported from `@checkstack/ai-backend`.

### Patch Changes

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

  - @checkstack/sdk@0.103.1
  - @checkstack/backend-api@0.21.6
  - @checkstack/integration-backend@0.4.6

## 0.2.0

### Minor Changes

- 2428bfc: fix(ai): make AI tool names provider-safe (no "." in names)

  LLM providers (and the MCP spec) require tool names to match
  `^[a-zA-Z0-9_-]+$`, but our tool names are qualified as `<plugin>.<tool>`
  (e.g. `incident.list`, `dependency.list`). The "." caused the model backend to
  reject the tool list, so chat tool-calling failed after deploy.

  Tool names are now normalized to a provider-safe form at the single
  registration chokepoint (the tool registry) and in the projection-routing
  table: the "." namespace separator is mapped to "\_" (so `incident.list`
  becomes `incident_list`). The registry key, the name serialized out to the
  model / MCP client, and the name the model echoes back in a tool call are all
  the same normalized string, so the round-trip needs no reverse lookup. Any
  other illegal character is an authoring mistake and is now rejected at
  registration rather than silently rewritten.

  BREAKING: AI tool names exposed over the MCP `tools/list` endpoint change from
  the dotted form (`incident.list`) to the underscored form (`incident_list`).
  MCP clients that referenced tools by their dotted names must update to the
  underscored names. (Chat was already broken by the provider rejection, so this
  only changes the working MCP surface.)

## 0.1.6

### Patch Changes

- f9cfdae: fix(dependency): gate the dependency map behind its own non-public access rule

  Anonymous users could see the "Dependency Map" nav entry and open the page
  (which then rendered empty) because the map was gated by `dependency.read`,
  which is public so that dependency _warning_ badges stay visible on the
  catalog and dashboard.

  The full topology map is now gated by a dedicated `dependency.map` access
  rule that is granted to authenticated users by default but is NOT public, so
  anonymous visitors no longer see the nav entry or reach the page. The
  `getAllDependencies`, `getNodePositions`, and `saveNodePositions` endpoints
  move to this rule too, and the dashboard dependency signal now renders as
  plain text (not a map link) for users without map access. Per-system
  dependency warnings stay on the public `dependency.read` rule, so warning
  badges/alerts/signals remain visible to everyone as before.

  Admins can still grant `dependency.map` to the anonymous role to make the
  map public again.

  Note: the default-rule sync is add-only, so on existing deployments the
  anonymous role keeps any rules already granted. Since `dependency.map` is a
  brand-new rule the anonymous role never had it, so the map is hidden from
  anonymous users immediately after upgrade with no admin action required.

  - @checkstack/sdk@0.101.1

## 0.1.5

### Patch Changes

- 56e7c75: Hide navigation, actions and links that the current user cannot use, so anonymous
  and read-only users no longer see entries that lead to "Access Denied" or to
  actions the server would reject.

  - **Sidebar**: a nav entry can now declare a dynamic `nav.isVisible({ accessRules, isAuthenticated })` predicate (in addition to the static `accessRule`). A group whose every entry is filtered out is no longer rendered. The filtering/grouping logic is extracted to a pure, unit-tested helper.
  - **Infrastructure**: its sidebar entry is shown only when the user can READ at least one contributed tab (queue, cache, …), instead of always (it previously had no static rule because tabs are contributed at runtime).
  - **Notification Settings**: hidden from anonymous users - notifications are per-user, so an anonymous visitor can't have any.
  - **Anomaly Mute / Suppress**: the "Mute" / "Mute all" controls (a per-user preference) are hidden from anonymous visitors; the "Suppress" control is gated on `anomalyAccess.feed.manage`. Both were previously always visible.
  - **Dashboard**: the "Open Catalog" actions (which open the manage-only Catalog config page) are hidden from users without `catalogAccess.system.manage`, and the "View catalog" link is gated on `catalogAccess.system.read`.
  - **Dashboard status signals**: the per-system status rows contributed by plugins (`SystemSignalsSlot`) now render as a LINK only when the user can open the target, and as plain text otherwise. `SystemSignal` gains an optional `accessRule`; the healthcheck, anomaly, and dependency fillers set it for their gated targets (check-history / assignments / dependency-map). Signals pointing at ungated pages (incident / maintenance / SLO detail) stay links.
  - **Plugin Manager**: the "Install plugin" button (which opens the install-gated page) is hidden from users with only `plugin` view access.
  - **Satellites**: the page is entirely manage-gated, but its route/sidebar entry was gated on `read`, so read-only users saw the nav item and hit "Access Denied" on click. The route and nav entry now require `satellite.manage`.

  The `@checkstack/ai-backend` bump is only the regenerated bundled docs index
  (the frontend routing guide gained the `nav.isVisible` section); no code change.

  **BREAKING (`@checkstack/frontend-api`):** the `AccessApi` interface gains a
  required `useIsAuthenticated()` method. Custom `AccessApi` implementations must
  add it (it returns `{ loading, isAuthenticated }`). The built-in auth
  implementation and the no-auth fallback already do. `NavEntry` also gains an
  optional `isVisible` predicate (purely additive).

- Updated dependencies [0626782]
- Updated dependencies [56e7c75]
  - @checkstack/backend-api@0.21.5
  - @checkstack/common@0.15.0
  - @checkstack/ai-common@0.1.3
  - @checkstack/integration-backend@0.4.5
  - @checkstack/sdk@0.100.1

## 0.1.4

### Patch Changes

- b50916d: Fix "Date cannot be represented in JSON Schema" crashing the AI chat. Zod v4's
  `toJSONSchema()` throws on `z.date()` (and even `z.coerce.date()`) by default,
  and the chat hit this in TWO places:

  - **`@checkstack/backend-api`** `toJsonSchema()` (the OpenAPI generator and AI
    tool-introspection / MCP substrate) called it with no options.
  - **`@checkstack/ai-backend`** the agent loop hands the Vercel AI SDK the raw
    Zod tool input, and the SDK runs its OWN `toJSONSchema()` (throwing) to build
    the model-facing tool schema - so a single date field in any tool input
    crashed every chat turn (the whole tool list is projected before the model is
    called).

  Both now render dates as `{ type: "string", format: "date-time" }` (their wire
  shape) and degrade other unrepresentable types to `{}` instead of throwing.

  For the model boundary, a single `dateSafeModelSchema()` helper hands the SDK a
  ready-made date-safe schema plus a validator that COERCES the ISO strings the
  model emits back into real `Date`s before parsing with the original schema
  (refinements and the downstream RPC client, which expects `Date`s, keep
  working). A single `toModelSchema()` entry point applies this at EVERY point a
  schema is handed to the model - chat tool inputs, the headless agent runner's
  tool inputs (the automation "AI Action"), and `generateObject` structured
  output - gated so non-date schemas are untouched, so individual tool / agent
  definitions never special-case dates. Regression tests cover the converter, the
  AI tool serializer, and the model-schema generation + coercion helper, including
  the full inbound round-trip with the exact ISO shape a live model emits
  (`...T22:00:00Z`, no milliseconds).

  **Timezone correctness.** Because the model produces dates as text, the chat now
  enforces an unambiguous wire contract: a date-time tool argument MUST be RFC 3339
  with an explicit timezone offset. Zone-less (`2026-07-01T22:00:00`) and date-only
  (`2026-07-01`) values are rejected with a model-readable error (the model
  self-repairs), instead of being silently interpreted in the pod's local zone -
  which would resolve the same string to different instants across pods. To resolve
  an operator's bare "22:00", the browser's IANA timezone is sent with every chat
  turn and folded into the system prompt, so each operator's times are interpreted
  in their own zone by default. When no browser zone is available (a headless
  automation AI Action), the reference zone falls back to the host/container
  timezone (`TZ`), not UTC. A format-matrix test covers every common shape a model
  might emit. The chat UI shows the operator which timezone is in use, and the
  `TZ` override is documented for operators.

  **Current time in context.** The model has no clock, so the system prompt now
  includes the current instant (UTC plus the reference-zone wall clock), letting it
  resolve relative dates like "today at 10:00" without asking. Applied to both the
  chat and the headless agent runner, computed per turn/run so it is never stale.

  **Less-strict topic classifier.** The chat's off-topic pre-classifier was
  refusing legitimate requests like "create a maintenance" because maintenances
  (and several other domains) were not listed. The classifier now enumerates the
  full domain set and treats any create/list/update/delete action on a platform
  resource as on-topic by default.

- Updated dependencies [b50916d]
  - @checkstack/backend-api@0.21.4
  - @checkstack/integration-backend@0.4.4

## 0.1.3

### Patch Changes

- 00b9367: Refresh the bundled docs search index (`ai.searchDocs` / `ai.getDoc`) for the
  updated plugin-authoring documentation: one-off `bunx` examples now pin
  `@latest`, committed `pack` scripts use the installed `checkstack-scripts` bin,
  and a new "Keep the tooling current" section documents Bun's scaffolder cache
  behaviour (latest re-resolved per run within the ~5 min registry-manifest
  window; tarballs content-addressed by version). Cutting this release also
  rebuilds the Docker image, so the bundled in-app docs served at `/checkstack/*`
  pick up the changes.
  - @checkstack/ai-common@0.1.2
  - @checkstack/backend-api@0.21.3
  - @checkstack/common@0.14.1
  - @checkstack/integration-backend@0.4.3
  - @checkstack/sdk@0.98.1

## 0.1.2

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1
  - @checkstack/ai-common@0.1.2
  - @checkstack/backend-api@0.21.2
  - @checkstack/integration-backend@0.4.2
  - @checkstack/sdk@0.96.1

## 0.1.1

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0
  - @checkstack/backend-api@0.21.1
  - @checkstack/ai-common@0.1.1
  - @checkstack/integration-backend@0.4.1
  - @checkstack/sdk@0.95.1

## 0.1.0

### Minor Changes

- 9dcc848: AI chat UX: ordered turns, readable diffs, persistent errors, auto-titles, decision acknowledgments, and a smarter topical guard.

  - Turns render as ordered parts (text / tool-call status / confirm card) in chronological order, with inline tool-error lines and a mid-turn "Thinking..." indicator, instead of one text blob plus a flat tool list. The confirm card and tool-step parts no longer vanish after a turn finishes (hydration seeds once per conversation id via `useInitOnceForKey`, so background refetches are no-ops).
  - Errors persist: in-stream provider errors are lifted into the chat hook's durable error state and shown in a dismissible banner with selectable text and a Copy button (single-line digest, full text on hover); it clears on send / open / new chat. The backend installs an `onError` handler that logs the provider's full HTTP response and returns a readable message, and normalizes the model message history (drop empty rows, merge consecutive same-role rows, strip a leading non-user row) so a single provider hiccup can no longer brick a conversation.
  - Confirm/applied card diffs render as a GitHub-style split diff (line-number gutters, per-line tint, word-level highlighting, an "Expand" pop-out). `computeFieldDiff` recurses into arrays element-wise so a single changed leaf is pinpointed instead of dumping whole serialized arrays.
  - Conversations auto-title after the first user message (cheap `generateText` reusing the turn's model, fire-and-forget, heuristic fallback). "New chat" opens immediately and reuses an empty untitled draft instead of spawning duplicates; "Delete" is a soft archive (`archived_at` on `ai_conversations`, data retained). A clean model picker always renders a `Select` of `[defaultModel, ...availableModels]` de-duplicated.
  - The assistant acknowledges a confirm-card decision (a new `decision` mode -> `streamDecision`) instead of going silent after an apply/decline; the decision note is derived server-side from the stored proposal and is ephemeral.
  - A cheap topical pre-classifier short-circuits off-topic turns with a canned refusal (fail-open, spend recorded). It marks meta/capability/greeting/how-to questions as ON_TOPIC; only clearly unrelated requests (coding help, creative writing, trivia) are refused.
  - The chat agent no longer emits duplicate proposals for one request: propose/auto-apply results carry an explicit model-facing "stop and wait" note, and a per-turn `<tool>:<argsHash>` dedupe short-circuits repeated identical mutating calls.
  - Assistant messages render through the shared `<MarkdownBlock>`: it now parses a SAFE subset of raw HTML (`rehype-raw` + `rehype-sanitize`) so native `<details>`/`<summary>` widgets render, and enables `remark-gfm` so GFM tables, strikethrough, and autolinks render (the assistant often summarizes drafts as tables).

  State and scale: the archive marker, titles, and permission mode all live in the shared `ai_conversations` table, read identically on every pod; the classifier holds no state and its spend is recorded in the shared `ai_spend` ledger. No new pod-local state.

  This is a beta minor.

- 9dcc848: Add the AI platform: a transport-agnostic tool spine, an OAuth Authorization Server + read-only MCP server, a propose/apply flow with audit log, a streaming in-app chat agent, per-conversation permission modes, per-integration spend caps, and user-scoped tool authorization.

  Two new packages, `@checkstack/ai-common` (the `AiTool` contract, `read`/`mutate`/`destructive` effect classification, the `ai.*` access rules, the OpenAI-compatible connection shape, and the wire contracts) and `@checkstack/ai-backend` (the tool registry, extension points, principal-to-tool resolver, shared zod-to-JSON-Schema serializer, and all transports). The OpenAI-compatible integration provider registers through the existing integration provider extension point, so its API key is stored in the Secrets Vault and configured in the generic Connections UI.

  What ships:

  - Tool spine and extension points: `aiToolExtensionPoint.registerTool` (hand-authored composite tools) and `aiToolProjectionExtensionPoint.expose` (opt-in projections of existing oRPC procedures). Authorization mirrors `autoAuthMiddleware` exactly - a tool is surfaced only when every `requiredAccessRules` entry is satisfied, so a scope-narrowed principal can only ever see fewer tools.
  - OAuth + MCP: Checkstack can act as its own OAuth 2.1 Authorization Server (authorization code + PKCE, consent screen, Dynamic Client Registration) and expose a read-only MCP server over Streamable HTTP at `/api/ai/mcp`. Off by default, enabled by the admin `ai.mcp-oauth` setting. A Bearer OAuth-token branch is added to the auth strategy; token scopes are intersected live with the bound user's access rules on every call. A shared-Postgres rate limiter throttles the DCR endpoint per client IP. `getMcpOAuthSettings` / `setMcpOAuthSettings` contracts added to `@checkstack/auth-common`. A minimal OAuth consent page (`/auth/oauth-consent`) renders the requesting client and scopes.
  - Propose/apply + audit: a transport-agnostic two-step service - `propose` re-checks authz, runs the tool's `dryRun` without mutating, and returns a single-use proposal token (the `proposed` audit row IS the token store, 10-minute TTL, atomic single-use); `apply` re-parses the server-stored payload, re-checks authz, and atomically commits. The `ai_tool_calls` audit table records every call across both transports with a SHA-256 args hash (never raw arguments) and stamps who proposed and who applied. An `ai.toolCalled` event carries metadata only.
  - In-app chat: a server-side, provider-agnostic Vercel AI SDK agent loop (OpenAI, Azure, OpenRouter, Ollama, vLLM, LM Studio, ...). The model provider is built on the backend from the integration credentials, so the API key never leaves the backend. The loop offers only resolver-allowed tools, auto-runs read tools (re-entering the live router as the logged-in user) and routes mutating / destructive tools through propose/apply. Durable conversation persistence (`ai_conversations`, `ai_messages`, owner-scoped RPCs) plus a streaming chat UI with a confirm-card component and per-integration model picker.
  - Per-conversation permission mode (Claude-Code-style approve/auto), a durable `permission_mode` column on `ai_conversations` (default `approve`). `read` always auto-runs in both modes; `mutate` inherits the mode (auto-applies server-side in `auto`, confirm-carded in `approve`); `destructive` ALWAYS requires the human `applyTool` in both modes. Security invariant (structural + tested): the mode is consulted only on the `mutate` branch, so no `(effect, mode)` pair routes a destructive tool to auto-apply.
  - Per-integration LLM spend cap (optional `spendCap` = `tokenBudget` + `windowMinutes`, default OFF). Spend is tracked in a shared-Postgres `ai_spend` ledger; enforcement is a rolling-window SUM run before each turn (HTTP 429 over budget). Per-principal tool rate-limit budgets are a rolling COUNT over `ai_tool_calls`, enforced on both transports. An absent / empty / incomplete `spendCap` is treated as "no cap" rather than rejected.
  - Full tool-call replay: `ai_messages.model_messages` (jsonb) persists the canonical AI-SDK `ResponseMessage[]` per turn and replays them verbatim on the next turn; legacy rows fall back to text-only replay.
  - Enforced no-secret-leak scrubbing: `appendMessage` runs `scrubContent` on every write, redacting credential-shaped keys and high-confidence credential values; a canary regression test asserts injected secrets are stripped. A hardening test suite asserts no secret appears in any AI-surface DTO and that handler-side authz holds when the model misbehaves.
  - Provider correctness: the chat provider uses `@ai-sdk/openai-compatible`'s `chatModel` (plain `/chat/completions`), so OpenAI-compatible gateways (OpenRouter, DeepSeek, Ollama, vLLM) no longer reject turns with `invalid_prompt`; `@ai-sdk/openai` is removed.

  BREAKING CHANGES:

  - The `AiTool` contract (`@checkstack/ai-common`) gained a `TRpc` type parameter, and both `dryRun` and `execute` now receive a USER-SCOPED `rpcClient` arg bound to the originating user. Every plugin procedure a tool calls re-enters the live router AS THAT USER, so handler-side authorization (access rules AND per-resource/team scope) is enforced exactly as a direct UI/RPC call - closing a prior privilege-escalation where tools captured a trusted service client at construction. A hand-authored tool MUST resolve its plugin client from this per-call arg and MUST NOT capture a trusted service client at factory scope. Tool factories that previously took `{ rpcClient }` should drop that parameter.
  - `AiToolProjectionExtensionPoint.expose` no longer takes a second `pluginMetadata` argument; the owning metadata lives on `input.sourcePluginMetadata`. Callers must drop the second argument.

  State and scale: conversations, messages, the audit log, proposal tokens, the rate-limit counter, and the spend ledger all live in shared Postgres, so every pod answers identically and the agent loop is resumable on any pod. The only pod-local state is the live MCP connection registry (bookkeeping, never a source of truth). Cross-pod conversation readback, the spend cap, and the tool budget are verified by env-gated two-pod integration tests.

  This is a beta minor.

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

- 9dcc848: Add a deep `validateConfiguration` RPC to the health-check plugin so propose-time validation matches apply-time validation.

  - `validateConfiguration` (`@checkstack/healthcheck-common`): a new mutation procedure gated by `healthcheck.healthcheck.manage`, taking a proposed configuration (reusing the create skeleton) and returning `{ valid, errors: [{ path, message }] }`, mirroring automation's `validateDefinition`. It persists nothing.
  - Shared deep validation (`@checkstack/healthcheck-backend`): `collectConfigurationIssues` resolves strategy + collectors by fully-qualified id then migrate-then-validate-strict each config via `parseStrictAssumingV1`. The GitOps reconcile path is refactored to call the same `validateVersionedConfigStrict`, so create / gitops-apply / the new RPC share one implementation.
  - `healthcheck.propose`'s dry-run (`@checkstack/ai-backend`) now calls `validateConfiguration` as its validation authority, so a wrong config type or a typo'd key surfaces at propose time, bringing it to the same deep-validate level `automation.propose` already has.

  State and scale: no durable state; `validateConfiguration` is a pure read against the in-process registries plus zod validation, identical on every pod.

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
  - @checkstack/ai-common@0.1.0
  - @checkstack/backend-api@0.21.0
  - @checkstack/integration-backend@0.4.0
  - @checkstack/common@0.13.0
  - @checkstack/sdk@0.93.1
