# @checkstack/incident-common

## 2.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/catalog-common@3.0.1
  - @checkstack/frontend-api@1.0.1
  - @checkstack/notification-common@2.0.1
  - @checkstack/problems-common@1.0.1
  - @checkstack/signal-common@1.0.1
  - @checkstack/status-page-common@1.0.1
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

- fe5dedc: Incidents announce their lifecycle on four public, typed hooks and on the generic `core.resource.*` hooks, from every write path.

  BREAKING CHANGES:

  - `incident.lifecycle.changed` is removed, with `incidentLifecycleChangedHook`, `incidentLifecycleChangedPayloadSchema`, `IncidentLifecycleActionEnum`, `IncidentLifecycleAction` and `IncidentLifecycleChangedPayload` from `@checkstack/incident-common`, and `incidentHooks.lifecycleChanged` from `@checkstack/incident-backend`. Subscribe to `incidentHooks` from `@checkstack/incident-common` instead: `incident.incident.created`, `incident.incident.updated`, `incident.incident.resolved` and `incident.incident.deleted` (all `version: 1`). The payload is `{ incidentId, systemIds, status, severity }`, plus `changedFields?` on `updated`; never a record body. A health override added, changed or cleared is an `updated`; a transition to `resolved` is `resolved` (and not also `updated`). A subscriber of the old hook now subscribes to all four it needs, one worker group per hook (a worker group is unique within a plugin).
  - `incidentHooks` is no longer exported from `@checkstack/incident-backend`; it lives in `@checkstack/incident-common`. `@checkstack/slo-backend` no longer exports `sloHooks` (see the SLO hooks changeset).
  - Deliveries queued under `incident.lifecycle.changed` at upgrade time are not drained. The SLO downtime reconcile and the problem mute check are idempotent and self-heal on the next incident event.

  Added:

  - Every incident write announces `core.resource.created|updated|deleted` for `incident.incident` (ids and `changedFields` only) alongside the domain hook: the create, update, resolve, bulk resolve, delete and bulk delete RPCs, timeline update add, edit and delete, link add, update and remove, linking problems, problem events on the timeline, the `incident.create` (including the auto-incident dedupe path), `incident.resolve`, `incident.add_update` and `incident.update_status` automation actions, and a catalog system deletion that detaches a system. Nothing is announced for a failed write, a no-op update or a delete of a missing id.
  - `@checkstack/slo-backend` and `@checkstack/oncall-backend` subscribe to the new hooks (SLO reconciles incident-forced downtime on all four; on-call resolves pages on `resolved` and `deleted`).
  - The `incident` automation triggers (`incident.created`, `incident.updated`, `incident.resolved`) stay entity-derived; no duplicate triggers are registered from the hooks.

- fe5dedc: Incidents get a human reference, `INC-<n>`, from a per-instance sequence. The migration numbers existing incidents in creation order and moves the sequence past them. The reference is returned on every incident (`number`, `reference`), matched by the incident search (`INC-208`, `208`, `#208`) and accepted by `incident.get` in place of the id (read access is re-checked on the resolved incident; team-grant-only readers still need the id). The incident backend also contributes open incidents, status forced by a health override, and incident activity to the system hub.

  BREAKING CHANGES:

  - `IncidentSchema` (and every incident payload) now requires `number` and `reference`; clients constructing incident objects must include them.

- fe5dedc: Incidents and maintenance each get one capability-gated index (`/incidents`, `/maintenance`) that lists, filters (`?system=`) and manages in place; management controls only show when you may manage at least one item. The Incidents sidebar entry shows an open-incident badge.

  BREAKING CHANGES:

  - The `incident.config` and `maintenance.config` routes are removed. `/incident/config`, `/incidents/config` and `/maintenance/config` redirect to the index. `incidentRoutes.routes.config` remains as a deprecated alias of `overview` and will be removed.

- fe5dedc: The system hub's "View all" links (All incidents, All health checks, All SLOs) now open the global index pre-filtered to that system (`?system=<id>`, shown as a removable filter chip). The SLO and health check indexes also accept `?systemId=<id>` as an alias.

  BREAKING CHANGES:

  - `incidentRoutes.routes.config`, the deprecated alias of `incidentRoutes.routes.overview`, is removed from `@checkstack/incident-common`. `incident-backend` now links its palette commands to `overview`. The old `/incidents/config` and `/incident/config` URLs still redirect to `/incidents`.

- fe5dedc: @checkstack/incident-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

  BREAKING CHANGES:

  - No longer exported, because no plugin used them: `INCIDENT_REFERENCE_PREFIX`, `INCIDENT_SIGNAL_SOURCE_ID`, `incidentSeverityForProblem`.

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

- fe5dedc: Contribute to the system hub page instead of the old system detail slots.

  - Health checks: Checks tab, Overview card, "Add health check" menu action.
  - SLOs: SLOs tab, Overview card, "Add SLO".
  - Incidents: Incidents tab (replaces the per-system history page), open-incidents Overview card, "Open INC-n" / "Declare incident" banner actions and a "Declare incident" menu action.
  - Maintenance: Maintenance section of the Incidents tab, "Open maintenance" banner action, "Schedule maintenance".
  - Anomalies, Dashboards: their own tabs. Logs, metrics and traces: sections of the Signals tab.
  - Dependencies: Dependencies tab with the inline editor for managers and a "Depends on" rail section; the dependency alert above the old detail page is gone.

  BREAKING CHANGES:

  - `incidentRoutes.routes.systemHistory` (`/systems/:systemId/incidents`) and `maintenanceRoutes.routes.systemHistory` (`/systems/:systemId/maintenance`) are removed; the hub's Incidents tab replaces both. Link to `resolveRoute(catalogRoutes.routes.systemTab, { systemId, tab: SystemTabIds.incidents })`. Old URLs redirect.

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

- fe5dedc: Add operate rules and capabilities for incidents and maintenance. Responders
  (`incident.incident.operate`, `maintenance.maintenance.operate`) can declare and
  resolve incidents, post and edit their own updates and manage links, and close
  maintenances, without being able to schedule, edit or delete. Internal updates
  are readable with the new `incident-internal.read` / `maintenance-internal.read`
  rules (or manage). Capabilities: View, View internal updates, Respond, Manage.
- fe5dedc: Add `meta.docs` (summary, description, side effects, errors) to procedures so the API reference, OpenAPI document and SDK explain every endpoint.
- fe5dedc: Taking a system off an incident ends the downtime the incident forced on its SLOs and refreshes the system's page right away. The `incident.incident.updated` hook names such systems in `removedSystemIds`.

  Downtime that an earlier version left open for a system taken off an incident is not closed by the upgrade, because the time the system was taken off is not known. It closes with the next health recovery or incident change of that system.

