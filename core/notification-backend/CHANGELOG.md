# @checkstack/notification-backend

## 2.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/ai-backend-api@1.0.1
  - @checkstack/ai-common@1.0.1
  - @checkstack/auth-backend-api@1.0.1
  - @checkstack/auth-common@1.0.1
  - @checkstack/automation-backend-api@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/cache-api@1.0.1
  - @checkstack/cache-utils@1.0.1
  - @checkstack/command-backend-api@1.0.1
  - @checkstack/notification-backend-api@1.0.1
  - @checkstack/notification-common@2.0.1
  - @checkstack/secrets-backend-api@1.0.1
  - @checkstack/signal-common@1.0.1
  - @checkstack/tips-backend-api@1.0.1
  - @checkstack/triage-backend-api@1.0.1

## 2.0.0

### Major Changes

- fe5dedc: Backend API hygiene for the 1.0 plugin contract: the plugin-facing surface is curated, privileged services move behind a host entry point, and the registration API takes typed objects.

  BREAKING CHANGES:

  - `@checkstack/backend-api` no longer re-exports zod (`export * from "zod"`, the `zod` alias and the `optional` workaround are gone). Import `z` (and zod types) from `"zod"` and add `zod` to your dependencies.
  - The root of `@checkstack/backend-api` is curated. Host wiring moved to `@checkstack/backend-api/host` (instance runtime and advisory-lock construction, the scoped-database metrics, settings plumbing, the outbound proxy/trust providers, `createExternalFetch`, encryption at rest, plugin installer types, WebSocket and readiness registry types, the verification limits). Script execution moved to `@checkstack/backend-api/sandbox` (`defaultEsmScriptRunner`, `defaultShellScriptRunner`, the sandbox policy and reporting). The sandbox builders, the env guard, the Prometheus health-check and queue instruments, `createOAuthHandler` internals and other unused helpers are no longer exported. The plugin-source and sandbox-policy re-exports of `@checkstack/common` are removed; import them from `@checkstack/common`.
  - Slack, email and markdown helpers left the foundation package: `markdownToHtml`, `markdownToPlainText`, `markdownToSlackMrkdwn` and `sanitizeEmailHtml` are exported by `@checkstack/notification-backend`; the email layout (`wrapInEmailLayout`, `EMAIL_COLORS`, ...) lives in the SMTP plugin. `healthcheck*` metric accessors moved into `@checkstack/healthcheck-backend`, `queue*` into `@checkstack/queue-memory-backend`; a plugin creates its own instruments from the new `getPlatformMeter()`.
  - `coreServices` keeps only plugin-facing services. `contractRegistry`, `resourceResolverRegistry`, `pluginInstallerRegistry`, `pluginArtifactStore`, `rpcClientAs`, `rpcClientAsUser`, `wsRegistry` and `readinessRegistry` moved to `hostServices` (`@checkstack/backend-api/host`), which the host refuses to resolve for a runtime-installed plugin and which domain plugins must not import (guarded by `scripts/backend-api-surface.test.ts`). `env.pluginManager` is replaced by `hostServices.pluginIntrospection` (access rules, resource kinds) and `coreServices.capabilities` (capabilities); `authenticationStrategyServiceRef` is `hostServices.authenticationStrategy`.
  - `BackendPlugin.register(env)` may be async (`void | Promise<void>`); the loader, the satellite strategy loader and the doctor capture await it. `createTestPlugin` gains `registered` and awaits it in its lifecycle methods.
  - Every `env` method takes one typed object: `registerService({ ref, impl })`, `registerExtensionPoint({ ref, create })`, `registerCleanup({ name, run })` (the handler receives `{ reason: "uninstall" | "shutdown" }`), `registerResource({ resource, inherits? })`, `registerSettings({ definition, onChange?, beforeChange? })`, `onUserDeleted({ handler, workerGroup? })`, `env.registerRouter({ router, contract, version? })`. The RPC service takes objects too: `rpc.registerRouter({ router, contract, version? })`, `rpc.registerHttpHandler({ handler, path?, maxBodyBytes? })`, `rpc.registerWellKnownHandler({ handler, path })`.
  - `createExtensionPoint` and `createSingleOwnerExtensionPoint` take an options object (`{ id, description?, since?, initBeforeConsumersOf? }`); the extension point listing carries `description` and `since`.
  - New `env.registerReadinessCheck({ name, critical?, check })`: the probe is named `<pluginId>.<name>`, gets an abort signal and leaves with the plugin.
  - `ResourceResolver` is `resolve({ ids })` returning `Map<id, ResolvedResource>` (`{ id, name, subtitle?, icon?, url?, archived? }`, replacing `resolveNames`) and `search({ query, limit })`. `resourceNamesOf` and `namesToResources` bridge name-only code.
  - `PublicHostResolver` has an `id` and `resolve({ host })`; it no longer returns `pluginId` (the platform sets it from the registering plugin), duplicate ids throw, and the extension point gains `unregister({ id })`.
  - Pinned-artifact providers have an id and `list({ signal })` (`registerPinnedArtifacts({ id, list })`, `unregisterPinnedArtifacts({ id })`); a duplicate id throws naming both plugins and an uninstalled plugin's providers leave. `PinnedArtifact` gains optional `platform`, `archive` and `signatureUrl`.

- fe5dedc: Every registry is built on the owned registry: duplicate ids throw naming both plugins, spoofed namespaces are rejected where contributors pass qualified ids (embed, status-page, command, problems, tips, dashboards), and an uninstalled plugin's contributions are removed.

  BREAKING CHANGES:

  - A duplicate registration now throws instead of overwriting or keeping the first (queue and cache backends, secret backends, storage adapters, auth strategies, readiness probes, satellite capabilities, status-page widgets, voice engines, AI system scope, health-state provider, template filters).
  - Integration providers implement `testConnection({ config })` and return `ConnectionTestOutcome`.
  - Registry classes take `{ ..., owner }` object arguments; the extension point handles are unchanged.

- fe5dedc: Notification audience sinks declare the resource type they key on, so notification-backend names no domain type.

  BREAKING CHANGES:

  - `NotificationAudienceSink` requires `resourceType`. The sink event's `systemIds` is replaced by `resourceIds`: the affected ids of the sink's own resource type.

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

- fe5dedc: Team channels. Team managers (and notification admins) add shared destinations for a team through any strategy that serves teams, verify each with a code sent to it (5 sends per team per minute), and let the team follow, mute and unfollow resources like a person. A team channel receives only notifications the team can read, right away (no quiet hours or digests), threaded per channel and idempotent per notification. Addresses are stored in the encrypted config store. New procedures: `getTeamChannelAccess`, `listTeamChannelStrategies`, `searchTeamDestinations`, `listTeamChannels`, `createTeamChannel`, `updateTeamChannel`, `deleteTeamChannel`, `sendTeamChannelCode`, `confirmTeamChannel`, `getTeamFollowStates`, `setTeamFollow`, `unfollowTeam`, `listTeamFollows`, plus the `notification.proposeTeamChannel` AI tool with a whole-draft dry run and a `team-channels` guidance section.

  Alert types may declare `readRules`: a person needs the rule to receive them, a team needs a current manager who holds it. Anomaly alerts now require the anomaly feed read rule.

  BREAKING CHANGES:

  - `NotificationResourceAccessResolver.filterReadable` receives `principals: NotificationReadPrincipal[]` (people `{ kind: "user", userId, accessRules? }` and teams `{ kind: "team", teamId }`) instead of users, and keys its result by `principalKey(principal)`. Answer teams from the team's own grants (`auth.filterTeamReadable`) or use `createRuleGatedAccessResolver` for rule-only targets.
  - A notification target that has no resolver and no governed parent is no longer delivered to teams.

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

### Minor Changes

- fe5dedc: Register capabilities for status pages, dashboards, announcements,
  notifications and navigation. Publishing a status page, custom domains and
  subscribers move to a new global `statuspage.publication.manage` rule.
  Dashboards list/get/home accept team-grant-only users, the organization home
  needs the new `dashboards.home.manage`, and personal home choices need only
  sign-in. New `dashboards.getPublicAccessGaps` and a public-dashboard warning in
  the editor and propose dry run. `notification.notification.send.manage` becomes
  `notification.notification.operate`.
- fe5dedc: Status page emails about a status change are now written for the public. They name the system as the page does, say whether it is down, degraded or fine again, and link to the status page. The name of the check, the environment and the error are no longer sent. Notifications that no block of a page stands for, such as anomalies and missed SLOs, are no longer emailed to subscribers.

  For plugin developers: a status page widget can declare `publicMessage` on its `subscriptionCategory` to word its emails, and a notification audience sink receives `resourceStatuses`.

- fe5dedc: Status page email subscribers only hear what the page itself shows. They no longer get the text of an incident or maintenance update for signed-in users, and hear nothing about a private incident or maintenance. `notifyFollowers` takes an optional `externalBody` for what readers without an account are told.
- fe5dedc: Direct messages respect the channels and quiet hours of the person.

  - A direct message no longer goes to a channel the person switched off.
  - The automation steps "Send notification" and "Notify user" also keep to the person's quiet hours and digests, as their help text already said. A message that waits counts as delivered and is marked `held` in the result.
  - A password reset link only goes to the email address of the account and to channels the person confirmed as theirs, not to an address that was typed in.
  - One channel with broken settings no longer stops the message on the other channels.
  - Personal channel settings are checked when they are saved.

  For plugin authors: `sendTransactional` takes `delivery`: `direct` (default), `scheduled` or `account`.

- fe5dedc: Notifications survive a restart of the server that sends them.

  Who still has to be messaged is stored before the first message goes out. If a server stops in the middle, another one finishes within a few minutes, for people and for team channels. A repeated call with the same key finishes what is open and returns what was delivered, so an on-call page that was interrupted is no longer counted as answered by nobody.

  - Channels are messaged side by side, so one slow channel no longer delays everyone after it.
  - A page that reaches a person only in the app now says so in its deliveries, instead of looking like a complete success.
  - A team channel no longer gets "down" after "recovered" when an older message is tried again.
  - An alert to a team channel that was cut off while it was being sent is finished, also when it belongs to a thread such as an incident.

- fe5dedc: An on-call alert no longer waits for people it could not reach, and you see beforehand who that would be.

  - When no channel outside Checkstack reached anybody of a step, the next step of the escalation policy follows after at most 2 minutes instead of the full time of the step. The timeline of the alert says why. The last step keeps its time.
  - The escalation policy editor and the schedule editor list the people who have no working notification channel: nothing is set up or confirmed, or every channel is switched off. An alert to them only appears in Checkstack.
  - Home has a new coverage gap: the systems whose alerts go, right now, to such a person.
  - Saving an escalation policy no longer fails because the check of its people failed.

  For plugin authors: the service procedure `listUsersWithoutAlertChannel` answers who cannot be reached, and `notifyUsers` accepts `notificationIds` chosen by the caller. A delivery it returns can carry `pending: true`: its outcome is not known yet.

- fe5dedc: On-call alerts reach somebody, and end everywhere, also when something fails on the way.

  - A problem that comes back after it was over, or that is still there when its mute or maintenance ends, alerts the people on call again.
  - When the schedule of a step cannot be read, the next step is alerted instead. Checkstack goes back to the missing step before the alert ends, and keeps trying while nobody else is left.
  - An alert whose first notification failed, and a problem whose alert could not be opened, are found again every minute. One that keeps failing does not hold up the others.
  - With an on-call schedule and no escalation policy, the person on call becomes the responder of a problem also when the schedule could not be read at first.
  - An acknowledge, decline or escalate that arrives while other people are still being notified counts.
  - Raising an alert in GoAlert no longer delays the first notification. An alert that could not be raised or closed there is tried again, is closed where it was raised, and is only called closed when it is. This also covers alerts of a deleted system, and an alert whose raising was given up but that may have arrived there.
  - An acknowledged, resolved or escalated alert and what is told to other tools and automations are stored together, so neither can happen without the other.
  - `notifyUsers` accepts `notificationIds`, for a caller that must know the ids before the messages are sent.

- fe5dedc: Phone calls about alerts are reported as they really ended, and more of them get through.

  - The delivery log and the timeline of an on-call alert show whether somebody picked up the phone, with the reason when nobody was reached. Before, a call counted as delivered as soon as it was queued.
  - A call that finds the line busy, or that the phone provider cannot place, is made again up to two times.
  - A call that was not needed anymore is described as such in the API: `getDeliveryAttempts` returns it as `success` with the reason in `errorMessage`.
  - A phone gets one call at a time. Several alerts for the same person are announced in one call instead of ringing one after the other.
  - A waiting call is not made when somebody already took care of the alert, or when it could not start within 15 minutes. The other alerts of that call still get theirs. A call whose job was lost is queued again.
  - An on-call alert uses the default call flow of the team that owns the system.

  For plugin authors: a notification channel may answer `pending: true` and report the outcome later through `deliveryReportServiceRef`; `DirectAcknowledgeService.isStillNeeded` and the optional `isStillNeeded` of an acknowledge action say whether an alert is still open; `NotificationPayload.teamId` names the responsible team; `voice.call.finished` carries `detail` and `willRetry`, and the status `not_needed` for a call that was not placed because the alert was already taken care of.

- fe5dedc: Personal-identity service procedures (phase P2b).

  - `notification.listChannelIdentities` (service) returns a channel's active identities (`userId` + address), so another plugin can resolve an address to a Checkstack user.
  - `notification.vouchChannelIdentity` (service) stores an admin-confirmed (`vouched`) identity in the same personal-identity store a proven sign-in uses; it is refused when the address already belongs to another user.

- fe5dedc: The phone call assistant answers faster and tells the right time.

  - It reads the situation of the system, the problem and who is on call before it answers, so most questions take one model request. A read tool takes part by declaring `callAssistantFacts` in its `ai` metadata.
  - It is told the current time, and lookup results say how long ago something happened and the local time of the person called. Set your time zone in the phone channel settings.
  - It no longer adds "Anything else?" to an answer that ends with a question, and it says statuses in natural words.
  - A notification can carry `references` and a `timeZone` for channels that look things up.

- fe5dedc: Each person chooses what each of their notification channels receives.

  Under Settings > Personal > Notification settings, every channel card now has **What to send here**: on-call alerts only, or also everything you follow, with a minimum importance and a switch for the message that something is over. On-call alerts, test messages and account messages are never left out, and the bell shows everything.

  **This changes what happens after the upgrade:** the phone call channel starts on on-call alerts only, also for people who already use it. A followed problem, incident or maintenance no longer calls anybody until that person widens their phone channel. Nothing has to be done. "Nobody answered an on-call alert", sent to the owning team, still reaches the phone. All other channels behave as before.

  For plugin authors: a strategy may declare `defaultFilter`, and `notifyFollowers` / `notifyUsers` accept an optional `stage` (`opened`, `update`, `over`) that says whether a message is a recovery. `notifyUsers` also accepts `onCall` for a normal message about an on-call alert. `problemMessageStage` in `@checkstack/problems-common` gives it for a problem kind.

- fe5dedc: Team channels and personal channel identities work together.

  - `NotificationStrategy` takes both address types: `NotificationStrategy<TConfig, TUserConfig, TLayoutConfig, TTeamAddress, TPersonalAddress>`. A strategy can declare `team` and `personal` side by side and serve people and teams through the same `send()`.
  - Backstage serves teams: a team channel's address is a Backstage group entity ref (`group:<namespace>/<name>`), and the picker searches the catalog's groups. Backstage delivers each alert and the verification code to every member's inbox.
  - Team delivery now passes `alertType` and `thread.key` on the payload like personal delivery, so channels with topics or in-place updates (Backstage `topic` and `scope`) behave the same for teams.
  - "Send me a code" during account linking can also deliver to a personal channel address (for example a Backstage user), but only one the person proved themselves by signing in or typing a code. Admin-vouched, imported or guessed addresses do not count.
  - Docs index regenerated for the Backstage team channel section and the combined strategy generics.

- fe5dedc: Personal channel identities: a channel that reaches people at their own address in another system (Backstage, a directory account) declares `contactResolution: { type: "identity" }` and a `personal` block on its strategy (`NotificationPersonalChannel` in `@checkstack/backend-api`: the address schema, `describe`, `contact`, `parseInput`, and optional `login`, `directory` and `legacy`). The platform owns the rest:

  - An address is only used once it is proven: by signing in to the other system (OIDC code flow with PKCE, ID token checked against the JWKS cached in the shared cache), by a 6-digit code sent there through `coreServices.verification`, or by an admin field mapping the admin vouched for. One address belongs to one person.
  - Sign-in works with a static client or with an OAuth Client ID Metadata Document that Checkstack serves at `/api/notification/identity/client-metadata/<strategyId>`; the callback is `/api/notification/identity/callback`. Admins press **Test sign-in** once before people see the button.
  - A daily job (and **Sync now**) reads the channel's directory and suggests matches by verified email or by an admin-mapped field to a sign-in account id. Placeholder emails never match; conflicts are listed and get no suggestion. Admins can turn suggestions off. Addresses the directory no longer confirms are paused with a reason.
  - Upgrade: addresses saved in the old per-user settings stay active; an address the old release guessed is kept only when the directory confirms it for the person's verified email, otherwise it becomes a suggestion with an in-app prompt. An unreachable directory changes nothing and the job retries.
  - **Your channels** shows the address, the suggestion (Turn on, Not me, Later), Sign in, manual entry with a code, Disconnect, and **Email not verified** for channels that use the account email. **Notification routing** gets an Identity block per personal channel: sign-in status and redirect URI, Test sign-in, matching rule, coverage and conflicts, Sync now and Invite people.
  - New contract procedures: `getMyChannelIdentities`, `startChannelIdentityCode`, `confirmChannelIdentityCode`, `respondToChannelIdentitySuggestion`, `startChannelIdentitySignIn`, `disconnectChannelIdentity`, `getChannelIdentityAdmin`, `updateChannelIdentitySettings`, `startChannelIdentitySignInTest`, `syncChannelDirectory`, `inviteToChannel`, with an AI guidance section.
  - `NotificationPayload` gains `alertType` (the alert type of a `notifyFollowers` call) and `thread.key` (the collapse key).

  BREAKING CHANGES:

  - `getUserDeliveryChannels` and `getDeliveryStrategies` can return `contactResolution.type` `"identity"`. Clients that switch exhaustively over the type must handle it.

- fe5dedc: Link chat accounts (the identity behind Acknowledge buttons) with a verification code. An unlinked click now replies, privately to the clicker, with a link and a 6-digit code issued through `coreServices.verification` and bound to the Checkstack user the alert was sent to. Only that user, signed in, can confirm the link, and only with the code, so a forwarded link is useless to anyone else. Wrong codes count down and lock the code; a correct code is single use. The settings dialog asks for the code.

  The `notification_channel_link_requests` table is dropped: it held only 15-minute pending prompts, so a prompt open during the upgrade asks the person to click the button again. Linked chat accounts are untouched.

  BREAKING CHANGES:

  - `confirmChatLink` requires `code` (the 6-digit code from the chat reply) and returns `{ status: "linked" | "expired" | "locked" | "other-user" | "linked-to-other-user" }` or `{ status: "wrong-code", attemptsLeft }`.
  - `getChatLinkRequest` no longer returns `null`; it returns `{ status: "pending", ... , attemptsLeft }`, `{ status: "other-user" }` or `{ status: "expired" }`. `ChatLinkRequestSchema` is now that union, and `ConfirmChatLinkResultSchema` is new.

