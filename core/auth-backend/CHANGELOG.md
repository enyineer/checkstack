# @checkstack/auth-backend

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/ai-backend-api@1.0.1
  - @checkstack/ai-common@1.0.1
  - @checkstack/auth-backend-api@1.0.1
  - @checkstack/auth-common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/cache-api@1.0.1
  - @checkstack/cache-utils@1.0.1
  - @checkstack/command-backend-api@1.0.1
  - @checkstack/notification-common@2.0.1
  - @checkstack/secrets-common@1.0.1
  - @checkstack/updates-backend-api@1.0.1
  - @checkstack/usage-reporting-backend-api@1.0.1

## 1.0.0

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

- fe5dedc: Sign-ins are never linked to an existing user by email. An LDAP, SAML or GitHub identity that is not connected yet but whose email belongs to an existing user creates an admin-approved link request (Settings > Organization > Teams and access > Link requests); users connect further sign-in methods themselves under Settings > Profile > Sign-in methods (OAuth via `linkSocial`, SAML via RelayState, LDAP via the connect form). Users an admin created who never signed in are connected on their first sign-in. Email addresses become verified when the identity provider asserts the stored address (never for `@ldap.local` placeholders), and admins can mark them verified (single and bulk). Approvals, denials, connects and verifications are recorded in an identity audit log. Disabling a sign-in strategy is refused when no administrator could sign in afterwards, and `bun run auth:break-glass` re-enables password login or approves a link request from the command line.

  BREAKING CHANGES:

  - `linkExistingAccountsByEmail` is removed from the LDAP (config v5) and SAML (config v4) strategy configs; stored configs are migrated and the field dropped.
  - `upsertExternalUser` no longer accepts `linkExistingAccountsByEmail` and fails with `FORBIDDEN` when it creates a link request. Pass `linkIntent` from a Connect and `emailIsPlaceholder` for a synthesized email; the output adds `linked`.
  - GitHub (better-auth) no longer links an OAuth account to an existing user implicitly.
  - `getEnabledStrategies` returns the new required field `supportsConnect`; `getUsers` returns `emailVerified` and `invitedPending`; `getCurrentUserProfile` returns `emailVerified` and `emailIsPlaceholder`.
  - `updateStrategy` fails with `PRECONDITION_FAILED` when disabling a strategy would lock every administrator out.
  - `AuthStrategy` gains an optional `supportsLinkIntent`.
  - `@checkstack/auth-ldap-backend` exports `ldapConfigV5` and `ldapStrategy` instead of `ldapConfigV4`; `@checkstack/auth-saml-backend` exports `samlConfigV4` and `samlStrategy` instead of `samlConfigV3`.

- fe5dedc: Every registry is built on the owned registry: duplicate ids throw naming both plugins, spoofed namespaces are rejected where contributors pass qualified ids (embed, status-page, command, problems, tips, dashboards), and an uninstalled plugin's contributions are removed.

  BREAKING CHANGES:

  - A duplicate registration now throws instead of overwriting or keeping the first (queue and cache backends, secret backends, storage adapters, auth strategies, readiness probes, satellite capabilities, status-page widgets, voice engines, AI system scope, health-state provider, template filters).
  - Integration providers implement `testConnection({ config })` and return `ConnectionTestOutcome`.
  - Registry classes take `{ ..., owner }` object arguments; the extension point handles are unchanged.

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

- fe5dedc: Plugin authoring gets typed registration helpers.

  New: `env.registerJob`, `env.registerWorker` (with a typed `enqueue`), `env.onUserDeleted`, `registerInit({ clients })` with `optional(...)`, `notFound` / `orThrow`, `meta.emits` with `emitsSignal`, and `createMockRpcClient` / `mockApi` / `mockClient` in `@checkstack/test-utils-backend`. Queue names, consumer groups, recurring-job keys, signal ids and hook ids are unchanged.

  BREAKING CHANGES:

  - `@checkstack/signal-common`: `createSignal` requires `scope` (`"plugin"` or `{ resourceKey }`). Add `scope: "plugin"` to keep today's behavior.
  - `@checkstack/frontend-api`: the `signals:` registry on `createFrontendPlugin` is removed. Invalidation derives from the `resourceKey` in the signal envelope; delete the registry.
  - `@checkstack/auth-backend`: `authHooks.userDeleted` is removed. Use `env.onUserDeleted(handler)`.
  - `@checkstack/automation-backend`: `ActionDefinition.requiredAccessRules` takes access rule objects instead of qualified id strings, and `connectionProviderId` is typed `<pluginId>.<providerId>`.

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

- fe5dedc: Harden account linking:

  - **Connect is bound to the browser that started it.** A link intent token alone links nothing. The strategy binds it with the new `bindLinkIntent` service procedure, which checks the starting browser's signed-in session, and passes the bound `{ token, binding }` to `upsertExternalUser`. SAML keeps the binding in an HttpOnly, Secure, SameSite=None cookie between `/saml/login` and the ACS, so SAML Connect needs HTTPS. A Connect never syncs directory roles or profile fields.
  - **Link approvals respect delegation.** `decideAccountLinkRequests` and `markEmailVerified` refuse (outcome `forbidden`) a target user who holds access rules the caller does not.
  - **Admin-set passwords are retired.** They are removed, with the user's other sessions signed out, when the user gains an external sign-in: an invite link, a Connect, or roles added by directory sync. A password the user changed themselves is kept, and each removal is audited as `admin-set-password-removed`.
  - **Email addresses are unique regardless of case.** A migration renames existing case-variant duplicates (audited as `email-deduplicated`) and adds a unique index on `lower(email)`. Lookups are case-insensitive.
  - **`auth.explainAccess` hides what the caller cannot read.** It no longer names objects or attached systems the caller cannot read.

  BREAKING CHANGES:

  - `upsertExternalUser.linkIntent` is now `{ token, binding }` instead of a token string. Call `bindLinkIntent` with the request's `Cookie` header first.
  - The outcome enums of `decideAccountLinkRequests` and `markEmailVerified` gain `forbidden`.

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

### Minor Changes

- fe5dedc: Roles hold capabilities. A role is a base preset (none, viewer, responder, editor) plus added and removed capabilities plus optional raw extra rules; its effective rules are computed from the in-code capability registry and cached on the shared auth cache. The Viewer, Responder, Editor and Admin presets are built in, read-only and computed live. New users, admin-created users and first-time external logins get Viewer (`DEFAULT_ROLE_ID`); the pre-1.0 `users` role is gone.

  Migration `0017_access_model_capabilities` renames the merged access-rule ids in role grants and the disabled-default markers (`auth.users.create.manage` to `auth.users.manage`, `auth.roles.{create,update,delete}.manage` to `auth.roles.manage`, `ai.skill-create.manage` to `ai.skill.manage`, `triage.acknowledgement.manage` to `triage.issues.operate`, `dependency.map.read` to `dependency.dependency.read`, `secrets.secret.use.manage` to `secrets.secret-reference.operate`, `notification.notification.send.manage` to `notification.notification.operate`). A one-time boot conversion (advisory lock plus a durable marker) then expresses every role as capabilities plus leftover rules without changing what it grants, replaces an uncustomized `users` role by Viewer (a customized one is kept as the custom role "Users"), and converts the Anonymous role exactly.

  New API (additive): `getCapabilities`, `previewRoleChange`, `createCustomRole`, `updateCustomRole`, `getReplacedRoles`; `getRoles` also returns `kind`, `basePreset`, `capabilities` and `extraRules`. `createRole` and `updateRole` are deprecated and keep working. New AI tool `auth.proposeRole` with "Designing roles" guidance. `@checkstack/auth-common` exports the role model (`resolveRoleCapabilities`, `validateRoleDraft`, `diffRoleAccess`, `holdsCapability`), the role id constants and `GUEST_ACCESS_PRESETS`. Role changes are checked against what the caller holds, a role you hold cannot be changed, and the last administrator cannot be demoted. The Roles page shows presets as built in and read-only.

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

- fe5dedc: The Access checker gives advice that fits who is asked about. Guests cannot hold roles, so for a guest it says to turn the capability on under Guest access (naming the guest goal that includes it) or that it is not guest-safe; roles are told to add the capability to themselves; users and applications are told to give a role that includes it, naming the preset at its level. Summaries use capability names ("Guest access does not include View incidents") instead of raw rule ids; the ids move to an additive `advanced` field on sources, blockers and options, shown under Advanced.
- fe5dedc: Real names instead of raw plugin ids in the access UI. A plugin's display name is now declared once as `title` on its metadata (`definePluginMetadata`) and flows through `defineCapabilities` (`CapabilityDefinition.pluginTitle`), `auth.getCapabilities` group titles, the Guest access page, the Access checker and AI output, so group headings read "Health checks" and "GitOps" instead of "Healthcheck" and "Gitops". Resource types get a `label` / `labelPlural` on their access rule pair (`accessPair(..., { label })`), served by `auth.getResourceKinds` (`labelPlural` is new and additive), so the team page lists "Health checks" instead of "Healthcheck (healthcheck)". `bun run check:capabilities` reports a plugin with capabilities but no title. The frontend keeps no label map.
- fe5dedc: Deleting an object no longer leaves team grants behind. A procedure declares `deletes: { resourceType, idParam | resultsKey }` in its contract metadata and `autoAuthMiddleware` releases the grants after the handler succeeds, for every caller (users, applications, other plugins) and for bulk deletes (only ids reported `deleted` or `notFound`). It is declared on the delete procedures of every team-scoped type (systems, groups, environments, incidents, maintenances, health checks, SLOs, dependencies, dashboards, status pages, automations, telemetry sources, trace/log/metric streams, secrets); a conformance test fails when one is forgotten. `AuthService.deleteObjectRelations` is added to the S2S auth interface (mocked in test utils, a no-op in the dev auth fake).

  The auth plugin also sweeps orphan grants at boot and every six hours under an advisory lock: only object types with a registered resolver are examined, only ids the owning plugin did not return are deleted, a resolver that is missing or throws never deletes anything, type-level grants and tuples younger than ten minutes are kept, and a second run finds nothing. Telemetry sources now register a resource resolver. `auth.resolveResourceNames` returns the unknown ids in an additive optional `missing` list, and the team page and the user access sheet show such a grant as "Deleted incident" (type-aware) with a remove button instead of a raw id.

- fe5dedc: The Teams list has a sortable Systems column: `auth.getTeams` returns an additive `systemCount` (systems the team looks after), computed for the whole list in one grouped query. The user access sheet says "Not in any team" (and "No roles") instead of an empty heading. The system header, rail, preview drawer and Systems table now say "Looked after by Test (Editor)" with the team's real role and use "Owned by" only for a team that holds the Owner role (`ownershipPhrase`); the owner badge on groups, environments and secrets follows the same wording.
- fe5dedc: Add `auth.myAccessibleTypes` (`{ action?: "read" | "manage", objectGrantsOnly?: boolean }`): the resource types the caller holds team grants on at a level, used by the `recordScoped` surface gate. `auth.myManageableTypes` keeps its v1 shape (no input). API snapshots for auth, dashboards and triage are regenerated.
- fe5dedc: Teams own systems and attached things follow. The relation store evaluates four team roles (viewer, responder, editor, owner) and honours registered inheritance edges everywhere access is decided: `check`, `listAccessibleObjectIds`, `listObjectsForTeams` (new optional `inheritedAction`), `hasAnyTypeGrant`, `myAccessibleTypes`, `myManageableTypes`, `listMyAccessibleResources`, `canCreate` (new optional `parentAction`) and the anonymous private-id set. Everything is computed set-based on read from the shared database with no pod-local cache; the per-type private-id cache is invalidated when a contributor reports a link change or a system's privacy changes. A private system makes what is attached only to private systems private. Sharing (`writeRelation`, `removeRelation`, `setObjectPublic`) now needs the Owner role (or the global manage rule), and making a team owner demotes the previous owner to editor. Creating a child of an inheriting type no longer requires an owning team.

  New API (additive): `explainAccess`, a read tool that explains why a user, application, guest, role or team can or cannot do something (capability, procedure or object action), with sources, blockers and the cheapest fix, plus the "Explaining and changing who can do what" AI guidance. `writeRelation` takes `responder`; relation outputs may return `responder`; `check`, `listAccessibleObjectIds`, `listMyAccessibleResources`, `hasAnyTypeGrant` and `myAccessibleTypes` accept `operate`. The Team access editors treat only Editor and Owner as able to manage.

- fe5dedc: API applications can be in a team, as the documentation always said. Open the team under **Settings > Organization > Teams and access > Teams** and choose one under **Applications**. The application, and automations that run as it, then have the team's access, on private systems too. New procedures: `addApplicationToTeam` and `removeApplicationFromTeam`; `getTeam` also returns `applications`.

  Only somebody who is in every team of an application (or an administrator) can change it, replace its secret or let an automation run as it. Creating an application now needs every permission of the default Applications role.

  BREAKING CHANGES:

  - `isApplicationBindable` also needs `appTeamIds` and `callerTeamIds`. Pass the `teamIds` of the application and of the caller.

- fe5dedc: Deleting a user or resetting a password ends every access at once.

  - A user can be deleted whatever they created. API applications they created keep working and move to the administrator who deleted the user; replace the secret of any application whose key that person may still know.
  - Deleting a user, signing out and resetting or changing a password take effect at once on every pod.
  - A password reset also revokes personal access tokens and disconnects AI tools.
  - People who sign in only through a provider such as LDAP, SAML or GitHub can no longer add a password with **Forgot password**, because it would outlive their account at the provider. Administrators can allow it with **Allow password for provider users** under **Settings > Organization > Sign-in > Registration**. Each password added this way is in the identity audit log.
  - A reset message that cannot be delivered no longer disturbs the backend; the error is logged.

- fe5dedc: LDAP sign-in recognizes people reliably.

  - A person is the same account however they write their name. The **Username attribute** setting now has an effect: its value identifies the person, without regard to letter case. Existing accounts are found and keep working.
  - A search filter that matches several people refuses the sign-in instead of trying the first one. If your filter is not unique, make it match a unique attribute.
  - With **Create users when they first sign in** switched off, somebody who already has an account can sign in even when their email address in the directory changed.
  - The limit on failed sign-ins (LDAP and email) also holds for attempts sent at the same moment. Custom sign-in plugins use `reserveLoginAttempt` and `releaseLoginAttempt` for this; the older procedures still work.
  - `upsertExternalUser` accepts `createIfMissing` and `previousAccountIds`.
  - A SAML response is accepted once in every server time zone.

- fe5dedc: Only an administrator can change the settings of an external sign-in method (LDAP, SAML, GitHub or another provider). Somebody with **Manage sign-in settings** can still switch methods on and off.

  Changing the LDAP server URL asks for the bind password again, for a connection test and for a save. A stored password is never sent to a server it was not entered for. The same password can be entered again, and a stored CA certificate is asked for too.

  An administrator can save a sign-in method again when its stored settings can no longer be read, for example after a changed encryption key. The secret has to be entered again.

- fe5dedc: Deleting a private system no longer makes what was attached to it visible. An incident, a maintenance, a health check or anything else that was private only through the system becomes private itself, and the teams of the system keep the role they had on it. If that cannot be stored, the system is not deleted.

  The same now happens when an edit takes something off its last system: a health check that is unassigned, a log, metric or trace stream that is unlinked, or a status page that stops showing any system stays private and keeps its teams. Switch off **Private** in its **Access** section to make it visible.

  A plugin that deletes an object other things are attached to calls the new service procedure `auth.keepChildrenPrivate` first. A plugin whose objects inherit access from a system calls `registration.beforeLinksChange({ id, parentIds })` before an edit that can remove a link.

- fe5dedc: Deleting an application lists what runs as it first (`auth.getApplicationUsage`,
  and `applicationUsageExtensionPoint` for plugins). An automation with an outcome
  trigger whose service account was deleted records a failed run instead of doing
  nothing.
- fe5dedc: Administrators can disable and enable user accounts. A disabled account cannot
  sign in by any method, and its sessions, API tokens and connected AI tools stop
  working at once. They can also see and revoke another user's API tokens. Both
  are recorded in the identity audit log. `getUsers` leaves disabled accounts out
  unless `includeDisabled` is set.