- fe5dedc: A public status page puts less load on the database, and never calls a system operational without knowing it.

  - The page of one incident or maintenance, and the links between them, read only the ones that are asked for. Before, every such request read all incidents or maintenances.
  - Visitors who open a page within the same 5 seconds share what was read. Editing, publishing and hiding a page still work at once.
  - When incidents, maintenances or dependencies cannot be read for a moment, a system without a known problem shows **No data**, not **Operational**.
  - `getIssues` names the failed sources whose issues visitors would see in `failedSourcesForVisitors`.
  - `listIncidents` and `listMaintenances` accept `ids`.
  - For plugin authors: a widget with a detail page can implement `resolveSurfacedIds` to answer for many ids in one read.

- fe5dedc: Label the fixed-choice fields of incident, Jira and webhook automation configs.

  The incident severity and status pickers (create, add update, update status), the Jira label match, changed field, status category and connection auth mode, and the webhook method, content type and authentication now show readable labels in the automation editor and in the JSON Schema agents read (`x-enum-labels`). Stored values do not change. `@checkstack/incident-common` exports `INCIDENT_SEVERITIES`, `INCIDENT_STATUSES`, `INCIDENT_SEVERITY_OPTION_LABELS` and `INCIDENT_STATUS_LABELS`.

- fe5dedc: Status page widget configs are declared once, with form hints, in the owning plugin's common package (`BannerConfigSchema` and friends in healthcheck-common, `IncidentsConfigSchema` in incident-common, `MaintenanceConfigSchema` in maintenance-common, the content and event-feed schemas in status-page-common).

  - `listWidgetTypes` serves each widget's `configSchema`, `defaultConfig` and `previewFromConfig`.
  - The builder renders every block config with the shared form and contributed editor parts (`defineWidgetEditorPart`, `withWidgetEditorParts`, `StatusWidgetEditorPartSlot`, `defineStatusWidgetEditorPart`); the event-feed scope tree is such a part. Config problems show inline on the block, and the subscriber rate limit is a schema form with an inline error.
  - `updateStatusPage` rejects a layout whose block configs do not fit their widget schemas, with every issue at `draftLayout.<i>.config.<field>`, and the AI dry run validates block configs against the registered widgets (`statusWidgetConfigRegistry`).
  - History windows (`days`, `pastMaxAgeDays`) are duration fields stored in days, as before.