- fe5dedc: Confirm cards of hand-written assistant tools no longer show ids either. "Unknown <thing>" now only means that a record does not exist or you may not see it: records on later pages of a list are found, and a lookup that failed says that the name could not be loaded.

  Additive: `getTeamChannel` reads one team channel, `listPatterns` and `listAccountLinkRequests` accept `ids`, and `ai.names` supports `paging`, `partial` and `$ids`.

- fe5dedc: Each Home coverage gap now opens exactly the systems it counted. The systems list reads `/systems?coverage=no-owner|no-checks|no-alert-route&scope=...[&environment=...]` and shows only those systems, with a removable filter chip and a one-line explanation of the gap and how to fix it. The new `triage.getCoverageGapSystems({ gapId, scope?, environmentId? })` returns the ids from the same contributor that produced the count, so the list and the count cannot disagree (handler-enforced like `getCoverageGaps`; an unknown gap id is NOT_FOUND, a failing contributor is an error, never an empty list). `triage-common` exports `buildCoverageGapHref` and `parseCoverageGapParams` for the link format.

  BREAKING CHANGES:

  - `TriageCoverageGap.describe` now returns `{ systemIds }` (the affected systems) instead of `{ count, href }`; triage derives the count and builds the link from the new optional `TriageSystemDirectory.systemsListHref`, which the catalog sets.
  - Home's "without alert route" now links the filtered systems list instead of Settings > Notification routing.

- fe5dedc: The AI dry run now validates the opaque plugin configs a contract carries. `integration.createConnection` / `updateConnection`, `notification.updateDeliveryStrategy`, `auth.updateStrategy` and `telemetry.createSource` / `updateSource` mark their config with `registryConfig`, and the owning backends contribute a validator through the new `configRegistryValidatorExtensionPoint` (`@checkstack/backend-api`). A drafted config is checked against the provider, strategy or source type schema before the confirm card, and every issue (unknown type, unknown field, wrong type, out-of-range value) comes back at once with its path and a fix. New exports: `integrationProviderRegistry`, `notificationStrategyRegistry`, `authStrategyRegistry`, `telemetrySourceTypeRegistry`.
- fe5dedc: Follow only some environments, and make sends retry-safe.

  - A follow can be limited to environments (`environmentIds`) and can keep or drop alerts tied to no environment (`includeUnscoped`, on by default). `notifyFollowers` matches them against `originEnvironmentId`; the Follow button state uses the same decision (`getFollowStates` accepts `environmentIds` and returns `inheritedByEnvironment`).
  - The Follow menu on system pages has an Environments part (All / Only some, "Also problems not tied to an environment") and says which environments still reach you through a broader follow. `FollowButton` takes an `environments` prop.
  - `notifyFollowers` accepts `idempotencyKey`: the same key delivers to each user once, so a sender's retry sends nothing twice. It also accepts `defaultFollowerUserIds`, users who receive the alert when they have no follow decision at all (a mute still wins).

  Existing follows keep notifying about every environment. The migration adds `environment_ids` and `include_unscoped` to follows and a partial unique index on `(user_id, idempotency_key)` to notifications.

- fe5dedc: Settings > Following links each item to its page and gives every row the full Follow menu (alert types, importance, mute, unfollow) instead of a lone Unfollow / Unmute button. Rows are grouped under plural headings ("Systems", "Health checks"), names sorted.

  A notification target may declare `linkOf: (resourceKey) => path`; it is stored as a template (new nullable `link_template` column) and returned as `href` by `listMyFollows`. Every built-in target declares one. The docs index is regenerated for the updated follows pages.

- fe5dedc: Home scope reads and coverage gaps. `triage.getScopeSystemIds({ scope, environmentId })` returns the systems of a Home scope that the caller may see problems for (the set `getIssues` reads), so other Home sections ask about the same systems. `triage.getCoverageGaps({ scope, environmentId })` returns `{ items, partial }`: counts of systems without something a system should have, zero counts omitted, one failing contributor never failing the call (`partial` is then true). Plugins contribute a gap through the new `homeCoverageGapExtensionPoint`; the catalog contributes `no-owner`, health checks `no-checks` and notifications `no-alert-route` (a system nobody would be told about: no follow, not a mute, by a person or by a team with a verified, enabled channel, on it, on a group above it or on everything). `@checkstack/notification-backend` now depends on `@checkstack/triage-backend`.
- fe5dedc: Adopt the `instanceAccess` union and the `listFilter` read scope.

  Every list and search that used the `listKey` post-filter (34 endpoints) now applies the caller's read scope inside its query, so pages and totals count only readable rows. Health-check and dependency bulk reads keyed by system id (`getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHeartbeat`, `getBulkSystemHealthMatrix`, `getBulkWarnings`) now authorize on `catalog.system` read instead of a type nobody holds grants on, so team-scoped callers see their systems. Redundant `registerAccessRules` calls are gone (the router registers the rules its contract uses). The scaffold templates use the new API. Rule ids and persisted grants are unchanged.