- fe5dedc: Add the service procedure `listUsersWithAccessRule({ accessRule, limit })`, which returns the ids of users whose roles grant an access rule. The problems platform uses it to notify admins about platform problems without a follow.
- fe5dedc: `createAuthRouter` accepts an optional `patStore` so the personal access token handlers can be tested with an in-memory store. Behavior is unchanged.
- fe5dedc: Personal access tokens and the GitOps to Secrets grant migration.

  - New `personal_access_token` table (migration). `Authorization: Bearer ckpat_<id>_<secret>` is accepted on the API and the MCP endpoint, independent of the MCP OAuth toggle. The token acts as its owner with the owner's live roles, rules and teams, so it never holds more than the owner does right now; expired and revoked tokens are rejected.
  - New procedures `createPersonalAccessToken` (excluded from AI exposure, refused when the request itself uses a PAT or an OAuth token), `listPersonalAccessTokens` and `revokePersonalAccessToken`. Create and revoke emit the `auth.personal-access-token.changed` audit hook.
  - Settings > Personal > API tokens descriptor (`apiTokensSettingsPage`).
  - Migration copies every role grant of `gitops.secret.read` / `gitops.secret.manage` to `secrets.secret.read` / `secrets.secret.manage`.
  - Principals authenticated by an OAuth access token are recognizable, so such a token cannot create another credential (`credential` on `RealUser`).

- fe5dedc: Emit a generic `auth.team-grants.changed` hook when a team's grants on objects change.

  - auth-common: new `authGrantHooks.teamGrantsChanged` (`{ teamIds, objectType?, objectIds }`).
  - auth-backend: `writeRelation`, `removeRelation`, `setOwner` and `deleteTeam` emit it after the write.
  - catalog-backend: subscribes (work-queue mode) and reports a `teams` target membership change for system and group grants, so automation outcome triggers and conditions targeting teams re-evaluate.

- fe5dedc: The AI analysis step now requires its service account to hold the permission to use the assistant.

  BREAKING CHANGES:

  - A service account that runs `automation.ai_analyze` needs `ai.chat.read`. Accounts of automations that already have such a step are given the role "AI steps in automations" during the upgrade. Give the permission to accounts you set up for this step from now on.
  - Saving an automation now refuses a step its service account may not run, as it already did for triggers.

- fe5dedc: Identity audit from another plugin (phase P2b).

  - `auth.recordIdentityAuditEvent` (service) appends one identity change to the durable audit trail, so a plugin that changes an identity through its own store (a Backstage admin-mapped link) shows up in `auth.getIdentityAuditLog` with everything else.
  - Two new audit actions: `channel-identity-vouched` and `channel-identity-disconnected`.

- fe5dedc: Add the service procedure `listUserIdentityFacts` (callable by the notification plugin only): pages through users with their email, whether it is verified or a directory placeholder, and their sign-in account ids per provider. Personal notification channels use it to match directory entries to people.
- fe5dedc: `checkstack-dev --as <admin|editor|viewer|guest>` runs the dev instance as a persona. `admin` stays the default (every access rule). `editor` and `viewer` are real seeded users (role, team, team grants) authorized by the production auth path, and `guest` is the anonymous caller, so a plugin is exercised the way a team-scoped or read-only user would see it. A dev-only badge in the frontend switches persona without a restart.

  The dev server also gets an embedded Postgres: with no `--db-url` / `DATABASE_URL` it starts Postgres 16 in `./.checkstack/dev-db` and prints the location (it never picks up a Postgres just because one answers on `localhost:5432`); a configured but unreachable database is an error. New flags `--embedded-db` and `--db-dir`. The dev server now always co-loads the auth and notification plugins (and can resolve the in-memory queue and cache providers, so scheduled jobs run in dev), resolves co-loaded plugins' own dependencies, and runs their migrations on a fresh database.

- fe5dedc: A plugin that was renamed keeps its data.

  `previousPluginIds` never worked: the plugin started with empty tables next to its old ones. The old tables, their migration history, the stored settings and what roles and teams were granted now move to the new id automatically, on the next start or when the new version is installed. Where an earlier version already created an empty set of tables, it is put aside and the old data is used. Nothing is dropped.

  If both the old and the new id hold data, nothing is changed and the plugin keeps running. Administrators see a banner with two buttons to choose which data to use; the other data stays in the database.

  For plugin authors: ids that other plugins store about yours (strategies, actions, source types, widgets) are not renamed. Keep them stable.

- fe5dedc: The AI dry run now validates the opaque plugin configs a contract carries. `integration.createConnection` / `updateConnection`, `notification.updateDeliveryStrategy`, `auth.updateStrategy` and `telemetry.createSource` / `updateSource` mark their config with `registryConfig`, and the owning backends contribute a validator through the new `configRegistryValidatorExtensionPoint` (`@checkstack/backend-api`). A drafted config is checked against the provider, strategy or source type schema before the confirm card, and every issue (unknown type, unknown field, wrong type, out-of-range value) comes back at once with its path and a fix. New exports: `integrationProviderRegistry`, `notificationStrategyRegistry`, `authStrategyRegistry`, `telemetrySourceTypeRegistry`.
- fe5dedc: Add `auth.pickResources`, the caller-scoped search behind every resource picker: resources of one type the caller may `read` or `manage` (global rule or team grant), searched by name a page at a time, plus the state of the ids already selected (a selection the caller can no longer see is reported as not accessible instead of disappearing). auth-frontend renders every `field.resource(...)` field with it, and contributes the users options list.

  BREAKING CHANGES:

  - `AUTH_USER_OPTIONS_RESOLVER` is now a `defineOptionsResolver` reference (id `auth.users`). Reference it in a schema as `"x-options-resolver": AUTH_USER_OPTIONS_RESOLVER.id` or `field.options(AUTH_USER_OPTIONS_RESOLVER)`.

- fe5dedc: Implement `enrichUserPrincipal` so platform plugins can re-validate a user's current access without a request principal.
- fe5dedc: Caller-scoped resource pickers for every editor.

  - `auth.pickResources` takes `excludeIds`: ids the form rules out (the edited object, what it already links) are never offered, and are left out on the server before paging so a page is never short.
  - New `ScopedResourcePicker`, `usePickResourcesSource` and `useResourceNames` in `@checkstack/auth-frontend`: the shared `ResourcePicker` over `auth.pickResources` (read or manage), and name resolution for ids a page already holds without loading every resource.
  - The Teams grant picker is now the shared `ResourcePicker` UI over the grant searches.
  - The role editor, its review dialog, team access, team grants, team and application dialogs show validation and save errors inline instead of in toasts.