- fe5dedc: Incidents are now reported and edited on a full-page editor instead of a dialog.

  - New routes `incidentRoutes.routes.create` (`/incidents/new`, under the Incidents list) and `incidentRoutes.routes.edit` (`/incidents/:incidentId/edit`, under the incident, so the breadcrumbs read Incidents > incident > Edit). The create route is gated on `createIncident`, the edit route on `updateIncident`.
  - The editor groups the fields by what a responder decides first: What happened (title, severity, description), Affected systems (systems and their health while the incident is open), Notifications (suppression) and Ownership (create only). Severity and the health override are now segmented choices with a live explanation, sections collapse to a one-line summary, and one sticky save bar lists what blocks the save and jumps to it (Ctrl/Cmd+S saves).
  - Every entry point navigates to the editor: "Report incident" on the list (pre-selecting the list's system filter), the row's Edit action, a new Edit button on the incident page, "Declare incident" on a system, "Open incident" on a problem (title, severity, system and the linked problem travel as `?system=`, `?title=`, `?severity=`, `?problem=`), and the command palette's "Create incident". Old `/incidents?action=create[&system=]` links forward to `/incidents/new`.
  - Saving a new incident opens it (replacing the editor in history); saving an edit returns to the incident. Cancel goes back where you came from and asks before discarding changes.
  - The `IncidentEditor` dialog component was removed (it was internal to the package).

  The AI assistant's docs index reflects the updated incident guides (open and resolve an incident, silence alerts, the incidents concept page and the command palette guide).

- fe5dedc: A `minor` incident severity is now presented as "Informational" everywhere it is shown (incident list and detail, system badge and signals, Home and wall cards, the public status page, AI proposal summaries). It carries no status colour. The stored and API value stays `minor`, so automations, GitOps configs and integrations are unaffected; the label comes from the new `incidentSeverityLabel` mapper in `@checkstack/incident-common`. The public incident DTO gains an optional `severityLabel`.

  Upgrade notes (not a breaking change to any package API):

  - Display text only: anything that matched the visible word "Minor" or the signal label "Incident" for a minor incident must now match "Informational" / "Informational incident". The stored and API value stays `minor`.

- fe5dedc: Adopt the `instanceAccess` union and the `listFilter` read scope.

  Every list and search that used the `listKey` post-filter (34 endpoints) now applies the caller's read scope inside its query, so pages and totals count only readable rows. Health-check and dependency bulk reads keyed by system id (`getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHeartbeat`, `getBulkSystemHealthMatrix`, `getBulkWarnings`) now authorize on `catalog.system` read instead of a type nobody holds grants on, so team-scoped callers see their systems. Redundant `registerAccessRules` calls are gone (the router registers the rules its contract uses). The scaffold templates use the new API. Rule ids and persisted grants are unchanged.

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

- fe5dedc: Open incidents from problems and link problems to incidents.

  - **Open incident** on a problem page opens the incident editor with a system-level draft ("Payments degraded", or "unavailable" for a critical problem), a severity mapped from the problem (critical to Critical, error and warning to Major, info to Informational) and the problem's system. `createIncident` takes `fromProblemIds`: every problem must be readable by the caller BEFORE anything is written (otherwise FORBIDDEN), then the problems are linked and named only in an INTERNAL update. The public title and updates stay about the systems.
  - **Link to incident** on a problem page, and the new `linkProblems` / `unlinkProblem` procedures (operate on the incident, plus read on each problem; AI tools with a dry run and a confirm card).
  - The incident page lists its **Linked problems** to readers of each problem, with unlink. Each linked problem's lifecycle (came back, got worse, recovered, still open) is added to the incident timeline as an internal update, once per event (new `incident_updates.source_key` column with a unique index per incident). The incident's status never changes because of a problem.
  - Deleting an incident removes its problem links.
  - The create editor takes a `preset` (title, severity, systems, problems) instead of `presetSystemIds`; its unsaved-changes baseline is the preset.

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

- fe5dedc: Leave finished incidents and maintenances as they are. Resolving a resolved incident or completing a completed maintenance changes nothing and sends nothing, and a bulk action reports these as already finished. Completing a canceled maintenance is refused.

  Two people editing the same incident or maintenance at the same time no longer lose history entries. A public status page now shows when an incident was resolved, not when it was last edited.

  A status change can be removed from an update, and a link label can be cleared. A maintenance can no longer be saved with an end before its start. Bulk actions work with more than 200 selected entries.

- fe5dedc: Every AI tool now has a REQUIRED, plugin-written human title, and the platform no longer guesses a tool's name from its id.

  `ai.title` is required on every contract `ai` exposure (`AiReadTool` and `AiWriteTool`), `AiTool.title` and `AiToolDescriptor.title` are required, and every shipped tool (638 projected from contracts, 33 hand-authored) now names itself ("List systems", "Search documentation", "Propose a health check"). The chat status line, the confirm and applied cards and the MCP `title` show it. The chat resolves titles through the new `getToolTitles` read, and a tool the registry no longer knows (an old stored conversation) shows as "Unknown tool", never its id. Stored conversations still render.

  `bun run check:ai-surface` and `scripts/display-name-required.test.ts` now fail on a tool with an empty title, a title that is just the id (or the id read as words), an identifier-looking title, or a title another tool already uses.

  BREAKING CHANGES:

  - `title` is required on `ai: { effect, ... }` (read, mutate and destructive tools) in every contract, on `AiTool` / `RegisteredAiTool`, and on `AiToolDescriptor`.
  - `defineSettings({ ai })` takes `{ get: { title, description }, update: { title, description } }` instead of two description strings.
  - ai-backend: `humanizeToolName` is removed; `describeMcpTool` uses the tool's own title.
  - ai-frontend: the id-to-label tables (`toolActivityLabel`, `KNOWN_LABELS`, `ACTION_VERBS`) are removed; `ConfirmCardView` and `AppliedCardView` take a required `toolTitle`.
  - ai-common: new `getToolTitles` RPC (`ai.chat.use`).

- fe5dedc: Labels and descriptions on plugin definitions (routes and IA, settings pages and sections, slots, registry definitions, access resources, rules and capabilities, tour chapters, dashboard blocks, GitOps spec docs) are now `Text`: a plain string or a `MessageRef` made with the new plugin-scoped `defineMessages`. Adds `resolveText`, `resolveOptionalText` and `isMessageRef` to `@checkstack/common` and `useText` / `TextResolverProvider` to `@checkstack/frontend-api`. Consumers (sidebar, breadcrumbs, command palette, settings search, tour, API and AI output) resolve Text; persisted ids and API output stay unchanged. The incident, maintenance, catalog and navigation plugins declare their labels with `defineMessages`. The docs index is regenerated for the new Translatable labels sections.
- fe5dedc: New slot `IncidentActionsSlot` for buttons in the header of an incident page. "Page on-call" stands there now.

  BREAKING CHANGES:

  - `FROM_SYSTEM_PARAM` and `readFromSystemParam` are gone from `@checkstack/catalog-common`. The breadcrumbs lead back, so a page no longer needs to know which system opened it. Old links with the parameter still work.

- fe5dedc: Add the welcome tour: a per-person side panel of short chapters that say what the signed-in user can do, with a Home welcome card, a "new for you" prompt for features that became usable for them, a Help menu entry and assistant support (`tour.listMyChapters`). Every verdict (chapters, steps, actions) is derived from the contract and includes team-scoped access (team grants, creator grants, system inheritance), not just global rules. Each plugin contributes its own chapter; `check:tour` fails CI when a listed route has none. Replaces the Getting started checklist on Home with a First steps chapter.

### Patch Changes

- fe5dedc: Private systems now hide their incidents, maintenances and SLOs from callers who cannot read any linked system. Adds `filterIdsBySystemVisibility` and `canSeeBySystemVisibility` to catalog-common.
- fe5dedc: Real names instead of raw plugin ids in the access UI. A plugin's display name is now declared once as `title` on its metadata (`definePluginMetadata`) and flows through `defineCapabilities` (`CapabilityDefinition.pluginTitle`), `auth.getCapabilities` group titles, the Guest access page, the Access checker and AI output, so group headings read "Health checks" and "GitOps" instead of "Healthcheck" and "Gitops". Resource types get a `label` / `labelPlural` on their access rule pair (`accessPair(..., { label })`), served by `auth.getResourceKinds` (`labelPlural` is new and additive), so the team page lists "Health checks" instead of "Healthcheck (healthcheck)". `bun run check:capabilities` reports a plugin with capabilities but no title. The frontend keeps no label map.
- fe5dedc: Deleting an object no longer leaves team grants behind. A procedure declares `deletes: { resourceType, idParam | resultsKey }` in its contract metadata and `autoAuthMiddleware` releases the grants after the handler succeeds, for every caller (users, applications, other plugins) and for bulk deletes (only ids reported `deleted` or `notFound`). It is declared on the delete procedures of every team-scoped type (systems, groups, environments, incidents, maintenances, health checks, SLOs, dependencies, dashboards, status pages, automations, telemetry sources, trace/log/metric streams, secrets); a conformance test fails when one is forgotten. `AuthService.deleteObjectRelations` is added to the S2S auth interface (mocked in test utils, a no-op in the dev auth fake).

  The auth plugin also sweeps orphan grants at boot and every six hours under an advisory lock: only object types with a registered resolver are examined, only ids the owning plugin did not return are deleted, a resolver that is missing or throws never deletes anything, type-level grants and tuples younger than ten minutes are kept, and a second run finds nothing. Telemetry sources now register a resource resolver. `auth.resolveResourceNames` returns the unknown ids in an additive optional `missing` list, and the team page and the user access sheet show such a grant as "Deleted incident" (type-aware) with a remove button instead of a raw id.

- fe5dedc: Incidents follow the team's role on their systems (operational inheritance): a team Responder on a system can create, acknowledge, post updates to and resolve its incidents without a grant on each incident, an Editor can also change and delete them, and a Viewer reads. Creating an incident no longer needs an owning team. An incident attached only to private systems is hidden from callers with no team role on them, in the platform decision; the per-router `visibleBySystem` filter is removed. Link changes are announced through the inheritance registry.
- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: The assistant's confirm cards name records instead of showing their ids. This covers every write tool: a missing record, or one you may not read, reads "Unknown <thing>". Incidents are named by reference and title, also in pickers and team grants.

  A plugin can declare `ai.names` on a write procedure for id fields the platform cannot name by itself.

- fe5dedc: The webhook channel's setup text no longer says that private addresses are blocked: only the Checkstack server itself, link-local and cloud-metadata addresses are. The API docs of `createIncident` name the access it really needs: the Responder role on each referenced system, not manage.
- fe5dedc: The package has a README and a description on npm, and says whether plugin authors compile against it. CI reports a changed signature of every such package.
- fe5dedc: Settings > Following links each item to its page and gives every row the full Follow menu (alert types, importance, mute, unfollow) instead of a lone Unfollow / Unmute button. Rows are grouped under plural headings ("Systems", "Health checks"), names sorted.

  A notification target may declare `linkOf: (resourceKey) => path`; it is stored as a template (new nullable `link_template` column) and returned as `href` by `listMyFollows`. Every built-in target declares one. The docs index is regenerated for the updated follows pages.

- fe5dedc: The single-procedure AI write tools of catalog, incident, maintenance, healthcheck and automation (create/update/delete system, group, environment, incident, maintenance, health check, automation and so on) are now generated from each procedure's `ai` declaration instead of hand-written. Tool names and effects are unchanged (guarded by `scripts/fixtures/ai-tool-names.json`); the generated tools return the procedure's own output and take their access rules from the contract. Hand-written tools remain for the cross-procedure workflows (`healthcheck.propose`, `automation.propose`, `dashboards.propose`, ...). The workflow tools' names come from new typed `AiToolRef`s exported from `*-common` (`healthcheckAiTools`, `automationAiTools`, `dashboardsAiTools`, `logstreamAiTools`, `aiMemoryTools`). The scaffolded contract no longer sets `operationType`.
- fe5dedc: The incidents tour chapter no longer repeats a "See what is failing" step about problems; the Problems chapter covers the problems page on its own.
- fe5dedc: On-call now speaks about alerts and steps, and tells somebody who was just woken up what matters first.

  - An on-call page is an "on-call alert", an escalation level is a "step", and "Paging sync" is "Sync with other tools". The menu reads "On-call schedules", "On-call alerts", "Escalation policies" and "Sync with other tools". Routes, procedures, events and stored data keep their names, and the old words still find the pages in the search.
  - "Alert the people on call" asks first, names the person, the system and who is next, and writes the reason under the button when it cannot be used.
  - Everyone an alert was sent to can acknowledge it on its page, also without the right to respond to other alerts. Before, that worked only from a notification or a phone call.
  - An alert says "Step 2 of 3", when the next step is alerted and who is handling it, right under its title. The problem, the incident and the escalation policy are links with their names. Open alerts come first in the list.
  - The times under "If nobody answers" and in the policy editor count from the start, so they always grow. A step with nobody to alert is named as skipped.
  - The list of schedules and the page of a schedule show who is on call now. The new read `whoIsOnCallForSchedules` answers for up to 200 schedules at once and says when a tool could not be reached, instead of "nobody".
  - A layer without people says "Nobody yet". Handoffs and windows use the 12 or 24 hour clock of the reader, time zones are named by city, and overrides are shown in the reader's own time zone.
  - The timeline shows 14 whole days up to the edge of its box and marks now.
  - Long names no longer push cards off a phone, and errors no longer show raw server texts.

- fe5dedc: Migrated to `defineHook`, branded artifact and entity ids, entity-driven triggers, and `meta.gitops`. gitops-backend provides the lock service the RPC pipeline enforces. No persisted id, trigger, tool name or migration changed.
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

- fe5dedc: Keep team-private incidents and maintenances out of every per-system read. `getIncidentsForSystem`, `getBulkIncidentsForSystems`, `getMaintenancesForSystem`, `getBulkMaintenancesForSystems`, the system hub's situation and activity, and the published status page widgets (list and detail) now drop a private incident or maintenance the caller cannot read. Before, the system gate let any reader of an attached system, anonymous visitors of the public endpoints included, receive it in full.

  `@checkstack/backend-api` adds `filterReadableObjectIds`, `keepReadableObjects` and `keepReadableObjectsByKey`: batched, fail-closed filters with the same decision as the `{ by: "id" }` gate, for objects reached through another gate.

- fe5dedc: Welcome tour: chapter levels are cumulative (higher levels add steps and keep the core purpose), the level badge is replaced by "You can view" only for read-only access, First steps detects an established instance (assigned check, connected channel) and leaves the Home card once done, the progress counter counts every step, "Open it" is dropped when the action goes to the same page, and the right-hand panel is full width on narrow screens.
- fe5dedc: The tour finds every menu entry it points at, also while you are in Settings, where the Settings list stands in the place of the main menu. A chapter opens at its first step, and the panel scrolls the active step into view. Each step has one button, and only the one to do next is highlighted. The list starts with the chapters that fit you best; the rest is under "All chapters". The steps use plain words. The checklist on Home stays away while it is not known what is done.

  New in `@checkstack/frontend-api`: `PANEL_SCROLL_ATTRIBUTE`, which marks the scroll area of the right panel.

- fe5dedc: The story of a problem carries typed values. A time follows the clock of the reader, and a problem says "getting worse" only when a value says so. The steps of the timeline read as sentences ("Again, 3 times so far", "From warning to critical", "Ada is handling it"). `listProblems` takes `search`, which looks at the title and at the name of the system. A run explanation says which way a measured value breaks its rule (`measured`).

  Problems that are already stored stay readable: a value that was saved as text shows as it is.

  BREAKING CHANGES:

  - A reporter sends a fact as `StoryFactInput`, whose `value` is a `MeasuredValue` or text. A stored `StoryFact` keeps the text in `value` and has the typed value in the new, optional `measured`; `storyFactValue` returns the better one. The values in `StoryDiff` are a `MeasuredValue` or text: show them with `formatMeasuredValue` from `@checkstack/ui`.
  - `StoryDiff.trend` is absent when nothing measured tells whether a problem got worse or better. It was "same" before. Set `worseWhen` on a fact to give it a trend.
  - The `note` of the problem events has new texts. Automations that compare `trigger.payload.note` with an old text need the new one, or better `trigger.payload.severity` and `trigger.payload.flapCount`.
  - The state `flapping` is called "On and off" on screen. The value in the API is the same.

- fe5dedc: Only people who may see the internal side of an incident or a maintenance (they manage it or hold the "View internal updates" rule) are told who wrote an update. Everyone else gets updates without `createdBy` and `createdByName`, except on their own updates. `getActiveAnnouncements` returns an empty `createdBy` unless the caller manages announcements.
- fe5dedc: Times, durations, file sizes and names read the same on every page: "5 min ago", "1 min 30 s", "12.4 MB", the 12 or 24 hour clock of the viewer. Every background job of the platform has a readable name in the job table, and every kind of thing has a proper plural.
- fe5dedc: The same sentence reads the same everywhere.

  - Questions: "Delete Payments?", what is lost, "This cannot be undone.", and a button that repeats the verb. Delete, Remove, Revoke and Disconnect are used for what they mean.
  - "Could not load the systems.", "Enter a name.", "Choose a system.", "Changes saved.", "Team created." and "Could not delete the team" have one form each.
  - "New" opens an editor, "Create" saves it, "Add" puts an existing thing on a list. An editor is titled with the name of the thing it edits.
  - A missing value is a dash everywhere, with "No value" for screen readers.
  - Error messages end with a full stop, and all text is American English.

- fe5dedc: The Follow button of a list page is about that page. On Health checks it says "Follow health checks", its menu shows only health check alerts, and stopping it leaves your other follows alone. An alert type can name what it is about with the optional `things` of `defineAlertType`. The menu fits a phone, wraps long names and shows when more follows below.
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
  - @checkstack/frontend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/triage-common@1.0.0
  - @checkstack/catalog-common@3.0.0
  - @checkstack/notification-common@2.0.0
  - @checkstack/status-page-common@1.0.0
  - @checkstack/signal-common@1.0.0
  - @checkstack/problems-common@1.0.0
  - @checkstack/tips-common@1.0.0

## 1.13.2

### Patch Changes

- @checkstack/catalog-common@2.10.2

## 1.13.1

### Patch Changes

- Updated dependencies [4df3788]
- Updated dependencies [f47e471]
  - @checkstack/frontend-api@0.20.0
  - @checkstack/catalog-common@2.10.1

## 1.13.0

### Minor Changes

- 49cf0c7: The 24 existing AI read-tool projections move into their contracts' `ai` metadata (same tool names, calmer descriptions with `{{tool:...}}` placeholders, no "Read-only." suffix). `catalog.listSystems`, `incident.list`, `healthcheck.status`, `slo.listObjectives`, `anomaly.list` and `maintenance.list` are marked `core`. The lean result projections (`projectRunHistoryForModel`, `projectLogEventsForModel`, `projectStreamListForModel`, `projectSearchTracesForModel`, `projectGetTraceForModel`) move from the backend packages into the matching `*-common` packages and are exported from there.

  BREAKING CHANGES: the backends no longer call `aiToolProjectionExtensionPoint.expose(...)`; `@checkstack/tracestream-backend` no longer exports `registerTracestreamAiProjections`, and the logstream, metricstream and tracestream backends drop their `@checkstack/ai-backend` dependency.

- 49cf0c7: Incident and maintenance procedures now declare AI exposure. The existing hand-authored tools are referenced with `coveredBy`; the rest (system/bulk reads, `editUpdate`, `updateLink`, bulk resolve/close, bulk delete as destructive) are exposed as tools, and the mention-plumbing `resolve*Refs` procedures are excluded. `listIncidents` and `listMaintenances` gained optional `query` (case-insensitive title ILIKE in SQL) and `limit` (SQL `ORDER BY ... LIMIT`) inputs, backwards compatible; searches bypass the shared list cache.

### Patch Changes

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
  - @checkstack/common@0.25.0
  - @checkstack/catalog-common@2.10.0
  - @checkstack/notification-common@1.10.0
  - @checkstack/frontend-api@0.19.2
  - @checkstack/signal-common@0.3.4

## 1.12.0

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
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [e05cf0f]
- Updated dependencies [b946952]
  - @checkstack/catalog-common@2.9.0
  - @checkstack/common@0.24.1
  - @checkstack/notification-common@1.9.1
  - @checkstack/frontend-api@0.19.1
  - @checkstack/signal-common@0.3.3

## 1.11.2

### Patch Changes

- @checkstack/catalog-common@2.8.4

## 1.11.1

### Patch Changes

- Updated dependencies [c38551f]
  - @checkstack/frontend-api@0.19.0
  - @checkstack/catalog-common@2.8.3

## 1.11.0

### Minor Changes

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
  - @checkstack/signal-common@0.3.2

## 1.10.5

### Patch Changes

- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
  - @checkstack/notification-common@1.8.0
  - @checkstack/frontend-api@0.17.0
  - @checkstack/catalog-common@2.8.1

## 1.10.4

### Patch Changes

- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
  - @checkstack/catalog-common@2.8.0
  - @checkstack/frontend-api@0.16.1
  - @checkstack/common@0.23.0
  - @checkstack/notification-common@1.7.2
  - @checkstack/signal-common@0.3.1

## 1.10.3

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

## 1.10.2

### Patch Changes

- Updated dependencies [5e704cd]
  - @checkstack/frontend-api@0.15.0
  - @checkstack/catalog-common@2.7.2

## 1.10.1

### Patch Changes

- Updated dependencies [b80160a]
- Updated dependencies [bd41130]
  - @checkstack/frontend-api@0.14.2
  - @checkstack/notification-common@1.7.0
  - @checkstack/catalog-common@2.7.1

## 1.10.0

### Minor Changes

- 43e4484: Incidents and maintenance: richer, safer update timelines.

  - **Markdown updates and descriptions.** Update messages and descriptions now
    render sanitized Markdown (bold, links, lists) everywhere they appear -
    detail pages, editors, the shared status-update timeline, and the public
    status page (which stays sanitized via `rehype-sanitize`). An "Markdown
    supported" hint is shown under the update composer.
  - **Edit and delete published updates.** New `editUpdate` / `deleteUpdate`
    procedures let a manager correct or remove an update in place; edited updates
    are marked "edited". Editing the `statusChange` of the latest update
    re-derives the incident/maintenance status. Deletion is irreversible and, on
    the AI path, always routes through propose/apply. Both procedures are
    object-scoped on the owning incident/maintenance (`idParam`), so team-scoped
    managers can use them without a global rule.
  - **Edit the published time of an update.** `editUpdate` now accepts an optional
    `createdAt`, and the update editor exposes a date/time picker (the same
    `DateTimePicker` used for maintenance windows) when editing an existing update.
    Re-timing an update re-orders the timeline and re-derives the incident/
    maintenance status (the header still follows the latest status-bearing
    update), so moving an update never leaves the header and timeline diverged.
  - **Per-update edit history (GitHub-style "history of edits").** Each in-place
    edit now archives the prior version of the update into a new durable
    `edit_history` `jsonb` column (a snapshot of message, status, visibility, and
    the published time it carried, plus when it was superseded). The shared status
    timeline turns the "edited" marker into an "edited (N)" disclosure that
    expands to show those prior versions. History is **manager-facing only**: the
    read path attaches `editHistory` solely for the manager audience and strips it
    for public / logged-in readers, so a version that was `internal` before being
    made `public` can never leak its prior internal content. A no-op edit
    (nothing actually changed) neither archives a snapshot nor marks the update
    "edited". Adds a forward-only, additive migration to each backend
    (`edit_history jsonb NOT NULL DEFAULT '[]'`, backfilling existing rows).
    We framed this as "either a delayed publish with undo OR a history of
    edits"; edit history satisfies the ask, so undo-send / delayed-publish is
    intentionally **deferred** (it would need a queue-delay + pending state and is
    redundant with history).
  - **Status updates are now editable from the editor dialog too, via one shared
    implementation.** The status-updates surface (add / edit / delete an update,
    including its published time and edit history) is extracted into a single
    `IncidentUpdatesSection` / `MaintenanceUpdatesSection` used by BOTH the detail
    page and the create/edit editor dialog, so the two surfaces can no longer
    drift. Previously the editor dialog showed a read-only timeline with no way to
    edit an existing update.
  - **Editable hotlinks.** Added-links can now be edited in place (label, URL, and
    visibility where applicable) instead of only added/removed. The shared
    `LinksEditor` gains an inline edit affordance, backed by a new `updateLink`
    procedure on incidents and maintenances and `updateSystemLink` on catalog
    systems (so system links are editable too). Each is object-scoped on its
    parent (`incidentId` / `maintenanceId` / `systemId`) with the same anti-spoof
    WHERE-clause scoping as the remove path, so a link id cannot be paired with a
    foreign parent the caller happens to manage. No migration is needed (the
    columns already exist).
  - **Per-update / per-link visibility.** A new shared visibility level
    (`public` / `logged_in` / `internal`) can be set on both updates and hotlinks
    via the same three-way visibility select in the editor (the update composer
    previously exposed only a binary public/internal toggle, so `logged_in` was
    unreachable for updates even though the backend already accepted and filtered
    it). Filtering is enforced SERVER-SIDE on every read path: anonymous callers
    and the public status-page projection see only `public`; authenticated
    non-managers additionally see `logged_in`; managers see everything. Updates
    still default to `public`, and `internal` updates never broadcast a
    notification. Adds a forward-only migration to each backend (new visibility
    enum + column, plus a nullable `edited_at` on updates).
  - **"Keep Current" shows the current status**, e.g. "Keep Current
    (Investigating)".
  - **Status colors.** Adds a blue `--status-info` token and a shared
    `StatusPillTone` / `pillToneStyles` in `@checkstack/ui`; incident "monitoring"
    and maintenance "scheduled" now read as informational (blue) instead of grey.
    The incident severity ramp is now blue(minor) -> amber(major) -> red(critical):
    a minor incident uses the blue `info` hue instead of grey, with no minor/major
    amber collision. This corrected ramp now also applies on the public status
    page (active-incident cards, severity pills, and the incident detail page) and
    in the system-detail active-incidents panel, which both previously still
    rendered `minor` grey.
  - **Logged-out overview.** Incidents and maintenance now expose a public,
    read-gated overview page and sidebar entry (the manage-gated config page is
    renamed "Manage ..."), so anonymous visitors who hold the default read rule
    can browse them.

  Thanks to [@stuajnht](https://github.com/stuajnht) for the valuable feedback.

- 43e4484: Count incident-forced downtime against SLOs. When an incident forces a system to
  degraded/unhealthy via its health override, that downtime is now recorded as an
  SLO downtime event for each of the system's objectives (consuming the error
  budget and appearing in the downtime history) and is closed when the incident is
  resolved, deleted, or its override is cleared - and only once the system's health
  checks are also healthy. Downtime is never double-counted with a concurrent
  health-check outage, and one cause never closes downtime the other is still
  holding open (resolving an incident while checks still fail, or checks recovering
  while an override is still active, both leave the outage open).

  Adds a nullable `source` column (`healthcheck` | `incident`, NULL read as
  `healthcheck`) to `slo_downtime_events` and a `DowntimeSource` schema in
  slo-common, so the cause of each downtime event is recorded and the orphan
  self-heal skips incident-owned events. incident-backend now emits an
  `incident.lifecycle.changed` hook (contract in incident-common) on every incident
  lifecycle change - including override-only edits that the reactive `incident`
  entity change does not surface - which slo-backend subscribes to with
  exactly-once delivery to reconcile downtime.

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

### Patch Changes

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

## 1.9.0

### Minor Changes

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

### Patch Changes

- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
  - @checkstack/common@0.22.0
  - @checkstack/frontend-api@0.14.0
  - @checkstack/catalog-common@2.6.3
  - @checkstack/notification-common@1.5.3
  - @checkstack/signal-common@0.2.17

## 1.8.0

### Minor Changes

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

## 1.7.2

### Patch Changes

- Updated dependencies [c55d7c6]
  - @checkstack/common@0.21.0
  - @checkstack/catalog-common@2.6.2
  - @checkstack/frontend-api@0.13.2
  - @checkstack/notification-common@1.5.2
  - @checkstack/signal-common@0.2.16

## 1.7.1

### Patch Changes

- Updated dependencies [faf98f5]
  - @checkstack/common@0.20.0
  - @checkstack/catalog-common@2.6.1
  - @checkstack/frontend-api@0.13.1
  - @checkstack/notification-common@1.5.1
  - @checkstack/signal-common@0.2.15

## 1.7.0

### Minor Changes

- e430fbe: Add "Mass delete" and "Mass resolve" to the Incidents and Maintenances lists,
  authorized per item (RLAC).

  The incidents and maintenances list pages now support multi-select with a bulk
  action bar. A user may only select and act on entries they are allowed to
  MANAGE: a row's checkbox appears only when the caller can manage it (the same
  `canAccess(id)` gate as the per-row actions), so a team-scoped member sees
  checkboxes only for their team's entries. Mass delete confirms before running;
  mass resolve (incidents) and mass complete (maintenances, the "resolve"
  equivalent = close, status -> completed) skip entries that are already
  resolved/completed. Each action reports a per-id partial-success summary
  (e.g. "3 deleted, 1 skipped").

  New backend procedures: `incident.bulkDeleteIncidents`,
  `incident.bulkResolveIncidents`, `maintenance.bulkDeleteMaintenances`, and
  `maintenance.bulkCloseMaintenances`. Each authorizes EACH id against the
  caller's manage grant and never fails open: unauthorized ids are filtered out
  before the handler runs and returned as `forbidden`; missing ids as `notFound`;
  a per-id failure is isolated as `error` without aborting the batch. Per-id cache
  invalidation, realtime signals, and subscriber notifications run for every
  success so dashboards and status pages stay consistent.

  Platform: a new `instanceAccess` mode `bulkManage: { idsParam }` is the
  enforcement point for bulk writes. Before the handler runs, `autoAuthMiddleware`
  partitions the input id array into the caller's manageable subset and the denied
  remainder and exposes both on `context.bulkAccess` (fail-closed on an S2S
  error). The boot-time contract validator (`validateContractInstanceAccess`)
  accepts `bulkManage` as one of the mutually-exclusive scoping modes, marks its
  type team-scopable, and cross-checks `idsParam` against the input schema.

  State and scale: authorization is derived per request from the shared team-grant
  store via the existing auth S2S path (no process-local state); the read returns
  the same answer on every pod. No database migration.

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

