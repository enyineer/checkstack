# @checkstack/ai-common

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/secrets-common@1.0.1
  - @checkstack/tips-common@1.0.1

## 1.0.0

### Major Changes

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

- fe5dedc: Declare access with `defineResource` / `defineAccessRule`. The hand-listed `*AccessRules` arrays are gone; the `*Access` and `*ResourceTypes` exports keep their names and values, and every rule id and resource type string is unchanged.

  BREAKING CHANGES:

  - The `<plugin>AccessRules` array exports are removed from every listed package. Register the plugin's resource with `env.registerResource(<plugin>Resource)`, or pass `flattenAccessRules(<plugin>Access)` to `env.registerAccessRules` for plain rules.
  - The `isDefault` field on access rules is removed; use a `view` capability.

- fe5dedc: @checkstack/ai-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

  BREAKING CHANGES:

  - No longer exported, because no plugin used them: `AI_SKILL_TARGET_AI_ANALYZE`, `AI_SKILL_TARGET_CHAT`, `GetCapabilitySchemaInputSchema`, `GetScriptContextInputSchema`, `ListCapabilitiesInputSchema`, `humanizeKey`, `summarizeFieldType`.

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

- fe5dedc: A plugin can show its own logo without a core edit (H12).

  BREAKING CHANGES:

  - New `PluginIcon = IconName | { svg: string } | { url: string }`, `pluginIconSchema`, `sanitizeSvg({ svg })` and `isAllowedIconUrl({ url })` in `@checkstack/common`. `RegistryDefinition.icon`, `registryMetaDtoSchema.icon` and every registry, strategy, provider, kind, flow-node, problem-kind, AI tool and automation outcome `icon` field widen from the closed lucide/brand name (or a bare string) to `PluginIcon`; code that read these fields as an icon NAME must handle `{ svg }` / `{ url }` (render with `DynamicIcon`).
  - `DynamicIcon` (`@checkstack/ui`) now takes a `PluginIcon`; `{ svg }` is sanitized and rendered inline, `{ url }` as an `<img>`. `ActionCard`, `ConnectorTypePicker`, `ProviderCard` and `ProviderTypeIcon` icon props are `PluginIcon`.
  - The wire schema of the affected `icon` fields changed from a string to a string-or-object union; `api-snapshots` were regenerated with `--accept-breaking` (RC phase).

### Minor Changes

- fe5dedc: Tools are offered to a caller who could call the procedure through a team grant, matching the frontend gate. Adds `teamGate` to `AiTool`. The vestigial `ai.mcp.manage` rule is no longer registered.
- fe5dedc: `CapabilityRoleSchema` gains the `step` role, used by the automation capability catalog for built-in step kinds such as `find_artifact` and `close_artifact`.
- fe5dedc: Add `meta.docs` (summary, description, side effects, errors) to procedures so the API reference, OpenAPI document and SDK explain every endpoint.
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

- fe5dedc: The assistant asks before it tests something or takes something away.

  - Tools that contact an address you did not configure, or that run code the assistant wrote, are no longer "reads" that run without a question: trying a health check draft, testing a connection, a sign-in method, a phone provider or a telemetry source, probing a URL and testing a script now show a card in approve mode. The assistant reads the outcome after you approve and continues with your question.
  - A health check test that uses a stored secret, runs a script or tries a change to a saved check always needs your yes, also in auto mode.
  - Changes that delete data, take access away or install code always need your yes, for example replacing a user's roles, shortening how long data is kept, installing a plugin or a script package, and replacing a secret's value. They are not available to unattended AI actions or to MCP connections limited to "Create and change".
  - Plugin authors can mark single inputs of a tool this way with `destructiveWhen` on the `ai` metadata, built with `whenInput` from `@checkstack/common`; `aiCallEffect` gives the effect of one call. `defineSettings` accepts an `effect` for its update tool.
  - An AI action in an automation no longer has the "Probe a URL" tool.