- fe5dedc: Team channels now receive notifications about automations, telemetry sources, the queue, GitOps providers and script packages. Each of these targets registers a read-access resolver: automations and telemetry sources are team-scoped (the global read rule, a grant, or the team's own grant), the others are rule-gated (the read rule for people, a vouching manager for teams). Before, team channels failed closed on them and never got those notifications.

  The notification resource access extension point, `principalKey` and the generic `createRuleGatedAccessResolver` / new `createResourceGatedAccessResolver` now live in `@checkstack/backend-api` (re-exported from notification-backend), so plugins below notification-backend can register without a dependency cycle.

- fe5dedc: Team channels reach parity with personal channels.

  - Edit a team channel in place (name, address, schedule). A changed address is unverified at once and a fresh code is sent to it, exactly like a new channel; secret fields left blank keep the stored value. `updateTeamChannel` now returns `{ code? }`.
  - Each team channel has its own schedule: instant, hourly or daily digest, and quiet hours with a critical bypass. Held alerts reuse the personal digest machinery (`notification_digest_items`, the same flush job and decision).
  - Alerts that offer an Acknowledge button carry it to team channels whose type supports buttons. A click acts as the Checkstack user linked to the clicking chat account; an unlinked click gets a link code bound to (and rate-limited per) the clicker, never per channel.
  - Team members who are not managers see the Channels and Following cards read-only. `getTeamChannelAccess` returns `canView` next to `canManage`; `auth.isManagerOfTeam` returns `isMember`.
  - The external-audience fan-out of `notifyFollowers` (status page email subscribers) is deduplicated by idempotency key across pods (`notification_audience_dispatches`).
  - `notification.proposeTeamChannel` accepts a `schedule` and keeps blank secrets on an edit.

- fe5dedc: Pick a Slack or Discord team channel from a list.

  - `NotificationTeamDestination` gains `canList({ strategyConfig })`; the picker is offered only when the strategy can list with its current config. A list option now fills `Partial<TTeamAddress>`, merged into what the manager typed. A failing `list` shows an empty picker instead of an error.
  - Slack: with the admin's bot token (`channels:read`, `groups:read`), team managers pick a channel from the workspace's list. A team address may now be a channel only; the bot posts to it (alerts, threads and digests).
  - Discord: new optional admin fields **Bot token** and **Server ID**. Team managers pick a text or announcement channel from the server's list and the bot posts there (alerts, resolution edits and digests).
  - Read-only team members no longer receive the stored team channel address.
  - Microsoft Teams does not serve team channels (Graph cannot post to a channel as an application); use the Webhook channel with a Teams Workflows webhook.

- fe5dedc: Contribute the confirmed delivery channels for account-linking codes through `linkCodeChannelExtensionPoint`. Codes go only to these channels:

  - email, sent only to the verified address auth passes;
  - chat channels linked through OAuth;
  - per-user chat contacts, only when they match a chat identity the user linked with a code.

  The code message is sent like a transactional notification and is never logged.

- fe5dedc: Delivery channels (email, Slack, Discord, Teams, Telegram, ...) are now set up on their own page instead of an expand-in-place card. Settings > Notification routing lists one compact row per channel with its icon, description and status (Enabled, Disabled or Not configured) and a Set up or Edit link. Each channel opens at `/settings/notification-routing/channel/:strategyId` and is built on the shared connector setup kit: the channel's own setup guide ("Before you start"), its settings in the sections the plugin declares (a channel without sections is one "Settings" section), a Test step, and a Status step with the enable switch (a disabled channel keeps its settings but delivers nothing). A blank secret keeps the stored value, and leaving with unsaved changes asks first. Personal channels keep their sign-in and matching panel on the page once the channel is on.

  New `notification.testDeliveryStrategy` procedure (notification admins, same rule as `updateDeliveryStrategy`): validates a draft channel configuration, merges blank secrets from the stored one and delivers a test message to the caller's own address on that channel, without saving anything. It returns `{ ok, message, details?, durationMs? }`; a transport failure is `ok: false` with the error (secrets masked), and a caller with no address on the channel is told where to add one. Also exposed to the AI tools in the channels settings section.

  `notificationRoutingSettingsPage` gains the `channelSetup` sub-route (`notificationRoutes.routes.channelSetup`). The personal channel cards are unchanged: their forms have at most two fields.

- fe5dedc: Quiet hours and digests for external channels (per user, with a time zone; hourly and daily digest modes; critical bypass), delivered by a minute-by-minute job that claims rows with FOR UPDATE SKIP LOCKED so a digest is sent exactly once across pods. Threaded incident and maintenance updates store the external message id per thread, channel and recipient. Chat interaction callbacks at /api/notification/interactions/<strategy> verify the platform signature, reject replays, map the clicker through a confirmed link and run the action as that user. Adds the acknowledge-action registry, new tables (migration 0009), the delivery attempts filters (channel, status, time range) and an AI guidance section.
- fe5dedc: Pages: `decideDelivery` takes `urgency` and always sends a page (ignores quiet hours, hourly and daily digests and the recipient's critical-bypass setting). New `notifyUsers` handler with a page fan-out that is awaited and reports per-channel results, plus guard tests that every delivery decision passes the urgency and that a page is never written to the digest store.

  State and scale: no new state. A page is stored as an in-app notification row (Postgres, deduped per recipient on the idempotency key) and its delivery attempts as before; every pod answers the same.

- fe5dedc: Fix silent truncation in notifications and group the inbox on the server.

  - The inbox and bell paged raw rows and grouped them in the browser, so threads were split across pages and counts were wrong. New `getNotificationThreads` pages over threads (exact `count` / `unreadCount`, up to 25 members each), `markAsRead` accepts `threadKey`, and `deleteNotificationThread` removes a thread.
  - The catalog notification-access resolver sent every system id to auth in one call (cap 500), so above 500 systems every group was hidden. It now chunks.
  - The bulk subscription status query over 500 ids failed silently and every bell showed unsubscribed. It now chunks.
  - `notifyForSubscription` accepted at most 100 resource keys and `NotificationSubjectsInput` 50 subjects, silently dropping large incidents. Limits are raised, and `fields` / `imageUrl` are accepted additively.
  - The bell no longer unmounts its popover while loading, and the test notification no longer hard-codes a settings path.
  - `@checkstack/frontend-api` re-exports `useQuery`.

- fe5dedc: Render notifications natively and safely on every channel from one shared model.

  - `NotificationPayload` gains optional `fields`, `source`, `timestamp` and `imageUrl`. `toRichNotification` and the escaping helpers in `@checkstack/notification-backend` validate and bound them once.
  - Discord: severity-coloured embed, linked title, fields, footer, timestamp and `allowed_mentions` none.
  - Slack: Block Kit with fallback text and neutralised `<!channel>`.
  - Teams: Adaptive Card with facts and an action button.
  - Telegram: HTML parse mode, bold title, severity emoji, inline link button, previews off, 4096 limit.
  - Email: facts table, source / time line, image, http(s)-only links, safe `From` and subject headers, full plain-text part.
  - Webhook: additive optional `source`, `fields`, `occurredAt`, `imageUrl` (version stays 1).
  - Pushover, Gotify, Webex, Backstage: same content within each service's limits.

- fe5dedc: Queue and cache, Notifications, Notification routing and Telemetry settings pages.

  - Queue and cache (`/settings/queue-and-cache`) is owned by the queue plugin; the cache plugin contributes its section. `/infrastructure/config?tab=*` redirects to the matching section.
  - Notifications (Personal: channels, subscriptions) and Notification routing (Organization: channels, retention, delivery attempts at `/settings/notification-routing/attempts`).
  - Telemetry (`/settings/telemetry`): sources plus the log, metric and trace stream lists as sections (`/settings/telemetry/<kind>-streams`). Old `/<plugin>`, `/signals/<kind>/streams` and `/settings/telemetry-sources` URLs redirect. Stream detail pages stay under `/signals`.

  Upgrade notes (not a breaking change to any package API):

  - the `@checkstack/infrastructure-frontend` and `@checkstack/infrastructure-common` packages were removed together with `InfrastructureTabsSlot`; queue and cache pages register through settings descriptors instead. The stream plugins no longer add their own sidebar entries.

- fe5dedc: Raise a "Phone calls are not working" problem when the phone provider cannot place calls, before an alert call fails.

  The active provider is checked every five minutes without calling anybody, and every call says whether a failure was the provider's or the callee's. Whoever may manage the phone provider is told, on every channel except the phone. The provider settings show the reason and a Test button. A notification channel can now decline alert types with `acceptsAlertType`.

  A call that fails because the provider rejects the sign-in or is set up wrong is not dialed again. When every delivery to everybody on an escalation step has finally failed, with at least one failed phone call, the next step starts at once.

  BREAKING CHANGES:

  - `CALL_LIFECYCLE_EVENTS` is removed from `@checkstack/voice-common`. Use `CallEvent["type"]`.
  - A `failed` `CallEvent` requires `failure: { cause, stage?, message }` and no longer takes `detail`.
  - `VoiceProvider.testConnection` returns `PhoneConnectionTestOutcome`: a passed check needs `checked`, a failed one needs `failure`.

  Stored speech is rendered again when a speech engine's own settings change how it
  sounds (the speech server's address, model or voice): engines report it with the
  optional `TtsEngine.soundVersion`. A call whose alert was taken care of while its
  speech was prepared is not dialed.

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

- fe5dedc: Sentence-case the remaining Title Case UI labels (dialog titles, buttons, form labels, card titles, assertion operators, command palette titles, notification action labels, health-check strategy names for log, metric and trace streams) and update the docs, e2e specs and unit tests that match on them. The Satellites settings section is titled "Satellites" instead of "Fleet". Check-location wording is consistent ("location", not "vantage point"). The status-model docs list the values that stay neutral (plugin runtime and core, queue pending, audit moderate and low, announcement scheduled and expired, info and monitoring). The leftover grey-stripe comments are removed.

  BREAKING CHANGES:

  - `@checkstack/ui` no longer exports `neutralToneStyle` (it was unused and carried the grey `bg-border` accent stripe class). The health-check strategy display names are now "Log stream", "Metric stream" and "Trace stream".

- fe5dedc: Adopts the required plugin titles, access rule labels, automation categories, collector instance nouns and required problem stories (see the BREAKING CHANGES changeset `problem-story-required-names`): every plugin declares a title, a resource label and (where it contributes problems) a story on each bad report, and health-check stories name their entries in the collector's own noun. Stream health checks link to their stream from the problem story.
- fe5dedc: A notification a channel could not take is sent again.

  When a channel is down or asks to slow down, the message is repeated after 15 seconds, one minute and five minutes, or later when the channel says so. A failure another try cannot fix (a wrong token, a deleted channel, a person who blocked the bot) is not repeated. A message that a newer one has overtaken is dropped, so "down" never arrives after "recovered". Every try is a row under Delivery attempts, and the delivery failed event says with `willRetry` whether another try follows.

  For channel authors: return `failure` (`failureOfStatus({ status })` maps an HTTP status) and `retryAfterMs`. `postJson` returns both.

- fe5dedc: An update changes only the fields it receives.

  Changing one setting of a log, metric or trace stream, an SLO, an anomaly rule, a health-check assignment, a status page theme, the script sandbox policy and several other settings through the API, the assistant or a form could reset fields the caller had not sent to their defaults. Every update now leaves an omitted field as it is, at every depth. Stored data is unchanged.

  For plugin authors: `partialUpdate(schema)`, `mergePartialUpdate({ schema, current, update })` and `wholeValue(schema)` in `@checkstack/common` build and apply an update input.

  BREAKING CHANGES:

  - `defineSettings` has no `update` mode any more: the update procedure always merges the fields it receives. Remove `update: "merge"` or `update: "replace"`.

- fe5dedc: An optional secret that was never saved no longer reads as "stored" on an edit page. Each read view now lists the secret fields that really hold a value, and only those are kept when a secret input is left blank. `@checkstack/backend-api` exports `storedSecretFieldsOf`.

  Contract additions: `storedSecretFields` is a new field on the integration connection view, on `getDeliveryStrategies`, on `getStrategies` (sign-in methods) and on the storage adapter info; `storedAddressSecretFields` is new and required on a team channel.

- fe5dedc: Nobody is told about the past after a downtime or an upgrade.

  Work that was due while no instance ran, or that an earlier release left in Redis, used to run whenever it was found. Now messages, on-call pages and automations about something more than an hour old are left out (a phone call after 15 minutes, "recovered" and held digests after a day). Cleanups and syncs always run. A problem that is still there is reported as soon as a check confirms it. Automation runs whose next step is that late end as failed and say why. The queue page shows what was left out in the last week.

  BREAKING CHANGES:

  - `staleAfterSeconds` is required on `registerWorker`, on `onHook` and `eventBus.subscribe` with `mode: "work-queue"`, and on `onEntityChanged` with work-queue delivery. Use `OUTWARD_STALE_AFTER_SECONDS` for work that tells somebody or starts something, `"never"` for cleanups.
  - A queue backend sets `dueAt` on `QueueJob` and `PendingJob`. Keep it across retries and moves.
  - Implementations of `QueueManager` add `recordSkippedJob` and `listSkippedJobs`.

- fe5dedc: Every AI tool now has a REQUIRED, plugin-written human title, and the platform no longer guesses a tool's name from its id.

  `ai.title` is required on every contract `ai` exposure (`AiReadTool` and `AiWriteTool`), `AiTool.title` and `AiToolDescriptor.title` are required, and every shipped tool (638 projected from contracts, 33 hand-authored) now names itself ("List systems", "Search documentation", "Propose a health check"). The chat status line, the confirm and applied cards and the MCP `title` show it. The chat resolves titles through the new `getToolTitles` read, and a tool the registry no longer knows (an old stored conversation) shows as "Unknown tool", never its id. Stored conversations still render.

  `bun run check:ai-surface` and `scripts/display-name-required.test.ts` now fail on a tool with an empty title, a title that is just the id (or the id read as words), an identifier-looking title, or a title another tool already uses.

  BREAKING CHANGES:

  - `title` is required on `ai: { effect, ... }` (read, mutate and destructive tools) in every contract, on `AiTool` / `RegisteredAiTool`, and on `AiToolDescriptor`.
  - `defineSettings({ ai })` takes `{ get: { title, description }, update: { title, description } }` instead of two description strings.
  - ai-backend: `humanizeToolName` is removed; `describeMcpTool` uses the tool's own title.
  - ai-frontend: the id-to-label tables (`toolActivityLabel`, `KNOWN_LABELS`, `ACTION_VERBS`) are removed; `ConfirmCardView` and `AppliedCardView` take a required `toolTitle`.
  - ai-common: new `getToolTitles` RPC (`ai.chat.use`).

- fe5dedc: Team channel chat-account links are now confirmed on both sides. An unlinked click on a team channel button replies with a link and no code. The person who opens the link signed in claims the chat account with the new `claimChatLink` procedure, which stores the claim in `notification_chat_link_claims` for 15 minutes. The chat account's next click then gets a code that is bound to the claiming user and names them, and only that user can enter it. `confirmChatLink` with `clicker` no longer links anyone; it returns `expired`. A code typed into the wrong session can therefore never link a chat account to someone else.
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

- fe5dedc: Migrate the delivered / failed triggers and the send action to the typed automation registries (`defineAction` / `defineTrigger` / `defineEntityTrigger` / `defineOutcome`), removing every widening cast. Persisted ids and payloads are unchanged.
- fe5dedc: A notification channel that knows who answered (a phone call placed to the recipient) can resolve an acknowledge handle without a chat-account link: `directAcknowledgeServiceRef` runs the stored action as the handle's recipient, with the same replay protection and access checks as a chat button click. `NotificationSendContext` now carries `notificationId` so a strategy can make its delivery idempotent.
- fe5dedc: A delivery channel says whether it works.

  - Notification routing shows **Working**, **Not working** with the reason, **Not set up**, **Off** or **On, not used lately**, read from the last deliveries. A channel that is on but lacks its server address no longer looks ready.
  - A strategy can say whether a valid config has all it needs, with the optional `isConfigured`. Email and Backstage do.
  - Adding a team channel asks for one thing at a time: no errors before you typed, one button for the code, and leaving asks only when something would be lost.
  - `ConnectionTestPanel`: `idleHint` takes JSX, and the button moves below the text on a phone. `EditorPage`: the next step of a wizard starts without errors.

  BREAKING CHANGES:

  - Each entry of `getDeliveryStrategies` has the new required fields `configured` and `delivery`. Add them where you build such entries yourself, for example in test data.

- fe5dedc: Notifications show their times on the reader's clock, and the list of deliveries says who got what.

  - `notifyFollowers` and `notifyUsers` take optional `details` with labeled times. They are stored with the notification (new column `details`, nothing to migrate by hand) and written in the reader's time zone. Maintenance notifications use it.
  - Settings, Notification routing, **Deliveries** names the person and the notification of each delivery. `getDeliveryAttempts` returns `recipientName` and `notificationTitle`.
  - The inbox shows its count only once it is known, and offers "Mark all read" only when something is unread.
  - Read notifications are kept for the days you enter only while deleting is on: the field is hidden otherwise.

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

- fe5dedc: Add the welcome tour: a per-person side panel of short chapters that say what the signed-in user can do, with a Home welcome card, a "new for you" prompt for features that became usable for them, a Help menu entry and assistant support (`tour.listMyChapters`). Every verdict (chapters, steps, actions) is derived from the contract and includes team-scoped access (team grants, creator grants, system inheritance), not just global rules. Each plugin contributes its own chapter; `check:tour` fails CI when a listed route has none. Replaces the Getting started checklist on Home with a First steps chapter.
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

### Patch Changes

- fe5dedc: Every hand-written copy of the access-rule check now uses the shared `isRuleGranted`, so holding a higher level of a rule (for example `foo.bar.manage`) satisfies the lower ones (`foo.bar.read`) everywhere: delegation and service-account bind checks (a caller holding `x.manage` may hand out `x.read`), command search and guest commands, automation run-as checks, health check, secrets, dashboards, telemetry sink, navigation, usage-reporting and notification-strategy gates.
- fe5dedc: Write a local id at every extension point

  Some extension points asked for `nats`, others for `acme-nats.nats`. Now every one of them takes the local id and the platform adds your plugin id. An id that already starts with your own plugin id is taken as it is, so code that wrote the full id still works. The stored ids are the same as before.

  BREAKING CHANGES:

  - An id with a dot must start with your own plugin id. Any other dotted id is refused at registration, with the plugin and the id in the error.
  - The `contributions.ids` setting of `createExtensionPoint` is `"local"`, `"qualified"`, `"legacy"` or `"given"`. `"either"` is removed.

- fe5dedc: External-audience sink delivery is idempotent per (sink, idempotency key). Each sink claims its own (resource type, key) in Postgres before it runs, so a retried outbox delivery reaches no sink twice, and a failed send releases its claim so a later retry attempts it again instead of losing it.
- fe5dedc: A failed external-audience sink send now gets retried. `notifyFollowers` runs the sink fan-out after the in-app/user deliveries and, with an `idempotencyKey`, throws an error naming the failed sinks so the outbox retry runs with the same key: the failed sinks are attempted again while the sinks that already succeeded stay claimed and the user deliveries are not duplicated.
- fe5dedc: Requests are held to a size limit that fits what they carry.

  - Every path accepts a request body of up to 5 MiB unless it declares another limit. Before, `/api` accepted 128 MiB and `/rest` up to the upload ceiling. A larger body gets `413 Payload Too Large`.
  - Plugin uploads, speech uploads and telemetry ingestion keep their higher limits. The LDAP sign-in form accepts 64 KiB, chat platform callbacks 256 KiB and Twilio webhooks 64 KiB.
  - The MCP server answers a request without a valid token before it reads the body, so that answer carries no request id.
  - `/rest` responses carry the same security headers as `/api` responses.

  BREAKING CHANGES:

  - A raw handler registered with `rpc.registerHttpHandler` accepts 5 MiB instead of 128 MiB. Pass `maxBodyBytes` for a route that takes more.

- fe5dedc: The limits a user sets for a connected app now hold on every route, and an access token can no longer change the account it belongs to.

  - A connected app (OAuth / MCP) may use what your teams give you only as far as the scopes you granted cover it, and its write level (read-only, create and change, everything) applies on the RPC and REST routes as it does over MCP. The administrator's limit is applied on every call.
  - A connected app that was granted read access only can no longer be treated as allowed to write because it carries no write level.
  - Your sessions and your tokens can no longer be listed with an access token or by a connected app. The Backstage team sync and the confirmation of Backstage identity matches need a signed-in person too; the previews stay open.
  - Procedures that change sign-in credentials, the contact address, sessions, tokens, notification channels or the members of a team answer `403` to a personal access token or a connected app. Do these signed in to Checkstack. A script that manages team members needs an application (API key) with the right role. Personal access tokens work as before for everything else.
  - A connected app opens the MCP server, not the chat of the app, and gets no private live updates.

  For plugin authors: declare `interactiveOnly: true` on a procedure only the person themselves may call (`defineSettings` takes `updateInteractiveOnly`, a hand-written AI tool takes `interactiveOnly`). `context.auth` applies the limits of the token by itself. Code that asks the auth service directly calls `credentialCoversRule`, and an HTTP handler that writes calls `credentialAllowsEffect`, both from `@checkstack/backend-api`.

- fe5dedc: A digest is sent once when sending takes long.

  With many digests due at the same time, a second server could start on the same digests while the first was still sending. Each digest is now claimed again right before it is sent, and one digest that fails no longer holds up the others.

- fe5dedc: An incomplete Backstage user list no longer pauses everyone's alerts.

  When the directory lists nobody, or more than half of the connected people are missing from it, the sync now fails with an explanation and changes nothing. Before a single address is paused, the directory is asked for that person.

- fe5dedc: The link in a status page mail opens the status page.

  Subscribers got a "View details" link that did not work in a mail program and pointed into the signed-in app. The mail now links to the public page, on its own domain when that is verified.

- fe5dedc: A team channel is unconfirmed from the moment its address changes.

  A failure while a new address was saved could leave the channel marked as confirmed although nobody had confirmed the new address. The confirmation is now withdrawn first. Names of team channels may no longer contain line breaks or other control characters.

- fe5dedc: Microsoft Teams notifications arrive.

  The channel could be connected but never delivered a message. Checkstack now messages people as a bot. To use it:

  1. Create an Azure Bot that uses the app registration you already have, and add the Microsoft Teams channel to it.
  2. Publish a Teams app with that bot and install it for your people.
  3. Correct the redirect URI of the app registration. The setup instructions of the channel show it.
  4. Ask everyone who connected Teams before to connect again. Their old connection does not say who they are, so it now shows as not connected.

  The app registration no longer needs the `Chat.ReadWrite` permission. For any channel with an account link: a sign-in that does not say who signed in is refused instead of stored.

- fe5dedc: One delivery channel with unreadable settings no longer stops all notifications.

  Settings that cannot be decrypted or no longer fit the channel now affect that channel only. The others keep sending, and the channel is shown as failing with the reason, so an administrator can save it again.

  For plugin authors: `config.getMany` takes `onUnreadable`, which is told about a broken row instead of failing the call.

- fe5dedc: One notification channel whose stored settings cannot be read no longer blocks the others.

  Team channels can be listed, created and changed, sign-in codes and mails to status page subscribers go out over the channels that work, and the check for people no channel reaches leaves out only the broken channel. A failed delivery that is tried again is not lost when the server stops in between, and a code confirms a team channel only while its address is unchanged.

  Your own list of personal channels still opens when the settings of one of them cannot be read, and one person's unreadable preference no longer hides the addresses of others.

- fe5dedc: Webhook channels fail more calmly.

  - A short DNS problem no longer loses the message: the send is repeated like any other network failure. An address that is refused is not repeated.
  - Log lines about a refused webhook name only its host, not the whole address.
  - An answer from a webhook, Gotify or Backstage server is read only up to a limit.

  For channel authors: a failed `validateWebhookUrl` now carries `failure`, to pass on in your result. New helpers: `urlHostForLog` and `readErrorText`. `createWebhookFetch` takes `maxResponseBytes` (default 1 MiB).

- fe5dedc: Mails to the subscribers of a status page are private where they must be, and they arrive.

  - Subscribers get no mail about an incident or a maintenance that a team keeps private.
  - Creating or updating an incident no longer waits until every subscriber was mailed. The mails go out in the background.
  - A mail the mail server did not take is sent again, only to the person who missed it. Without a working email channel, the failed mails show up on the queue page and in the log.
  - Subscribing again after an error sends the confirmation mail, without a wait of 5 minutes.
  - Choosing other updates or systems for an address that already gets mails takes effect after its owner opens the link in the mail that follows.
  - For plugin authors: `NotificationAudienceEvent` has a `deliveryKey`, the same for every attempt to deliver a notification.

- fe5dedc: Team grants and roles stay consistent. Two changes to one team's role at the
  same time leave one role, an object keeps one owner, a grant for a team that
  does not exist is refused, and `writeRelation`, `removeRelation` and
  `setObjectPublic` no longer accept `*` as an object id. The deletion of a user
  or a team reaches other plugins even if the instance stops right after: a team
  deletion is announced by the new `authGrantHooks.teamDeleted` hook.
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

- fe5dedc: The `send` automation action supports a dry run that shows the exact notification without sending it.
- fe5dedc: Migrate to the typed-object foundation helpers (`emitHook`, `onHook`, `eventBus`, `signalService`, `notFound`, `withScopedTransaction`, `rpcClientAs`, `withConfigMeta`, worker `enqueue`/`handler`) and the bound `coreServices.eventBus`; integration frontends no longer read `hasConnectionSchema`.
- fe5dedc: The channel sign-in callback, the client metadata URL and the OAuth return pages of delivery channels use `BASE_URL`, the public origin every deployment sets. They read the frontend build variable `VITE_API_BASE_URL`, which a backend pod does not have, so a Backstage sign-in client or a channel OAuth flow was sent to `http://localhost:3000` in production.
- fe5dedc: Never deliver a notification to the literal contact "undefined". A user-config channel whose field was never filled (for example a Telegram chat id) is now skipped instead of sent to a stringified missing value. Backstage users who never saved an entity ref are no longer skipped: the Backstage channel falls back to the user's email, so its email-derived entity ref is used.

  SAML sign-in no longer turns a null or object attribute value into the text "null" or "[object Object]". Three UI spots with the same pattern are fixed, and a repo-wide guard test forbids `String()` of a possibly-missing value.

- fe5dedc: Drop legacy storage nothing reads or writes any more, with forward-only migrations: the `delivery_logs` table (integration), and the `subscription_migrations` table and `notification_targets.legacy_group_id_template` column (notification).
- fe5dedc: Register resources with `env.registerResource`: the access rules, the resource resolver and the inheritance edge are declared together, and the read rule id of a resolver is derived instead of repeated. No behaviour change; persisted rule ids, resource types and grants are identical. Catalog group and environment resolvers now also carry a read rule id.
- fe5dedc: Delivery attempts: `getDeliveryAttempts` additively returns `statusCounts` (exact success and failure counts across every page for the same filters), so the page's summary no longer counts only the visible rows. Channels show their display name ("Email (SMTP)") instead of the qualified id, and a failure always records a readable reason, even when a channel reports an empty error.
- fe5dedc: `doctor` (and so `pack`) finds what only an installed instance showed before: a `schema.ts` that is ahead of the migrations, a team-scoped resource that is never registered, a contract rule the host refuses, and a plugin id that belongs to a built-in plugin. The scaffolder refuses those ids too.

  - A health check strategy or collector whose methods destructure only what they use registers without a type error; `CollectorExecuteParams` types the parameter.
  - The alert types of a plugin installed at runtime are saved right away. Before, their notifications failed until the next restart.
  - A `dispose()` handle kept from before an upgrade no longer withdraws the new version's strategy or collector.

- fe5dedc: Upgrading from 0.x converts all subscriptions into follows on the first start. Several alert types were converted at the same time and could block each other in the database, so one of them was only converted on the next start.
- fe5dedc: SECURITY: the secrets of a person's own notification channels are encrypted.

  The app token of a personal Gotify channel, the user key of Pushover and the signing secret of a personal webhook were stored in the clear and sent back to the browser of their owner. They are encrypted now, reads leave them out, and the form says which ones are stored. Existing values are encrypted automatically after the upgrade; nobody has to enter them again.

  Also fixed:

  - Unlinking a chat account deletes its stored access and refresh token. Before, both stayed in the database.
  - Switching a channel off and on keeps its settings.

- fe5dedc: Opening Home or a notification page no longer reads the stored channel settings one row at a time. The notification pages made about 50 database reads (the enabled flag, the settings, the layout and the person's own choice, once per channel, some of them twice); they now make one or two. Nothing changes for operators: the stored rows, their versions and the answers are the same, and the upgrade needs no action.

  Plugin authors: `ConfigService` has a new `getMany({ entries })` that reads several rows of one shape in a single query and answers what `get` answers for each. A test double that implements `ConfigService` by hand needs the method too (`createMemoryConfig` from `@checkstack/test-utils-backend` has it). Use `getMany` wherever a page needs one row per item of a list.

- fe5dedc: Replace the two options-resolver slots with `field.resource` and the one `OptionsResolverSlot`. Config fields that hold the id of a system, health check, incident, maintenance, dependency or stream now render the caller-scoped resource picker, so a picker only offers what the signed-in user may read and keeps a selection that is no longer visible. User, trace service and span, log pattern and variable, metric name and label, and automation state lists are typed `defineOptionsResolver` references contributed once through `OptionsResolverSlot`; the health-check editor hands them the strategy config as form host values. Stored configs are unchanged.

  BREAKING CHANGES:

  - `AutomationOptionsResolverSlot` and `AutomationOptionsResolverContext` are removed from `@checkstack/automation-common`. Contribute options lists through `OptionsResolverSlot` (`@checkstack/frontend-api`); entity link builders take `AutomationEntityLinkContext`. `AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER` is now a `defineOptionsResolver` reference.
  - `HealthCheckConfigOptionsResolverSlot` and `ConfigOptionsResolverContext` are removed from `@checkstack/healthcheck-frontend`. Contribute through `OptionsResolverSlot` and read the strategy config from `hostValues`.
  - `CATALOG_SYSTEM_OPTIONS_RESOLVER`, `HEALTHCHECK_CONFIGURATION_OPTIONS_RESOLVER`, `INCIDENT_OPTIONS_RESOLVER`, `MAINTENANCE_OPTIONS_RESOLVER`, `DEPENDENCY_OPTIONS_RESOLVER` and the stream `*_STREAM_OPTIONS_RESOLVER` constants are removed. Declare the field as `field.resource({ type, action })` or `"x-resource": { type, action }` with the owner's resource type.
  - The other stream resolver constants (`TRACESTREAM_SERVICE_OPTIONS_RESOLVER`, `LOGSTREAM_PATTERN_OPTIONS_RESOLVER`, `METRICSTREAM_METRIC_NAME_OPTIONS_RESOLVER`, ...) are now `defineOptionsResolver` references; use `.id` in a raw `"x-options-resolver"` hint.
  - `STREAM_OPTIONS_RESOLVER` is no longer exported from `@checkstack/tracestream-backend` and `@checkstack/logstream-backend`, nor `PATTERN_OPTIONS_RESOLVER` from `@checkstack/logstream-backend`.

- fe5dedc: Fix slow regular expressions on user- and config-supplied input (CodeQL js/polynomial-redos). `@checkstack/common` exports `trimTrailingSlashes`, a linear replacement for `value.replace(/\/+$/, "")`, now used everywhere that pattern was. `stripUnsafeMarkdownLinks` in notification-backend parses links with a linear scanner instead of a backtracking regex, with the same results.
- fe5dedc: Finish the form refactor wave. The `maintenance.add_update` status change, `dependency.create` impact, `catalog.update_metadata` strategy and `notification.send` importance automation configs now carry enum labels, and `maintenance.set_system` edits its window length with the duration input (stored in minutes as before). `@checkstack/maintenance-common` exports `MAINTENANCE_STATUS_LABELS`. The form guards are strict (no baseline) and also audit actions registered after plugins are ready. The AI docs index reflects the updated forms and fields guide (settings pages, hand-built forms, GitOps specs derived from forms, and the guard list).
- fe5dedc: Connecting a notification channel through a provider sign-in, such as Microsoft Teams, now works when `BASE_URL` ends with a slash. The redirect address sent to the provider is the one the setup guide shows.
- fe5dedc: Connecting a notification account finishes only in the browser session of the person who started it.

  A callback without a signed-in session, or with another person's, connects nothing. The browser goes to the notification settings, asks for a sign-in when needed, and shows why nothing was connected. The reason a connection failed is now shown there for every linked channel, and next to **Test sign-in**.

- fe5dedc: The stored address of a team channel follows the current list of secret fields.

  The channel's own copy of the address loses a field that became secret, and the full address is encrypted without a save. A stored secret can now be removed from an address: the removal in the edit form is applied, picking a channel from the list removes the webhook URL of the old destination, and the API and AI tools send `null` for it.

- fe5dedc: Messages, lists, exports, automation templates and assistant answers no longer show a record's id when its name cannot be read; they say "Unknown system" (user, team, stream and so on) instead.
- fe5dedc: Messages no longer show a record's id. Errors, dry-run summaries and confirm cards say the record's name where it is at hand, and else say it without the id ("This system no longer exists."). The id stays in the error's `data` or `cause` and in log lines.

  - `notFound({ what, id })` now reads "This <what> no longer exists." and carries `data: { id }`.
  - A dependency that would close a circle reports the systems as `data.systemIds` (`DependencyCycleErrorDataSchema`) instead of inside the message.
  - A maintenance window that an automation creates without a title is named after its system.
  - New: `noLongerExistsText({ thing })` in `@checkstack/common`.

- fe5dedc: Honors the vendor's rate-limit retry hint on HTTP 429. `parseRetryAfter` in `@checkstack/backend-api` reads a vendor JSON body (Discord `retry_after`, Telegram `parameters.retry_after`) or the `Retry-After` header (seconds or HTTP date), clamps it to 1 second to 1 hour and defaults to 60 seconds. `postJson` returns it as `retryAfterMs` on a 429, and the Slack (webhook and bot), Discord, Microsoft Teams, Webex, Pushover, Telegram, Gotify and webhook strategies pass it on as `NotificationDeliveryResult.retryAfterMs` so the queue waits as long as the vendor asked.
- fe5dedc: Notification retention is now applied. The retention setting (off by default) was stored but never enforced; a daily once-per-cluster job (`notification-retention-purge`) now deletes notifications older than the configured number of days, in batches of 1000 through a new `notifications_created_idx` index (migration `0010`) so a large table is not locked.
- fe5dedc: Answers of other servers are limited in size: 32 MiB by default in every shared
  client, with a larger limit for a Backstage catalog and package metadata. New
  `boundedFetch` and `createBoundedFetch` in `@checkstack/backend-api`.
- fe5dedc: A resource's notification parents are replaced in one transaction, so a message
  sent meanwhile still reaches followers of the group. The sweep for ended mutes
  looks at every muted problem, not only the first 500.
- fe5dedc: A failed message about an on-call alert is not sent again once somebody has
  acknowledged or resolved the alert.
- fe5dedc: Two people can no longer share an active personal address. A paused address
  asks for a new proof when somebody else holds it or it was gone for more than a
  week, instead of resuming on its own. A directory sync no longer overwrites an
  address the person confirmed while it ran. Existing shared addresses keep the
  newest proof active; the others are paused until confirmed again.
- fe5dedc: A saved secret is no longer used with a new address. Changing where a
  connection, a notification channel or a team channel points now asks for its
  stored secrets again, on save and on test, and the form shows this at the secret
  field. Saving unchanged settings works as before.

  The assistant's confirm card for a team channel now says when the address
  changes, also when the shown destination reads the same. The notification
  settings switch shows the saved state after a failed change, and the channel
  matching form no longer stays unsaved after saving.

- fe5dedc: Answers from other servers are read up to a size limit, so a large answer
  cannot exhaust the server's memory. The webhook action records only the start
  of an answer. New `withBoundedBody` and `readTruncatedText` helpers.
- fe5dedc: Migrated to `defineHook`, branded artifact and entity ids, entity-driven triggers, and `meta.gitops`. gitops-backend provides the lock service the RPC pipeline enforces. No persisted id, trigger, tool name or migration changed.
- fe5dedc: Migrated to the unified `ConfigService` object signature, the `secret()` marker and the `{ id, label, config }` registry definition shape. Stored configs, secrets and registry ids are unchanged.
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

- fe5dedc: Plain-language pass over automation, integrations, notifications, the assistant, on-call and voice, from the pre-release visual QA.

  - Phone providers (SIP, Twilio) and the OpenAI-compatible connection are grouped into sections with plain labels and help; protocol fields sit under "Advanced". Settings validation messages are plain sentences.
  - Notification channel setup shows the real Acknowledge button address with a Copy button instead of a plugin-id placeholder. Failed sends use one shared wording (`egressErrorText`), so a DNS or connection failure never reaches a person as `getaddrinfo ENOTFOUND`.
  - Email: the SMTP username is a plain field instead of a masked secret. A data migration (version 3) decrypts the stored username; nothing is lost. `@checkstack/backend-api` exports `withDecryptedField` for such migrations.
  - Automation run detail: readable timestamps, no `trigger.payload` or step-id jargon, a breadcrumb that names the automation. Editor summaries read as sentences.
  - On-call: unified timeline order and time format, readable time zones, clearer escalation labels, the page notification says "View on-call page" and never falls back to a raw system id.
  - Voice: call script preview describes steps in words, "step" replaces "node", settings sections are reachable through tabs.
  - Assistant: labeled change mode, a "Connect an AI provider" action when no connection exists, "Assistant skills" title.
  - American English throughout ("canceled", "organization", "behavior").

- fe5dedc: Migrate every call site to the one-object queue and cache signatures (`queue.enqueue({ data, options })`, `consume({ consumer, options })`, `scheduleRecurring({ data, options })`, `cancelRecurring({ jobId })`, `cache.get({ key })` / `set({ key, value, ttlMs })`, `CachedScope.wrap({ key, loader })`, `invalidate({ key })`, `invalidatePrefix({ prefix })`, `onError({ op, error })`) and the matching test fakes. No behaviour change.
- fe5dedc: Prepare the listeners and workers for a queue that retries and delivers to every pod.

  - An event that is delivered twice starts an automation once, and counts once in a trigger window.
  - Cron and interval triggers follow their automation as soon as it is saved, enabled, disabled or deleted, without a restart. A tick starts only the automation it belongs to (it started every enabled automation with the same kind of time trigger), and a pod that shuts down no longer cancels the schedules of the others. Existing schedules are kept.
  - One automation with an invalid time trigger no longer keeps the platform from starting.
  - A check result is evaluated for anomalies by one pod instead of all of them.
  - On-call: a failed problem lookup no longer drops the page, and a page whose pod died before anyone was notified is notified when the event is delivered again.
  - On-call: two people who press "escalate" at the same moment move the page on once. Before, both presses could count when the clocks of two pods differed.

  BREAKING CHANGES:

  - `onEntityChanged` requires `delivery`, and a work-queue handler that throws is retried. Name the mode, and make the handler idempotent.
  - The teardown a trigger's `setup` returns gets `{ reason }`. Leave shared state alone when it is `"shutdown"`, and release it when it is `"removed"`.
  - A trigger's `setup` runs again when its automation changes, and `fire` starts a run of that automation only. Make `setup` idempotent.

- fe5dedc: A query that starts with `WITH` (`db.with(...).select()`) now runs in the plugin's own database schema. Before, it looked in the wrong place and failed. The list of notification channels was affected: every channel said that its state is unknown.

  A database method that the platform cannot run in the plugin's schema now fails with a clear message instead of running without it.

- fe5dedc: A configuration saved before a limit was tightened keeps working and can be saved again. Before, a health check whose timeout was above the new 10 minute limit failed every run after the upgrade, and other over-limit settings logged "save the config to fix" on every read while the save was refused.

  - A limit applies to new values only. A run, a delivery and an automation step use the stored value; an edit is refused only for the field that was changed to something above the limit. The same holds for a manifest in a Git repository that nobody touched.
  - New in `@checkstack/common` (and re-exported by `@checkstack/backend-api`): `parseConfigUpdate`, `isUnchangedStoredValue`, and `Versioned.validateUpdate`, `validateStored` and `parseStrictUpdateAssumingV1`. `parseStoredConfig` also tolerates a stored fraction of a field that is an integer now.
  - `prepareConfigSubmit`, `useConnectorSetup` and `useSchemaFormSections` in `@checkstack/ui` take the saved config as `stored`.
  - `validateDefinition` takes an optional `automationId`, the automation being edited.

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

- fe5dedc: An upgrade finishes on its own when the database stalls for a moment while the new version starts. Converting stored automations, moving secrets into the secret store, turning subscriptions into follows and similar one-time steps were given up on the first error and only tried again at the next restart. They are now repeated in the background until they succeed.

  - New `runUpgradeStep` in `@checkstack/backend-api` for plugins that upgrade data in `afterPluginsReady`.
  - Copying team access to telemetry sources no longer skips a source for good when it failed once.
  - Encrypting secrets that an older release stored in the clear (GitOps providers, telemetry sources, connection backups, channel, storage and voice settings) is one of these steps. `healStoredConfigs` now throws at the end when a config could not be read for another reason than its content.
  - Deciding which data an installed plugin continues with (after a rename, or when a built-in plugin has its id) is tried again for up to 21 seconds before the plugin's migrations run. When it keeps failing, the plugin does not start and its data is untouched.
  - An installed plugin written for 0.x that fails to start is part of the notice administrators see after the upgrade, also when it declares no supported release. `registerHttpHandler(handler, path)` from 0.x is refused with the new form instead of failing every request.
  - A plugin whose id a built-in plugin took over keeps its configs as well as its tables, and gets both back with a version that has an id of its own.
  - Errors of the config store and the old API are recognized across two copies of `@checkstack/backend-api`, as they appear when an installed plugin brings its own.

- fe5dedc: An alert for a team channel with a digest or quiet hours is held and recorded in one step. After a short database error it is held again, and it appears in the digest once.
- fe5dedc: Labels and descriptions on plugin definitions (routes and IA, settings pages and sections, slots, registry definitions, access resources, rules and capabilities, tour chapters, dashboard blocks, GitOps spec docs) are now `Text`: a plain string or a `MessageRef` made with the new plugin-scoped `defineMessages`. Adds `resolveText`, `resolveOptionalText` and `isMessageRef` to `@checkstack/common` and `useText` / `TextResolverProvider` to `@checkstack/frontend-api`. Consumers (sidebar, breadcrumbs, command palette, settings search, tour, API and AI output) resolve Text; persisted ids and API output stay unchanged. The incident, maintenance, catalog and navigation plugins declare their labels with `defineMessages`. The docs index is regenerated for the new Translatable labels sections.
- fe5dedc: Versioned migrations are a typed chain: `migrationChain<V1>().step(...)` passes each step the previous step's output, and `Versioned`, `defineSettings`, auth strategies and aggregated results require the chain to end in the schema's input shape, so a migration producing the wrong shape no longer compiles. A chain can declare real version-1 `examples`; a repo test migrates and validates every registered definition's examples. Stored data and migration behaviour are unchanged.

  BREAKING CHANGES:

  - `migrations` on `Versioned`, `defineSettings`, `AuthStrategy` and `VersionedAggregated` takes a `MigrationChain` built with `migrationChain<V1>().step(...)` instead of an array of `Migration`s.
  - `MigrationBuilder` is removed. Use `migrationChain`.
  - `Versioned.migrations` returns the erased `MigrationStep[]`; use `migrateRecord` to run them.

- fe5dedc: Notification strategy configs are parsed through the strategy's own schemas before a typed strategy function runs, and stored digest payloads are parsed instead of cast.

  - New `defineNotificationStrategy` erases a strategy at the registry boundary: the erased `send`, `sendDigest`, `interactions` and `oauth` parse the strategy, user and layout configs through the strategy's versioned schemas first, so a strategy never receives a config that does not match its schema. A config that no longer parses fails the delivery with `NotificationConfigInvalidError` (field paths only). `notificationStrategyExtensionPoint.register` calls it for you; strategy plugins need no change.
  - The notification backend's strategy config accessors take the strategy (`getStrategyConfig({ strategy })`) and infer the config type from its schema instead of a caller-chosen type parameter.
  - A digest item held by an older release whose stored payload no longer matches the payload schema is logged and skipped instead of being sent malformed; a digest with no readable item is dropped.

  BREAKING CHANGES:

  - `RegisteredNotificationStrategy` is no longer generic; it is the erased form (`ErasedNotificationStrategy` plus `qualifiedId` / `ownerPluginId` / `accessRuleId`). Use `NotificationStrategy<TConfig, TUserConfig, TLayoutConfig>` for typed definitions.
  - `NotificationStrategyRegistry.register` takes the erased strategy returned by `defineNotificationStrategy`.

- fe5dedc: Triggers and steps of automations are described in plain words, and their events and results name the systems, incidents and health checks they are about, so runs show names instead of ids. A system counts an automation as failing when its last run finished with errors.
- fe5dedc: Forms and editors say what they need and leave your data alone.

  - After a failed save every empty field says what to enter or choose, and the save bar names the first one and goes there. Before that nothing is red.
  - Opening a record no longer shows it as changed, and nothing is written until you save. This also covers records that were saved before a setting existed.
  - A field that may stay empty shows "Optional" after its label, once, in the same way everywhere.
  - Sign-in, registration, password and profile forms report a missing or wrong value in red text under the field, not in the browser's own message.

- fe5dedc: Detail pages show the status next to the name and the main button at the right: "Resolve" for an incident and "Complete" for a maintenance moved into the header. Pages of missing objects say what is missing and lead back to its list. The "New" button of the log, metric and trace streams, the assistant skills and the health checks is in the page header, and only in the empty state while the list is empty. Texts that send you to a settings page are links. `ResourceOwnerBadge` takes `empty`, the text to show when no team owns the object; the page of a secret says "No owning team" instead of nothing.

  BREAKING CHANGES:

  - `AccessRequestHint` was removed from `@checkstack/auth-frontend`. A closed page says itself which right opens it and whom to ask.

- fe5dedc: Times, durations, file sizes and names read the same on every page: "5 min ago", "1 min 30 s", "12.4 MB", the 12 or 24 hour clock of the viewer. Every background job of the platform has a readable name in the job table, and every kind of thing has a proper plural.
- fe5dedc: The same sentence reads the same everywhere.

  - Questions: "Delete Payments?", what is lost, "This cannot be undone.", and a button that repeats the verb. Delete, Remove, Revoke and Disconnect are used for what they mean.
  - "Could not load the systems.", "Enter a name.", "Choose a system.", "Changes saved.", "Team created." and "Could not delete the team" have one form each.
  - "New" opens an editor, "Create" saves it, "Add" puts an existing thing on a list. An editor is titled with the name of the thing it edits.
  - A missing value is a dash everywhere, with "No value" for screen readers.
  - Error messages end with a full stop, and all text is American English.

- fe5dedc: The link a chat button sends opens the right place again. Pressing Acknowledge in Slack, Discord or Telegram without a linked account opened the Channels tab, where nothing asked for the account, so nobody could finish linking it. The link now opens the Schedule tab with the question "Link this account". A person who has to sign in first comes back to the same tab with the same link.
- fe5dedc: Clearer texts when you set up a channel or a connection, and in alerts.

  - Setup guides name the field to fill in instead of "the field above", and start with the first step.
  - The help of a field says something its label does not. Azure AD is now called Microsoft Entra ID.
  - An escalated on-call alert keeps its title and adds "(escalated)". A satellite that returns is announced as "Satellite EU West is back online", without its region code.

- fe5dedc: Changes that the assistant proposes name the fields as the screens do, with names instead of ids.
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

- fe5dedc: Extensibility 1.0, dashboards / command / usage-reporting / tips contracts.

  BREAKING CHANGES:

  - Contracts moved out of the implementation packages. `searchProviderExtensionPoint`, `CommandDefinition`, `createFilterAccessibleIds` and `FilterAccessibleIds` now come from `@checkstack/command-backend-api`; `usageMetricsExtensionPoint` and its definition types from `@checkstack/usage-reporting-backend-api`; `tourChapterExtensionPoint` from `@checkstack/tips-backend-api`. The old exports of `@checkstack/command-backend`, `@checkstack/usage-reporting-backend` and `@checkstack/tips-backend` are removed (no re-exports); depend on the `-api` package.
  - Command palette: `register({ provider })` is now `register({ providers: [...] })` (a plugin may contribute several; a duplicate id throws naming both plugins). A provider's `search(query, context)` is now `search({ query, context })` with `context = { principal, locale, limit, signal, userAccessRules, filterAccessibleIds }`; results gain `score`. `BackendSearchProvider` is now `SearchProviderDefinition`. Titles, subtitles, categories and the provider `name` are `Text`; `COMMAND_CATEGORY` is a `Text` message ref exported from `@checkstack/command-common`. Result `requiredAccessRules` are `AccessRule` objects and are served unchanged (no plugin prefix is added), so a plugin may require another plugin's rule. A dotted result id must start with the contributing plugin id (or a declared `aliasNamespaces` entry). The provider registry is instance-owned instead of module-global.
  - Usage reporting: every metric declares `label` and `description` (`Text`), optional `unit` and `level` (`size` defaults to `basic`; gauges and counters are `usage`), and gauges/counters accept a `labels` allow-list (list or pattern). `size` uses `name` instead of `key`. `collect` takes `{ signal }`. `getStatus` returns `contributedMetrics`, shown under the report preview.
  - Tips: `TourContribution` is branded and can only be built with `defineTourContribution`. `defineTourChapter` accepts `after` / `before` anchors; ordering is done by `orderChapters` on the backend and in the browser.
  - Dashboards: `dashboardBlockExtensionPoint.register` takes an explicit `kind: "dataSource" | "widget"` (no property sniffing) and an optional `aliasNamespaces`. `defineDashboardWidgetSpec` qualifies widget ids; ids are verified against the registering plugin. Stored panel queries and visualization options are versioned: `queryVersion` / `queryMigrations` on `defineDashboardDataSourceSpec`, `optionsVersion` / `optionsMigrations` on visualization specs; the version lives in a reserved `$v` key and an unstamped stored document is version 1 (no data migration needed, existing dashboards keep working). The starter templates no longer name `healthcheck.*` / `slo.*` data sources: plugins contribute template panels through `DashboardTemplatePanelsSlot`; the AI building-blocks example panel is built from the first registered time-series data source.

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

- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/ai-common@1.0.0
  - @checkstack/auth-common@1.0.0
  - @checkstack/notification-common@2.0.0
  - @checkstack/ai-backend-api@1.0.0
  - @checkstack/signal-common@1.0.0
  - @checkstack/notification-backend-api@1.0.0
  - @checkstack/automation-backend-api@1.0.0
  - @checkstack/auth-backend-api@1.0.0
  - @checkstack/command-backend-api@1.0.0
  - @checkstack/secrets-backend-api@1.0.0
  - @checkstack/tips-backend-api@1.0.0
  - @checkstack/triage-backend-api@1.0.0
  - @checkstack/cache-utils@1.0.0
  - @checkstack/cache-api@1.0.0

## 1.8.18

### Patch Changes

- Updated dependencies [664bcd2]
- Updated dependencies [8b8bc53]
  - @checkstack/auth-common@0.21.0
  - @checkstack/backend-api@0.38.0
  - @checkstack/automation-backend@0.13.3
  - @checkstack/auth-backend@0.16.2
  - @checkstack/command-backend@0.3.8

## 1.8.17

### Patch Changes

- @checkstack/automation-backend@0.13.2

## 1.8.16

### Patch Changes

- Updated dependencies [4df3788]
  - @checkstack/auth-common@0.20.0
  - @checkstack/automation-backend@0.13.1
  - @checkstack/backend-api@0.37.1
  - @checkstack/auth-backend@0.16.1
  - @checkstack/command-backend@0.3.7

## 1.8.15

### Patch Changes

- 698bd63: Fix Discord (and any other channel whose admin config has no required fields) failing with "Channel not configured by administrator". When an admin never saved a config for such a strategy, the stored config was missing and both test notifications and real deliveries were skipped. The strategy service now falls back to the schema defaults when nothing is stored and the schema accepts an empty object.

## 1.8.14

### Patch Changes

- 4a4dce4: Fix every external notification channel (Discord, email, Slack, ...) failing with "Service 'notification' is not allowed to call this endpoint".

  The service allowlist added to `AuthApi.getUserById` left out the `notification` plugin, which resolves the recipient before each external delivery, `sendTransactional`, and the per-channel test send. `notification` is now on the allowlist. The scope matcher is extracted into `isServiceAllowedByScope` in `@checkstack/backend-api`, and notification-backend pins its access with a test against the real contract, since mocked RPC clients bypass the middleware check.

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
  - @checkstack/auth-backend@0.16.0
  - @checkstack/common@0.25.0
  - @checkstack/backend-api@0.37.0
  - @checkstack/automation-backend@0.13.0
  - @checkstack/notification-common@1.10.0
  - @checkstack/cache-api@0.3.23
  - @checkstack/command-backend@0.3.6
  - @checkstack/queue-api@0.4.3
  - @checkstack/signal-common@0.3.4
  - @checkstack/cache-utils@0.3.4

## 1.8.13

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

- b946952: Close the DNS-rebind window on notification delivery to user-supplied URLs.

  The Webhook, Discord, Slack, Gotify, and Backstage channels now deliver through the new `createWebhookFetch` helper (exported from `@checkstack/notification-backend`), built on the platform guarded fetch: the host is resolved once, validated against the same webhook egress denylist as `validateWebhookUrl`, and the connection is pinned to exactly the validated IP. A short-TTL name can no longer pass the pre-flight with a public address and then connect to loopback or the cloud-metadata endpoint. Any 3xx response still fails the delivery closed instead of being followed.

  `postJson` accepts a new optional `fetchImpl`, and each of these strategies is now built by a factory that takes an optional `egress` seam (`lookupFn` / `fetchImpl`) so tests no longer need real DNS. No configuration change is required; deliveries through an `HTTP(S)_PROXY` keep using the proxy as before.

- b946952: Security hardening across notifications, OAuth, AI, satellites, telemetry webhooks and templates. No configuration changes are needed.

  - `backend-api` / `notification-backend`: the OAuth `state` is now HMAC-signed (keyed from `BETTER_AUTH_SECRET`, falling back to `ENCRYPTION_MASTER_KEY`), carries a nonce and a 10 minute expiry, and is bound to the strategy. The callback rejects forged, tampered, expired or legacy unsigned states, and rejects a callback whose signed-in session belongs to a different user. `returnUrl` must be a same-site relative path, otherwise the default settings page is used. New exports: `signOAuthState`, `verifyOAuthState`, `sanitizeOAuthReturnUrl`. A linking flow that was in progress during the upgrade has to be started once more.
  - `notification-backend` / `notification-common` / `catalog-backend`: notification groups tied to a resource are now only listed (`getGroups`, `listNotificationResources`), subscribable (`subscribe`, otherwise `NOT_FOUND`) and delivered (`notifyForSubscription` fan-out) for users who can read that resource. Read access is contributed by the owning plugin through the new `notificationResourceAccessExtensionPoint`; catalog contributes it for systems and groups (global read rule plus team grants, including private systems). Subscribers who lost access stop receiving notifications; users who can read keep working with no action. Groups with no owning resource and targets without a resolver are unchanged.
  - `ai-backend`: the unattended agent wraps the automation run context in a delimited `<untrusted_data>` block and its baseline prompt says block content is data, never instructions (new optional `untrustedContext` runner input). Saving a `system` memory with `alwaysInject` now requires manage on the system, unattended runs can no longer set `alwaysInject`, and always-injected memories are rendered as attributed, quoted data. Existing memories keep working.
  - `satellite-backend` / `satellite-common`: a malformed `clientId` is answered with `auth_failed` instead of crashing the handler (new `SatelliteClientIdSchema`), message handling errors never escape the socket callback, each socket gets one token verification, and an unauthenticated socket is closed after 30 seconds.
  - `backend`: a throwing plugin WebSocket handler can no longer cause an unhandled rejection. In production, startup logs a prominent warning (it does not refuse to start) when `ENCRYPTION_MASTER_KEY` is a single repeated character or `BETTER_AUTH_SECRET` is the `.env.example` placeholder or shorter than 32 characters.
  - `telemetry-backend`: webhook deliveries are verified before they count against the per-source rate limit, so unauthenticated requests can no longer exhaust a source's budget; failed verifications are bounded separately per source and client IP.
  - `template-engine`: member access to `__proto__`, `constructor` and `prototype` resolves to `undefined`.

- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
  - @checkstack/automation-backend@0.12.0
  - @checkstack/backend-api@0.36.0
  - @checkstack/auth-common@0.18.0
  - @checkstack/auth-backend@0.15.0
  - @checkstack/command-backend@0.3.5
  - @checkstack/common@0.24.1
  - @checkstack/notification-common@1.9.1
  - @checkstack/cache-api@0.3.22
  - @checkstack/cache-utils@0.3.3
  - @checkstack/queue-api@0.4.2
  - @checkstack/signal-common@0.3.3

## 1.8.12

### Patch Changes

- Updated dependencies [34f82c1]
  - @checkstack/auth-backend@0.14.4
  - @checkstack/backend-api@0.35.4
  - @checkstack/automation-backend@0.11.14
  - @checkstack/command-backend@0.3.4

## 1.8.11

### Patch Changes

- b8a00da: Fix the notification strategy access rule id mismatch. The registry checked `{ownerPluginId}.strategy.{id}.use` while the emitted rule carried the unqualified id `strategy.{id}.manage`, so the two never matched. Both now derive from the same `AccessRule` object and use the qualified id `{ownerPluginId}.strategy.{id}.manage`, which also makes the rule rows participicate in the plugin-deregistered cleanup sweep. `getStrategiesForUser` additionally honours the `"*"` admin wildcard.
- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
  - @checkstack/auth-backend@0.14.3
  - @checkstack/backend-api@0.35.3
  - @checkstack/automation-backend@0.11.13
  - @checkstack/command-backend@0.3.3

## 1.8.10

### Patch Changes

- Updated dependencies [68ef4b2]
- Updated dependencies [c972254]
  - @checkstack/auth-backend@0.14.2
  - @checkstack/backend-api@0.35.2
  - @checkstack/auth-common@0.17.1
  - @checkstack/automation-backend@0.11.12
  - @checkstack/command-backend@0.3.2

## 1.8.9

### Patch Changes

- @checkstack/automation-backend@0.11.11

## 1.8.8

### Patch Changes

- @checkstack/automation-backend@0.11.10
- @checkstack/backend-api@0.35.1
- @checkstack/auth-backend@0.14.1
- @checkstack/command-backend@0.3.1

## 1.8.7

### Patch Changes

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0
  - @checkstack/auth-common@0.17.0
  - @checkstack/command-backend@0.3.0
  - @checkstack/notification-common@1.9.0
  - @checkstack/backend-api@0.35.0
  - @checkstack/auth-backend@0.14.0
  - @checkstack/automation-backend@0.11.9
  - @checkstack/cache-api@0.3.21
  - @checkstack/queue-api@0.4.1
  - @checkstack/signal-common@0.3.2
  - @checkstack/cache-utils@0.3.2

## 1.8.6

### Patch Changes

- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
  - @checkstack/notification-common@1.8.0
  - @checkstack/auth-backend@0.13.0
  - @checkstack/auth-common@0.16.0
  - @checkstack/automation-backend@0.11.8
  - @checkstack/backend-api@0.34.1
  - @checkstack/command-backend@0.2.27

## 1.8.5

### Patch Changes

- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
  - @checkstack/auth-common@0.15.0
  - @checkstack/auth-backend@0.12.0
  - @checkstack/backend-api@0.34.0
  - @checkstack/queue-api@0.4.0
  - @checkstack/common@0.23.0
  - @checkstack/automation-backend@0.11.7
  - @checkstack/command-backend@0.2.26
  - @checkstack/cache-api@0.3.20
  - @checkstack/notification-common@1.7.2
  - @checkstack/signal-common@0.3.1
  - @checkstack/cache-utils@0.3.1

## 1.8.4

### Patch Changes

- @checkstack/automation-backend@0.11.6
- @checkstack/auth-backend@0.11.2
- @checkstack/auth-common@0.14.0
- @checkstack/backend-api@0.33.0
- @checkstack/cache-api@0.3.19
- @checkstack/cache-utils@0.3.0
- @checkstack/command-backend@0.2.25
- @checkstack/common@0.22.0
- @checkstack/notification-common@1.7.1
- @checkstack/queue-api@0.3.19
- @checkstack/signal-common@0.3.0

## 1.8.3

### Patch Changes

- @checkstack/automation-backend@0.11.5

## 1.8.2

### Patch Changes

- Updated dependencies [4568dcc]
- Updated dependencies [d00e099]
  - @checkstack/signal-common@0.3.0
  - @checkstack/backend-api@0.33.0
  - @checkstack/automation-backend@0.11.4
  - @checkstack/auth-backend@0.11.2
  - @checkstack/auth-common@0.14.0
  - @checkstack/cache-api@0.3.19
  - @checkstack/cache-utils@0.3.0
  - @checkstack/command-backend@0.2.25
  - @checkstack/common@0.22.0
  - @checkstack/notification-common@1.7.1
  - @checkstack/queue-api@0.3.19

## 1.8.1

### Patch Changes

- @checkstack/automation-backend@0.11.3
- @checkstack/backend-api@0.32.1
- @checkstack/auth-backend@0.11.1
- @checkstack/command-backend@0.2.24

## 1.8.0

### Minor Changes

- bd41130: perf(notification): add composite index on subscription_specs (owner_plugin, target_type_id)

  Adds the `subscription_specs_owner_target_idx` index on
  `subscription_specs (owner_plugin, target_type_id)`. This serves the
  `WHERE owner_plugin = ? AND target_type_id IN (...)` lookup in
  `resolveInheritedGroups` at notification-dispatch time, as well as the
  per-resource upsert/delete paths that filter specs by owner and target
  type. Previously the table had only its primary key, forcing a
  sequential scan for these hot-path queries.

- bd41130: fix(status-page): scope email subscriptions to published environments and author-selected systems

  Two correctness fixes to status-page email subscriptions:

  - **Health notifications now respect the page's published environments.** A
    per-environment health transition carries the environment it happened in
    (`originEnvironmentId`, threaded through `notifyForSubscription` ->
    `NotificationAudienceEvent` -> the status-page fan-out). A page that publishes
    a specific environment set is now skipped for a change in an environment it
    does not publish - so a `development` failure never emails a prod-only page's
    subscribers, even for a system that is also shown in prod. Pages publishing all
    environments, and env-less sources (incident, maintenance, whole-system health
    rollup), are unaffected.
  - **Notifications are scoped per category to the widgets the author placed.** The
    send-time fan-out now surfaces a notification only through widgets of its own
    category: a health status change reaches a page only through a HEALTH widget
    (`banner` / `systemHealth` / `groupStatus` / `uptime`, which now implement
    `resolveScopedSystems` and declare `subscriptionCategory: "health"`), an
    incident only through an incident widget, and so on. A page that lists a
    system's incidents but never its health no longer emails health subscribers
    about it, and a health-only page now correctly surfaces its systems for
    subscription. Health widgets also participate in the public subscribe picker.

  BREAKING CHANGE: on a page publishing a specific environment set, health
  subscribers now only receive changes that occurred in a published environment
  (previously any environment of a surfaced system triggered a notification), and a
  notification is surfaced only by a widget of its own category (previously any
  scoping widget on the page could surface any category). Legacy subscribers (NULL
  categories) and all-environment pages are unchanged; no data migration is needed.

### Patch Changes

- Updated dependencies [bd41130]
- Updated dependencies [bd41130]
- Updated dependencies [bd41130]
  - @checkstack/backend-api@0.32.0
  - @checkstack/auth-common@0.14.0
  - @checkstack/auth-backend@0.11.0
  - @checkstack/cache-utils@0.3.0
  - @checkstack/notification-common@1.7.0
  - @checkstack/automation-backend@0.11.2
  - @checkstack/command-backend@0.2.23

## 1.7.0

### Minor Changes

- 43e4484: Add a `redirect` option to the shared `postJson` helper. It defaults to
  `"follow"` (unchanged behavior for trusted, admin-configured service endpoints),
  but lets callers with a user-supplied destination pass `"error"` so any HTTP
  redirect fails closed. This is required to stop an attacker-controlled webhook
  receiver from `302`-redirecting a request at an internal/cloud-metadata host
  that the pre-flight SSRF guard never validated.

  Also export a shared SSRF egress guard, `validateWebhookUrl` (and its
  `WEBHOOK_EGRESS_DENY_CIDRS` denylist), so every strategy that POSTs to a
  user/admin-supplied URL can reject the classic exfiltration / pivot targets
  before dispatch. Policy: block the loopback interface (`127.0.0.0/8`, `::1/128`),
  the `0.0.0.0/8` "this host" alias, cloud-metadata, link-local, and IPv6 ULA;
  ALLOW internal RFC1918 / CGNAT hosts so self-hosted receivers work. Hoisted from
  the webhook plugin so all channels share one implementation.

- 43e4484: Status page enhancements:

  - Group-status widget can collapse its member rows while every member is
    operational (auto-expanding on any issue or maintenance).
  - New "Announcements" status-page widget, contributed fully externally by the
    announcement plugin: it surfaces active `visibility: "all"` announcements
    through a public-safe DTO (title/message/severity/timestamps only) and never
    affects the page status rollup.
  - Incident and maintenance widgets can scope by catalog GROUPS with per-system
    exceptions. Scope is resolved at read time (`(systemIds ∪ members(groupIds)) −
excludedSystemIds`), so members added to a group later are reflected
    automatically. The builder gets a nested group/system picker.
  - Incident and maintenance items on a public page link to dedicated public
    detail pages, gated server-side to items the page's published widgets actually
    surface (no enumeration, no internal-field leak). The custom-domain public
    bundle gains a minimal in-memory router for the two detail pages.
  - Fix the custom-domain "Cannot connect to Checkstack backend" screen: a
    configured-but-not-servable custom domain now serves the lean public
    "not available" page instead of the admin shell; the public bundle skips the
    cross-origin `/api/config` probe; CORS admits resolved custom domains; the
    request origin is normalized for proxy scheme/port variance; and re-saving an
    unchanged custom domain no longer clears its verification.
  - Anonymous email subscriptions (double opt-in) for incident updates, opt-in per
    status page (`emailSubscriptionsEnabled`, default off): a new
    `status_page_subscribers` table, public subscribe/verify/unsubscribe
    procedures with constant-time responses that fail closed when the page has not
    enabled subscriptions, and team-scoped admin list/remove + an enable toggle in
    the builder. Emails are delivered through a new `sendRawEmail` primitive in
    notification-backend that sends to an arbitrary external address (no auth
    account) via every enabled email strategy (SMTP), with a mandatory unsubscribe
    link.
  - Incident/maintenance update fan-out to subscribers via a new
    `notificationAudienceExtensionPoint` in notification-backend. Every
    notification funnelled through `notifyForSubscription` (incident, maintenance,
    health - all unchanged) now also invokes each registered audience sink exactly
    once, enriched with the affected systems and their catalog groups (resolved
    from notification-backend's own resource-parent graph, never a domain import).
    status-page-backend contributes a sink that, AT SEND TIME, matches each
    notification's affected systems against the systems each published + public +
    email-enabled page currently surfaces in its incident/maintenance widgets
    (honoring group membership and per-system exclusions) and emails that page's
    verified subscribers. Send-time scoping against the live layout is the privacy
    boundary: a page only ever emails about systems its widgets surface right now.
    Because `notifyForSubscription` is a single-pod point RPC, each notification
    fans out exactly once cluster-wide.
  - Subscriber reconcile on page deletion: the subscriber FK is `ON DELETE
CASCADE` and page deletion also explicitly purges subscribers (invalidating
    pending verify/unsubscribe tokens) - no orphan rows, no post-deletion send.
    Removing all systems from a page or disabling email is intentionally NOT a
    prune: send-time scoping plus the email-enabled gate make those subscribers
    dormant with no data loss, and re-enabling restores the audience without a
    re-subscribe.
  - Send-time scoping is single-source: the fan-out asks each event-feed widget for
    its CURRENT effective system scope (the same live catalog group expansion the
    widget renders from) instead of a parallel copy of group membership, so it can
    never over- or under-deliver relative to what the page shows.
  - `sendRawEmail` in notification-backend is now `userType: "service"` (was an
    authenticated procedure gated on `notification.send`). Sending to an arbitrary
    address is an open-relay / email-bomb primitive, so it is callable only by a
    trusted backend-to-backend caller (the status-page subscriber mailer), never by
    an end user.
  - Incident/maintenance widgets gain an optional per-system PUBLIC label override
    (`systemLabels`), the same override path the system-health widget uses, so the
    public incident/maintenance detail pages present clean labels instead of raw
    catalog names.
  - The anonymous subscribe endpoint adds a coarse per-page quota (max new
    subscribers per rolling hour, counted over durable rows so it holds across
    pods) on top of the per-(page,email) cooldown, capping verification-email
    amplification. The quota is CONFIGURABLE per status page (new nullable
    `email_subscribers_hourly_quota` column; null uses the default of 50, so
    existing pages are unchanged), validated as a positive integer up to 5000,
    editable in the builder next to the email opt-in toggle and gated by the same
    page-manage capability.
  - Email verification is now per-page configurable and backed by a platform-global
    once-per-address registry:
    - New `email_verification_required` column (boolean, default true) on
      `status_pages`, exposed on the admin StatusPage DTO + `updateStatusPage`
      input (same page-manage gate) with a builder toggle. When OFF, a new
      subscriber is created active immediately - no verification email, and the
      address is NOT written to the global registry (the operator's trust choice
      for e.g. an internal page).
    - New `status_page_verified_emails` table: one row per normalized address that
      has completed verification on ANY page. When a verification-required page is
      subscribed by an already-globally-verified address, the row is created active
      immediately and a COURTESY email (with one-click unsubscribe) is sent instead
      of a verification email, so a malicious add is always caught. `verify` upserts
      the address into this registry and activates every other pending row for the
      same address in one update (confirm once, all pages).
    - Fan-out is unchanged: it still gates on the per-row `verified` flag; the
      registry only governs whether a NEW subscribe short-circuits to active.

  BREAKING CHANGE: `sendRawEmail` is now service-only. Any (non-existent in-tree)
  authenticated caller must invoke it through a trusted service client instead.

  Thanks to [@stuajnht](https://github.com/stuajnht) for the valuable feedback.

### Patch Changes

- 43e4484: Cut the per-recipient database round-trips in the notification dispatch fan-out.
  `notifyForSubscription` invoked `sendToExternalChannels` once per recipient, and
  each call re-read the RECIPIENT-INDEPENDENT strategy config (enabled meta,
  strategy config, layout config) for every enabled strategy — turning a dispatch
  to R recipients over S strategies into `R × S × 3` standalone config SELECTs.

  - The three recipient-independent strategy reads (meta / config / layout) are now
    resolved ONCE per strategy via `preloadStrategyConfigs`, before the recipient
    loop, and the resulting map is reused for every recipient. This collapses the
    `R × S × 3` config reads to `S × 3`. The fully-qualified action + subject deep
    links are likewise computed once for the whole fan-out instead of per recipient.
  - Only the genuinely per-recipient reads remain inside the loop: the user record
    and that user's own per-strategy preference. When no strategy is both enabled
    and configured, the per-recipient loop (and its user lookups) is skipped
    entirely.
  - These reads go through `ConfigService`, which owns its own scoped-db connection
    and exposes no transaction handle, so they cannot be threaded through a single
    `withScopedTransaction`; hoisting them out of the per-recipient loop is the
    batching win.

  Behavior unchanged; performance-only (removes per-recipient re-fetch of
  recipient-independent strategy config). The same recipients are notified, each
  recipient's own channel preference is still applied, per-attempt error isolation
  and delivery ordering are preserved, and the network `strategy.send()` plus the
  post-send delivery-attempt INSERT stay outside any DB transaction.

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
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
  - @checkstack/auth-backend@0.10.1
  - @checkstack/automation-backend@0.11.1
  - @checkstack/backend-api@0.31.1
  - @checkstack/notification-common@1.6.0
  - @checkstack/command-backend@0.2.22

## 1.6.7

### Patch Changes

- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [d0eddc9]
- Updated dependencies [d0eddc9]
- Updated dependencies [d0eddc9]
- Updated dependencies [f93ee7a]
  - @checkstack/common@0.22.0
  - @checkstack/backend-api@0.31.0
  - @checkstack/automation-backend@0.11.0
  - @checkstack/auth-common@0.13.0
  - @checkstack/auth-backend@0.10.0
  - @checkstack/cache-api@0.3.19
  - @checkstack/command-backend@0.2.21
  - @checkstack/notification-common@1.5.3
  - @checkstack/queue-api@0.3.19
  - @checkstack/signal-common@0.2.17
  - @checkstack/cache-utils@0.2.24

## 1.6.6

### Patch Changes

- Updated dependencies [390d9cf]
  - @checkstack/backend-api@0.30.0
  - @checkstack/automation-backend@0.10.10
  - @checkstack/auth-backend@0.9.5
  - @checkstack/command-backend@0.2.20

## 1.6.5

### Patch Changes

- Updated dependencies [c55d7c6]
  - @checkstack/common@0.21.0
  - @checkstack/automation-backend@0.10.9
  - @checkstack/backend-api@0.29.1
  - @checkstack/auth-backend@0.9.4
  - @checkstack/auth-common@0.12.2
  - @checkstack/cache-api@0.3.18
  - @checkstack/command-backend@0.2.19
  - @checkstack/notification-common@1.5.2
  - @checkstack/queue-api@0.3.18
  - @checkstack/signal-common@0.2.16
  - @checkstack/cache-utils@0.2.23

## 1.6.4

### Patch Changes

- Updated dependencies [faf98f5]
  - @checkstack/backend-api@0.29.0
  - @checkstack/common@0.20.0
  - @checkstack/automation-backend@0.10.8
  - @checkstack/auth-backend@0.9.3
  - @checkstack/command-backend@0.2.18
  - @checkstack/auth-common@0.12.1
  - @checkstack/cache-api@0.3.17
  - @checkstack/notification-common@1.5.1
  - @checkstack/queue-api@0.3.17
  - @checkstack/signal-common@0.2.15
  - @checkstack/cache-utils@0.2.22

## 1.6.3

### Patch Changes

- Updated dependencies [e819276]
  - @checkstack/backend-api@0.28.0
  - @checkstack/automation-backend@0.10.7
  - @checkstack/auth-backend@0.9.2
  - @checkstack/command-backend@0.2.17

## 1.6.2

### Patch Changes

- @checkstack/automation-backend@0.10.6

## 1.6.1

### Patch Changes

- @checkstack/automation-backend@0.10.5
- @checkstack/backend-api@0.27.1
- @checkstack/auth-backend@0.9.1
- @checkstack/command-backend@0.2.16

## 1.6.0

### Minor Changes

- d1b71b6: Add the notification bell to the catalog browse page and surface inherited
  group subscriptions at a system's bell.

  You can now subscribe to notifications directly from the catalog page: a bell on
  each group header (covering every system in the group) and a bell on each system
  row (subscribing to that one system). Previously the system bell was only
  reachable from a system's detail page.

  At a system's bell, each notification type now shows an "Inherited from:
  `<group>`" hint when you are already reachable via one of the system's groups,
  with an "Override here" action that still lets you add a granular, system-only
  subscription on top of the inherited group coverage.

  Group-level subscriptions, targets, specs and parent edges already existed, so
  there is no schema change or migration. A new structural read proc,
  `notification.resolveSubscriptionInheritance`, returns per-spec primary and
  inherited parent group ids plus their display labels for a
  `(targetTypeId, resourceKey)`. It reuses the dispatcher's exact inheritance
  derivation (`resolveInheritedGroups` / the extracted pure `mapInheritedGroups`),
  so the bell can never disagree with what dispatch delivers. The read is purely
  structural (same answer on every pod, resolved from durable tables); per-user
  "am I subscribed?" flags stay in `getMySubscriptionStatus`, which the bell folds
  the inherited parent group ids into.

- 53666a7: Fully-qualify affected-system links in external notifications. Previously only
  the primary call-to-action (`action.url`) was made absolute before dispatch,
  while the "Affected" subject deep links (`subjects[].url`, e.g.
  `/catalog/systems/...`) were delivered as relative paths. In external channels
  (email, Slack, Teams, Discord, and so on) a relative path has no origin to
  resolve against, so those links were broken.

  A new pure helper `qualifyNotificationUrls` (and the underlying `toAbsoluteUrl`)
  lives in `@checkstack/notification-common` and is applied at the single external
  dispatch chokepoint in `@checkstack/notification-backend`, qualifying both the
  action URL and every subject URL against the instance's configured `BASE_URL`.
  Already-absolute `http(s)` URLs are left untouched, and the helper returns new
  objects so the shared payload is never mutated across recipients or strategies.

  The in-app notification path is unchanged: those links stay relative so the SPA
  router resolves them.

  BREAKING CHANGE (behavioral): when `BASE_URL` is not configured, external
  delivery previously aborted the channel entirely. It now logs a warning and
  still delivers with links left relative, so a missing `BASE_URL` degrades
  gracefully instead of silently dropping notifications. Set `BASE_URL` to your
  instance's public URL for links to resolve correctly in external channels.

### Patch Changes

- Updated dependencies [0d912a3]
- Updated dependencies [d1b71b6]
- Updated dependencies [e430fbe]
- Updated dependencies [eab80e3]
- Updated dependencies [53666a7]
- Updated dependencies [0d912a3]
  - @checkstack/auth-backend@0.9.0
  - @checkstack/notification-common@1.5.0
  - @checkstack/common@0.19.0
  - @checkstack/backend-api@0.27.0
  - @checkstack/auth-common@0.12.0
  - @checkstack/automation-backend@0.10.4
  - @checkstack/cache-api@0.3.16
  - @checkstack/cache-utils@0.2.21
  - @checkstack/command-backend@0.2.15
  - @checkstack/queue-api@0.3.16
  - @checkstack/signal-common@0.2.14

## 1.5.20

### Patch Changes

- @checkstack/automation-backend@0.10.3

## 1.5.19

### Patch Changes

- Updated dependencies [defb97b]
  - @checkstack/common@0.18.0
  - @checkstack/automation-backend@0.10.2
  - @checkstack/auth-backend@0.8.2
  - @checkstack/auth-common@0.11.2
  - @checkstack/backend-api@0.26.1
  - @checkstack/cache-api@0.3.15
  - @checkstack/command-backend@0.2.14
  - @checkstack/notification-common@1.4.2
  - @checkstack/queue-api@0.3.15
  - @checkstack/signal-common@0.2.13
  - @checkstack/cache-utils@0.2.20

## 1.5.18

### Patch Changes

- Updated dependencies [2e20792]
- Updated dependencies [2e20792]
  - @checkstack/backend-api@0.26.0
  - @checkstack/auth-common@0.11.1
  - @checkstack/notification-common@1.4.1
  - @checkstack/signal-common@0.2.12
  - @checkstack/auth-backend@0.8.1
  - @checkstack/automation-backend@0.10.1
  - @checkstack/cache-api@0.3.14
  - @checkstack/cache-utils@0.2.19
  - @checkstack/command-backend@0.2.13
  - @checkstack/common@0.17.0
  - @checkstack/queue-api@0.3.14

## 1.5.17

### Patch Changes

- Updated dependencies [748dc50]
  - @checkstack/automation-backend@0.10.0

## 1.5.16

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

- 8cad340: feat(notification-common): shared subject-render helpers

  Add `renderSubjectsAsPlainText` and `renderSubjectsAsMarkdown` to
  `@checkstack/notification-common` (re-exported from
  `@checkstack/notification-backend`) to single-source the affected-subjects list
  that text/markdown notification channels previously each hand-rolled. Both take
  the typed `NotificationSubject[]`, honor a subject's `status` (emoji prefix via
  `SUBJECT_STATUS_EMOJI`) and `url`, and return an empty string for an empty list.
  `renderSubjectsAsMarkdown` supports `linkStyle: "markdown" | "slack"`, a custom
  `bullet`, and an optional `heading`.

  `SUBJECT_STATUS_EMOJI` now lives in `notification-common` (single source);
  `@checkstack/notification-backend` re-exports it unchanged, so its public
  surface is stable.

  The Gotify, Webex, Backstage, Telegram, Discord, and Slack strategy plugins now
  route their subject rendering through these helpers (a behavior-preserving
  change pinned by unit tests), which also gives Gotify/Webex/Backstage the
  consistent status-emoji prefix they previously dropped. Teams (FactSet) and
  Pushover (HTML) keep their structured channel-specific framing.

- 8cad340: feat(notification-common): HTML and label subject-render helpers

  Add `renderSubjectsAsHtml` and `renderSubjectLabel` to
  `@checkstack/notification-common` (re-exported from
  `@checkstack/notification-backend`) so the last two notification channels that
  still hand-rolled their affected-subjects markup are single-sourced.

  - `renderSubjectsAsHtml` renders the subjects as an HTML `<ul>` (the canonical
    `<b>Affected:</b><ul><li>...</li></ul>` Pushover fallback). It now
    HTML-escapes subject names and URLs (previously interpolated raw) and prefixes
    the status emoji when a subject carries a status hint.
  - `renderSubjectLabel` returns just `<marker> <name>` for rich-card channels
    (Teams) that lay out the URL in their own structure but want the consistent
    status-emoji-or-bullet prefix.

  The Pushover (HTML list) and Teams (FactSet title) strategy plugins now route
  their subject rendering through these helpers. Output is unchanged for ordinary
  subject names; the Teams FactSet title now carries the shared bullet prefix and
  the Pushover HTML is now escaped, both behavior-preserving for non-markup data
  and pinned by unit tests.

- 8cad340: refactor: replace `env as unknown as EnvStash` double casts with module-scoped holders

  The `init()` -> `afterPluginsReady()` bridging that stashed setup closures and
  service handles as ad-hoc mutable properties on the framework `env` object via a
  double cast (`env as unknown as EnvStash`) is replaced with typed module- or
  register-scoped `let` holders, mirroring the existing pattern in
  `healthcheck-backend` (`storedEmitHook`). No behavior or DB change; the holders
  are pod-local setup state (never queryable current state), so they remain
  scale-correct. This removes an unsafe, copy-paste-prone idiom from five core
  plugins.

- 8cad340: refactor: typed router-factory args and structured logging

  Internal router factories that took long positional argument lists
  (`incident-backend`, `maintenance-backend`, and `notification-backend`'s
  `createNotificationRouter`) now take a single typed `deps` object, matching the
  `RouterDeps` convention already used by sibling routers and removing a class of
  easy-to-transpose call sites.

  Backend code paths that wrote to `console.*` now use the injected structured
  `Logger` so they respect log levels and correlation: the catalog router's
  notification-resource lifecycle warnings, the notification OAuth callback
  handler's errors, and the command router's search-provider failures. The
  command router factory now takes a typed `{ logger }` object.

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
  - @checkstack/auth-backend@0.8.0
  - @checkstack/automation-backend@0.9.3
  - @checkstack/backend-api@0.25.0
  - @checkstack/notification-common@1.4.0
  - @checkstack/common@0.17.0
  - @checkstack/auth-common@0.11.0
  - @checkstack/command-backend@0.2.12
  - @checkstack/cache-api@0.3.14
  - @checkstack/queue-api@0.3.14
  - @checkstack/signal-common@0.2.11
  - @checkstack/cache-utils@0.2.19

## 1.5.15

### Patch Changes

- Updated dependencies [2ec8f64]
  - @checkstack/auth-backend@0.7.2
  - @checkstack/backend-api@0.24.1
  - @checkstack/automation-backend@0.9.2

## 1.5.14

### Patch Changes

- Updated dependencies [b1a5f3c]
  - @checkstack/backend-api@0.24.0
  - @checkstack/auth-backend@0.7.1
  - @checkstack/automation-backend@0.9.1

## 1.5.13

### Patch Changes

- Updated dependencies [d2077bd]
  - @checkstack/auth-backend@0.7.0
  - @checkstack/auth-common@0.10.0
  - @checkstack/backend-api@0.23.0
  - @checkstack/common@0.16.0
  - @checkstack/automation-backend@0.9.0
  - @checkstack/cache-api@0.3.13
  - @checkstack/notification-common@1.3.4
  - @checkstack/queue-api@0.3.13
  - @checkstack/signal-common@0.2.10
  - @checkstack/cache-utils@0.2.18

## 1.5.12

### Patch Changes

- @checkstack/automation-backend@0.8.1

## 1.5.11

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

- Updated dependencies [6005271]
- Updated dependencies [748268c]
- Updated dependencies [4134ed9]
- Updated dependencies [079369a]
- Updated dependencies [079369a]
  - @checkstack/automation-backend@0.8.0
  - @checkstack/backend-api@0.22.0
  - @checkstack/auth-backend@0.6.1
  - @checkstack/auth-common@0.9.1

## 1.5.10

### Patch Changes

- Updated dependencies [ebef442]
- Updated dependencies [ebef442]
  - @checkstack/automation-backend@0.7.0
  - @checkstack/auth-backend@0.6.0
  - @checkstack/auth-common@0.9.0
  - @checkstack/backend-api@0.21.7

## 1.5.9

### Patch Changes

- Updated dependencies [c4bebbb]
- Updated dependencies [c4bebbb]
- Updated dependencies [c4bebbb]
- Updated dependencies [c4bebbb]
  - @checkstack/automation-backend@0.6.0

## 1.5.8

### Patch Changes

- @checkstack/automation-backend@0.5.8
- @checkstack/backend-api@0.21.6
- @checkstack/auth-backend@0.5.6

## 1.5.7

### Patch Changes

- @checkstack/automation-backend@0.5.7

## 1.5.6

### Patch Changes

- @checkstack/automation-backend@0.5.6

## 1.5.5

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

- Updated dependencies [0626782]
- Updated dependencies [56e7c75]
  - @checkstack/backend-api@0.21.5
  - @checkstack/auth-backend@0.5.5
  - @checkstack/auth-common@0.8.3
  - @checkstack/common@0.15.0
  - @checkstack/notification-common@1.3.3
  - @checkstack/automation-backend@0.5.5
  - @checkstack/cache-api@0.3.12
  - @checkstack/queue-api@0.3.12
  - @checkstack/signal-common@0.2.9
  - @checkstack/cache-utils@0.2.17

## 1.5.4

### Patch Changes

- Updated dependencies [b50916d]
  - @checkstack/backend-api@0.21.4
  - @checkstack/auth-backend@0.5.4
  - @checkstack/automation-backend@0.5.4

## 1.5.3

### Patch Changes

- @checkstack/automation-backend@0.5.3
- @checkstack/auth-backend@0.5.3
- @checkstack/auth-common@0.8.2
- @checkstack/backend-api@0.21.3
- @checkstack/cache-api@0.3.11
- @checkstack/cache-utils@0.2.16
- @checkstack/common@0.14.1
- @checkstack/notification-common@1.3.2
- @checkstack/queue-api@0.3.11
- @checkstack/signal-common@0.2.8

## 1.5.2

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1
  - @checkstack/auth-backend@0.5.2
  - @checkstack/auth-common@0.8.2
  - @checkstack/automation-backend@0.5.2
  - @checkstack/backend-api@0.21.2
  - @checkstack/cache-api@0.3.11
  - @checkstack/notification-common@1.3.2
  - @checkstack/queue-api@0.3.11
  - @checkstack/signal-common@0.2.8
  - @checkstack/cache-utils@0.2.16

## 1.5.1

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0
  - @checkstack/backend-api@0.21.1
  - @checkstack/cache-api@0.3.10
  - @checkstack/queue-api@0.3.10
  - @checkstack/auth-backend@0.5.1
  - @checkstack/auth-common@0.8.1
  - @checkstack/automation-backend@0.5.1
  - @checkstack/notification-common@1.3.1
  - @checkstack/signal-common@0.2.7
  - @checkstack/cache-utils@0.2.15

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
  - @checkstack/auth-backend@0.5.0
  - @checkstack/auth-common@0.8.0
  - @checkstack/backend-api@0.21.0
  - @checkstack/automation-backend@0.5.0
  - @checkstack/notification-common@1.3.0
  - @checkstack/common@0.13.0
  - @checkstack/cache-api@0.3.9
  - @checkstack/queue-api@0.3.9
  - @checkstack/signal-common@0.2.6
  - @checkstack/cache-utils@0.2.14

## 1.4.2

### Patch Changes

- Updated dependencies [a57f7db]
  - @checkstack/backend-api@0.20.0
  - @checkstack/automation-backend@0.4.0
  - @checkstack/auth-backend@0.4.33
  - @checkstack/cache-api@0.3.8
  - @checkstack/queue-api@0.3.8
  - @checkstack/cache-utils@0.2.13

## 1.4.1

### Patch Changes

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
  - @checkstack/auth-backend@0.4.32
  - @checkstack/cache-api@0.3.7
  - @checkstack/queue-api@0.3.7
  - @checkstack/cache-utils@0.2.12

## 1.4.0

### Minor Changes

- 41c77f4: feat(notification): Phase 9 — delivered/failed triggers + send action

  - New hooks `notificationHooks.delivered` and `notificationHooks.failed`,
    fired from the shared `dispatchWithAttempt` funnel so every external
    delivery path (subscription fan-out + transactional send) surfaces
    uniformly. Persisted attempt rows are unchanged — the hooks are
    best-effort and never block dispatch.
  - Triggers `notification.delivered`, `notification.failed`, both
    carrying `contextKey: (p) => p.notificationId` so an automation can
    resume the run that opened the notification.
  - Action `notification.send` wraps the existing `userType: "service"`
    `sendTransactional` RPC, so automation-driven sends honour the same
    per-user strategy preferences + contact resolution as code-driven
    ones. Returns a `notification.send_result` artifact (per-strategy
    outcome).

  Plumbing note: `createNotificationRouter` now takes a late-bound
  `getDispatchHookSink` getter. `register()` constructs an empty mutable
  container that the router reads on every dispatch; `afterPluginsReady`
  populates it with the real `emitHook`. Until populated (e.g. in
  stripped-down test harnesses) delivery proceeds without firing the
  hooks — no behaviour change for existing callers.

### Patch Changes

- Updated dependencies [e2d6f25]
- Updated dependencies [41c77f4]
- Updated dependencies [e1a2077]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [6d52276]
- Updated dependencies [6d52276]
- Updated dependencies [35bc682]
  - @checkstack/automation-backend@0.2.0
  - @checkstack/common@0.12.0
  - @checkstack/backend-api@0.18.0
  - @checkstack/auth-backend@0.4.31
  - @checkstack/auth-common@0.7.2
  - @checkstack/notification-common@1.2.1
  - @checkstack/signal-common@0.2.5
  - @checkstack/cache-api@0.3.6
  - @checkstack/queue-api@0.3.6
  - @checkstack/cache-utils@0.2.11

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

### Patch Changes

- @checkstack/backend-api@0.17.1
- @checkstack/auth-backend@0.4.30
- @checkstack/cache-api@0.3.5
- @checkstack/queue-api@0.3.5
- @checkstack/cache-utils@0.2.10

## 1.2.0

### Minor Changes

- f23f3c9: Add per-channel notification delivery-attempt tracking
  (Phase 8 of the v1 polishing plan). The external dispatch loop now
  persists one row per `strategy.send(...)` call into a new
  `notification_delivery_attempts` table - both successes and
  failures - so silent delivery breakage (misconfigured webhooks, dead
  channels) becomes queryable instead of buried in logs.

  - `@checkstack/notification-backend` adds the
    `notification_delivery_attempts` table, the matching Drizzle
    migration, and a new `dispatchWithAttempt` helper that wraps every
    external `strategy.send(...)` with duration measurement and
    best-effort row persistence. The insert is intentionally
    fire-and-forget: if writing the attempt row itself errors, the
    dispatch loop logs and continues so visibility tracking can never
    introduce a _new_ silent failure.
  - `@checkstack/notification-common` exports a new
    `DeliveryAttemptSchema` zod schema, the
    `ListDeliveryAttemptsInputSchema =
PaginationInput.extend({ notificationId })` input, and a new
    `getDeliveryAttempts` procedure on the contract. The procedure is
    gated by the existing `notificationAccess.admin`
    (`notification:manage`) access rule - no new permission was
    introduced.
  - `@checkstack/notification-frontend` adds a minimal admin-only
    `DeliveryAttemptsPage` (route id `notification.deliveryAttempts`,
    path `/notifications/delivery-attempts`) and an "Open inspector"
    link from the Notification Settings page for users with
    `notification:manage`. No client-side `isAdmin` gate - the FORBIDDEN
    case is rendered via the standard error-state branch on the page,
    enforced by the contract.

  Visibility only: there is no retry mechanism in this phase. A
  `failure` row is a final outcome an admin actions manually
  (re-trigger the source event, fix the misconfigured channel).
  Automated retries are deferred to v1.1.

  Strategy errors thrown during `send(...)` are persisted via
  `extractErrorMessage(error)` so secrets potentially embedded in raw
  error objects (webhook URLs, OAuth tokens reachable from the strategy
  send context) are not stored verbatim.

  See the new
  `docs/src/content/docs/backend/notification-delivery.md` page for the
  full surface description.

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

- f23f3c9: Sweep every paginated `*-common` contract onto the canonical
  `PaginationInput` / `PaginatedResult` from `@checkstack/common` and
  remove the now-unused legacy exports.

  **BREAKING CHANGE** - `@checkstack/common` drops the deprecated
  `PaginationInputSchema`, `paginatedOutput`, and `PaginatedResponse`
  symbols. Callers must consume `PaginationInput` (input) and
  `PaginatedResult(itemSchema)` (output) instead. The canonical input is
  `{ limit (1-100, default 20), offset (>= 0, default 0) }`; the
  canonical output envelope is
  `{ items, total, limit, offset }`.

  **BREAKING CHANGE** - `@checkstack/notification-common` migrates
  `getNotifications` off the legacy `PaginationInputSchema`
  (`{ limit, offset, unreadOnly }` with output `{ notifications, total }`)
  onto `ListNotificationsInputSchema =
PaginationInput.extend({ unreadOnly })` and
  `PaginatedResult(NotificationSchema)`. The output key changes from
  `notifications` to `items`, and `limit` / `offset` are now echoed on
  the response. The `PaginationInput` type alias previously exported
  from `notification-common` is removed - use `ListNotificationsInput`
  or the canonical `PaginationInput` from `@checkstack/common`.

  **BREAKING CHANGE** - `@checkstack/integration-common` migrates
  `listSubscriptions` (inline `{ page, pageSize, ... }` -> output
  `{ subscriptions, total }`) and `getDeliveryLogs` (via
  `DeliveryLogQueryInputSchema` `{ subscriptionId?, eventType?, status?,
page, pageSize }` -> output `{ logs, total }`) onto the canonical
  `PaginationInput.extend({...})` input and
  `PaginatedResult(itemSchema)` output. External callers must switch
  from `{ page, pageSize }` to `{ limit, offset }` and read response
  items from `data.items` (no more `data.subscriptions` / `data.logs`).

  The matching `*-backend` handlers were updated to consume the new
  input shape (`offset` arithmetic in lieu of `(page - 1) * pageSize`)
  and to echo `limit` / `offset` on the response. The `*-frontend` call
  sites in `NotificationsPage`, `NotificationBell`, `IntegrationsPage`,
  and `DeliveryLogsPage` were updated to send the new input shape and
  read `data.items`.

- f23f3c9: Phase 9 of the v1 polishing plan: tighten the plugin loader's boot-time
  hook policy and backfill notification-router test coverage.

  `@checkstack/backend` adopts an explicit per-hook policy for the two
  boot-time hooks the plugin loader emits. `pluginInitialized` now
  **halts the boot** if a subscriber throws — a failing subscriber here
  means a downstream never wired itself against the freshly initialised
  plugin, and continuing past that would leave the platform serving
  traffic in a half-wired state. `accessRulesRegistered` keeps its
  log-and-continue behaviour but escalates to `error` level and emits a
  summary count if any subscriber failed; boot-blocking this hook would
  let one misbehaving plugin DOS every other plugin on the same
  instance. The policy is documented inline at each emit site and in a
  new `docs/src/content/docs/backend/plugin-hook-policy.md` page.
  **BREAKING CHANGE**: subscribers to `pluginInitialized` that
  previously threw silently (logged and swallowed) now halt platform
  boot. Audit subscribers and ensure they handle their own internal
  errors before throwing.

  `@checkstack/notification-backend` ships a real
  `core/notification-backend/src/router.test.ts` covering the dispatch
  fan-out (`notifyForSubscription`: zero subscribers, multi-recipient
  insert, `excludeUserIds`, plus NOT_FOUND/FORBIDDEN guard rails), the
  canonical paginated read on `getNotifications` (envelope shape,
  `unreadOnly` filter propagation, null→undefined column mapping), the
  service-only `createGroup` upsert behaviour (happy path + idempotent
  re-create), and the multi-strategy `sendTransactional` path with a
  focused fallback-style assertion: when one strategy throws, the
  dispatch loop continues to the next and surfaces the failure as a
  per-strategy `success: false` row instead of short-circuiting. No
  runtime changes to the notification router.

- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
  - @checkstack/common@0.11.0
  - @checkstack/backend-api@0.17.0
  - @checkstack/auth-backend@0.4.29
  - @checkstack/notification-common@1.2.0
  - @checkstack/auth-common@0.7.1
  - @checkstack/signal-common@0.2.4
  - @checkstack/cache-api@0.3.4
  - @checkstack/queue-api@0.3.4
  - @checkstack/cache-utils@0.2.9

## 1.1.0

### Minor Changes

- a06b899: Dead-code audit cleanup and a small platform of shared notification helpers.

  **Removed (dead code)**

  - `core/backend/src/plugin-manager/deregistration-guard.ts` deleted. The exported `assertCanDeregister()` was never called and was a less-complete version of the dependents+isUninstallable checks already done inline by `previewUninstallOriginator` / `uninstallOriginator` in `plugin-manager-orchestrator.ts`.
  - `createMockQueueFactory` deprecated alias removed from `@checkstack/test-utils-backend`. Use `createMockQueueManager` directly.

  **New shared helpers**

  - `@checkstack/backend-api` now exports `requestTimeoutMs()` — a Zod field builder for outbound HTTP request timeouts (1s..60s, default 10s). Replaces hand-rolled `configNumber({}).min(1000).max(60_000).default(10_000)` in `integration-webhook-backend`, `integration-script-backend`, and `healthcheck-script-backend`'s inline collector.
  - `@checkstack/notification-common` now exports `SubjectStatusSchema` / `SubjectStatus`, mirroring the existing `ImportanceSchema`.
  - `@checkstack/notification-backend` now exports:
    - `SUBJECT_STATUS_EMOJI` / `IMPORTANCE_EMOJI` — the shared status / importance emoji maps that Discord, Slack, Teams, Webex and Telegram previously each redefined inline.
    - `postJson(opts)` — a timeout-bounded `fetch` wrapper that handles non-2xx logging and error mapping for webhook-style POSTs. Returns `{ ok: true, response } | { ok: false, error }`.

  **Migrated to shared helpers**

  - Discord, Slack, Gotify, Pushover notification backends now use `postJson`. Outer try/catch + per-plugin error mapping deleted (~140 LOC).
  - Discord, Slack, Teams, Telegram, Webex notification backends now use `IMPORTANCE_EMOJI`. Discord, Slack, Teams use `SUBJECT_STATUS_EMOJI`.
  - Teams, Webex, Backstage, Telegram kept their inline fetch/Bot logic: their error strings surface server response bodies to operators, or the transport isn't raw `fetch` (Telegram uses `grammy`'s `Bot`).

  **API surface tightening**

  - Per-plugin test-only re-exports in 6 notification backends (Pushover, Gotify, Backstage, Slack, Discord, Teams) and the `CertificateInfo` interface in `healthcheck-tls-backend/strategy.ts` are now JSDoc-tagged `@internal`. No behaviour change; signals that downstream consumers must not depend on them.

### Patch Changes

- Updated dependencies [a06b899]
- Updated dependencies [a06b899]
  - @checkstack/backend-api@0.16.0
  - @checkstack/notification-common@1.1.1
  - @checkstack/auth-backend@0.4.28
  - @checkstack/cache-api@0.3.3
  - @checkstack/queue-api@0.3.3
  - @checkstack/cache-utils@0.2.8

## 1.0.5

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
  - @checkstack/auth-backend@0.4.27
  - @checkstack/cache-api@0.3.2
  - @checkstack/queue-api@0.3.2
  - @checkstack/cache-utils@0.2.7

## 1.0.4

### Patch Changes

- Updated dependencies [9016526]
- Updated dependencies [080627f]
  - @checkstack/common@0.10.0
  - @checkstack/auth-common@0.7.0
  - @checkstack/notification-common@1.1.0
  - @checkstack/auth-backend@0.4.26
  - @checkstack/backend-api@0.15.2
  - @checkstack/signal-common@0.2.3
  - @checkstack/cache-api@0.3.1
  - @checkstack/queue-api@0.3.1
  - @checkstack/cache-utils@0.2.6

## 1.0.3

### Patch Changes

- Updated dependencies [42abfff]
- Updated dependencies [aa89bc5]
  - @checkstack/common@0.9.0
  - @checkstack/queue-api@0.3.0
  - @checkstack/cache-api@0.3.0
  - @checkstack/auth-backend@0.4.25
  - @checkstack/auth-common@0.6.6
  - @checkstack/backend-api@0.15.1
  - @checkstack/notification-common@1.0.2
  - @checkstack/signal-common@0.2.2
  - @checkstack/cache-utils@0.2.5

## 1.0.2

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
  - @checkstack/auth-common@0.6.5
  - @checkstack/backend-api@0.15.0
  - @checkstack/common@0.8.0
  - @checkstack/queue-api@0.2.18
  - @checkstack/auth-backend@0.4.24
  - @checkstack/cache-api@0.2.4
  - @checkstack/cache-utils@0.2.4
  - @checkstack/notification-common@1.0.1
  - @checkstack/signal-common@0.2.1

## 1.0.1

### Patch Changes

- Updated dependencies [302cd3f]
  - @checkstack/backend-api@0.14.1
  - @checkstack/auth-backend@0.4.23
  - @checkstack/cache-api@0.2.3
  - @checkstack/queue-api@0.2.17
  - @checkstack/auth-common@0.6.4
  - @checkstack/cache-utils@0.2.3
  - @checkstack/common@0.7.0
  - @checkstack/notification-common@1.0.0
  - @checkstack/signal-common@0.2.0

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

- 32d52c6: feat(anomaly): per-system and per-field notification mute

  Anomaly notifications now flow through their own subscription group
  (`anomaly.system.<systemId>`) instead of the shared catalog system group, so
  users can opt out of anomaly noise without losing incident or healthcheck
  alerts for the same system. On first deploy, existing subscribers of each
  `catalog.system.<id>` group are seeded onto the new anomaly group so no one
  silently stops getting alerts.

  A new mute table (`anomaly_notification_mutes`) backs two granularities:

  - **Per-field**: silence a single noisy metric on one system.
  - **Per-system**: silence every anomaly for one system in one click.

  The system anomaly widget now exposes a bell icon on each anomaly row plus a
  `Mute all` toggle in the card header. Mutes are user-scoped and persist
  across sessions.

  Catalog gains a `systemCreated` hook so anomaly (and any future plugin) can
  provision per-system state on creation rather than waiting for a restart.
  The notification service gains a `bulkSubscribe` service-RPC used by the
  one-time migration described above.

- 32d52c6: Bulk notifications affecting multiple systems and collapse lifecycle events into a single card.

  Notifications now carry an optional `subjects` array (the entities they affect) and an optional `collapseKey` (so related notifications collapse into one row per recipient). Incidents, maintenances, anomalies, healthchecks, and dependency-impact events route through these new fields, so an incident affecting three systems produces one in-app notification + one external send per subscriber instead of three. Lifecycle updates for the same entity (created → updated → resolved) also collapse, with an expandable "+N updates" timeline.

  Subject kinds are namespaced as `<pluginId>.<localKind>` and built via type-safe helpers exported from each domain's common package (`createSystemSubject`, `incidentCollapseKey`, etc.). The frontend kind registry (`registerSubjectKind`) lets plugins bind icon + label for their kinds; unknown kinds fall back to a generic chip.

  All notification strategies (SMTP, Slack, Discord, Teams, Telegram, Pushover, Gotify, Webex, Backstage) render the affected subjects natively in their format (HTML cards, Slack blocks, Discord embed fields, adaptive cards, markdown lists, etc.).

### Patch Changes

- 32d52c6: Fix and improve password reset flow + email branding:

  - **Fix**: password reset emails were failing with "Malformed password reset URL: missing token parameter". Better-auth puts the reset token in the URL path (`/reset-password/{token}`), not as a `?token=` query param, so the previous URL-parsing logic always failed. Now uses the `token` argument better-auth passes to `sendResetPassword` directly.
  - **UX**: the reset password page now validates the token on load via a new anonymous `validateResetToken` endpoint, so users see "Invalid Link" / "Link Expired" before typing a password rather than after submitting. Tokens are 24-char nanoid-style values (~143 bits of entropy), so exposing validity does not enable enumeration.
  - **Fix**: transactional notifications were hardcoded to `importance: "critical"`, causing password reset emails to display a misleading "CRITICAL" badge. The `sendTransactional` contract now accepts an optional `importance` field that defaults to `"info"`.
  - **Branding**: redesigned the email layout (`wrapInEmailLayout`) with a Checkstack-style engineering aesthetic — dark header with grid pattern, monospace importance badge, hardened CTA button (Outlook VML fallback + explicit text color), and force-light color scheme to prevent client auto-inversion from breaking text legibility.

- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
  - @checkstack/notification-common@1.0.0
  - @checkstack/backend-api@0.14.0
  - @checkstack/auth-backend@0.4.22
  - @checkstack/auth-common@0.6.4
  - @checkstack/cache-api@0.2.2
  - @checkstack/queue-api@0.2.16
  - @checkstack/cache-utils@0.2.2

## 0.2.1

### Patch Changes

- Updated dependencies [208ad71]
  - @checkstack/signal-common@0.2.0
  - @checkstack/notification-common@0.3.0
  - @checkstack/backend-api@0.13.1
  - @checkstack/auth-backend@0.4.21
  - @checkstack/cache-api@0.2.1
  - @checkstack/queue-api@0.2.15
  - @checkstack/cache-utils@0.2.1

## 0.2.0

### Minor Changes

- 8d1ef12: ## Per-entity caching with single-flight + safe invalidation across the dashboard hot paths

  ### `@checkstack/cache-api`

  - **Breaking** for backend implementors: `CacheProvider` now requires `deleteByPrefix(prefix: string): Promise<number>` for family-level invalidation. The in-memory provider implements it; downstream providers (Redis, etc.) must add it before upgrading.
  - `createScopedCache` forwards `deleteByPrefix` and keeps prefixes scoped to the calling plugin.

  ### `@checkstack/cache-utils` (new package)

  High-level read-through caching helpers built on `CacheProvider`:

  - `createCachedScope({ cacheManager, pluginId })` returns a scope with `wrap`, `wrapMany`, `invalidate`, and `invalidatePrefix`.
  - **Single-flight**: concurrent cache misses for the same key share one loader.
  - **Per-entity bulk caching** via `wrapMany` so list/bulk RPCs cache by id rather than by the full input shape — overlapping callers share entries and invalidation stays exact.
  - **Race-safe invalidation** via per-key epoch counters: a loader started before a mutation cannot repopulate the cache with stale data after the mutation invalidates it. The mutation invariant is `db.write → cache.invalidate (await) → signals.emit`.
  - Cache failures fall through to the loader so a cache outage cannot break reads.

  ### `@checkstack/backend`

  - The internal null `CacheProvider` (used when no cache backend is configured) now implements the new `deleteByPrefix` method as a no-op. Patch bump only — no behavior change for existing callers.

  ### `@checkstack/healthcheck-backend`

  - `getSystemHealthStatus` and `getBulkSystemHealthStatus` now read through a per-system cache (`healthcheck:status:<systemId>`), eliminating N database queries per dashboard refresh for unchanged systems.
  - Mutation paths (configuration CRUD, system associations, satellite ingest, queue-driven check runs, system/satellite removal hooks) invalidate affected keys before broadcasting their signals so frontend refetches always observe fresh data.

  ### `@checkstack/incident-backend`

  - `listIncidents`, `getIncident`, `getIncidentsForSystem`, and `getBulkIncidentsForSystems` now read through a scoped cache:
    - per-incident at `incident:<id>`
    - per-system at `system:<systemId>`
    - per-filter-shape at `list:<stable-stringify(filters)>` for the few list shapes the dashboard polls
  - Mutations (`createIncident`, `updateIncident`, `addUpdate`, `resolveIncident`, `deleteIncident`) invalidate the incident, every affected system, and every cached list before broadcasting `INCIDENT_UPDATED`.
  - The catalog `systemDeleted` cleanup hook drops that system's cached entries.

  ### `@checkstack/maintenance-backend`

  - `listMaintenances`, `getMaintenance`, `getMaintenancesForSystem`, and `getBulkMaintenancesForSystems` use the same per-entity / per-system / per-filter-shape pattern as incidents.
  - Mutations (`createMaintenance`, `updateMaintenance`, `addUpdate`, `closeMaintenance`, `deleteMaintenance`) invalidate before broadcasting `MAINTENANCE_UPDATED`.

  ### `@checkstack/catalog-backend`

  - Topology reads (`getEntities`, `getSystems`, `getSystem`, `getGroups`, `getSystemGroupIds`) cache under the `entity:` family (25s TTL).
  - Views (`getViews`) and per-system contacts (`getSystemContacts`) cache in their own families.
  - System / group / membership mutations drop the entire `entity:` family (every reader joins the same tables); view and contact mutations drop only their respective scopes.

  ### `@checkstack/slo-backend`

  - `listObjectives`, `getObjective`, `getObjectivesForSystem`, and `getBulkObjectivesForSystems` cache results including the expensive `engine.computeStatus` output.
  - Per-entity caching for the bulk handler so dashboards with overlapping system sets share entries.
  - Mutations (`createObjective`, `updateObjective`, `deleteObjective`) invalidate before broadcasting `SLO_STATUS_CHANGED`.

  ### `@checkstack/anomaly-backend`

  - New `router-cache.ts` adds a cache scope distinct from the existing detector baseline cache, keyed by stable filter hash.
  - `getAnomalies` and `getAnomalyBaselines` cache through this scope (15s TTL).
  - The detector invalidates the router cache before broadcasting `ANOMALY_STATE_CHANGED` on every state transition (suspicious/anomaly/recovered).
  - Config mutations also invalidate.

  ### `@checkstack/notification-backend`

  - `getUnreadCount`, `getNotifications`, and `getSubscriptions` cache per-user.
  - `markAsRead`, `deleteNotification`, `notifyUsers`, and `notifyGroups` invalidate every affected user's cache before sending realtime signals to that user.
  - `subscribe` and `unsubscribe` invalidate the user's subscription cache.

  ### `@checkstack/announcement-backend`

  - `getActiveAnnouncements` caches per-user (or anonymous) and per-`includeDismissed` flag (45s TTL — admin-driven, slowly changing).
  - `listAllAnnouncements` caches under a single key.
  - `dismissAnnouncement` only drops that user's cache; `createAnnouncement`, `updateAnnouncement`, `deleteAnnouncement` drop every user's cache before broadcasting `ANNOUNCEMENT_UPDATED`.
  - The auth `userDeleted` cleanup hook drops that user's cached entries.

### Patch Changes

- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
  - @checkstack/common@0.7.0
  - @checkstack/cache-api@0.2.0
  - @checkstack/cache-utils@0.2.0
  - @checkstack/backend-api@0.13.0
  - @checkstack/auth-backend@0.4.20
  - @checkstack/auth-common@0.6.3
  - @checkstack/notification-common@0.2.9
  - @checkstack/signal-common@0.1.10
  - @checkstack/queue-api@0.2.14

## 0.1.23

### Patch Changes

- Updated dependencies [889dd8c]
  - @checkstack/auth-common@0.6.2
  - @checkstack/auth-backend@0.4.19

## 0.1.22

### Patch Changes

- Updated dependencies [26d8bae]
  - @checkstack/backend-api@0.12.0
  - @checkstack/auth-backend@0.4.18
  - @checkstack/queue-api@0.2.13

## 0.1.21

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
  - @checkstack/auth-backend@0.4.17
  - @checkstack/auth-common@0.6.1
  - @checkstack/notification-common@0.2.8
  - @checkstack/signal-common@0.1.9
  - @checkstack/queue-api@0.2.12

## 0.1.20

### Patch Changes

- Updated dependencies [54a5f80]
  - @checkstack/backend-api@0.11.0
  - @checkstack/auth-backend@0.4.16
  - @checkstack/queue-api@0.2.11

## 0.1.19

### Patch Changes

- @checkstack/backend-api@0.10.1
- @checkstack/auth-backend@0.4.15
- @checkstack/queue-api@0.2.10

## 0.1.18

### Patch Changes

- Updated dependencies [23c80bc]
  - @checkstack/backend-api@0.10.0
  - @checkstack/auth-backend@0.4.14
  - @checkstack/queue-api@0.2.9

## 0.1.17

### Patch Changes

- Updated dependencies [e01945b]
  - @checkstack/auth-backend@0.4.13

## 0.1.16

### Patch Changes

- Updated dependencies [c0c0ed2]
- Updated dependencies [c0c0ed2]
  - @checkstack/backend-api@0.9.0
  - @checkstack/auth-common@0.6.0
  - @checkstack/auth-backend@0.4.12
  - @checkstack/queue-api@0.2.8

## 0.1.15

### Patch Changes

- 67158e2: Standardize package metadata, unify AJV versions to 8.18.0, and enforce monorepo architecture rules via updated ESLint configuration. This ensures consistent package discovery and runtime dependency safety across the platform.
- b839ccb: Security: Hardened production Docker image by upgrading Alpine system libraries, migrating to Drizzle beta (v1.0.0-beta.21), and implementing aggressive binary pruning to eliminate vulnerable build-time tools (esbuild/drizzle-kit).
- Updated dependencies [67158e2]
- Updated dependencies [b839ccb]
  - @checkstack/auth-backend@0.4.11
  - @checkstack/auth-common@0.5.7
  - @checkstack/backend-api@0.8.2
  - @checkstack/common@0.6.4
  - @checkstack/notification-common@0.2.7
  - @checkstack/queue-api@0.2.7
  - @checkstack/signal-common@0.1.8

## 0.1.14

### Patch Changes

- Updated dependencies [eb353a4]
  - @checkstack/auth-backend@0.4.10

## 0.1.13

### Patch Changes

- 0ebbe56: Security Vulnerability Remediation completed:
  - Refactored core authorization to Fail-Closed architecture with secure defaults.
  - Implemented `assertTeamManagementAccess` to resolve BOLA in Teams Management.
  - Protected internal S2S capabilities via explicit wildcard `serviceScope` definitions.
  - Disarmed OS Command Injection in DiskCollector via strict regex validation and bash escaping.
  - Re-architected inline script processing executing scripts in sandboxed Web Worker contexts.
  - Isolated subprocess environment scopes in PingStrategy limiting variable leakage.
  - Enforced strict token/API Key parsing with URLSearchParams checking.
  - Explicitly fail-fast on missing DATABASE_URL configuration across independent backend clusters.
  - Activated strict HTTP Security Headers (HSTS, CSP, X-Frame-Options) across the API automatically.
- Updated dependencies [0ebbe56]
  - @checkstack/auth-backend@0.4.9
  - @checkstack/auth-common@0.5.6
  - @checkstack/backend-api@0.8.1
  - @checkstack/common@0.6.3
  - @checkstack/queue-api@0.2.6
  - @checkstack/notification-common@0.2.6
  - @checkstack/signal-common@0.1.7

## 0.1.12

### Patch Changes

- Updated dependencies [869b4ab]
  - @checkstack/backend-api@0.8.0
  - @checkstack/auth-backend@0.4.8
  - @checkstack/queue-api@0.2.5

## 0.1.11

### Patch Changes

- Updated dependencies [3dd1914]
  - @checkstack/backend-api@0.7.0
  - @checkstack/auth-backend@0.4.7
  - @checkstack/queue-api@0.2.4

## 0.1.10

### Patch Changes

- Updated dependencies [f676e11]
- Updated dependencies [48c2080]
  - @checkstack/common@0.6.2
  - @checkstack/backend-api@0.6.0
  - @checkstack/auth-backend@0.4.6
  - @checkstack/auth-common@0.5.5
  - @checkstack/notification-common@0.2.5
  - @checkstack/signal-common@0.1.6
  - @checkstack/queue-api@0.2.3

## 0.1.9

### Patch Changes

- 0b9fc58: Fix workspace:\* protocol resolution in published packages

  Published packages now correctly have resolved dependency versions instead of `workspace:*` references. This is achieved by using `bun publish` which properly resolves workspace protocol references.

- Updated dependencies [0b9fc58]
  - @checkstack/auth-backend@0.4.5
  - @checkstack/auth-common@0.5.4
  - @checkstack/backend-api@0.5.2
  - @checkstack/common@0.6.1
  - @checkstack/notification-common@0.2.4
  - @checkstack/queue-api@0.2.2
  - @checkstack/signal-common@0.1.5

## 0.1.8

### Patch Changes

- Updated dependencies [db1f56f]
  - @checkstack/common@0.6.0
  - @checkstack/auth-backend@0.4.4
  - @checkstack/auth-common@0.5.3
  - @checkstack/backend-api@0.5.1
  - @checkstack/notification-common@0.2.3
  - @checkstack/signal-common@0.1.4
  - @checkstack/queue-api@0.2.1

## 0.1.7

### Patch Changes

- 66a3963: Update database types to use SafeDatabase

  - Updated all database type declarations from `NodePgDatabase` to `SafeDatabase` for compile-time safety

- Updated dependencies [2c0822d]
- Updated dependencies [66a3963]
- Updated dependencies [66a3963]
  - @checkstack/queue-api@0.2.0
  - @checkstack/auth-backend@0.4.3
  - @checkstack/backend-api@0.5.0

## 0.1.6

### Patch Changes

- Updated dependencies [8a87cd4]
- Updated dependencies [8a87cd4]
- Updated dependencies [8a87cd4]
  - @checkstack/auth-common@0.5.2
  - @checkstack/backend-api@0.4.1
  - @checkstack/common@0.5.0
  - @checkstack/auth-backend@0.4.2
  - @checkstack/queue-api@0.1.3
  - @checkstack/notification-common@0.2.2
  - @checkstack/signal-common@0.1.3

## 0.1.5

### Patch Changes

- Updated dependencies [83557c7]
- Updated dependencies [83557c7]
  - @checkstack/backend-api@0.4.0
  - @checkstack/common@0.4.0
  - @checkstack/auth-backend@0.4.1
  - @checkstack/queue-api@0.1.2
  - @checkstack/auth-common@0.5.1
  - @checkstack/notification-common@0.2.1
  - @checkstack/signal-common@0.1.2

## 0.1.4

### Patch Changes

- Updated dependencies [d94121b]
  - @checkstack/backend-api@0.3.3
  - @checkstack/auth-backend@0.4.0
  - @checkstack/auth-common@0.5.0
  - @checkstack/queue-api@0.1.1

## 0.1.3

### Patch Changes

- Updated dependencies [993d81a]
- Updated dependencies [df6ac7b]
  - @checkstack/auth-backend@0.3.0
  - @checkstack/auth-common@0.4.0

## 0.1.2

### Patch Changes

- Updated dependencies [180be38]
- Updated dependencies [7a23261]
  - @checkstack/queue-api@0.1.0
  - @checkstack/common@0.3.0
  - @checkstack/backend-api@0.3.2
  - @checkstack/auth-common@0.3.0
  - @checkstack/notification-common@0.2.0
  - @checkstack/auth-backend@0.2.2
  - @checkstack/signal-common@0.1.1

## 0.1.1

### Patch Changes

- Updated dependencies [9a27800]
  - @checkstack/queue-api@0.0.6
  - @checkstack/backend-api@0.3.1
  - @checkstack/auth-backend@0.2.1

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
- Updated dependencies [95eeec7]
- Updated dependencies [f533141]
- Updated dependencies [aa4a8ab]
  - @checkstack/auth-backend@0.2.0
  - @checkstack/auth-common@0.2.0
  - @checkstack/backend-api@0.3.0
  - @checkstack/common@0.2.0
  - @checkstack/notification-common@0.1.0
  - @checkstack/signal-common@0.1.0
  - @checkstack/queue-api@0.0.5

## 0.0.4

### Patch Changes

- Updated dependencies [97c5a6b]
- Updated dependencies [8e43507]
  - @checkstack/backend-api@0.2.0
  - @checkstack/auth-backend@0.1.0
  - @checkstack/auth-common@0.1.0
  - @checkstack/common@0.1.0
  - @checkstack/queue-api@0.0.4
  - @checkstack/notification-common@0.0.4
  - @checkstack/signal-common@0.0.4

## 0.0.3

### Patch Changes

- f5b1f49: Updated frontend URL environment variable from `VITE_FRONTEND_URL` to `BASE_URL` for consistency.
- Updated dependencies [f5b1f49]
- Updated dependencies [f5b1f49]
- Updated dependencies [f5b1f49]
- Updated dependencies [f5b1f49]
  - @checkstack/auth-backend@0.0.3
  - @checkstack/backend-api@0.1.0
  - @checkstack/common@0.0.3
  - @checkstack/queue-api@0.0.3
  - @checkstack/auth-common@0.0.3
  - @checkstack/notification-common@0.0.3
  - @checkstack/signal-common@0.0.3

## 0.0.2

### Patch Changes

- d20d274: Initial release of all @checkstack packages. Rebranded from Checkmate to Checkstack with new npm organization @checkstack and domain checkstack.dev.
- Updated dependencies [d20d274]
  - @checkstack/auth-backend@0.0.2
  - @checkstack/auth-common@0.0.2
  - @checkstack/backend-api@0.0.2
  - @checkstack/common@0.0.2
  - @checkstack/notification-common@0.0.2
  - @checkstack/queue-api@0.0.2
  - @checkstack/signal-common@0.0.2

## 0.1.2

### Patch Changes

- b4eb432: Fixed TypeScript generic contravariance issue in notification strategy registration.

  The `register` and `addStrategy` methods now use generic type parameters instead of `unknown`, allowing notification strategy plugins with typed OAuth configurations to be registered without compiler errors. This fixes contravariance issues where function parameters in `StrategyOAuthConfig<TConfig>` could not be assigned when `TConfig` was a specific type.

- Updated dependencies [b4eb432]
- Updated dependencies [a65e002]
- Updated dependencies [a65e002]
  - @checkstack/backend-api@1.1.0
  - @checkstack/common@0.2.0
  - @checkstack/auth-common@0.2.1
  - @checkstack/auth-backend@1.1.0
  - @checkstack/queue-api@1.0.1
  - @checkstack/notification-common@0.1.1
  - @checkstack/signal-common@0.1.1

## 0.1.1

### Patch Changes

- Updated dependencies [e26c08e]
  - @checkstack/auth-common@0.2.0
  - @checkstack/auth-backend@1.0.1

## 0.1.0

### Minor Changes

- b55fae6: Added realtime Signal Service for backend-to-frontend push notifications via WebSockets.

  ## New Packages

  - **@checkstack/signal-common**: Shared types including `Signal`, `SignalService`, `createSignal()`, and WebSocket protocol messages
  - **@checkstack/signal-backend**: `SignalServiceImpl` with EventBus integration and Bun WebSocket handler using native pub/sub
  - **@checkstack/signal-frontend**: React `SignalProvider` and `useSignal()` hook for consuming typed signals

  ## Changes

  - **@checkstack/backend-api**: Added `coreServices.signalService` reference for plugins to emit signals
  - **@checkstack/backend**: Integrated WebSocket server at `/api/signals/ws` with session-based authentication

  ## Usage

  Backend plugins can emit signals:

  ```typescript
  import { coreServices } from "@checkstack/backend-api";
  import { NOTIFICATION_RECEIVED } from "@checkstack/notification-common";

  const signalService = context.signalService;
  await signalService.sendToUser(NOTIFICATION_RECEIVED, userId, { ... });
  ```

  Frontend components subscribe to signals:

  ```tsx
  import { useSignal } from "@checkstack/signal-frontend";
  import { NOTIFICATION_RECEIVED } from "@checkstack/notification-common";

  useSignal(NOTIFICATION_RECEIVED, (payload) => {
    // Handle realtime notification
  });
  ```

- b354ab3: # Strategy Instructions Support & Telegram Notification Plugin

  ## Strategy Instructions Interface

  Added `adminInstructions` and `userInstructions` optional fields to the `NotificationStrategy` interface. These allow strategies to export markdown-formatted setup guides that are displayed in the configuration UI:

  - **`adminInstructions`**: Shown when admins configure platform-wide strategy settings (e.g., how to create API keys)
  - **`userInstructions`**: Shown when users configure their personal settings (e.g., how to link their account)

  ### Updated Components

  - `StrategyConfigCard` now accepts an `instructions` prop and renders it before config sections
  - `StrategyCard` passes `adminInstructions` to `StrategyConfigCard`
  - `UserChannelCard` renders `userInstructions` when users need to connect

  ## New Telegram Notification Plugin

  Added `@checkstack/notification-telegram-backend` plugin for sending notifications via Telegram:

  - Uses [grammY](https://grammy.dev/) framework for Telegram Bot API integration
  - Sends messages with MarkdownV2 formatting and inline keyboard buttons for actions
  - Includes comprehensive admin instructions for bot setup via @BotFather
  - Includes user instructions for account linking

  ### Configuration

  Admins need to configure a Telegram Bot Token obtained from @BotFather.

  ### User Linking

  The strategy uses `contactResolution: { type: "custom" }` for Telegram Login Widget integration. Full frontend integration for the Login Widget is pending future work.

### Patch Changes

- Updated dependencies [ffc28f6]
- Updated dependencies [e4d83fc]
- Updated dependencies [71275dd]
- Updated dependencies [ae19ff6]
- Updated dependencies [32f2535]
- Updated dependencies [b55fae6]
- Updated dependencies [b354ab3]
- Updated dependencies [8e889b4]
- Updated dependencies [81f3f85]
  - @checkstack/common@0.1.0
  - @checkstack/backend-api@1.0.0
  - @checkstack/auth-backend@1.0.0
  - @checkstack/auth-common@0.1.0
  - @checkstack/notification-common@0.1.0
  - @checkstack/queue-api@1.0.0
  - @checkstack/signal-common@0.1.0