## 1.6.4

### Patch Changes

- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
  - @checkstack/catalog-common@2.5.0
  - @checkstack/common@0.18.0
  - @checkstack/frontend-api@0.12.1
  - @checkstack/notification-common@1.4.2
  - @checkstack/signal-common@0.2.13

## 1.6.3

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

## 1.6.2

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

## 1.6.1

### Patch Changes

- Updated dependencies [b1a5f3c]
  - @checkstack/frontend-api@0.11.0
  - @checkstack/catalog-common@2.4.1

## 1.6.0

### Minor Changes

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

## 1.5.2

### Patch Changes

- @checkstack/catalog-common@2.3.6

## 1.5.1

### Patch Changes

- @checkstack/catalog-common@2.3.5

## 1.5.0

### Minor Changes

- 0b6f01b: feat(incident): contribute incident signals to the backend system.issues aggregator

  The incident plugin now registers a `system.issues` contributor (sourceId
  `incident`) from its backend `init`, so the AI assistant surfaces open incidents
  alongside SLOs, health checks, anomalies, and dependency problems.

  The contributor enforces its own `incident.read` access gate (returning an empty
  map - never throwing - when the principal lacks access; service users carry no
  access rules and so get no signals), then reads every OPEN (not-resolved)
  incident for all systems from the shared, durable `incidents` +
  `incident_systems` tables via a new global `listOpenIncidentsBySystem` service
  method. The answer is therefore identical on every pod, and only systems with an
  open incident appear in the result.

  The row->signal mapping (source/tone/label/detail/href/accessRule/since/iconName)
  is extracted into a new pure `deriveIncidentSignals` deriver in
  `@checkstack/incident-common`, shared by both the backend contributor and the
  frontend `IncidentSignalsFiller` so the two surfaces stay in lockstep. The
  frontend filler now delegates to that deriver with unchanged behavior.