- fe5dedc: The limits a user sets for a connected app now hold on every route, and an access token can no longer change the account it belongs to.

  - A connected app (OAuth / MCP) may use what your teams give you only as far as the scopes you granted cover it, and its write level (read-only, create and change, everything) applies on the RPC and REST routes as it does over MCP. The administrator's limit is applied on every call.
  - A connected app that was granted read access only can no longer be treated as allowed to write because it carries no write level.
  - Your sessions and your tokens can no longer be listed with an access token or by a connected app. The Backstage team sync and the confirmation of Backstage identity matches need a signed-in person too; the previews stay open.
  - Procedures that change sign-in credentials, the contact address, sessions, tokens, notification channels or the members of a team answer `403` to a personal access token or a connected app. Do these signed in to Checkstack. A script that manages team members needs an application (API key) with the right role. Personal access tokens work as before for everything else.
  - A connected app opens the MCP server, not the chat of the app, and gets no private live updates.

  For plugin authors: declare `interactiveOnly: true` on a procedure only the person themselves may call (`defineSettings` takes `updateInteractiveOnly`, a hand-written AI tool takes `interactiveOnly`). `context.auth` applies the limits of the token by itself. Code that asks the auth service directly calls `credentialCoversRule`, and an HTTP handler that writes calls `credentialAllowsEffect`, both from `@checkstack/backend-api`.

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

- fe5dedc: The assistant's confirm cards name records instead of showing their ids. This covers every write tool: a missing record, or one you may not read, reads "Unknown <thing>". Incidents are named by reference and title, also in pickers and team grants.

  A plugin can declare `ai.names` on a write procedure for id fields the platform cannot name by itself.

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

- fe5dedc: The assistant declares its own welcome-tour exemption for the Assistant memories and Assistant skills pages (`aiTourContribution`), instead of a central list in the tour guard.
- fe5dedc: The single-procedure AI write tools of catalog, incident, maintenance, healthcheck and automation (create/update/delete system, group, environment, incident, maintenance, health check, automation and so on) are now generated from each procedure's `ai` declaration instead of hand-written. Tool names and effects are unchanged (guarded by `scripts/fixtures/ai-tool-names.json`); the generated tools return the procedure's own output and take their access rules from the contract. Hand-written tools remain for the cross-procedure workflows (`healthcheck.propose`, `automation.propose`, `dashboards.propose`, ...). The workflow tools' names come from new typed `AiToolRef`s exported from `*-common` (`healthcheckAiTools`, `automationAiTools`, `dashboardsAiTools`, `logstreamAiTools`, `aiMemoryTools`). The scaffolded contract no longer sets `operationType`.
- fe5dedc: Finish outcome triggers and conditions: save-time target checks, explanations and AI parity.

  - Save-time RLAC: `createAutomation`, `updateAutomation`, `validateDefinition` and the AI propose / update dry runs reject every target id the caller cannot read or that does not exist, one issue per id with its path. An update tolerates an id that was deleted after it was saved. GitOps reconcile is trusted and skips the check.
  - `validateDefinition` returns non-blocking `warnings`: a target that matches no systems, `first` / `all` or a condition over more than 500 instances, and `all` over a large or volatile group.
  - New read procedure `listOutcomes` lists every outcome (including condition-only ones, flagged `conditionOnly`) with its labels, domain, entity kind, shape, target dimensions, params schema, behaviours, `supportsAggregate` and `supportsHeldSince`. `TriggerInfo.outcome` gains `supportsAggregate` and `supportsHeldSince`.
  - `searchTargetOptions` takes an optional `ids` list (up to 200) and names those ids as the caller sees them, leaving out unreadable or unknown ones. `previewTarget` dimension explanations carry the visible `names`.
  - `checkEvent` explains outcome triggers step by step (target membership with a reason, outcome edge, behaviour with holding / total and the latch state) in a new optional `outcome` block, and takes an optional `member` to build a realistic before / after change from a member's current state and last transition. `explainRun` shows the target, edge and behaviour of an outcome run.
  - Waits on an outcome condition are re-checked when target membership changes; team grant changes count as a `teams` membership change.
  - AI: `listCapabilities` emits `outcome_trigger` and `outcome_condition` entries with dimensions, behaviours, the condition label and a complete example; `getCapabilitySchema` returns the params schema and example. New "Targets and outcomes" guidance section. The propose card describes outcomes as sentences and appends warnings; the update card diffs each trigger's target and behaviour.
  - The template test harness accepts outcomes and target providers, so templates that use outcomes are validated.
  - ai-common: capability roles `outcome_trigger` / `outcome_condition` and optional `outcome` and `example` fields on capability entries.