- fe5dedc: Home's problem data names things a person can act on.

  - Anomalies: an unconfirmed ("suspicious") anomaly is no longer a triage issue; `getIssues` counts the systems that have one as `earlySignals: { systemCount, href }` (a new optional `earlySignals` on `TriageIssueSource`, matching the silent notification policy). A confirmed anomaly is ONE issue per health check and environment, titled from the metric ("Response time above normal", "3 metrics unusual") with the detail "observed 412 ms vs normal 300 ms", and `since` is when it started. Anomaly problem titles and summaries use the same human label (the stored problem key is unchanged).
  - `problemHref` on `TriageIssueDraft` / `TriageIssue`: the open problem page of an anomaly or a failing health check, looked up with ONE batched `findActiveMany` per read (new on `ProblemKindHandle`). The link is gated on the problem kind's rule (the anomaly feed rule, the health status rule) instead of `healthcheck.configuration.manage`, so read-only responders get a link.
  - `parseFieldPath` moves from `@checkstack/anomaly-frontend` to `@checkstack/anomaly-common`, with new helpers for units, direction and headlines.
  - Health-check issues always carry `since` (the failing-streak reader is now required; the open problem's start fills a gap).
  - Groups fall back to an editor team when no team owns the system and report `ownerSource: "owner" | "editor" | null`, in one batched read (`auth.getObjectOwners` gains `fallbackToEditors`, and each owner reports its `relation`).
  - `getIssues.outsideScope: { down, degraded } | null` counts the readable systems that are Down or Degraded outside the requested scope.
  - Severity `info` is "Watch" in every description and doc.

- fe5dedc: Adopt the `instanceAccess` union and the `listFilter` read scope.

  Every list and search that used the `listKey` post-filter (34 endpoints) now applies the caller's read scope inside its query, so pages and totals count only readable rows. Health-check and dependency bulk reads keyed by system id (`getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHeartbeat`, `getBulkSystemHealthMatrix`, `getBulkWarnings`) now authorize on `catalog.system` read instead of a type nobody holds grants on, so team-scoped callers see their systems. Redundant `registerAccessRules` calls are gone (the router registers the rules its contract uses). The scaffold templates use the new API. Rule ids and persisted grants are unchanged.

- fe5dedc: Team channels reach parity with personal channels.

  - Edit a team channel in place (name, address, schedule). A changed address is unverified at once and a fresh code is sent to it, exactly like a new channel; secret fields left blank keep the stored value. `updateTeamChannel` now returns `{ code? }`.
  - Each team channel has its own schedule: instant, hourly or daily digest, and quiet hours with a critical bypass. Held alerts reuse the personal digest machinery (`notification_digest_items`, the same flush job and decision).
  - Alerts that offer an Acknowledge button carry it to team channels whose type supports buttons. A click acts as the Checkstack user linked to the clicking chat account; an unlinked click gets a link code bound to (and rate-limited per) the clicker, never per channel.
  - Team members who are not managers see the Channels and Following cards read-only. `getTeamChannelAccess` returns `canView` next to `canManage`; `auth.isManagerOfTeam` returns `isMember`.
  - The external-audience fan-out of `notifyFollowers` (status page email subscribers) is deduplicated by idempotency key across pods (`notification_audience_dispatches`).
  - `notification.proposeTeamChannel` accepts a `schedule` and keeps blank secrets on an edit.

- fe5dedc: Let the owner of an existing account approve a link request themselves with a code.

  When a new LDAP, SAML or GitHub sign-in matches an existing user's email, the "Waiting for approval" page offers "Send me a code". It does so only if that account has a confirmed channel: a verified email that is not a placeholder, or a linked chat account. The code is never sent to an address the identity provider asserted.

  Entering the code in the same browser:

  - connects the sign-in;
  - signs the user in;
  - marks the request approved by `owner`;
  - writes a `link-request-approved-by-owner` identity audit event.

  The browser is identified by the HttpOnly `checkstack_link_flow` cookie, which lasts 30 minutes. Codes come from the platform verification service (purpose `auth.link-identity`): they last 10 minutes and get the service's attempt lock and request limits.

  Every code message offers "This wasn't me" (`/auth/link-requests/:requestId/not-me`). It denies the request, voids the code and records a `link-request-reported-not-me` audit event. Without a confirmed channel, the request waits for an administrator as before.

  Also added:

  - Anonymous procedures `getPendingLinkByCode`, `sendLinkCode` and `confirmLinkCode`, identified only by the flow cookie.
  - `getMyLinkRequest` and `reportLinkRequestNotMe`, open only to the user the request targets.
  - Table `auth_account_link_flows`, which stores only hashed tokens.
  - Extension point `linkCodeChannelExtensionPoint` in `@checkstack/auth-backend`, through which notification channels are contributed.
  - `linkPendingResponse`, for auth strategies.

  BREAKING CHANGES:

  - `upsertExternalUser` (service) now returns a union on `outcome`:
    - `{ outcome: "signed-in", userId, created, linked }`, or
    - `{ outcome: "link-pending", linkFlowToken }`.
  - A pending link request no longer throws `FORBIDDEN`. Answer it with `linkPendingResponse({ linkFlowToken, baseUrl })` from `@checkstack/auth-backend`, and do not create a session.
  - A denied request still fails with `FORBIDDEN`.

- fe5dedc: MCP write tools are chosen per connection. The admin `writeTools` setting of `ai.mcp-oauth` is now a CEILING (the most any connection may change); on the OAuth consent screen the user picks the level for that one connection, from the levels at or below the ceiling, defaulting to `none` (read-only). The choice is stored with the grant as a write-level scope (`checkstack:write:none`, `checkstack:write:safe`, or `checkstack:write`) and enforced by the MCP server as `min(choice, ceiling)` on tool listing and tool calls. A token issued before this change carries no level scope, reads as `all`, and keeps its previous, ceiling-capped level. `getMcpConnectionInfo` now also returns `writeToolsCeiling`.
- fe5dedc: Add the service-to-service auth procedures `listObjectsForTeams` (object ids a set of teams holds a viewer, editor or owner relation on) and `getObjectOwners` (owning teams per object), both read from the existing `relation_tuple` store. catalog-backend uses them to contribute the triage "My teams" scope (systems my teams own or edit) and the triage system directory (system names, links and owning team).

  State and scale: both procedures query the shared relation-tuple table; nothing is cached pod-locally.

- fe5dedc: Personal and organization settings pages for auth, secrets and appearance.

  - Auth: Profile and API tokens (Personal), Teams and access (Teams, Users, Roles, API keys tabs) and Sign-in (strategies, registration, MCP server) (Organization). `/auth/settings?tab=*` redirects to the matching section via `authLegacyRedirects`.
  - Secrets: one list with used-by chips, owner team, rotation status with a due filter (`?filter=`), a used-by filter (`?usedBy=`), mark rotated, rotation policy, and delete that lists the references and asks before force-deleting a secret still in use.
  - Appearance (`/settings/appearance`): theme, density and motion; the tips plugin contributes "Show tips again".

  Upgrade notes (not a breaking change to any package API):

  - `AuthSettingsPage` and `TeamsPage` were replaced by `AccessSettingsPage` and `SignInSettingsPage`; the theme and tips user-menu toggle items were removed in favour of the Appearance page.

- fe5dedc: Sentence-case the backend-registered display names that users see: automation trigger, action and event names ("Create incident", "System created"), health-check strategy, collector and chart metric names ("Avg response time"), access-rule descriptions, notification group titles and email action labels. The fallback label for an unannotated collector field is sentence case too. The public status page hero and status rows show the status as glyph plus word instead of a coloured stripe or tinted fill. A new unit test (`scripts/check-display-name-case.test.ts`) fails when a backend registers a Title Case display name.

  Upgrade notes (not a breaking change to any package API):

  - display text only; ids, keys and stored values are unchanged. Anything that matches on the old display text (for example automation action names such as "Create Incident", collector names or chart labels) must use the sentence-case text.

- fe5dedc: Sentence-case the remaining Title Case UI labels (dialog titles, buttons, form labels, card titles, assertion operators, command palette titles, notification action labels, health-check strategy names for log, metric and trace streams) and update the docs, e2e specs and unit tests that match on them. The Satellites settings section is titled "Satellites" instead of "Fleet". Check-location wording is consistent ("location", not "vantage point"). The status-model docs list the values that stay neutral (plugin runtime and core, queue pending, audit moderate and low, announcement scheduled and expired, info and monitoring). The leftover grey-stripe comments are removed.

  BREAKING CHANGES:

  - `@checkstack/ui` no longer exports `neutralToneStyle` (it was unused and carried the grey `bg-border` accent stripe class). The health-check strategy display names are now "Log stream", "Metric stream" and "Trace stream".

- fe5dedc: Adopts the required plugin titles, access rule labels, automation categories, collector instance nouns and required problem stories (see the BREAKING CHANGES changeset `problem-story-required-names`): every plugin declares a title, a resource label and (where it contributes problems) a story on each bad report, and health-check stories name their entries in the collector's own noun. Stream health checks link to their stream from the problem story.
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

- fe5dedc: An optional secret that was never saved no longer reads as "stored" on an edit page. Each read view now lists the secret fields that really hold a value, and only those are kept when a secret input is left blank. `@checkstack/backend-api` exports `storedSecretFieldsOf`.

  Contract additions: `storedSecretFields` is a new field on the integration connection view, on `getDeliveryStrategies`, on `getStrategies` (sign-in methods) and on the storage adapter info; `storedAddressSecretFields` is new and required on a team channel.

- fe5dedc: A new installation starts with registration off: only administrators create accounts until one turns it on under Settings > Organization > Sign-in > Registration. This also covers the first sign-in through GitHub, LDAP or SAML, and the setup page of such a method says so.

  An installation that already has users and never saved the setting keeps it on. The first start stores that, so an upgrade changes nothing.

  BREAKING CHANGES:

  - The default of `registrationSettings` is `{ allowRegistration: false }`. Automated setups of a new installation that rely on open sign-up call `auth.setRegistrationStatus` first.

- fe5dedc: Remove the deprecated flat-rule-list role procedures from the auth v1 contract before 1.0.0 freezes it.

  BREAKING CHANGES:

  - `auth.createRole` is removed from `authContract` (REST, oRPC, SDK and AI tools). Use `createCustomRole` (`basePreset`, `addedCapabilities`, `removedCapabilities`, `extraRules`).
  - `auth.updateRole` is removed from `authContract`. Use `updateCustomRole`.

- fe5dedc: Every AI tool now has a REQUIRED, plugin-written human title, and the platform no longer guesses a tool's name from its id.

  `ai.title` is required on every contract `ai` exposure (`AiReadTool` and `AiWriteTool`), `AiTool.title` and `AiToolDescriptor.title` are required, and every shipped tool (638 projected from contracts, 33 hand-authored) now names itself ("List systems", "Search documentation", "Propose a health check"). The chat status line, the confirm and applied cards and the MCP `title` show it. The chat resolves titles through the new `getToolTitles` read, and a tool the registry no longer knows (an old stored conversation) shows as "Unknown tool", never its id. Stored conversations still render.

  `bun run check:ai-surface` and `scripts/display-name-required.test.ts` now fail on a tool with an empty title, a title that is just the id (or the id read as words), an identifier-looking title, or a title another tool already uses.

  BREAKING CHANGES:

  - `title` is required on `ai: { effect, ... }` (read, mutate and destructive tools) in every contract, on `AiTool` / `RegisteredAiTool`, and on `AiToolDescriptor`.
  - `defineSettings({ ai })` takes `{ get: { title, description }, update: { title, description } }` instead of two description strings.
  - ai-backend: `humanizeToolName` is removed; `describeMcpTool` uses the tool's own title.
  - ai-frontend: the id-to-label tables (`toolActivityLabel`, `KNOWN_LABELS`, `ACTION_VERBS`) are removed; `ConfirmCardView` and `AppliedCardView` take a required `toolTitle`.
  - ai-common: new `getToolTitles` RPC (`ai.chat.use`).

- fe5dedc: People who may respond to a team's systems now find those systems when they report an incident. The form offered only systems they could manage, although saving accepts both.

  `auth.pickResources` and `ScopedResourcePicker` accept `action: "operate"`.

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

- fe5dedc: Settings show only what you can change. Organization and Platform settings pages (Teams and access, Secrets, Integrations, GitOps, Telemetry and its stream sections, Queue and cache, Plugins, Satellites, Script packages) now appear in the settings menu, settings search, the command palette, `command.findSettings`, the sidebar and the route guard only for a person who can change something on them: the manage-level rule (or `operate` for a GitOps sync) or a team capability (owner, editor or creator grant, team manager). Read-only callers such as a Viewer no longer see them, and every signed-in user no longer sees Secrets. Opening such a URL shows the standard "Access denied" state with one line saying who can change it, derived from the gate. Read rules and read procedures are unchanged, so secret pickers, integration pickers and sync status keep working.

  - `@checkstack/common`: new `managesAnyTeam` gate clause and principal fact, and `auditSettingsChangeGates` (run by `bun run check:manage-capabilities`) that fails on a read-level, member-level or open gate on an Organization or Platform section.
  - `@checkstack/auth-common`: `getMyAccessRules` also returns `managesAnyTeam`, `getMyTeams` also returns `managedTeams`, and a new service-only `isTeamManager` procedure lets the command palette and agents use the same team-manager gate. Teams and access is gated on managing a team instead of membership. Profile gains a read-only "Your teams" section listing the person's teams and role in each.
  - `@checkstack/command-backend`: the settings principal includes `managesAnyTeam` so `findSettings` and palette settings results match the UI.
  - `@checkstack/frontend-api`: `NavVisibilityContext` and `isNavEntryVisible` carry `managesAnyTeam`.
  - Welcome tour: telemetry and GitOps steps that opened a settings page are now offered at the level that can change it.
  - `@checkstack/common`: `describeWhoCanChange` and `describeWhoCanChangeRoute` derive that line from a settings gate or a route guard (global rule, team capability or procedure gate).
  - `@checkstack/ui`: `AccessDenied` takes an optional `hint` line; new stories for `SchemaTree`, `TimeZoneBoundary`, `CaptionWithDelimiters` and the hinted denied state.

- fe5dedc: Sign-in methods get a setup page each. Settings > Sign-in > Sign-in strategies is now a list of compact rows (icon, name, Enabled / Disabled / Not configured badge, how many accounts signed in with it, and a Set up or Edit link) instead of expandable cards with long inline forms. Each method opens `/settings/sign-in/strategy/<id>`, built on the shared connector setup kit: a collapsible "Before you start" section with the method's setup steps and the URLs to register at the identity provider (GitHub callback URL, SAML ACS and metadata URLs) with copy buttons, the method's settings in sections, a Test section and a Status switch that explains a disabled method cannot be used to sign in. Saving still refuses a change that would leave no administrator with a working sign-in method, and says so in full next to the Status switch.

  - `@checkstack/auth-common`: new `auth.testStrategy({ id, config? })` procedure returning `{ ok, message, details?, durationMs? }`. It tests a DRAFT configuration without saving it (a blank secret uses the stored one) and has the same authorization as `auth.updateStrategy` (`auth.strategies` manage, global). `auth.getStrategies` now also returns `userCount` (one grouped query), `setupUrls` and `testable` per strategy. New settings sub-route `strategyEdit`.
  - `@checkstack/backend-api`: `AuthStrategy` gains optional `test({ config })` (check a draft against the real system; resolve `ok: false` for a transport or handshake failure) and `setupUrls({ baseUrl })` (the URLs to register at the identity provider), plus the `AuthStrategyTestResult` and `AuthStrategySetupUrl` types.
  - `@checkstack/auth-ldap-backend`: the test connects, binds with the service account and runs the user search once, reporting how many entries matched (never their data). Entry point: `testLdapConfig`.
  - `@checkstack/auth-saml-backend`: the test fetches the IdP metadata URL fresh (or parses the pasted metadata, or checks the manual URL and certificate) and reports the entity ID and signing certificate expiry; an expired certificate fails. The ACS URL now comes from one shared helper used by the sign-in and the setup page. Entry point: `testSamlConfig`.
  - `@checkstack/auth-github-backend`: the test checks the client ID and secret format only and says so (GitHub cannot verify them without a sign-in). Entry point: `testGithubConfig`.
  - `@checkstack/ui`: `useConnectorSetup` / `ConnectorSetupLayout` accept `leadSections` and a `lead` slot for sections that come before the schema's (such as "Before you start").
  - `@checkstack/auth-frontend`: the old expandable `AuthStrategyCard` is removed. It was an internal component, not part of the package's public API.

- fe5dedc: The SLO health check picker offers only the checks assigned to the picked system.

  - `field.resource` takes `within: "<sibling field>"`: the picker then lists only the children of the resource picked in that field, through the type's inheritance edge, and nothing until one is picked. `defineForm` rejects a `within` that names an unknown field or the field itself.
  - `auth.pickResources` accepts an optional `withinParentIds` input that narrows the caller-scoped result to the children of those parents.
  - `ScopedResourcePicker` takes a `withinParentIds` prop.
  - `slo.createObjective` and the SLO GitOps kind reject a health check that is not assigned to the objective's system with a clear error. Before, any check id was accepted.

- fe5dedc: Team read checks for notification delivery. `auth.filterTeamReadable` returns the objects a team can read through its grants, inherited links and public objects (never through one of its members), and `auth.filterTeamsVouchedByManagers` returns the teams with a current manager who holds a rule. `auth.isManagerOfTeam` also returns the team's name. Results are cached on the shared cache and invalidated on every grant, membership and role change.
- fe5dedc: Add `getTeamCoverage` (what a team inherits through its systems) and `searchShareableResources` (type-ahead over resources the caller may share) to the auth contract, for the team page and the system Access section. Both are additive.
- fe5dedc: The last administrator can no longer be deleted or lose the Admin role, whoever it is. The server checks it in the same transaction as the change, so two requests at the same time cannot remove both of the last two.

  The texts of roles, access answers and the API reference say "for everyone whose role allows it" instead of "global permission", and `aiToolsSettingsPage` describes the new settings page "AI tools".

- fe5dedc: A sign-in method itself decides whether it is set up, like a notification channel does. A strategy can declare `isConfigured({ config })`, and `auth.getStrategies` returns the answer as `configured`. The list of sign-in methods no longer guesses from the filled-in fields: LDAP with only its example server, SAML without an identity provider and GitHub without its app count as "Not set up", even when they are switched on.

  Refused LDAP sign-ins now say "Username or password is not right." and the setup and sign-up refusals of the server say what to do next.

- fe5dedc: Contribute opt-in usage reporting metrics (bucketed sizes, health checks by strategy, incidents opened, automation runs, AI tool calls by tool name) through `usageMetricsExtensionPoint`. `backend-api` gains `coreServices.platformInfo` and an unhandled-error listener the backend notifies on genuine 500s; the backend registers the platform info service. Everything is inert unless a platform admin opts in.

  State and scale: counters live in Postgres (usage-reporting-backend), written write-behind in batches; one report per cluster per day from a scheduled queue job.

  Only first-party identifiers leave the installation: counter keys, gauge labels, page ids and error fingerprints that name a third-party plugin are dropped or folded into `other` / `third_party` / `unknown`, error classes are reduced to an allowlist, and `platformInfo.listLoadedPlugins` now returns both backend and frontend plugin rows (`type`). The report schema is versioned (`usageReportSchemas`) so the ingest Worker keeps accepting older versions, `basic.version`, runtime and infrastructure fields are strictly validated, and the unmeasured `nodes` field is removed. The consent level can no longer be changed by an AI agent.

- fe5dedc: `myAccessibleTypes` takes an optional `actions` list and returns `byAction`, so the tour reads every action in one request instead of three.
- fe5dedc: **What visitors can open is what the Visitors page says, and "Nothing" closes it for good.**

  - The public defaults (published status pages, public dashboards, wall screens) apply until an administrator saves a choice for visitors. From then on no start, upgrade or newly installed plugin opens anything else. `role.access_chosen_at` records it (new migration); instances whose administrator had taken a default away, or had given visitors a permission, count as chosen.
  - While nobody has chosen, the public default of a plugin installed at runtime opens at once instead of at the next start.
  - The preview of a role change names what single access rules open, so taking a default away is listed as lost and granting its permission is not listed as gained.
  - Nobody gains or loses access through the upgrade.

  State: the choice lives in the `role` table and is read under a row lock, so every pod decides the same.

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

- fe5dedc: A connected app can change things with only the rules it names. It asks for `checkstack:level:safe` or
  `checkstack:level:all` together with its rules (for example `catalog.system.manage`). Before, every level that allowed
  changes also stood for every rule, so an app that asked for a few rules only got a read-only connection. The consent
  page and the list of connected apps say that such an app is limited to what it named.

### Patch Changes

- fe5dedc: Every hand-written copy of the access-rule check now uses the shared `isRuleGranted`, so holding a higher level of a rule (for example `foo.bar.manage`) satisfies the lower ones (`foo.bar.read`) everywhere: delegation and service-account bind checks (a caller holding `x.manage` may hand out `x.read`), command search and guest commands, automation run-as checks, health check, secrets, dashboards, telemetry sink, navigation, usage-reporting and notification-strategy gates.
- fe5dedc: Remove a contribution in one way, and infer config types everywhere

  The platform removes what a plugin contributed when the plugin leaves, so a plugin has nothing to clean up. `authStrategyExtensionPoint` and `telemetrySourceExtensionPoint` now infer the config type from the definition, so `config` is typed inside its methods.

  BREAKING CHANGES:

  - `register` of an extension point returns nothing. The `dispose()` of health check strategies, collectors and templates, the function `deriveTap` returned, and `unregister` of public hosts, public paths and pinned artifacts are removed.
  - `SecretBackend` has no `config`: nothing ever read it. A backend describes its settings in `connection`.

- fe5dedc: The assistant asks before it tests something or takes something away.

  - Tools that contact an address you did not configure, or that run code the assistant wrote, are no longer "reads" that run without a question: trying a health check draft, testing a connection, a sign-in method, a phone provider or a telemetry source, probing a URL and testing a script now show a card in approve mode. The assistant reads the outcome after you approve and continues with your question.
  - A health check test that uses a stored secret, runs a script or tries a change to a saved check always needs your yes, also in auto mode.
  - Changes that delete data, take access away or install code always need your yes, for example replacing a user's roles, shortening how long data is kept, installing a plugin or a script package, and replacing a secret's value. They are not available to unattended AI actions or to MCP connections limited to "Create and change".
  - Plugin authors can mark single inputs of a tool this way with `destructiveWhen` on the `ai` metadata, built with `whenInput` from `@checkstack/common`; `aiCallEffect` gives the effect of one call. `defineSettings` accepts an `effect` for its update tool.
  - An AI action in an automation no longer has the "Probe a URL" tool.

- fe5dedc: Permissions and pickers stay complete.

  - A plugin that does not load at one start no longer loses the detailed permissions that roles were given for it. They are only removed when the plugin is uninstalled, and the role can still be edited meanwhile without losing them.
  - Pickers for systems, health checks and other things show every entry exactly once when you load more, also beyond 500 entries.

- fe5dedc: Connecting an AI tool grants exactly what the approval page shows.

  - **Allow** is available once the page knows what the connection may change. A read-only connection no longer holds permissions to change things, and the page lists what the app gets instead of what it asked for.
  - An approval that does not name what it allows is refused, and a connection that holds no write level is read-only. An app connected before write levels existed that was granted single permissions by name has to be connected again to change things.
  - Apps can only be added through the registration that administrators control.
  - AI tools can no longer be turned on with a plain `http://` address that is not this machine; the message says which address to change. An installation that has them on already starts normally again and logs why AI tools cannot connect.

- fe5dedc: Sign-in limits count each person separately.

  - Without a reverse proxy, limits use the address the connection comes from, so people no longer share one counter and lock each other out.
  - In production, Checkstack logs a warning while `CHECKSTACK_TRUSTED_PROXY_HOPS` is not set. Set it to the number of your reverse proxies.

- fe5dedc: Checkstack now works in UTC on every database connection. On a PostgreSQL server with another time zone, stored times were off by the server's offset: checks could pause after a restart, new runs were missing from history, and limits counted the wrong window. Times stored before this version are not rewritten.

  Losing a database connection, for example when PostgreSQL restarts, no longer ends the process. The work in progress fails and the next query uses a new connection.

- fe5dedc: Signing out a session or signing out everywhere now also ends its live connection at once, so private notifications no longer reach that device. Connections are also checked every two minutes, which covers expired sessions and deleted accounts.

  New hook `coreHooks.signInsRevoked`.

- fe5dedc: The limits a user sets for a connected app now hold on every route, and an access token can no longer change the account it belongs to.

  - A connected app (OAuth / MCP) may use what your teams give you only as far as the scopes you granted cover it, and its write level (read-only, create and change, everything) applies on the RPC and REST routes as it does over MCP. The administrator's limit is applied on every call.
  - A connected app that was granted read access only can no longer be treated as allowed to write because it carries no write level.
  - Your sessions and your tokens can no longer be listed with an access token or by a connected app. The Backstage team sync and the confirmation of Backstage identity matches need a signed-in person too; the previews stay open.
  - Procedures that change sign-in credentials, the contact address, sessions, tokens, notification channels or the members of a team answer `403` to a personal access token or a connected app. Do these signed in to Checkstack. A script that manages team members needs an application (API key) with the right role. Personal access tokens work as before for everything else.
  - A connected app opens the MCP server, not the chat of the app, and gets no private live updates.

  For plugin authors: declare `interactiveOnly: true` on a procedure only the person themselves may call (`defineSettings` takes `updateInteractiveOnly`, a hand-written AI tool takes `interactiveOnly`). `context.auth` applies the limits of the token by itself. Code that asks the auth service directly calls `credentialCoversRule`, and an HTTP handler that writes calls `credentialAllowsEffect`, both from `@checkstack/backend-api`.

- fe5dedc: A private resource always keeps a team that can open it. Deleting a team, or removing it from a resource, is refused while it is the only team that can open something private, and the message names what would be lost. Give another team access, or make it visible to everyone, and try again. Removing the last team in the **Access** section of a resource still ends its privacy first. If the team cannot be removed after that, the resource is private again.
- fe5dedc: A session ends when its browser is no longer used. The check of an open connection and ordinary API calls extended the session without telling the browser, so the session of a forgotten tab never ended and the sign-in cookie of an active one was not renewed. Loading a page or returning to the tab now renews both together.
- fe5dedc: The search for resources you can share with a team also finds a match that comes after many you may not share.
- fe5dedc: Direct messages respect the channels and quiet hours of the person.

  - A direct message no longer goes to a channel the person switched off.
  - The automation steps "Send notification" and "Notify user" also keep to the person's quiet hours and digests, as their help text already said. A message that waits counts as delivered and is marked `held` in the result.
  - A password reset link only goes to the email address of the account and to channels the person confirmed as theirs, not to an address that was typed in.
  - One channel with broken settings no longer stops the message on the other channels.
  - Personal channel settings are checked when they are saved.

  For plugin authors: `sendTransactional` takes `delivery`: `direct` (default), `scheduled` or `account`.

- fe5dedc: Sign-in and access fixes: directory roles and the takeover of a bootstrap
  account are applied together, "Update users whenever they sign in" also updates
  the email address, API applications see their own permissions, rules that
  plugins register after start are valid OAuth scopes, old rate limit counters are
  removed, and permission explanations consider the create grant.
- fe5dedc: Team grants and roles stay consistent. Two changes to one team's role at the
  same time leave one role, an object keeps one owner, a grant for a team that
  does not exist is refused, and `writeRelation`, `removeRelation` and
  `setObjectPublic` no longer accept `*` as an object id. The deletion of a user
  or a team reaches other plugins even if the instance stops right after: a team
  deletion is announced by the new `authGrantHooks.teamDeleted` hook.
- fe5dedc: Migrate to the typed-object foundation helpers (`emitHook`, `onHook`, `eventBus`, `signalService`, `notFound`, `withScopedTransaction`, `rpcClientAs`, `withConfigMeta`, worker `enqueue`/`handler`) and the bound `coreServices.eventBus`; integration frontends no longer read `hasConnectionSchema`.
- fe5dedc: Migrate to the 1.0 backend-api surface: import zod from `"zod"` (with `zod` as a runtime dependency), call the `env` and `rpc` registration methods with typed objects, take privileged services from `hostServices`, and use the new resource-resolver, extension-point and pinned-artifact shapes. No behaviour change.
- fe5dedc: Confirm cards of hand-written assistant tools no longer show ids either. "Unknown <thing>" now only means that a record does not exist or you may not see it: records on later pages of a list are found, and a lookup that failed says that the name could not be loaded.

  Additive: `getTeamChannel` reads one team channel, `listPatterns` and `listAccountLinkRequests` accept `ids`, and `ai.names` supports `paging`, `partial` and `$ids`.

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

- fe5dedc: A public status page shows one overall verdict. The page header and the banner widget now use the same rollup (`rollupOverallStatus`) and the same words, and a page with a banner widget no longer shows a second, different banner above it (it said "Major outage" over "Partial system outage").

  Messages that tell you where a page is now name real settings pages: the API reference and the OpenAPI description point to Settings > Teams and access > Applications, the sandbox readiness hint to Settings > Script packages > Sandbox. `check:docs-ui-paths` now also checks such locations in source text. The docs index reflects the updated status page and UI guard docs.

- fe5dedc: Register resources with `env.registerResource`: the access rules, the resource resolver and the inheritance edge are declared together, and the read rule id of a resolver is derived instead of repeated. No behaviour change; persisted rule ids, resource types and grants are identical. Catalog group and environment resolvers now also carry a read rule id.
- fe5dedc: A sign-in plugin describes its OAuth provider in Checkstack's own terms only. The variant that passed options straight to better-auth's built-in providers could be used by the platform's GitHub method alone, so it is now internal (`@checkstack/auth-backend-api/host`). GitHub sign-in keeps its id, its callback URL and its stored configuration.

  BREAKING CHANGES:

  - `AuthOAuthDefinition` has no `protocol: "social"` any more. Describe the provider with `{ protocol: "generic", describe }`.

- fe5dedc: `RealUser` declares every field it has. It used to accept any property, so a misspelled `user.accessRule` compiled as `unknown` and read as "not set" in authorization code. The one thing the platform kept in undeclared properties, which token signed a request in, is now the typed field `credential`.

  BREAKING CHANGES:

  - `RealUser` has no index signature. Reading or setting a field it does not declare is a type error, and the user record's other columns (`image`, `emailVerified`, `createdAt`, `updatedAt`) are no longer on the principal.
  - `principal.viaOAuthToken` is `principal.credential?.kind === "oauth-token"` (with the granted `scopes`), and `principal.personalAccessTokenId` is the `tokenId` of `{ kind: "personal-access-token" }`.
  - `MCP_WRITE_TOOLS_MARKER` is removed from `@checkstack/auth-common`. Use `writeToolsLevelFromScopes(credential.scopes)`.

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

- fe5dedc: A new plugin always gets one copy of what it shares with the platform.

  `react`, `react-dom`, `react-router` and `@tanstack/react-query` are peer dependencies with a caret range now, instead of dependencies pinned to one version. A plugin that installed a newer React 19 got a second copy, and its first test failed with "Invalid hook call". The `@orpc/*` and `better-auth` packages are pinned to the exact version the platform is tested with, so a new release of one of them cannot break new plugins.

  For plugin authors: scaffolded plugins need no change. A package that imported React without declaring it has to add it to its own dependencies.

- fe5dedc: Choosing which embeds other sites show now needs an administrator, as intended. It was part of the Editor preset by mistake. Roles that were given this permission on their own keep it.
- fe5dedc: Searches match `_` and `%` literally. Name searches in the command palette,
  pickers and lists treated them as wildcards (a search for `a_b` also found
  `aXb`). `@checkstack/backend-api` now exports `escapeLikePattern`,
  `containsPattern` and `prefixPattern`, and every LIKE search uses them.
- fe5dedc: Fix slow regular expressions on user- and config-supplied input (CodeQL js/polynomial-redos). `@checkstack/common` exports `trimTrailingSlashes`, a linear replacement for `value.replace(/\/+$/, "")`, now used everywhere that pattern was. `stripUnsafeMarkdownLinks` in notification-backend parses links with a linear scanner instead of a backtracking regex, with the same results.
- fe5dedc: Stop the auth-settings reconcile poller on a graceful backend shutdown.
- fe5dedc: The "Waiting for approval" page of an account link request now notices when the request is denied ("This wasn't me" or an administrator) and shows "This request was declined" with a way to start over, instead of waiting forever.

  - `getPendingLinkByCode` returns `{ status: "none", denied: true }` while the browser's link flow is still valid and its request was denied. `denied` is a new optional output field; the existing shapes are unchanged.
  - "This wasn't me" keeps the browser's link flow (it expires on its own) and clears its open code instead of deleting it, so the waiting browser can read the denial. Sending or confirming a code for a denied request still fails with `no-pending-link`.
  - The waiting page polls `getPendingLinkByCode` every 5 seconds while the request is pending.

- fe5dedc: MCP clients registered before the per-connection write levels can sign in again. Better Auth only lets a client request scopes from its own stored list, and those clients' lists predate `checkstack:write:none` and `checkstack:write:safe`. Because discovery now advertises both, every sign-in from such a client (for example a cached `mcp-remote` registration) failed with `invalid_scope`. A migration now grants the write-level scopes those clients could already reach: `checkstack:write:safe` only where `checkstack:write` was already allowed, and `checkstack:write:none` to every MCP-bundle client. No client gains more access. A new test fails when discovery advertises a scope that no migration grants to existing clients.
- fe5dedc: Messages, lists, exports, automation templates and assistant answers no longer show a record's id when its name cannot be read; they say "Unknown system" (user, team, stream and so on) instead.
- fe5dedc: Messages no longer show a record's id. Errors, dry-run summaries and confirm cards say the record's name where it is at hand, and else say it without the id ("This system no longer exists."). The id stays in the error's `data` or `cause` and in log lines.

  - `notFound({ what, id })` now reads "This <what> no longer exists." and carries `data: { id }`.
  - A dependency that would close a circle reports the systems as `data.systemIds` (`DependencyCycleErrorDataSchema`) instead of inside the message.
  - A maintenance window that an automation creates without a title is named after its system.
  - New: `noLongerExistsText({ thing })` in `@checkstack/common`.

- fe5dedc: A procedure with no access rule no longer crashes a page. `resolveProcedureGate` threw for such procedures, so in rc.5 the system Checks tab ("Plugin contribution healthcheck.system-tab.checks failed to load") and the guest Home section crashed. It now returns a typed rule-less gate that every caller must handle, and the real access API agrees with the test persona API: a rule-less procedure admits every caller its userType admits, and a post-filtered read that needs sign-in no longer admits a guest.

  BREAKING CHANGES:

  - `resolveProcedureGate` and `resolveCallGate` return `ResolvedProcedureGate` (`ProcedureGate | NoRuleGate`) instead of throwing for a procedure with no access rule. Narrow on `kind === "noRule"` before reading `accessRule`.

- fe5dedc: A GitHub "Connect" started from an account still on its administrator-set password now lands on the auth error page with a readable reason instead of a raw 403 JSON body.

  better-auth's explicit-link callback does not map a thrown `APIError` body `code` to an error redirect: it answers with the error as-is. The refusal is now shaped as the redirect itself (an `APIError("FOUND")` with its own `Location`, like the waiting-page redirect), sending the browser to the auth error page with the new `bootstrap_connect_refused` code. The error page maps that code to the shared `BOOTSTRAP_CONNECT_REFUSED_MESSAGE`, so the person sees what to do (sign in with that method from the sign-in page) rather than a JSON blob.

  Every other `APIError` the account-linking hook throws now carries a body `code` too, so none of them can surface as raw JSON.

- fe5dedc: Migrated to `defineHook`, branded artifact and entity ids, entity-driven triggers, and `meta.gitops`. gitops-backend provides the lock service the RPC pipeline enforces. No persisted id, trigger, tool name or migration changed.
- fe5dedc: Migrated to the unified `ConfigService` object signature, the `secret()` marker and the `{ id, label, config }` registry definition shape. Stored configs, secrets and registry ids are unchanged.
- fe5dedc: Everything an installed plugin names belongs to its own namespace. The ids built-in plugins stored before this rule (`memory`, `bullmq`, `redis`, the speech library entries) stay valid as they are, so no stored setting changes.

  BREAKING CHANGES:

  - Services have one owner. A plugin cannot provide a service of the platform or of another plugin, and the services and extension points of a plugin that does not ship with the platform start with its plugin id.
  - Queue and cache backends, speech library entries and AI script contexts of such a plugin are `<pluginId>.<id>`.
  - A plugin emits only hooks that start with its own plugin id, plus the shared `core.resource.*` events.
  - A top-level HTTP segment (`registerHttpHandler({ mount })`) starts with `<pluginId>-`.
  - `createOwnedRegistry`: the new id mode `"legacy"` keeps the bare ids of built-in plugins, and `"global"` requires `notNamespaced`.

- fe5dedc: Migrate every call site to the one-object queue and cache signatures (`queue.enqueue({ data, options })`, `consume({ consumer, options })`, `scheduleRecurring({ data, options })`, `cancelRecurring({ jobId })`, `cache.get({ key })` / `set({ key, value, ttlMs })`, `CachedScope.wrap({ key, loader })`, `invalidate({ key })`, `invalidatePrefix({ prefix })`, `onError({ op, error })`) and the matching test fakes. No behaviour change.
- fe5dedc: Nobody is told about the past after a downtime or an upgrade.

  Work that was due while no instance ran, or that an earlier release left in Redis, used to run whenever it was found. Now messages, on-call pages and automations about something more than an hour old are left out (a phone call after 15 minutes, "recovered" and held digests after a day). Cleanups and syncs always run. A problem that is still there is reported as soon as a check confirms it. Automation runs whose next step is that late end as failed and say why. The queue page shows what was left out in the last week.

  BREAKING CHANGES:

  - `staleAfterSeconds` is required on `registerWorker`, on `onHook` and `eventBus.subscribe` with `mode: "work-queue"`, and on `onEntityChanged` with work-queue delivery. Use `OUTWARD_STALE_AFTER_SECONDS` for work that tells somebody or starts something, `"never"` for cleanups.
  - A queue backend sets `dueAt` on `QueueJob` and `PendingJob`. Keep it across retries and moves.
  - Implementations of `QueueManager` add `recordSkippedJob` and `listSkippedJobs`.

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

- fe5dedc: Administrators are told in the app what an upgrade changed for their instance. A single line appears once after the upgrade and leads to the list under Settings > Platform > Updates, section "What changed". Each administrator dismisses it for themselves. Only what affects the instance is listed, and an entry that needs a change in another system, such as an identity provider that sends a new identity at every SAML sign-in, says exactly which.

  - New package `@checkstack/updates-backend-api` with `upgradeNoticeExtensionPoint`: a plugin contributes an entry with the release that made the change, a title, a text, a link and an optional condition.
  - New procedure `updates.getUpgradeSummary` (platform administrators).
  - An instance that was installed on a 1.0 candidate is told only what needs an action, not how 0.x behaved. The new service procedure `auth.hasPeopleFromBeforeAccessModel` tells the two apart.

- fe5dedc: A password an administrator set for a new user can no longer turn into the real person's access. The account stays in a bootstrap state (`user.admin_set_password`) until the real person takes it over: an invite's first external sign-in, an approved link request (by an administrator or by the owner with a code), or directory role sync adding roles. The takeover revokes every credential the account had: the password and other sign-in methods, every session, personal access tokens, OAuth grants, and OAuth clients the account registered. Changing or resetting the password no longer ends the bootstrap state, a bootstrap session cannot Connect another sign-in method, and owner code approval for such an account only goes to its verified email. Migration 0021 marks users invited before this release (an invite with a password) as bootstrap accounts; 0022 drops the old fingerprint column.
- fe5dedc: A delegated user manager can no longer approve an account link request onto, or vouch for the email address of, a user who belongs to or manages a team the manager is not part of. The delegation check now compares team memberships and team management as well as access rules, so a team owner's grants cannot be taken over through a linked identity. `decideLinkRequests` now requires the delegation check (no allow-all default); the break-glass CLI passes an explicit `allowAnyLinkTarget`.
- fe5dedc: Versioned migrations are a typed chain: `migrationChain<V1>().step(...)` passes each step the previous step's output, and `Versioned`, `defineSettings`, auth strategies and aggregated results require the chain to end in the schema's input shape, so a migration producing the wrong shape no longer compiles. A chain can declare real version-1 `examples`; a repo test migrates and validates every registered definition's examples. Stored data and migration behaviour are unchanged.

  BREAKING CHANGES:

  - `migrations` on `Versioned`, `defineSettings`, `AuthStrategy` and `VersionedAggregated` takes a `MigrationChain` built with `migrationChain<V1>().step(...)` instead of an array of `Migration`s.
  - `MigrationBuilder` is removed. Use `migrationChain`.
  - `Versioned.migrations` returns the erased `MigrationStep[]`; use `migrateRecord` to run them.

- fe5dedc: SAML sign-in answers at its documented addresses again (`/api/auth-saml/saml/login`, `/saml/acs` and `/saml/metadata`). They were registered without a slash and could not be reached. The platform now adds a missing slash itself.

  A sign-in method nobody has set up yet answers as turned off instead of with a technical message, and the SAML metadata can be downloaded before the identity provider is entered.

- fe5dedc: A link can no longer put its own words on the sign-in error page. `redirectToAuthError` sends only a fixed code in the address. The message travels in a cookie that lives for one minute, and the page shows it once.

  - Somebody who signs in with GitHub for the first time while registration is off now sees the error page instead of raw JSON.
  - Sign up, setup and every other form with a new password mark the missing password rules on the first attempt, also when another field is empty.

  BREAKING CHANGES:

  - `buildAuthErrorUrl` and `encodeAuthError` are gone from `@checkstack/auth-backend-api`. Return `redirectToAuthError({ message })` instead. If you copy it into another response, copy its `Set-Cookie` header too.

- fe5dedc: Fix runtime uninstall tearing down and deleting by the npm package name instead of the plugin id the package registered under. A runtime plugin registers its routers, cleanup handlers, hook subscriptions, jobs, collectors, access rules, extension points, settings, `plugin_<id>` schema and `plugin_configs` rows under `metadata.pluginId` (`widget`), but uninstall looked everything up by the package name (`@acme/widget-backend`), so cleanup handlers never ran, routers, HTTP handlers, jobs and in-memory access rules stayed mounted, the plugin's schema was never dropped even when the user chose to delete its data, and its access rules and role mappings were never removed from the database.

  Uninstall now resolves the plugin id from the new `plugins.metadata_plugin_id` column (written by every instance when it loads the backend part, filled on the first boot after the upgrade) and tears down and deletes by it, for a single-package plugin, a three-package bundle (only the backend package has a plugin id) and a backend-only package. Hook subscriptions made through `onHook` and `env.onUserDeleted`, started jobs and workers, health-check strategies and offered extension points are now removed on uninstall too. The `plugins` row, artifacts and the browser signal keep using the package name.

  BREAKING CHANGES:

  - `coreHooks.pluginDeregistrationRequested` payload `pluginId` is renamed `packageName` (the npm package name).
  - `coreHooks.pluginDeregistering` payload `pluginId` is replaced by `packageName` and an optional `metadataPluginId`; read `metadataPluginId` for anything keyed by plugin id.
  - `coreHooks.pluginDeregistered` payload `pluginId` is replaced by `packageName` and an optional `metadataPluginId`; orphan cleanup keyed by plugin id (access rules, schema, settings) must use `metadataPluginId` and skip the hook when it is absent (a `common` or `frontend` package registers nothing).
  - `coreHooks.pluginInstallationRequested`, `pluginInstalling` and `pluginInstalled` payload `pluginId` is renamed `packageName`. `pluginInitialized` keeps `pluginId` and now always carries the plugin id.

- fe5dedc: Sign-in changes apply at once (each update reloads sign-in), so there is no separate Reload sign-in step. The reload log names the changed settings and marks newly registered strategies.
- fe5dedc: Times, durations, file sizes and names read the same on every page: "5 min ago", "1 min 30 s", "12.4 MB", the 12 or 24 hour clock of the viewer. Every background job of the platform has a readable name in the job table, and every kind of thing has a proper plural.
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
  - @checkstack/backend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/drizzle-helper@1.0.0
  - @checkstack/ai-common@1.0.0
  - @checkstack/auth-common@1.0.0
  - @checkstack/secrets-common@1.0.0
  - @checkstack/notification-common@2.0.0
  - @checkstack/ai-backend-api@1.0.0
  - @checkstack/updates-backend-api@1.0.0
  - @checkstack/usage-reporting-backend-api@1.0.0
  - @checkstack/auth-backend-api@1.0.0
  - @checkstack/command-backend-api@1.0.0
  - @checkstack/cache-utils@1.0.0
  - @checkstack/cache-api@1.0.0

## 0.16.2

### Patch Changes

- Updated dependencies [664bcd2]
- Updated dependencies [8b8bc53]
  - @checkstack/auth-common@0.21.0
  - @checkstack/backend-api@0.38.0
  - @checkstack/command-backend@0.3.8

## 0.16.1

### Patch Changes

- Updated dependencies [4df3788]
  - @checkstack/auth-common@0.20.0
  - @checkstack/backend-api@0.37.1
  - @checkstack/command-backend@0.3.7

## 0.16.0

### Minor Changes

- 49cf0c7: Auth procedures now declare AI exposure: users, roles, teams, applications, strategies, registration and MCP OAuth settings, and ReBAC relation grants are available to AI agents as tools with calm descriptions and correct read/mutate/destructive effects. Secret-bearing and plumbing procedures (`createApplication`, `regenerateApplicationSecret`, `createCredentialUser`, `reloadAuth`) are explicitly excluded. `getUsers` gained optional `query` and `limit` inputs (backwards compatible).
- 49cf0c7: Show every signed-in user how to connect their own AI agent to the MCP server.

  - New `getMcpConnectionInfo` query for any signed-in user, returning only whether the MCP server is enabled (the admin settings stay behind `getMcpOAuthSettings`). It is also an AI read tool.
  - New **Connect an AI agent** card on the Profile page, shown while the MCP server is on, with copyable setup for Claude Code, opencode, Codex, VS Code, the Claude apps and other clients. The admin **Connect a client** card on the MCP Server tab now shows the same per-client setup.
  - `CopyableValue` gains a `multiline` prop that keeps line breaks and indentation, for config files, and single-line values now wrap at spaces first (a command keeps its URL on one line) instead of breaking anywhere.
  - The "Connect an AI client over MCP" guide now covers each client, and the docs index reflects it.
  - Profile page: every section (account details, connect an AI agent, sessions) is now a plain card of the same width and header style under a page header, top-aligned so the page scrolls normally. Before, the cards had mismatched styles, and once they were taller than the screen the profile form was squashed to nothing and the top of the page could not be scrolled into view.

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

- 9a881b7: Add "Sessions & connected apps": every way an account is signed in (browser sessions from any sign-in method, and OAuth / MCP clients) is listed and can be revoked for real.

  - New self-service procedures `listMySessions`, `revokeMySession` and `revokeAllMyOtherSessions` (always scoped to the caller), admin procedures `listUserSessions`, `revokeUserSession` and `revokeAllUserSessions` (gated on `auth.users.manage`), and `listOAuthClients` / `deleteOAuthClient` (gated on `auth.strategies.manage`).
  - Revoking an OAuth client deletes its consent AND every access and refresh token it holds for the user, so the bearer token and the refresh grant both stop working immediately (Better Auth's `delete-consent` alone left issued tokens valid). Revoking a browser session also ends the OAuth tokens bound to it; "sign out everywhere" revokes `offline_access` grants too.
  - Revoked browser sessions are rejected on every pod even while Better Auth would still serve them from its 5 minute signed cookie cache, via a revocation marker in the shared auth cache (requires a distributed cache backend for multi-pod deployments, like the rest of the auth cache).
  - The profile page gets a "Sessions & connected apps" card, the Users & Roles table a per-user sessions dialog, and the MCP Server tab a "Connected clients" table.
  - The MCP Server tab can now configure the OAuth access token lifetime (default 1 hour, 5 minutes to 24 hours) and the sliding refresh token lifetime (default 30 days, 1 hour to 365 days). Existing saved settings keep the previous defaults.

  BREAKING CHANGES: `mcpOAuthSettingsSchema` (`getMcpOAuthSettings` / `setMcpOAuthSettings`) now requires `accessTokenTtlSeconds` and `refreshTokenTtlSeconds`; RPC callers of `setMcpOAuthSettings` must send both.

### Patch Changes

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
  - @checkstack/notification-common@1.10.0
  - @checkstack/cache-api@0.3.23
  - @checkstack/command-backend@0.3.6
  - @checkstack/cache-utils@0.3.4

## 0.15.0

### Minor Changes

- b946952: Harden authentication. Existing logins, strategy configs and integrations keep working; no action is required.

  - **Account linking by email (LDAP / SAML)**: new per-strategy setting `linkExistingAccountsByEmail`. An LDAP/SAML login is linked to an existing user with the same email only when it is enabled; otherwise the login is refused with a clear message. Configs saved before this release are migrated to `true` (unchanged behavior); new configs default to `false`. A user who already has an account for the strategy (or the exact directory identity) always logs in. Linked identities are now recorded as account rows. `upsertExternalUser` accepts the new optional `linkExistingAccountsByEmail` input (omitted = `true`).
  - **Strategy enable toggle enforced**: `getOwnStrategyConfig` now also returns `enabled`; LDAP login and SAML login / ACS refuse to create sessions while the strategy is disabled.
  - **LDAP**: usernames are RFC 4515-escaped in the search filter (every `{0}` is replaced), non-string credentials are rejected, "unknown user" and "wrong password" share one message, and failed attempts are throttled per username (30 per 15 minutes) via a shared Postgres counter (new `checkLoginThrottle` / `recordLoginFailure` service procedures).
  - **SAML**: accepted assertions are recorded in a new shared `consumed_one_time_id` table until `NotOnOrAfter` and replays are rejected (new `consumeOneTimeId` service procedure; `InResponseTo` is still not enforced, so IdP-initiated SSO keeps working). IdP metadata fetched from a URL is cached for one hour in the platform cache and fetched with a 10 second timeout.
  - **Delegated administration**: `updateUserRoles`, `createRole`, `updateRole`, `updateApplication` and `regenerateApplicationSecret` require a non-`*` caller to hold every access rule being granted (or held by the application being modified), and a non-`*` caller can no longer remove the admin role from an administrator. `*` administrators are unaffected.
  - **Multi-pod auth reload**: changing strategies, the registration toggle or MCP/OAuth settings now rebuilds better-auth on every replica (broadcast hook, plus a one-minute settings check as a safety net). The user-create hook reads the registration setting live.
  - **Onboarding**: self-service sign-up (email or social) is refused until onboarding created the first administrator.
  - **Client IP**: new opt-in `CHECKSTACK_TRUSTED_PROXY_HOPS` env var derives the client IP from the right side of `X-Forwarded-For` for better-auth's limiter, the DCR limiter and session IPs. Unset keeps the previous behavior.
  - Profile email changes reset `emailVerified`; password resets revoke all of the user's sessions; the internal trusted-login bridge compares its secret in constant time.
  - `createSession` and `findUserByEmail` are restricted to `auth-*` service callers, `getUserById` to `auth-*`, `catalog`, `incident` and `maintenance`.
  - `resolveResourceNames` only resolves names for resources granted to a team the caller belongs to (global `teams.read` holders resolve everything).
  - New migration `0012` adds the `consumed_one_time_id` table.

### Patch Changes

- b946952: Hide team-private objects from anonymous visitors on every read path. No configuration changes are needed.

  Before, an anonymous caller was decided by the `anonymous` role's global rule alone, so a team-private system, health check, SLO, or group was visible to logged-out visitors whenever that role held the read rule. Anonymous callers hold no team grants, so they now see an object only when the role holds the rule AND the object is not private. Public (non-private) objects stay visible exactly as before, and public status pages are unaffected.

  - `backend-api`: new `AuthService.filterPublicObjectIds({ objectType, objectIds })` returns the ids without the privacy marker (order preserved, fails closed). The RPC middleware applies it to every anonymous `idParam`, `listKey`, `recordKey`, and `parentScope` check. Custom `AuthService` implementations (test fakes) must add the method.
  - `auth-common`: new service-only `listPrivateObjectIds({ objectType })` procedure and the `privateObjectIdsCacheKey` shared cache key.
  - `auth-backend`: serves `listPrivateObjectIds` cache-first on the shared platform cache and invalidates the per-type entry on `setObjectPublic`, a private `setOwner`, and `deleteObjectRelations`.
  - `backend`: the auth client reads the per-type private-id set from the shared cache and falls back to the S2S call on a miss.
  - `catalog-common` (`filterCatalogIdsForCaller`), `command-backend` (command palette search), `slo-backend` (cross-system SLO lists), and `healthcheck-backend` (`getHistory` / `getRunStats`): their anonymous fallbacks now hide private objects too.

  State and scale: the source of truth is the shared `relation_tuple` table; the per-type private-id set is cached only on the shared platform cache (60s TTL safety net) and invalidated cluster-wide on every privacy write, so every pod returns the same answer.

- b946952: Remediate fixable dependency vulnerabilities and two CodeQL findings.

  - Bump `better-auth` and `@better-auth/*` to the 1.7.x line containing the fix for GHSA-r4xp-prcw-77qf, plus `react-router`, `hono`, `fast-xml-parser`, `tar` (v8), `happy-dom` (v21) and `minimatch` (v11). New or raised security overrides: `cross-spawn`, `glob`, `ws`, `minimatch`.
  - Better Auth 1.7.3+ reverted the 1.7.0-1.7.2 account `issuer` schema. `auth-backend` migration `0013` follows the upstream upgrade guide: it drops the `(issuer, account_id)` unique index, makes `issuer` nullable (kept for rolling-deploy safety), and adds a `(provider_id, account_id)` unique index. No user action is needed; the migration runs automatically on startup.
  - The plugin tarball reader moved to the tar 8 `entries()` API, which also caps the decompression ratio of uploaded tarballs.
  - The OAuth `state` signing key is now derived from the deployment secret with HKDF. OAuth connect flows that are in flight during the upgrade (10 minute window) must be restarted.
  - Auth settings change detection compares the serialized settings directly instead of hashing them.

- b946952: Throttle email/password sign-in per account, independent of the client IP. No configuration changes are needed.

  better-auth's limiter keys on the client IP, which comes from a spoofable `X-Forwarded-For` unless `CHECKSTACK_TRUSTED_PROXY_HOPS` is set. `POST /api/auth/sign-in/email` now also counts FAILED sign-ins per normalized email on the shared database counter used by the LDAP login throttle (30 failures per 15 minutes, separate counter namespace). Over the cap, further sign-ins for that email get `429` with a generic message that does not reveal whether the account exists. Successful sign-ins are never counted. Store errors fail open (the IP limiter still applies).

  State and scale: the counter lives in the shared `ai_rate_limit` table, so the cap holds across every pod.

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
- Updated dependencies [b946952]
  - @checkstack/backend-api@0.36.0
  - @checkstack/auth-common@0.18.0
  - @checkstack/command-backend@0.3.5
  - @checkstack/common@0.24.1
  - @checkstack/notification-common@1.9.1
  - @checkstack/cache-api@0.3.22
  - @checkstack/cache-utils@0.3.3

## 0.14.4

### Patch Changes

- 34f82c1: Security: remediate all fixable vulnerabilities flagged by the daily scan (#519).

  Lock-file refresh within existing curated ranges clears most findings (vite, undici, sharp, dompurify, fast-uri, brace-expansion, smol-toml, source-map-js, postcss-selector-parser, shell-quote, handlebars, @grpc/grpc-js, hono, storybook, sanitize-html). One curated range change: `nodemailer` 9 → 10 in `@checkstack/notification-smtp-backend` (all fixes for its 5 advisories live on the 10.x line; the plugin only uses `createTransport`/`Transporter`, verified against 10.1.7). Range floors re-pinned to the resolved minimums by `bun update -r`. Trivy fs scan now reports zero fixable findings.

- Updated dependencies [34f82c1]
  - @checkstack/backend-api@0.35.4
  - @checkstack/command-backend@0.3.4

## 0.14.3

### Patch Changes

- b8a00da: Security: auto-remediated fixable vulnerabilities flagged by the daily scan.

  - `hono` 4.13.3 → 4.13.5 (CVE-2026-84363, CVE-2026-84364, CVE-2026-84365)
  - `js-yaml` 4.3.1 → 4.3.2 (CVE-2026-84375)
  - `nodemailer` 9.0.5 → 9.1.1 (GHSA-2x7j-588g-ccc2, GHSA-8m3c-c648-2xjj, GHSA-cc9r-2j5m-2m83, GHSA-wmmp-3585-3rmp)
  - `adm-zip` 0.6.0 → 0.6.1 (CVE-2026-77301)
  - `astro` 7.2.4 → 7.2.8 (GHSA-26w7-cxv4-gfx2)
  - `devalue` 5.9.1 → 5.9.2 (CVE-2026-81176)
  - `sharp` 0.35.3 → 0.35.4 (GHSA-rgj7-g3m4-5g8c)
  - `svgo` 4.0.2 → 4.1.0 (CVE-2026-84369, CVE-2026-84370)

- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
  - @checkstack/backend-api@0.35.3
  - @checkstack/command-backend@0.3.3

## 0.14.2

### Patch Changes

- 68ef4b2: Security: auto-remediated fixable vulnerabilities flagged by the daily scan.

  - `hono` 4.12.31 → 4.12.34 (CVE-2026-69207, CVE-2026-71848, CVE-2026-71850)
  - `js-yaml` 4.3.0 → 4.3.1 (GHSA-5p4m-2wfm-xmqj)
  - `postcss` 8.5.19 → 8.5.23 (CVE-2026-69153)
  - `brace-expansion` 5.0.8 → 5.0.9 (CVE-2026-69152)
  - `dompurify` 3.4.12 → 3.4.13 (GHSA-55q2-fjhq-7xh7)
  - `fast-uri` 3.1.4 → 3.1.5 (CVE-2026-18446)
  - `mermaid` 11.16.0 → 11.16.1 (CVE-2026-50159, CVE-2026-71436, CVE-2026-71437, CVE-2026-71439)
  - `nanoid` 3.3.16 → 3.3.18 (CVE-2026-67213)
  - `undici` 7.28.0 → 7.29.0 (CVE-2026-13697, CVE-2026-14643, CVE-2026-15157, CVE-2026-16728, CVE-2026-16729)

- c972254: Upgrade Better Auth to 1.7.1, adopt the OAuth Provider MCP plugin, and enforce
  shared PostgreSQL rate limits atomically. Preserve legacy OAuth tables during
  the schema migration so existing clients can be re-registered safely.
- Updated dependencies [68ef4b2]
- Updated dependencies [c972254]
  - @checkstack/backend-api@0.35.2
  - @checkstack/auth-common@0.17.1
  - @checkstack/command-backend@0.3.2

## 0.14.1

### Patch Changes

- @checkstack/backend-api@0.35.1
- @checkstack/command-backend@0.3.1

## 0.14.0

### Minor Changes

- 1deaac5: Add the `objectRef` instanceAccess mode and move the relation-write authz onto it

  The relation-tuple writes (`writeRelation` / `removeRelation` / `setObjectPublic`)
  administer team access on ANY resource type, so their authorization could not be
  expressed by the existing `instanceAccess` modes (which all assume a fixed
  resource type) and was enforced by hand in the auth handlers with `access: []` -
  leaving the contract unable to declare the rule and the API docs showing no
  restriction.

  A new `objectRef` mode reads the object's TYPE and id from the request body
  (`typeParam` / `idParam`) and authorizes via the same engine native scoping uses:
  the endpoint's own access rule (`auth.teams.manage`) is the global admin
  OR-override, otherwise the caller must be able to manage the referenced object
  (its own `<type>.manage` rule on a non-private object, or a team editor/owner
  grant on it). `autoAuthMiddleware` enforces it, the boot validator recognises it
  (input paths cross-checked), and the auth handlers drop their hand-rolled checks.
  Behaviour is unchanged; the authorization is now contract-declared and enforced
  by the middleware rather than the handler.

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
  - @checkstack/cache-api@0.3.21
  - @checkstack/cache-utils@0.3.2

## 0.13.0

### Minor Changes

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

- be74b01: Let team members and managers see and manage their own team without a global rule

  Opening the "Who can change this" team-access modal (e.g. on a system) as a
  team manager failed with "Couldn't load team access. Retry or reopen the
  editor.", because the backend 403'd `getTeams` and denied `listObjectRelations`.
  The team-read procedures were gated on the GLOBAL `auth.teams.read` rule, which
  a team-scoped user (a per-team ReBAC grant, no global rule) does not hold - so
  managers and members were locked out of their own team, and managers who tried
  to add / remove / promote members would have been 403'd too.

  The read/metadata procedures (`getTeams`, `getTeam`, `listObjectRelations`,
  `listObjectRelationsBulk`, `listSubjectRelations`, `listTeamCreateGrants`,
  `searchUsers`, `resolveResourceNames`, `getResourceKinds`) are no longer gated
  on the global rule. Each now scopes in the handler:

  - A caller holding global `auth.teams.read` (or a trusted service) still sees
    every team.
  - Everyone else sees ONLY the team(s) they are a member or manager of.
    `getTeams` returns just those teams, `getTeam` returns `undefined` for a team
    the caller has no stake in (no existence leak), and `listObjectRelations` /
    `listObjectRelationsBulk` hide an object's team grants from a caller with no
    stake while still returning the public flag - a successful, empty response,
    never a 403.
  - `searchUsers` keeps its own guard: the directory is still searchable only by a
    global team-manager or a manager of at least one team.

  Team WRITE procedures (`updateTeam`, `addUserToTeam`, `removeUserFromTeam`,
  `addTeamManager`, `removeTeamManager`) already enforced
  `assertTeamManagementAccess` (service, global `teams.manage`, or manager of the
  specific team) and now pass the middleware so a team manager can actually manage
  their own team. Creating and deleting whole teams stays admin-only
  (`auth.teams.manage`).

  Frontend: the standalone Teams page and its nav entry are now shown to a global
  `auth.teams.read` holder OR any user who is a member/manager of at least one
  team - not unconditionally to every authenticated user, and no longer requiring
  the global rule. A user in no team (and holding no global rule) does not see it.
  This is driven by a new `isInAnyTeam` flag on the app-wide `accessRules` query
  (member OR manager, so manager-only teams count), threaded into the sidebar's
  nav-visibility model and exposed to every route's `isVisible` predicate via a
  new `isInAnyTeam` context field (`@checkstack/frontend-api`). The page
  self-scopes via the now-scoped `getTeams`, and per-team management affordances
  stay gated on managing that team.

  BREAKING CHANGE: `auth.teams.read` no longer gates the team read procedures at
  the middleware. If you relied on that rule to hide team existence from
  authenticated users, note that a user now sees the teams they belong to
  regardless; access to a specific team's data is still limited to its
  members/managers or a global-rule holder.

  Thanks to [@stuajnht](https://github.com/stuajnht) for the valuable feedback.

### Patch Changes

- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
  - @checkstack/notification-common@1.8.0
  - @checkstack/auth-common@0.16.0
  - @checkstack/backend-api@0.34.1
  - @checkstack/command-backend@0.2.27

## 0.12.0

### Minor Changes

- 6c8b36b: Catalog manage tabs: per-row owner badge, de-bloated membership chips, and a
  reusable batched ownership lookup.

  - New batched auth primitive `listObjectRelationsBulk({ objectType, objectIds })`
    resolves the owning team(s) and privacy for MANY resources of one type in a
    single query (mirrors the per-object `listObjectRelations`). Backed by a new
    `RelationTupleStore.listObjectRelationsBulk`. This is the table-friendly
    counterpart any plugin can use to render an owner indicator per row without an
    N+1.
  - New `@checkstack/auth-frontend` helpers built on it: `useResourcesManagedBy`
    (batched hook, gated on `auth.teams.read`) and the compact `ResourceOwnerBadge`
    presentational pill. The catalog Groups and Environments manage tabs now show a
    per-row "owned by <team>" badge and a one-line note that these are shared,
    globally-visible objects only the owning team can rename/delete.
  - Membership chips on the Systems / Groups / Environments manage tabs collapse to
    a single count pill ("N systems") whose popover holds the members plus a
    name-sorted, searchable add list, instead of wrapping a full chip wall that
    made rows tall. Attaching/detaching a system to a group/environment is offered
    and enabled only for systems the caller can manage (matching the backend, which
    authorizes membership per `catalog.system` manage).
  - Groups and Environments manage rows gain the same per-row "Scope to team"
    quick action Systems already had, so an owner can grant a team Manage/Read on a
    group or environment straight from the table. The action is a reusable
    `ScopeToTeamAction` (any team-scoped resource type) exported from
    `@checkstack/auth-frontend`; `ScopeSystemToTeamAction` is now a thin adapter
    over it. It self-gates on `auth.teams.manage` and defers mounting its dialog
    until first use.
  - The Groups and Environments manage tabs gain row selection and a bulk-action
    bar, matching Systems: select the rows you manage, then bulk **Scope to team**
    (grant a team on many at once), bulk **Add system** (attach one system to every
    selected group/environment), or bulk **Delete**. Rows you cannot manage render
    a disabled checkbox and are excluded from "select all". The bulk scope button
    is a reusable `BulkScopeToTeamAction` exported from `@checkstack/auth-frontend`
    (the multi-select counterpart of `ScopeToTeamAction`); the systems bulk filler
    is now a thin adapter over it. Attaching a system to many environments is a
    single desired-set write, so the writes cannot race.
  - Consistency polish across the three manage tabs: all row **Edit** actions now
    use the same pencil icon (Systems previously used a different one); **Groups**
    now edit through the same dialog editor as Systems and Environments (with a
    per-row Edit action) instead of an inline name field that had no matching Edit
    button; and the Systems **Health** column keeps its state badges on one row
    (side by side) instead of wrapping a second badge onto its own line.
  - `@checkstack/ui` `DataTable` gains a per-column `truncate` option: the column
    absorbs the table's spare width and ellipsizes overflowing free-text (a long
    name/description) instead of letting one long value force the whole table to
    scroll horizontally. Cell content is vertically centered by default.

- 6c8b36b: Catalog **Groups** and **Environments** are now team-manageable. Their reads
  stay public (they are shared browse facets everyone can see), but creating,
  renaming, and deleting them is team-scoped exactly like Systems: a create
  writes an owning-team grant, and edit/delete require a per-instance manage
  grant. A team that can create Systems can also create Groups and Environments
  (and attach them to systems it manages) with no extra grant.

  New reusable platform seam `instanceAccess.create.alsoAcceptCreatorOf: string[]`:
  a create procedure can declare sibling types whose `creator` (create-capability)
  grant also authorizes the create - strictly the type-level creator grant, so it
  stays orthogonal to `create.parent` (which is instance-manage). It is backed by a
  new strict-creator auth primitive `hasCreateCapability({ objectType })` consumed
  by BOTH the create middleware and the frontend `canCreate` verdict (extended with
  an optional `alsoAcceptCreatorOf`), so the button gate and the backend can never
  drift. The boot conformance check now also verifies every `alsoAcceptCreatorOf`
  type is a real team-scoped type, and `catalog.group` / `catalog.environment` gain
  resource-name resolvers so their team grants render by name.

  BREAKING: `catalog.deleteGroup` input reshaped from a bare `string` to
  `{ id: string }` (mirrors the earlier `deleteSystem` reshape) so the per-group
  manage check can resolve the target id. `catalog.reorderGroups` stays a
  global-admin operation (it rewrites the single global sort order for all groups).
  Existing ownerless (global) groups and environments remain editable only by
  global catalog admins until re-owned; no data migration is required (team grants
  live in the auth relation store).

### Patch Changes

- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
  - @checkstack/auth-common@0.15.0
  - @checkstack/backend-api@0.34.0
  - @checkstack/common@0.23.0
  - @checkstack/command-backend@0.2.26
  - @checkstack/cache-api@0.3.20
  - @checkstack/notification-common@1.7.2
  - @checkstack/cache-utils@0.3.1

## 0.11.2

### Patch Changes

- Updated dependencies [d00e099]
  - @checkstack/backend-api@0.33.0
  - @checkstack/auth-common@0.14.0
  - @checkstack/cache-api@0.3.19
  - @checkstack/cache-utils@0.3.0
  - @checkstack/command-backend@0.2.25
  - @checkstack/common@0.22.0
  - @checkstack/notification-common@1.7.1

## 0.11.1

### Patch Changes

- @checkstack/backend-api@0.32.1
- @checkstack/command-backend@0.2.24

## 0.11.0

### Minor Changes

- bd41130: perf(auth): cache the authenticated read path on the shared distributed cache

  `readEnrichedUser` ran three joins on EVERY authenticated request - user -> roles,
  role -> access rules, and (for guests) the anonymous role's rules - which were
  among the highest-call-count queries in production even though the underlying
  mappings change only on rare admin edits. These are now served read-through from
  the **platform `CacheManager`** (the same shared cache every plugin uses):

  - `user -> role ids` and `role -> access-rule ids` (`auth-backend/src/auth-cache.ts`)
  - anonymous role -> effective rules (read in `core/backend`'s
    `getAnonymousAccessRules`, under auth-backend's cache scope)

  Cross-pod correctness comes from the SHARED backend, not from an application
  broadcast: with a distributed provider (Redis) an invalidation is a `delete`
  every pod sees immediately, so a user load-balanced to any pod always gets an
  up-to-date authorization decision. On the default in-memory backend the caches
  are per-pod and therefore single-instance-only (the Infrastructure Cache UI now
  warns about this). The 60s TTL is only a natural-refresh safety net. User role
  membership itself is still resolved live per request; only the rarely-changing
  derived mappings are cached.

  The reads happen CACHE-FIRST, OUTSIDE any database transaction: `enrichUser` no
  longer wraps its lookups in `withScopedTransaction`, so on a cache hit it issues
  NO query for roles/rules and never holds a pooled DB connection across the cache
  round-trip - only the always-uncached team read touches the DB.

  The invalidation is enforced by design, not by convention: all writes to the
  `role` / `role_access_rule` / `user_role` tables go through a single
  `RoleMembershipStore` that now takes the shared cache as a required constructor
  argument and welds each write to its `delete`, so the two cannot drift. The
  `checkstack/no-direct-role-membership-writes` lint rule (error) still forbids raw
  `insert`/`update`/`delete` on those tables anywhere else in `auth-backend`.

  Invalidation completeness (from an adversarial review):

  - `RoleMembershipStore.removeAccessRuleMappings` (plugin-deregister cleanup) now
    also evicts the anonymous-access-rules entry, since a removed rule may have
    been granted to the anonymous role.
  - `access-rule-sync`'s boot `fullSync` now evicts the affected shared entries
    when a default-rule change actually mutates a non-admin role's grants - a later
    pod's boot / a redeploy runs it against a cache the cluster already warmed, so
    the old "runs against a cold cache" assumption no longer holds under the shared
    cache. An idempotent no-change sync evicts nothing.
  - The batched `role -> access-rule ids` read now runs through
    `CachedScope.wrapManyBatched`, so it carries the same epoch guard as the
    single-key path: a role-rules revoke racing an in-flight load can no longer be
    clobbered by the loader's stale write.

  BREAKING CHANGE: the internal cache-invalidation hooks
  `authHooks.roleAccessRulesInvalidated`, `authHooks.userRolesInvalidated`, and
  `coreHooks.anonymousAccessRulesInvalidated` are removed, along with their
  per-pod broadcast subscribers. They existed only to keep the old per-pod caches
  coherent; the shared cache makes them redundant. These were internal signals,
  never a plugin-facing extension contract. `@checkstack/auth-common` now exports
  `AUTH_CACHE_PLUGIN_ID` and `ANONYMOUS_ACCESS_RULES_CACHE_KEY` so `core/backend`
  and `auth-backend` agree on the shared scope + key for the anonymous entry.

### Patch Changes

- Updated dependencies [bd41130]
- Updated dependencies [bd41130]
- Updated dependencies [bd41130]
  - @checkstack/backend-api@0.32.0
  - @checkstack/auth-common@0.14.0
  - @checkstack/cache-utils@0.3.0
  - @checkstack/notification-common@1.7.0
  - @checkstack/command-backend@0.2.23

## 0.10.1

### Patch Changes

- 43e4484: Cut the per-request database round-trips in the auth backend's principal
  enrichment. `enrichUser` runs on EVERY authenticated request and was the
  hottest scoped-db path, yet it issued one `SET LOCAL search_path` transaction
  per query and fanned an access-rule query out per role (N+1).

  - `enrichUser` now resolves a user's access rules in ONE set-based `inArray`
    query for all non-admin roles (grouped per role in JS, mirroring
    `enrichApplicationPrincipal` / `resolveAllApplicationAccessRules`) instead of
    one query per role, and wraps its three sequential reads (roles -> access
    rules -> teams) in a single `withScopedTransaction`. A user with R roles now
    costs 2-3 queries under one `BEGIN`/`SET LOCAL`/`COMMIT` instead of `2 + R`
    standalone transactions. The resolved roles, merged access rules (deduped
    union in role-insertion order), and teams are unchanged.
  - `enrichApplicationPrincipal` wraps its four sequential reads in one
    `withScopedTransaction` (4 standalone transactions -> 1).
  - The opaque-OAuth-bearer branch (introspect -> user -> enrich -> access-rule
    catalog) runs entirely under a single scoped transaction, threading one `tx`
    into a shared `readEnrichedUser` read helper; `introspectOpaqueToken` now
    accepts a `ScopedQueryRunner` so it can run on that `tx`. This collapses
    ~7 standalone transactions on the MCP/OAuth call path into one.

  No behavior change: the same users, roles, access rules, and teams are
  resolved, only the query shape and connection churn change.

- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
  - @checkstack/backend-api@0.31.1
  - @checkstack/notification-common@1.6.0
  - @checkstack/command-backend@0.2.22

## 0.10.0

### Minor Changes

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
- Updated dependencies [d0eddc9]
- Updated dependencies [d0eddc9]
- Updated dependencies [d0eddc9]
- Updated dependencies [f93ee7a]
  - @checkstack/common@0.22.0
  - @checkstack/backend-api@0.31.0
  - @checkstack/auth-common@0.13.0
  - @checkstack/command-backend@0.2.21
  - @checkstack/notification-common@1.5.3

## 0.9.5

### Patch Changes

- Updated dependencies [390d9cf]
  - @checkstack/backend-api@0.30.0
  - @checkstack/command-backend@0.2.20

## 0.9.4

### Patch Changes

- Updated dependencies [c55d7c6]
  - @checkstack/common@0.21.0
  - @checkstack/backend-api@0.29.1
  - @checkstack/auth-common@0.12.2
  - @checkstack/command-backend@0.2.19
  - @checkstack/notification-common@1.5.2

## 0.9.3

### Patch Changes

- Updated dependencies [faf98f5]
  - @checkstack/backend-api@0.29.0
  - @checkstack/common@0.20.0
  - @checkstack/command-backend@0.2.18
  - @checkstack/auth-common@0.12.1
  - @checkstack/notification-common@1.5.1

## 0.9.2

### Patch Changes

- Updated dependencies [e819276]
  - @checkstack/backend-api@0.28.0
  - @checkstack/command-backend@0.2.17

## 0.9.1

### Patch Changes

- @checkstack/backend-api@0.27.1
- @checkstack/command-backend@0.2.16

## 0.9.0

### Minor Changes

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

- 0d912a3: Let platform admins configure roles they belong to. The self-role guard (you
  cannot edit or delete the access rules of a role you currently have) exists to
  prevent access elevation, but a wildcard (`*`) admin already holds every access
  rule, so there is nothing to elevate - and the guard locked them out of
  configuring roles they were automatically added to. `updateRole` and
  `deleteRole` now exempt wildcard admins, and the role editor no longer disables
  the access-rule checkboxes (or shows the self-lockout notice) for them. The
  admin role itself stays non-editable (its access is the wildcard), and system
  roles remain undeletable.
- Updated dependencies [d1b71b6]
- Updated dependencies [e430fbe]
- Updated dependencies [eab80e3]
- Updated dependencies [53666a7]
- Updated dependencies [0d912a3]
  - @checkstack/notification-common@1.5.0
  - @checkstack/common@0.19.0
  - @checkstack/backend-api@0.27.0
  - @checkstack/auth-common@0.12.0
  - @checkstack/command-backend@0.2.15

## 0.8.2

### Patch Changes

- Updated dependencies [defb97b]
  - @checkstack/common@0.18.0
  - @checkstack/auth-common@0.11.2
  - @checkstack/backend-api@0.26.1
  - @checkstack/command-backend@0.2.14
  - @checkstack/notification-common@1.4.2

## 0.8.1

### Patch Changes

- Updated dependencies [2e20792]
- Updated dependencies [2e20792]
  - @checkstack/backend-api@0.26.0
  - @checkstack/auth-common@0.11.1
  - @checkstack/notification-common@1.4.1
  - @checkstack/command-backend@0.2.13
  - @checkstack/common@0.17.0

## 0.8.0

### Minor Changes

- 8cad340: Periodically prune expired `better_auth_rate_limit` rows.

  better-auth's shared-Postgres brute-force limiter only ever upserts counters, so the `better_auth_rate_limit` table grew one row per distinct `(ip, path)` key forever and nothing ever removed dead rows. auth-backend now schedules an hourly recurring queue job (cron `0 * * * *`, work-queue consumer group) that runs an idempotent `DELETE` of rows whose `lastRequest` is older than a conservative 24h TTL - far past any active limiter window, so a live counter is never removed. The sweep is exposed as `pruneExpiredBetterAuthRateLimits` for reuse and testing. No schema change (pruning is a DELETE). Pod-safe: a single consumer per fire runs the sweep, and the DELETE is shared-DB so duplicate fires are harmless.

- 8cad340: fix(security): crypto + auth depth hardening (at-rest encryption, brute-force scale, token timing)

  Three concrete defects found and fixed during the deferred crypto + auth depth audit:

  - **At-rest encryption (`@checkstack/backend-api`)**: AES-256-GCM decrypt now
    rejects values whose IV is not exactly 12 bytes or whose auth tag is not the
    full 16 bytes (128-bit). GCM accepts truncated tags, which weaken forgery
    resistance; the encryptor only ever emits full tags, so short tags now hard-
    error instead of being silently accepted. `isEncrypted` is also tightened to
    require the exact decoded IV/tag lengths, not just a loose
    `base64:base64:base64` shape, so a plaintext secret that merely resembles the
    shape can no longer be misclassified as "already encrypted" and stored in
    plaintext. The unique-nonce and tamper-rejection guarantees are now covered by
    regression tests.

  - **Brute-force protection scale bug (`@checkstack/auth-backend`)**: better-auth's
    built-in rate limiter (sign-in, password reset) defaulted to per-pod in-memory
    storage. With N replicas behind one database that multiplied the effective
    limit by N (state-and-scale §14.5). The limiter is now backed by a shared
    `better_auth_rate_limit` Postgres table via a `customStorage` adapter, so the
    counter is global across all pods. Adds a new append-only migration for the
    table. No behaviour change in local dev (limiter stays off when not in
    production); no configuration required.

  - **Satellite token timing oracle (`@checkstack/satellite-backend`)**:
    `validateToken` previously skipped the bcrypt verify when the `clientId` did
    not exist, leaking client-ID existence via response timing. It now always
    verifies the supplied token (against a decoy hash when the row is missing) so
    the missing-clientId path costs the same as the wrong-token path.

  Audited and found clean (no change needed): the better-auth cookie/session/CSRF
  posture (`httpOnly`, `sameSite=lax`, `Secure` derived from the https `BASE_URL`,
  single trusted origin, fresh session on internal trusted-login), and
  token/secret logging hygiene across the auth, satellite, and secrets paths (no
  secret material is logged).

### Patch Changes

- 8cad340: fix(auth-backend): close first-run onboarding TOCTOU race

  `completeOnboarding` (the anonymous first-run mutation that creates the first
  admin) now takes a transaction-scoped advisory lock and re-checks "no users
  exist" INSIDE the transaction. Previously the existence check ran in a separate
  statement before the insert transaction, so two concurrent first-run calls with
  different emails could both pass the guard and both create an admin user during
  the brief unbootstrapped window. The lock serializes onboarding attempts so the
  second caller observes the first caller's committed admin and is rejected.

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
  - @checkstack/backend-api@0.25.0
  - @checkstack/notification-common@1.4.0
  - @checkstack/common@0.17.0
  - @checkstack/auth-common@0.11.0
  - @checkstack/command-backend@0.2.12

## 0.7.2

### Patch Changes

- 2ec8f64: Security: auto-remediated fixable vulnerabilities flagged by the daily scan.

  - `hono` 4.12.23 → 4.12.25 (CVE-2026-54286, CVE-2026-54287, CVE-2026-54288, CVE-2026-54289, CVE-2026-54290)
  - `nodemailer` 9.0.0 → 9.0.1 (GHSA-p6gq-j5cr-w38f)
  - `dompurify` 3.4.3 → 3.4.11 (CVE-2026-49458, CVE-2026-49459, CVE-2026-49978, GHSA-76mc-f452-cxcm, GHSA-cmwh-pvxp-8882)
  - `protobufjs` 7.5.8 → 7.6.3 (CVE-2026-48712, CVE-2026-54269)
  - `undici` 7.24.7 → 7.28.0 (CVE-2026-9678, CVE-2026-9697)

- Updated dependencies [2ec8f64]
  - @checkstack/backend-api@0.24.1
  - @checkstack/command-backend@0.2.11

## 0.7.1

### Patch Changes

- Updated dependencies [b1a5f3c]
  - @checkstack/backend-api@0.24.0
  - @checkstack/command-backend@0.2.10

## 0.7.0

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
  - @checkstack/auth-common@0.10.0
  - @checkstack/backend-api@0.23.0
  - @checkstack/common@0.16.0
  - @checkstack/command-backend@0.2.9
  - @checkstack/notification-common@1.3.4

## 0.6.1

### Patch Changes

- 4134ed9: Fix a performance regression in `getBindableApplications`: it resolved every
  application's effective access rules with 3-4 queries per application on every
  call, which the AI propose / service-account flow hits on each chat turn,
  showing up as broad slowness on the shared database. Rule resolution is now
  batched into a fixed number of queries regardless of how many applications
  exist, and an admin (`*`) caller that does not need the rules (the editor's
  "Run as" picker) skips resolution entirely. The query gains an optional
  `includeAccessRules` input (default off); `accessRules` is returned only when
  requested.
- Updated dependencies [6005271]
- Updated dependencies [4134ed9]
  - @checkstack/backend-api@0.22.0
  - @checkstack/auth-common@0.9.1
  - @checkstack/command-backend@0.2.8

## 0.6.0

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
  - @checkstack/auth-common@0.9.0
  - @checkstack/backend-api@0.21.7
  - @checkstack/command-backend@0.2.7

## 0.5.6

### Patch Changes

- @checkstack/backend-api@0.21.6
- @checkstack/command-backend@0.2.6

## 0.5.5

### Patch Changes

- 0626782: Guard the role editor against granting inert (and misleading) permissions to the
  anonymous role.

  RPC procedures carry two independent axes: `userType` (the hard authentication
  gate) and `access` rules (authorization). An admin can grant the anonymous role
  any access rule, but if the procedures needing that rule are `userType:
"authenticated"`/`"user"`, the grant does nothing - the auth middleware rejects
  unauthenticated callers BEFORE access rules are checked (so there is no security
  hole; the grant is simply inert). After anonymous users started seeing
  permission-gated UI, such a grant would surface as visible-but-broken controls.

  - The backend now computes, from contract metadata, the access rules an anonymous
    caller can actually use (a rule is "usable" iff at least one `public` procedure
    requires it) via `pluginManager.getAnonymousUsableAccessRuleIds()`, exposed to
    plugins through the plugin environment.
  - `auth.getAccessRules` annotates each rule with `anonymousUsable`.
  - `auth.updateRole` REFUSES to ADD a non-usable rule to the anonymous role
    (existing grants are untouched, so no configuration can be wedged). This is a
    guardrail, not an enforcement change - RPC authorization is unchanged.
  - The role editor disables non-usable rules (with an explanation) when editing
    the anonymous role.

  Verified live: `getAccessRules` reports 11 anonymous-usable vs 58 not; granting
  `incident.incident.manage` to the anonymous role returns HTTP 400 with a clear
  message.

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
  - @checkstack/auth-common@0.8.3
  - @checkstack/common@0.15.0
  - @checkstack/notification-common@1.3.3
  - @checkstack/command-backend@0.2.5

## 0.5.4

### Patch Changes

- Updated dependencies [b50916d]
  - @checkstack/backend-api@0.21.4
  - @checkstack/command-backend@0.2.4

## 0.5.3

### Patch Changes

- @checkstack/auth-common@0.8.2
- @checkstack/backend-api@0.21.3
- @checkstack/command-backend@0.2.3
- @checkstack/common@0.14.1
- @checkstack/notification-common@1.3.2

## 0.5.2

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1
  - @checkstack/auth-common@0.8.2
  - @checkstack/backend-api@0.21.2
  - @checkstack/command-backend@0.2.2
  - @checkstack/notification-common@1.3.2

## 0.5.1

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0
  - @checkstack/backend-api@0.21.1
  - @checkstack/auth-common@0.8.1
  - @checkstack/command-backend@0.2.1
  - @checkstack/notification-common@1.3.1

## 0.5.0

### Minor Changes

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

- 9dcc848: Automations now run as a configured service account, removing implicit god-mode from the dispatch path.

  BREAKING: every automation must declare a `runAs` application (service account). Previously every automation action ran as the trusted service client, bypassing all access-rule, per-resource, and team-scope checks - so an automation could touch any team's data. Now each automation runs as a bounded `application` principal, and every data-access call an action makes is authorized exactly as that identity. An automation with no `runAs` fails to run with a clear error rather than falling back to the trusted client; legacy automations must be assigned a service account before they run again.

  What changed:

  - New top-level field `runAs` on automations (a `run_as_application_id` column + create/update inputs; `AutomationSchema.runAs`). Required on create; GitOps sets it via the `run-as` metadata label.
  - A new `coreServices.rpcClientAs(applicationId)` mints a short-lived, backend-signed app-principal token; the auth service resolves it LIVE to an `application` principal (reusing `enrichApplicationPrincipal`), so it flows through full `autoAuthMiddleware` enforcement. The dispatch engine threads this client into every action's `execute` as the required `context.rpcClient`.
  - Bind authority (anti-escalation): a user may only bind an application whose access rules are a subset of their own (`isApplicationBindable`); `getBindableApplications` lists only bindable apps, and the create/update handlers enforce the check.
  - `notification.sendTransactional` moves from service-only to access-gated (`notification.send`, a new access rule), so an automation's `runAs` can call the built-in `notify_user` / `notification.send` actions; trusted services still bypass via short-circuit.
  - A "Run as (Service Account)" picker in the automation editor, populated from `getBindableApplications` (server-side filtered to bindable apps), seeding from the loaded `runAs` on edit and passing it into create + update. First-class teaching UX: an inline info banner, a blocked Save with an inline hint until one is chosen, and an empty state linking to the Applications admin + docs when none are bindable.

  State and scale: `runAs` resolution is a pure read over shared tables; the app-principal token is self-contained and verified statelessly, so the per-run client is correct under horizontal scale.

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
  - @checkstack/auth-common@0.8.0
  - @checkstack/backend-api@0.21.0
  - @checkstack/notification-common@1.3.0
  - @checkstack/common@0.13.0
  - @checkstack/command-backend@0.2.0

## 0.4.33

### Patch Changes

- Updated dependencies [a57f7db]
  - @checkstack/backend-api@0.20.0
  - @checkstack/command-backend@0.1.33

## 0.4.32

### Patch Changes

- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
  - @checkstack/backend-api@0.19.0
  - @checkstack/command-backend@0.1.32

## 0.4.31

### Patch Changes

- Updated dependencies [6d52276]
- Updated dependencies [35bc682]
  - @checkstack/common@0.12.0
  - @checkstack/backend-api@0.18.0
  - @checkstack/auth-common@0.7.2
  - @checkstack/command-backend@0.1.31
  - @checkstack/notification-common@1.2.1

## 0.4.30

### Patch Changes

- @checkstack/backend-api@0.17.1
- @checkstack/command-backend@0.1.30

## 0.4.29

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

- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
  - @checkstack/common@0.11.0
  - @checkstack/backend-api@0.17.0
  - @checkstack/command-backend@0.1.29
  - @checkstack/notification-common@1.2.0
  - @checkstack/auth-common@0.7.1

## 0.4.28

### Patch Changes

- Updated dependencies [a06b899]
- Updated dependencies [a06b899]
  - @checkstack/backend-api@0.16.0
  - @checkstack/notification-common@1.1.1
  - @checkstack/command-backend@0.1.28

## 0.4.27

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
  - @checkstack/command-backend@0.1.27

## 0.4.26

### Patch Changes

- 080627f: Pin `kysely` to `^0.28.17` as a direct dependency to resolve CVE-2026-44635
  (JSON-path traversal injection via unsanitized path-leg metacharacters in
  `JSONPathBuilder.key()` / `.at()`). better-auth lists kysely as a peer
  dependency, and Bun was auto-resolving it through the optionalPeers
  mechanism — pinning here keeps us inside better-auth's peer range
  (`^0.28.5`) while picking up the fix.

  Two unrelated transitive vulnerabilities (`fast-uri` 3.1.0 → 3.1.2 covering
  CVE-2026-6321/6322, `protobufjs` 7.5.5 → 7.5.8 covering
  CVE-2026-44289/44290/44291/44293) were resolved by a plain lockfile refresh
  and do not require package version bumps.

- Updated dependencies [9016526]
  - @checkstack/common@0.10.0
  - @checkstack/auth-common@0.7.0
  - @checkstack/notification-common@1.1.0
  - @checkstack/backend-api@0.15.2
  - @checkstack/command-backend@0.1.26

## 0.4.25

### Patch Changes

- Updated dependencies [42abfff]
  - @checkstack/common@0.9.0
  - @checkstack/auth-common@0.6.6
  - @checkstack/backend-api@0.15.1
  - @checkstack/command-backend@0.1.25
  - @checkstack/notification-common@1.0.2

## 0.4.24

### Patch Changes

- Updated dependencies [50e5f5f]
  - @checkstack/auth-common@0.6.5
  - @checkstack/backend-api@0.15.0
  - @checkstack/common@0.8.0
  - @checkstack/command-backend@0.1.24
  - @checkstack/notification-common@1.0.1

## 0.4.23

### Patch Changes

- Updated dependencies [302cd3f]
  - @checkstack/backend-api@0.14.1
  - @checkstack/command-backend@0.1.23
  - @checkstack/auth-common@0.6.4
  - @checkstack/common@0.7.0
  - @checkstack/notification-common@1.0.0

## 0.4.22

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
  - @checkstack/auth-common@0.6.4
  - @checkstack/command-backend@0.1.22

## 0.4.21

### Patch Changes

- Updated dependencies [208ad71]
  - @checkstack/notification-common@0.3.0
  - @checkstack/backend-api@0.13.1
  - @checkstack/command-backend@0.1.21

## 0.4.20

### Patch Changes

- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
  - @checkstack/common@0.7.0
  - @checkstack/backend-api@0.13.0
  - @checkstack/auth-common@0.6.3
  - @checkstack/command-backend@0.1.20
  - @checkstack/notification-common@0.2.9

## 0.4.19

### Patch Changes

- 889dd8c: Fix session loss for LDAP and SAML authentication strategies

  The auth bridge was joining multiple `Set-Cookie` headers into a single comma-separated string, which corrupted cookie attributes. This caused the `session_token` cookie to inherit the 5-minute `maxAge` from the `session_data` cache cookie instead of the intended 7-day expiry. After the cookie expired from the browser, `get-session` returned `null` and all API calls failed with 401.

  Changed the `createSession` RPC contract to return `setCookies: string[]` (array) instead of `setCookie: string`, and updated LDAP/SAML consumers to use `Headers.append("Set-Cookie", ...)` to set each cookie as a separate header.

- Updated dependencies [889dd8c]
  - @checkstack/auth-common@0.6.2

## 0.4.18

### Patch Changes

- Updated dependencies [26d8bae]
  - @checkstack/backend-api@0.12.0
  - @checkstack/command-backend@0.1.19

## 0.4.17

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
  - @checkstack/auth-common@0.6.1
  - @checkstack/command-backend@0.1.18
  - @checkstack/notification-common@0.2.8

## 0.4.16

### Patch Changes

- Updated dependencies [54a5f80]
  - @checkstack/backend-api@0.11.0
  - @checkstack/command-backend@0.1.17

## 0.4.15

### Patch Changes

- @checkstack/backend-api@0.10.1
- @checkstack/command-backend@0.1.16

## 0.4.14

### Patch Changes

- Updated dependencies [23c80bc]
  - @checkstack/backend-api@0.10.0
  - @checkstack/command-backend@0.1.15

## 0.4.13

### Patch Changes

- e01945b: Reduce excessive /api/auth/get-session requests

  - Enable better-auth's `cookieCache` on the server (5-minute TTL) so repeated session
    checks verify a signed cookie instead of querying the database. Compatible with
    horizontal scaling since validation uses the shared `BETTER_AUTH_SECRET`.

  - Introduce a `SessionProvider` React context that fetches the session exactly once
    at the top of the component tree. All 7+ components that previously called
    `useSession()` independently now read from this shared context — eliminating
    duplicate HTTP requests on every page load.

  - Remove the `useAuthClient()` hook which created per-component better-auth client
    instances via `useMemo`, causing separate nanostore atoms and independent fetches.
    All imperative usages (signIn, signUp, resetPassword, etc.) now use the singleton
    `getAuthClientLazy()` instead.

## 0.4.12

### Patch Changes

- c0c0ed2: Introduce generic "Login Flows" to allow authentication strategies to define their own interaction patterns (form, redirect, or oauth) during registration. This fixes an issue where LDAP login attempts were incorrectly routed through the standard social login flow by instead providing a dedicated credential collection form for LDAP.
- c0c0ed2: Refactor manual session creation to use a secure, bridged oRPC endpoint. This ensures that custom authentication strategies (LDAP, SAML) leverage Better-Auth's native session establishment utilities, including cryptographic signing and reliable cookie attribute management.
- Updated dependencies [c0c0ed2]
- Updated dependencies [c0c0ed2]
  - @checkstack/backend-api@0.9.0
  - @checkstack/auth-common@0.6.0
  - @checkstack/command-backend@0.1.14

## 0.4.11

### Patch Changes

- 67158e2: Standardize package metadata, unify AJV versions to 8.18.0, and enforce monorepo architecture rules via updated ESLint configuration. This ensures consistent package discovery and runtime dependency safety across the platform.
- b839ccb: Security: Hardened production Docker image by upgrading Alpine system libraries, migrating to Drizzle beta (v1.0.0-beta.21), and implementing aggressive binary pruning to eliminate vulnerable build-time tools (esbuild/drizzle-kit).
- Updated dependencies [67158e2]
  - @checkstack/auth-common@0.5.7
  - @checkstack/backend-api@0.8.2
  - @checkstack/command-backend@0.1.13
  - @checkstack/common@0.6.4
  - @checkstack/notification-common@0.2.7

## 0.4.10

### Patch Changes

- eb353a4: Fix TypeError in better-auth initialization when LDAP or SAML strategies are enabled. Non-social strategies are now correctly filtered out from the socialProviders configuration, and standard social providers (GitHub) are correctly initialized using their respective factory functions.

## 0.4.9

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
  - @checkstack/auth-common@0.5.6
  - @checkstack/backend-api@0.8.1
  - @checkstack/common@0.6.3
  - @checkstack/command-backend@0.1.12
  - @checkstack/notification-common@0.2.6

## 0.4.8

### Patch Changes

- Updated dependencies [869b4ab]
  - @checkstack/backend-api@0.8.0
  - @checkstack/command-backend@0.1.11

## 0.4.7

### Patch Changes

- Updated dependencies [3dd1914]
  - @checkstack/backend-api@0.7.0
  - @checkstack/command-backend@0.1.10

## 0.4.6

### Patch Changes

- Updated dependencies [f676e11]
- Updated dependencies [48c2080]
  - @checkstack/common@0.6.2
  - @checkstack/backend-api@0.6.0
  - @checkstack/auth-common@0.5.5
  - @checkstack/command-backend@0.1.9
  - @checkstack/notification-common@0.2.5

## 0.4.5

### Patch Changes

- 0b9fc58: Fix workspace:\* protocol resolution in published packages

  Published packages now correctly have resolved dependency versions instead of `workspace:*` references. This is achieved by using `bun publish` which properly resolves workspace protocol references.

- Updated dependencies [0b9fc58]
  - @checkstack/auth-common@0.5.4
  - @checkstack/backend-api@0.5.2
  - @checkstack/command-backend@0.1.8
  - @checkstack/common@0.6.1
  - @checkstack/notification-common@0.2.4

## 0.4.4

### Patch Changes

- Updated dependencies [db1f56f]
  - @checkstack/common@0.6.0
  - @checkstack/auth-common@0.5.3
  - @checkstack/backend-api@0.5.1
  - @checkstack/command-backend@0.1.7
  - @checkstack/notification-common@0.2.3

## 0.4.3

### Patch Changes

- 66a3963: Update database types to use SafeDatabase

  - Updated all database type declarations from `NodePgDatabase` to `SafeDatabase` for compile-time safety

- Updated dependencies [66a3963]
  - @checkstack/backend-api@0.5.0
  - @checkstack/command-backend@0.1.6

## 0.4.2

### Patch Changes

- Updated dependencies [8a87cd4]
- Updated dependencies [8a87cd4]
- Updated dependencies [8a87cd4]
  - @checkstack/auth-common@0.5.2
  - @checkstack/backend-api@0.4.1
  - @checkstack/common@0.5.0
  - @checkstack/command-backend@0.1.5
  - @checkstack/notification-common@0.2.2

## 0.4.1

### Patch Changes

- Updated dependencies [83557c7]
- Updated dependencies [83557c7]
  - @checkstack/backend-api@0.4.0
  - @checkstack/common@0.4.0
  - @checkstack/command-backend@0.1.4
  - @checkstack/auth-common@0.5.1
  - @checkstack/notification-common@0.2.1

## 0.4.0

### Minor Changes

- d94121b: Add group-to-role mapping for SAML and LDAP authentication

  **Features:**

  - SAML and LDAP users can now be automatically assigned Checkstack roles based on their directory group memberships
  - Configure group mappings in the authentication strategy settings with dynamic role dropdowns
  - Managed role sync: roles configured in mappings are fully synchronized (added when user gains group, removed when user leaves group)
  - Unmanaged roles (manually assigned, not in any mapping) are preserved during sync
  - Optional default role for all users from a directory

  **Bug Fix:**

  - Fixed `x-options-resolver` not working for fields inside arrays with `.default([])` in DynamicForm schemas

### Patch Changes

- Updated dependencies [d94121b]
  - @checkstack/backend-api@0.3.3
  - @checkstack/auth-common@0.5.0
  - @checkstack/command-backend@0.1.3

## 0.3.0

### Minor Changes

- 993d81a: Export role ID constants (USERS_ROLE_ID, ANONYMOUS_ROLE_ID, APPLICATIONS_ROLE_ID) for consistent usage across the codebase. Added protection to prevent deleting users with the admin role.
- df6ac7b: Added onboarding flow and user profile

### Patch Changes

- Updated dependencies [df6ac7b]
  - @checkstack/auth-common@0.4.0

## 0.2.2

### Patch Changes

- Updated dependencies [7a23261]
  - @checkstack/common@0.3.0
  - @checkstack/backend-api@0.3.2
  - @checkstack/auth-common@0.3.0
  - @checkstack/notification-common@0.2.0
  - @checkstack/command-backend@0.1.2

## 0.2.1

### Patch Changes

- @checkstack/backend-api@0.3.1
- @checkstack/command-backend@0.1.1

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

- 95eeec7: # Auto-login after credential registration

  Users are now automatically logged in after successful registration when using the credential (email & password) authentication strategy.

  ## Changes

  ### Backend (`@checkstack/auth-backend`)

  - Added `autoSignIn: true` to the `emailAndPassword` configuration in better-auth
  - Users no longer need to manually log in after registration; a session is created immediately upon successful sign-up

  ### Frontend (`@checkstack/auth-frontend`)

  - Updated `RegisterPage` to use full page navigation after registration to ensure the session state refreshes correctly
  - Updated `LoginPage` to use full page navigation after login to ensure fresh permissions state when switching between users

- Updated dependencies [9faec1f]
- Updated dependencies [827b286]
- Updated dependencies [f533141]
- Updated dependencies [aa4a8ab]
  - @checkstack/auth-common@0.2.0
  - @checkstack/backend-api@0.3.0
  - @checkstack/command-backend@0.1.0
  - @checkstack/common@0.2.0
  - @checkstack/notification-common@0.1.0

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

- Updated dependencies [97c5a6b]
- Updated dependencies [8e43507]
  - @checkstack/backend-api@0.2.0
  - @checkstack/auth-common@0.1.0
  - @checkstack/common@0.1.0
  - @checkstack/command-backend@0.0.4
  - @checkstack/notification-common@0.0.4

## 0.0.3

### Patch Changes

- f5b1f49: Improved BASE_URL handling with fallback defaults for local development.
- Updated dependencies [f5b1f49]
- Updated dependencies [f5b1f49]
- Updated dependencies [f5b1f49]
  - @checkstack/backend-api@0.1.0
  - @checkstack/common@0.0.3
  - @checkstack/command-backend@0.0.3
  - @checkstack/auth-common@0.0.3
  - @checkstack/notification-common@0.0.3

## 0.0.2

### Patch Changes

- d20d274: Initial release of all @checkstack packages. Rebranded from Checkmate to Checkstack with new npm organization @checkstack and domain checkstack.dev.
- Updated dependencies [d20d274]
  - @checkstack/auth-common@0.0.2
  - @checkstack/backend-api@0.0.2
  - @checkstack/command-backend@0.0.2
  - @checkstack/common@0.0.2
  - @checkstack/notification-common@0.0.2

## 1.1.0

### Minor Changes

- a65e002: Add command palette commands and deep-linking support

  **Backend Changes:**

  - `healthcheck-backend`: Add "Manage Health Checks" (⇧⌘H) and "Create Health Check" commands
  - `catalog-backend`: Add "Manage Systems" (⇧⌘S) and "Create System" commands
  - `integration-backend`: Add "Manage Integrations" (⇧⌘G), "Create Integration Subscription", and "View Integration Logs" commands
  - `auth-backend`: Add "Manage Users" (⇧⌘U), "Create User", "Manage Roles", and "Manage Applications" commands
  - `command-backend`: Auto-cleanup command registrations when plugins are deregistered

  **Frontend Changes:**

  - `HealthCheckConfigPage`: Handle `?action=create` URL parameter
  - `CatalogConfigPage`: Handle `?action=create` URL parameter
  - `IntegrationsPage`: Handle `?action=create` URL parameter
  - `AuthSettingsPage`: Handle `?tab=` and `?action=create` URL parameters

### Patch Changes

- Updated dependencies [b4eb432]
- Updated dependencies [a65e002]
- Updated dependencies [a65e002]
  - @checkstack/backend-api@1.1.0
  - @checkstack/common@0.2.0
  - @checkstack/command-backend@0.1.0
  - @checkstack/auth-common@0.2.1
  - @checkstack/notification-common@0.1.1

## 1.0.1

### Patch Changes

- Updated dependencies [e26c08e]
  - @checkstack/auth-common@0.2.0

## 1.0.0

### Major Changes

- 8e889b4: Add consumer group support to Queue API for distributed event system. BREAKING: consume() now requires ConsumeOptions with consumerGroup parameter.

### Minor Changes

- ffc28f6: ### Anonymous Role and Public Access

  Introduces a configurable "anonymous" role for managing permissions available to unauthenticated users.

  **Core Changes:**

  - Added `userType: "public"` - endpoints accessible by both authenticated users (with their permissions) and anonymous users (with anonymous role permissions)
  - Renamed `userType: "both"` to `"authenticated"` for clarity
  - Renamed `isDefault` to `isAuthenticatedDefault` on Permission interface
  - Added `isPublicDefault` flag for permissions that should be granted to the anonymous role by default

  **Backend Infrastructure:**

  - New `anonymous` system role created during auth-backend initialization
  - New `disabled_public_default_permission` table tracks admin-disabled public defaults
  - `autoAuthMiddleware` now checks anonymous role permissions for unauthenticated public endpoint access
  - `AuthService.getAnonymousPermissions()` with 1-minute caching for performance
  - Anonymous role filtered from `getRoles` endpoint (not assignable to users)
  - Validation prevents assigning anonymous role to users

  **Catalog Integration:**

  - `catalog.read` permission now has both `isAuthenticatedDefault` and `isPublicDefault`
  - Read endpoints (`getSystems`, `getGroups`, `getEntities`) now use `userType: "public"`

  **UI:**

  - New `PermissionGate` component for conditionally rendering content based on permissions

- 32f2535: Refactor application role assignment

  - Removed role selection from the application creation dialog
  - New applications now automatically receive the "Applications" role
  - Roles are now manageable inline in the Applications table (similar to user role management)
  - Added informational alert in create dialog explaining default role behavior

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
- Updated dependencies [71275dd]
- Updated dependencies [ae19ff6]
- Updated dependencies [32f2535]
- Updated dependencies [b55fae6]
- Updated dependencies [b354ab3]
- Updated dependencies [81f3f85]
  - @checkstack/common@0.1.0
  - @checkstack/backend-api@1.0.0
  - @checkstack/auth-common@0.1.0
  - @checkstack/notification-common@0.1.0