## 1.4.4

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
  - @checkstack/frontend-api@0.9.0
  - @checkstack/catalog-common@2.3.4
  - @checkstack/common@0.15.0
  - @checkstack/notification-common@1.3.3
  - @checkstack/signal-common@0.2.9

## 1.4.3

### Patch Changes

- Updated dependencies [fb705df]
  - @checkstack/frontend-api@0.8.0
  - @checkstack/catalog-common@2.3.3
  - @checkstack/common@0.14.1
  - @checkstack/notification-common@1.3.2
  - @checkstack/signal-common@0.2.8

## 1.4.2

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1
  - @checkstack/catalog-common@2.3.2
  - @checkstack/frontend-api@0.7.2
  - @checkstack/notification-common@1.3.2
  - @checkstack/signal-common@0.2.8

## 1.4.1

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0
  - @checkstack/catalog-common@2.3.1
  - @checkstack/frontend-api@0.7.1
  - @checkstack/notification-common@1.3.1
  - @checkstack/signal-common@0.2.7

## 1.4.0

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
- Updated dependencies [9dcc848]
  - @checkstack/notification-common@1.3.0
  - @checkstack/catalog-common@2.3.0
  - @checkstack/common@0.13.0
  - @checkstack/frontend-api@0.7.0
  - @checkstack/signal-common@0.2.6