- fe5dedc: Migrate to the single `Gate`, synthesized settings routes and typed route placement (route ids, paths and legacy redirects are unchanged; some settings pages gain a `:section` deep-link route).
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
- fe5dedc: System hub follow-ups.

  - Automations tab on the system page: the automations that acted on the system and their latest runs, linking to the run page. It reads `automation.listRunsForSystem` (post-filtered per automation, so team-scoped readers only see automations they can read) and is only shown when there is something to see.
  - Shared "add the first X" empty state for configurable hub tabs: `SystemTabMetadata.emptyState` (title, description and an `actionId` naming a `SystemActionsSlot` entry as the call to action, gated by that action's own access check). Health checks and SLOs declare it, so a manager never sees a blank tab.
  - Breadcrumb names the system's group (Systems > group > system; the first group by browse order) through the new `useBreadcrumbInsert` hook. (Not breaking, new in 1.0: `PageContextController` gained a required `setInsertedCrumbs`.)
  - `?kind=maintenance` on the Incidents tab scrolls to and focuses the Maintenance section.
  - The hub's banner status now comes from triage on the backend too: `catalog.getSystemSituation` uses the system's triage group status when the caller may read it (contributors keep per-environment statuses and stay in charge when triage has no opinion or is denied). `SystemHubPlatformClients` gained `triage`; `SituationStatusSource.read` now receives `clients` and may return `null`.
  - The Assistant receives a one-line situation summary (status, open incident, breaching SLOs) with the page subject (`PageSubject.summary`, `ChatPageSubject.summary`).

- fe5dedc: A skill of the assistant is created and edited on its own page with a save bar, a list of what is missing and a warning before unsaved text is lost. Its fields say what they do ("The text this skill puts in the message box."), and an emptied text is now really removed.

### Patch Changes

- fe5dedc: Real names instead of raw plugin ids in the access UI. A plugin's display name is now declared once as `title` on its metadata (`definePluginMetadata`) and flows through `defineCapabilities` (`CapabilityDefinition.pluginTitle`), `auth.getCapabilities` group titles, the Guest access page, the Access checker and AI output, so group headings read "Health checks" and "GitOps" instead of "Healthcheck" and "Gitops". Resource types get a `label` / `labelPlural` on their access rule pair (`accessPair(..., { label })`), served by `auth.getResourceKinds` (`labelPlural` is new and additive), so the team page lists "Health checks" instead of "Healthcheck (healthcheck)". `bun run check:capabilities` reports a plugin with capabilities but no title. The frontend keeps no label map.
- fe5dedc: AI tool offering follows the same team verdicts as the API: an `operate`-level tool is offered to a team Responder (not only to managers), and the docs index is regenerated for the team roles, inheritance and `auth.explainAccess` documentation.
- fe5dedc: Confirm cards show the fields a change clears.

  A field that is set to nothing (an empty role list, a cleared description) now appears as "None" instead of being left out. The cards for changing a user's roles and an application show the roles before and after.

- fe5dedc: Secrets you set through the assistant are no longer kept in readable form.

  The arguments of a proposed change are encrypted while the change waits for your click and removed once it is applied, fails or expires. The confirm card, the audit log and the stored conversation show a mask instead of the value. The upgrade removes the arguments of closed proposals from earlier versions, and the stored tool calls of chat turns that set a secret, a health check or an automation. The text of those turns stays. Which fields of a health check or an action are secrets is read from the plugin's own settings, whatever their names. A card still shows the name of every stored secret a call uses, also when other text stands next to it, so you see what you approve. The assistant can no longer save the mask itself as a value.

  Plugin authors: `maskAroundSecretReferences` and `splitSecretReferences` from `@checkstack/secrets-common` hide a value but keep its `${{ secrets.NAME }}` references. `registryConfig` takes `validatedByOwner` for a config your own procedure validates.

  What you type into the chat yourself is still stored as you typed it. A change that fails is now recorded as failed in the AI audit log.

- fe5dedc: Config forms show the "A value is stored" state for secrets at any depth: in groups, list items, record entries and variants. The state follows a list item that moves, and disappears where saving a blank field would not keep the secret. A record of secrets is edited with one masked field per entry instead of a JSON editor. The AI confirmation card hides a secret in every variant of a config.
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

- fe5dedc: The package has a README and a description on npm, and says whether plugin authors compile against it. CI reports a changed signature of every such package.
- fe5dedc: Systems and checks are up, degraded or down in every text. Triggers, conditions, activities, SLO texts, templates and the descriptions of check types no longer say "healthy" or "unhealthy". Stored values and ids are unchanged.

  The menu, the tabs and the links all say "Logs, metrics and traces".

- fe5dedc: An update changes only the fields it receives.

  Changing one setting of a log, metric or trace stream, an SLO, an anomaly rule, a health-check assignment, a status page theme, the script sandbox policy and several other settings through the API, the assistant or a form could reset fields the caller had not sent to their defaults. Every update now leaves an omitted field as it is, at every depth. Stored data is unchanged.

  For plugin authors: `partialUpdate(schema)`, `mergePartialUpdate({ schema, current, update })` and `wholeValue(schema)` in `@checkstack/common` build and apply an update input.

  BREAKING CHANGES:

  - `defineSettings` has no `update` mode any more: the update procedure always merges the fields it receives. Remove `update: "merge"` or `update: "replace"`.

- fe5dedc: Plain-language pass over automation, integrations, notifications, the assistant, on-call and voice, from the pre-release visual QA.

  - Phone providers (SIP, Twilio) and the OpenAI-compatible connection are grouped into sections with plain labels and help; protocol fields sit under "Advanced". Settings validation messages are plain sentences.
  - Notification channel setup shows the real Acknowledge button address with a Copy button instead of a plugin-id placeholder. Failed sends use one shared wording (`egressErrorText`), so a DNS or connection failure never reaches a person as `getaddrinfo ENOTFOUND`.
  - Email: the SMTP username is a plain field instead of a masked secret. A data migration (version 3) decrypts the stored username; nothing is lost. `@checkstack/backend-api` exports `withDecryptedField` for such migrations.
  - Automation run detail: readable timestamps, no `trigger.payload` or step-id jargon, a breadcrumb that names the automation. Editor summaries read as sentences.
  - On-call: unified timeline order and time format, readable time zones, clearer escalation labels, the page notification says "View on-call page" and never falls back to a raw system id.
  - Voice: call script preview describes steps in words, "step" replaces "node", settings sections are reachable through tabs.
  - Assistant: labeled change mode, a "Connect an AI provider" action when no connection exists, "Assistant skills" title.
  - American English throughout ("canceled", "organization", "behavior").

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
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/secrets-common@1.0.0
  - @checkstack/tips-common@1.0.0

## 0.8.0

### Minor Changes

- 422a2c4: Fix the MCP `ai_getDoc` tool failing with "Tool ai_getDoc has an output schema but did not return structured content" for long pages such as `user-guide/concepts/log-streams` (59 of 169 pages were affected). A result over the 12,000-character tool-result clamp was replaced by a truncation envelope, so the MCP server omitted `structuredContent` while still advertising an `outputSchema`, which strict MCP clients reject. `getDoc` now pages long content instead: it takes an optional `offset` and returns `offset`, `nextOffset` (while more follows) and `totalChars`, keeping every result under the clamp. A test reads every generated docs-index page through the MCP handler and the production clamp. The docs index is regenerated for the updated context-tools page.

## 0.7.0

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

### Patch Changes

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
  - @checkstack/common@0.25.0

## 0.6.9

### Patch Changes

- Updated dependencies [adeafe0]
  - @checkstack/common@0.24.1

## 0.6.8

### Patch Changes

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0

## 0.6.7

### Patch Changes

- Updated dependencies [6c8b36b]
  - @checkstack/common@0.23.0

## 0.6.6

### Patch Changes

- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
  - @checkstack/common@0.22.0

## 0.6.5

### Patch Changes

- Updated dependencies [c55d7c6]
  - @checkstack/common@0.21.0

## 0.6.4

### Patch Changes

- Updated dependencies [faf98f5]
  - @checkstack/common@0.20.0

## 0.6.3

### Patch Changes

- Updated dependencies [e430fbe]
- Updated dependencies [0d912a3]
  - @checkstack/common@0.19.0

## 0.6.2

### Patch Changes

- Updated dependencies [defb97b]
  - @checkstack/common@0.18.0

## 0.6.1

### Patch Changes

- 2e20792: Declare `sideEffects` (CSS-only) so bundlers can tree-shake these packages' barrel exports

  These packages now declare `"sideEffects": ["**/*.css"]` in their
  `package.json`. This lets a consuming bundle drop unused barrel re-exports
  instead of pulling a whole package's component graph when only one
  provider/hook is imported (e.g. importing `SessionProvider` no longer dragged an
  admin form). It is build metadata only - no runtime behavior change.

  - @checkstack/common@0.17.0

## 0.6.0

### Minor Changes

- 8cad340: Improve AI chat/agent steering, MCP conformance, doc grounding, and provider seams.

  - Tool feedback self-correction: a validation failure or duplicate tool call now surfaces as a thrown tool error (a distinct AI-SDK `tool-error` result part) instead of an ordinary success value, so the model is told the call failed and retries. Confirm cards remain success results and carry a structured `status: "awaiting_operator"`. The headless agent runner surfaces tool failures the same way instead of returning `{ error }` as data.
  - System prompts are now sectioned (clear `##` headings, blank-line separation) with the safety-critical access-scope and investigation rules near the top. The ~600-token automation-building playbook is no longer always-on: it loads only when an automation tool is in scope (or via the `automation-author` skill). Headless author overrides are wrapped in an `<author_instructions>` delimiter.
  - Model-family seam: connections may declare `modelFamily` (`anthropic` | `openai` | `generic`, default `generic`). The transport stays `@ai-sdk/openai-compatible` for every value; capable families get a lighter-touch prompt-calibration note. Per-turn volatile preambles (memory/skill/summary) now follow the stable base prompt for prompt-cache friendliness on caching-capable gateways.
  - MCP Streamable-HTTP conformance (spec `2025-06-18`): `tools/list` advertises `outputSchema` and `tools/call` returns `structuredContent` for tools that declare an output; `Mcp-Session-Id` is required and validated on post-initialize requests; the negotiated `protocolVersion` is echoed; cross-site `Origin` requests are refused.
  - Doc grounding relevance is now a corpus-size-stable relative signal (top-hit gap to the runner-up) instead of an absolute BM25 threshold. The per-read result clamp budget derives from the connection's `contextWindowTokens` instead of a hardcoded constant.
  - The topical pre-classifier round-trip can be disabled per connection (`disableTopicalClassifier`); the in-prompt off-topic decline then carries it.
  - Steering de-duplication: the "when to call this / pass a UUID, not a name" trigger guidance now lives only in the tool `description` (where it travels with the tool), and the chat system prompt's investigation section keeps only cross-tool strategy and the universal id-discipline rule, so the two can no longer drift.
  - Tool descriptions are now stable across permission modes: the per-mode note ("(auto-applied...)", "(requires human confirmation...)") is no longer appended to a tool's `description` at wire time. The conversation's mode is conveyed once by the system prompt's permission-mode line, keeping tool identity decoupled from conversation state.

### Patch Changes

- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
  - @checkstack/common@0.17.0

## 0.5.0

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

### Patch Changes

- Updated dependencies [d2077bd]
  - @checkstack/common@0.16.0

## 0.4.0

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

## 0.3.0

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

## 0.2.0

### Minor Changes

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

## 0.1.3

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

## 0.1.2

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1

## 0.1.1

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0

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

### Patch Changes

- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
  - @checkstack/common@0.13.0