## 1.3.1

### Patch Changes

- Updated dependencies [e2d6f25]
- Updated dependencies [6d52276]
  - @checkstack/frontend-api@0.6.0
  - @checkstack/common@0.12.0
  - @checkstack/catalog-common@2.2.3
  - @checkstack/notification-common@1.2.1
  - @checkstack/signal-common@0.2.5

## 1.3.0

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

## 1.2.2

### Patch Changes

- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
  - @checkstack/common@0.11.0
  - @checkstack/notification-common@1.2.0
  - @checkstack/frontend-api@0.5.2
  - @checkstack/catalog-common@2.2.2
  - @checkstack/signal-common@0.2.4

## 1.2.1

### Patch Changes

- Updated dependencies [a06b899]
  - @checkstack/notification-common@1.1.1
  - @checkstack/catalog-common@2.2.1

## 1.2.0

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
  - @checkstack/frontend-api@0.5.1
  - @checkstack/signal-common@0.2.3

## 1.1.0

### Minor Changes

- 1ef2e79: feat: hotlinks on incidents/maintenances and additional links on systems

  Users with `manage` access on an incident, maintenance, or system can now
  attach free-form URL "hotlinks" — Jira tickets, runbooks, dashboards, ticket
  tools, etc. — alongside the existing fields.

  - **Incidents** & **maintenances**: links live on the entity itself and are
    surfaced both in the editor dialog and on the public detail page. Two new
    RPC procedures per plugin (`addLink`, `removeLink`) gated behind the
    existing `manage` access rule. Links are returned as part of
    `getIncident` / `getMaintenance` and cache-invalidated on every link
    mutation.
  - **Systems**: a parallel `system_links` table with `getSystemLinks`,
    `addSystemLink`, `removeSystemLink` procedures. Surfaced inside the
    system editor (next to contacts) and on the read-only system detail
    sidebar. Cache-scoped per-system so list endpoints remain hot.
  - **Shared UI**: a `LinksEditor` component in `@checkstack/ui` does the
    presentation; the three plugins each own their own RPC wiring.

  Database changes ship as additive migrations (new `incident_links`,
  `maintenance_links`, `system_links` tables, all FK-cascaded on parent
  delete). No existing columns or rows are touched.

  The system incident and maintenance history pages now sort by relevance:
  active entries (non-`resolved` incidents, `scheduled` or `in_progress`
  maintenances) appear at the top, with creation date descending as the
  tiebreaker.

### Patch Changes

- Updated dependencies [42abfff]
- Updated dependencies [1ef2e79]
- Updated dependencies [aa89bc5]
- Updated dependencies [950d6ec]
  - @checkstack/common@0.9.0
  - @checkstack/catalog-common@2.1.0
  - @checkstack/frontend-api@0.5.0
  - @checkstack/notification-common@1.0.2
  - @checkstack/signal-common@0.2.2

## 1.0.1

### Patch Changes

- Updated dependencies [50e5f5f]
  - @checkstack/catalog-common@2.0.1
  - @checkstack/common@0.8.0
  - @checkstack/frontend-api@0.4.2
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
- Updated dependencies [32d52c6]
  - @checkstack/notification-common@1.0.0
  - @checkstack/catalog-common@2.0.0
  - @checkstack/frontend-api@0.4.1

## 0.5.0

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
  - @checkstack/frontend-api@0.4.0

## 0.4.9

### Patch Changes

- Updated dependencies [8d1ef12]
  - @checkstack/common@0.7.0
  - @checkstack/frontend-api@0.3.11
  - @checkstack/signal-common@0.1.10

## 0.4.8

### Patch Changes

- Updated dependencies [c4e7560]
  - @checkstack/frontend-api@0.3.10

## 0.4.7

### Patch Changes

- Updated dependencies [d1a2796]
  - @checkstack/common@0.6.5
  - @checkstack/frontend-api@0.3.9
  - @checkstack/signal-common@0.1.9

## 0.4.6

### Patch Changes

- 67158e2: Standardize package metadata, unify AJV versions to 8.18.0, and enforce monorepo architecture rules via updated ESLint configuration. This ensures consistent package discovery and runtime dependency safety across the platform.
- Updated dependencies [67158e2]
  - @checkstack/common@0.6.4
  - @checkstack/frontend-api@0.3.8
  - @checkstack/signal-common@0.1.8

## 0.4.5

### Patch Changes

- Updated dependencies [0603d39]
  - @checkstack/frontend-api@0.3.7

## 0.4.4

### Patch Changes

- Updated dependencies [0ebbe56]
  - @checkstack/common@0.6.3
  - @checkstack/frontend-api@0.3.6
  - @checkstack/signal-common@0.1.7

## 0.4.3

### Patch Changes

- Updated dependencies [f676e11]
  - @checkstack/common@0.6.2
  - @checkstack/frontend-api@0.3.5
  - @checkstack/signal-common@0.1.6

## 0.4.2

### Patch Changes

- 9551fd7: Fix creator display in incident and maintenance status updates

  - Show the creator's profile name instead of UUID in status updates
  - For maintenances, now properly displays the creator name (was missing)
  - For incidents, replaces UUID with human-readable profile name
  - System-generated updates (automatic maintenance transitions) show no creator

## 0.4.1

### Patch Changes

- 0b9fc58: Fix workspace:\* protocol resolution in published packages

  Published packages now correctly have resolved dependency versions instead of `workspace:*` references. This is achieved by using `bun publish` which properly resolves workspace protocol references.

- Updated dependencies [0b9fc58]
  - @checkstack/common@0.6.1
  - @checkstack/frontend-api@0.3.4
  - @checkstack/signal-common@0.1.5

## 0.4.0

### Minor Changes

- cce5453: Add notification suppression for incidents

  - Added `suppressNotifications` field to incidents, allowing active incidents to optionally suppress health check notifications
  - When enabled, health status change notifications will not be sent for affected systems while the incident is active (not resolved)
  - Mirrors the existing maintenance notification suppression pattern
  - Added toggle UI in the IncidentEditor dialog
  - Added `hasActiveIncidentWithSuppression` RPC endpoint for service-to-service queries

## 0.3.4

### Patch Changes

- Updated dependencies [db1f56f]
  - @checkstack/common@0.6.0
  - @checkstack/frontend-api@0.3.3
  - @checkstack/signal-common@0.1.4

## 0.3.3

### Patch Changes

- 8a87cd4: Updated access rules to use new `accessPair` interface

  Migrated to the new `accessPair` interface with per-level options objects for cleaner access rule definitions.

- Updated dependencies [8a87cd4]
  - @checkstack/common@0.5.0
  - @checkstack/frontend-api@0.3.2
  - @checkstack/signal-common@0.1.3

## 0.3.2

### Patch Changes

- Updated dependencies [83557c7]
  - @checkstack/common@0.4.0
  - @checkstack/frontend-api@0.3.1
  - @checkstack/signal-common@0.1.2

## 0.3.1

### Patch Changes

- Updated dependencies [4eed42d]
  - @checkstack/frontend-api@0.3.0

## 0.3.0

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
  - @checkstack/frontend-api@0.2.0
  - @checkstack/common@0.3.0
  - @checkstack/signal-common@0.1.1

## 0.2.0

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
  - @checkstack/frontend-api@0.1.0
  - @checkstack/signal-common@0.1.0

## 0.1.0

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

### Patch Changes

- Updated dependencies [8e43507]
  - @checkstack/common@0.1.0
  - @checkstack/frontend-api@0.0.4
  - @checkstack/signal-common@0.0.4

## 0.0.3

### Patch Changes

- Updated dependencies [f5b1f49]
  - @checkstack/common@0.0.3
  - @checkstack/frontend-api@0.0.3
  - @checkstack/signal-common@0.0.3

## 0.0.2

### Patch Changes

- d20d274: Initial release of all @checkstack packages. Rebranded from Checkmate to Checkstack with new npm organization @checkstack and domain checkstack.dev.
- Updated dependencies [d20d274]
  - @checkstack/common@0.0.2
  - @checkstack/frontend-api@0.0.2
  - @checkstack/signal-common@0.0.2

## 0.1.2

### Patch Changes

- Updated dependencies [a65e002]
- Updated dependencies [ae33df2]
- Updated dependencies [32ea706]
  - @checkstack/common@0.2.0
  - @checkstack/frontend-api@0.1.0
  - @checkstack/signal-common@0.1.1

## 0.1.1

### Patch Changes

- Updated dependencies [0f8cc7d]
  - @checkstack/frontend-api@0.0.3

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

### Patch Changes

- Updated dependencies [ffc28f6]
- Updated dependencies [b55fae6]
  - @checkstack/common@0.1.0
  - @checkstack/signal-common@0.1.0
  - @checkstack/frontend-api@0.0.2
