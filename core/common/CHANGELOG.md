# @checkstack/common

## 1.0.1

### Patch Changes

- 20d9252: Take version ranges of `nodemailer`, `pg` and Playwright like the other
  packages, so that an update never installs a second copy of them, and pin
  `lucide-react` to 1.96.0.

## 1.0.0

### Major Changes

- fe5dedc: Team roles gain Responder (read and operate) between Viewer and Editor, and Owner is an Editor that may also share. `@checkstack/common` exports the pure access engine (`evaluateAccess`, `teamRolesSatisfying`, `TEAM_ROLES`, `isPrivateObject`, `inheritedRoleSatisfies`); `TeamAccessAction` is now `read | operate | manage` and an `operate` rule is checked at `operate` instead of being treated as `manage`. `instanceAccess` modes (`parentScope`, `typeScoped`, `create.parent`) and `objectRef.action` accept the new levels, and `objectRef` accepts `share`.

  `@checkstack/backend-api` adds the inheritance extension point `resourceResolverRegistry.inheritance` (`ResourceInheritanceRegistry`, `ResourceInheritanceEdge`): a domain plugin registers `{ childType, parentType, kind, parentsOf, childrenOf }` so its type follows a team's role on its systems, and calls `linksChanged` after link changes. `AuthService.check`, `listAccessibleObjectIds` and `hasAnyTypeGrant` accept `operate`.

  BREAKING CHANGES:

  - Type level only: `TeamAccessAction` gains `operate`. Code that switched exhaustively over `"read" | "manage"` must handle it.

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

- fe5dedc: Write a local id at every extension point

  Some extension points asked for `nats`, others for `acme-nats.nats`. Now every one of them takes the local id and the platform adds your plugin id. An id that already starts with your own plugin id is taken as it is, so code that wrote the full id still works. The stored ids are the same as before.

  BREAKING CHANGES:

  - An id with a dot must start with your own plugin id. Any other dotted id is refused at registration, with the plugin and the id in the error.
  - The `contributions.ids` setting of `createExtensionPoint` is `"local"`, `"qualified"`, `"legacy"` or `"given"`. `"either"` is removed.

- fe5dedc: Export every shared name from one package

  Editors offered the same type from two packages. Each name now has one home, and importing it from anywhere else fails to compile.

  BREAKING CHANGES:

  - `Versioned`, `migrationChain`, `defineHook`, `secret`, `configString`, `configNumber`, `configBoolean`, `Logger`, `TransportClient`, the assertion types and the JSON schema helpers are exported by `@checkstack/common`, no longer also by `@checkstack/backend-api`.
  - `defineAutomationTemplate`, `entityRef`, `TargetDimension` and the related types are exported by `@checkstack/automation-common` only.
  - `SystemSignal`, `SystemSignalTone`, `SystemSignalsMap` and `signalStatusKind` are exported by `@checkstack/triage-common` only.
  - `NotificationSubject` and `SUBJECT_STATUS_EMOJI` are exported by `@checkstack/notification-common` only.
  - `CapabilityLevel` and its helpers, and `PluginSource`, are exported by `@checkstack/common` only.
  - `StorageSizeClass` and `AdapterCapabilities` are exported by `@checkstack/storage-common` only.
  - `CallEvent`, `CallOutcome`, `PlaceCallRequest` and `SpeechReply` are exported by `@checkstack/voice-common` only.
  - `DocumentVersioning` and `assertDocumentVersioning`, `ListServicesAcrossStreamsSchema` and `BROWSER_STEPS_KIND_ID` are no longer exported. `MAX_OTLP_VALUE_DEPTH` is exported by `@checkstack/otlp-wire` only.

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

- fe5dedc: Typed object arguments for every remaining plugin-facing helper, `Text` for user-visible foundation labels, a bound event bus and a required integration-provider `config`, finishing the 1.0 foundation surface.

  BREAKING CHANGES:

  - One typed object per call. `emitHook({ hook, payload })` (also `context.emitHook`), `onHook({ hook, listener, options? })`, `eventBus.emit({ hook, payload, meta? })`, `eventBus.emitLocal({ hook, payload, meta? })`, `eventBus.subscribe({ hook, listener, options? })`, `settings.set({ def, value })`, `withScopedTransaction({ db, run })`, `notFound({ what, id?, message? })`, `orThrow({ value, what, id?, message? })`, `rpcClientAs({ applicationId })`, `rpcClientAsUser({ userId })`, `signalService.broadcast({ signal, payload })`, `sendToUser({ signal, userId, payload })`, `sendToUsers({ signal, userIds, payload })`, `sendToAuthorizedUsers({ signal, userIds, payload, pluginMetadata, accessRule })`, worker `enqueue({ data, priority?, startDelay?, jobId? })` and `handler: ({ data, job }) => ...`, `findBlockingCidr({ ip, denyCidrs })`, `new SsrfBlockedError({ host, blockedIp, cidr })`, `withConfigMeta({ schema, meta })` and `createForPlugin({ data, pluginId })`. Every in-repo caller is migrated; `scripts/plugin-facing-object-args.test.ts` fails when a plugin-facing export grows a second positional parameter (the health-check, notification, queue and cache shapes stay on its allow-list until their own reshapes).
  - `coreServices.eventBus` is bound to the plugin that requested it: `subscribe` no longer takes a `pluginId`, and every subscription made through it is tracked and removed when the plugin is uninstalled (like `onHook`). The unbound bus is `hostServices.eventBus` (`HostEventBus`, `subscribe({ pluginId, ... })`) from `@checkstack/backend-api/host`, for the platform plugins that ship with the host. `createMockEventBus()` implements the bound shape.
  - User-visible foundation strings are `Text`: `PluginResourceKind.label` and `labelPlural`, `VerificationIssueResult.message` (resolve with `resolveText`), and the integration provider `documentation.setupGuide`. `ReadinessCheck` and `env.registerReadinessCheck` keep `name` as the stable probe id and gain an optional `label: Text`; the `/ready` snapshot reports the resolved `label` per probe.
  - `IntegrationProvider` extends `RegistryDefinition` directly: `config` is required (no `Omit` hack, default `TConnection` is `unknown`), and the `listProviders` output drops `hasConnectionSchema` (every provider has connections).
  - `ConfigRegistryValidator` is unchanged: it already has the additive `configOf` and is registered through an owned registry keyed by registry id, so a duplicate registry validator throws.

- fe5dedc: Contract baseline for the 1.0 plugin API.

  BREAKING CHANGES:

  - `RegistryDefinition` gains optional `docsUrl`, `category`, `order`, `deprecated`, `stability`, `since`, `keywords` and `capabilities`, plus `toRegistryMetaDto` and `compareRegistryEntries`. `order` is the one ordering name platform-wide.
  - New `ConnectionTestOutcome` / `connectionTestResultSchema` / `runConnectionTest` in `@checkstack/common` replace the four ad-hoc test-connection result shapes (`{success}` in integrations is now `{ok}`; `AuthStrategyTestResult` is removed).
  - New qualified-id helpers (`qualifyId`, `assertQualifiedBy`, `parseQualifiedId`, `qualifiedIdSchema`) and `qualifyIdsSql` in `@checkstack/drizzle-helper` for append-only id-qualifying migrations.
  - New `createOwnedRegistry` / `createOwnedList` in `@checkstack/backend-api`: duplicate registrations now throw naming both plugins (they used to overwrite or keep the first), and the plugin manager removes a plugin's contributions from every registry on uninstall.
  - `ConfigRegistryValidator` gains `configOf` so the AI dry run honours config migrations.
  - The `DEFINED_*` and widget brand symbols use `Symbol.for(...)`.

- fe5dedc: Declare a team-scopable resource once with `defineResource` and register it with `env.registerResource`.

  `defineResource(pluginMetadata, noun, { label, levels: { read, operate?, manage } })` returns the rules (`rules`, `allRules`) and a branded `ResourceType` (`type`) that equals `<pluginId>.<noun>` by construction. `defineAccessRule` declares a rule that guards no team-scopable object, and `flattenAccessRules` collects the rules of a plain record. In the backend, `env.registerResource(resource, { inherits? })` registers the rules, the resolver (the read rule id is derived) and the inheritance edge together through the returned `provide({ resolver, links })` / `linksChanged()` handle. When a plugin declares no capability for a resource's rules, `<noun>View/Operate/Manage` capabilities are derived; claiming only some of a resource's rules fails the boot.

  Rule ids, resource type strings and capability ids are unchanged, so stored roles and `relation_tuple` grants keep working and no data migration is needed.

  BREAKING CHANGES:

  - `accessPair`, `access`, `resourceType`, `AccessLevelConfig` are removed from `@checkstack/common`. Use `defineResource` for a resource (`.rules`, `.type`) and `defineAccessRule` for a single rule.
  - The `isDefault` field is removed from `AccessRule`. It was inert since 1.0; declare a `view` capability to put a rule in Viewer.
  - `ResourceResolverRegistry.register` and `ResourceInheritanceEdge.childType` accept only the branded `ResourceType` returned by `defineResource(...).type`. Register resolvers and inheritance through `env.registerResource` instead of calling the registry directly.

- fe5dedc: `operationType` is derived from `ai.effect`, and a mutate or destructive `ai` block now generates the AI mutation tool.

  `proc()` resolves `operationType` (read -> query, mutate/destructive -> mutation) and stores it, so the REST verb, the SDK, the API snapshots and the frontend hooks are unchanged. A mutate/destructive procedure gets a generated tool: a dry run that validates the input against the procedure schema (every issue at once), a readable confirm card shaped by the optional declarative `ai.preview`, then the call as the user with the procedure's own access rules.

  BREAKING CHANGES:

  - `ai: { coveredBy: "<tool name>" }` is removed. Use `ai: { handTool: <AiToolRef> }` with a ref from `defineAiToolRef` (declared in the owning `*-common` package and named by the backend when it registers the tool).
  - `operationType` is no longer written next to an `ai.effect`; a value that contradicts the effect is a type error. It stays required for `ai: { exclude }`, `ai: { handTool }`, `service` and `anonymous` procedures, and for a read that must be a `POST`.
  - `ProcedureMetadataBase.operationType` is optional on the type (the resolved value is always present at runtime); `proc()` takes `ProcedureMetaInput` and returns the resolved metadata.
  - `AiProcedureExposure` is `AiReadTool | AiWriteTool | { exclude } | { handTool }`.
  - ai-backend: `danglingCoveredBy` on the contract tool sync report is `danglingHandTools`; `collectContractExposures` returns `handTools` instead of `coveredBy`.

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

- fe5dedc: Every assertable collector result field now declares a required `symptom`: a short lower-case predicate ("stopped receiving samples") that the health-check problem story reads after the failing item's name. Every in-tree collector declares one.

  BREAKING CHANGES:

  - `AssertableField` (`defineCollectorResult`) and its DTO require `symptom`. A collector that does not set it no longer compiles.

- fe5dedc: One hook naming convention, generic resource lifecycle hooks and anomaly hooks.

  Every hook id is `<pluginId>.<noun>.<event>` (core hooks `core.<noun>.<event>`): lowercase, hyphens inside a segment, past-tense event, with a declared `version` and `description`. A public hook lives in its owner's `*-common` or `*-backend-api`; plumbing is marked `internal: true`. `scripts/hook-contract.test.ts` enforces it. Renamed hooks keep the old id in `legacyIds`, so deliveries queued across the upgrade are drained; no hook id is stored in a database table, so no data migration is needed.

  BREAKING CHANGES:

  - Hook ids renamed (old id kept in `legacyIds`): `core.accessRules.registered` -> `core.access-rules.registered`; `auth.user.deleted` -> `core.user.deleted`; `core.plugins.ready` -> `core.plugins.settled`; `core.plugin.deregistering` -> `core.plugin.deregistration-started`; `core.plugin.installing` -> `core.plugin.installation-started`; `core.platform.shutdown` -> `core.platform.shutdown-started`; `notification.delivered` / `notification.failed` -> `notification.delivery.succeeded` / `notification.delivery.failed`; `ai.toolCalled` -> `ai.tool.called`; `gitops.sync.eventRecorded` -> `gitops.sync.event-recorded`; `gitops.sync.providerCompleted` -> `gitops.sync.provider-completed`; `script-packages.changed` -> `script-packages.package.changed`; `script-sandbox.policy-changed` -> `script-packages.sandbox-policy.changed`; `satellite.removed` -> `satellite.satellite.removed`; `problems.problem.flapping` -> `problems.problem.flapped`. Persisted automation trigger ids are unchanged.
  - `satelliteHooks` moved from `@checkstack/satellite-backend` to `@checkstack/satellite-common`.
  - `Hook` gained the required `internal` field (set by `defineHook`).

  Added: `coreHooks.resourceCreated` / `coreHooks.resourceUpdated` (`core.resource.created|updated`) beside `resourceDeleted`, and `emitResourceLifecycle({ emitHook, event, resourceType, ids, changedFields? })`; `anomaly.anomaly.detected` and `anomaly.anomaly.cleared` (with the `anomaly.detected` / `anomaly.cleared` automation triggers); `scripts/resource-lifecycle-emission.test.ts` fails unless every team-scoped resource type emits all three lifecycle events. See the new Hooks reference page.

  Transactional outbox: a hook declared `outbox: true` (`core.resource.created|updated|deleted`, `incident.incident.*`, `maintenance.window.*`, `anomaly.anomaly.*`) is recorded in a new platform table `hook_outbox` (core backend migration 0006) by `emit` (inside the caller's transaction when `emitHook({ tx })` / `emitResourceLifecycle({ tx })` is given) and relayed to the bus with at-least-once retry, leased per row so each is relayed once per cluster. Emitters no longer throw after a committed write and the log-and-swallow wrappers are gone. `created` and `updated` are durable like `deleted`.

- fe5dedc: Make `instanceAccess` a discriminated union on `by`, add the `listFilter` mode and require `docs`/`ai` by type.

  `instanceAccess` now has one variant per mode: `global`, `id` (`param`), `listFilter`, `record` (`key`), `create`, `parent` (`type`, `idParam`), `parentRecord` (`type`, `key`), `bulk` (`idsParam`), `type` and `object`. A procedure on a `defineResource` rule must declare a mode (compile error otherwise). Resource types in modes are the branded `ResourceType`; platform packages use `foreignResourceType({ qualified })`. `listFilter` resolves the caller's `ReadScope`; handlers apply it in SQL with `readScopeOf` and `readScopeSql`, so filtering happens before limit/offset and totals are exact. `docs` and `ai` are required by type on user, public and authenticated procedures. `rpc.registerRouter` registers the access rules the contract uses; `registerAccessRules` is only for rules no procedure carries. Access rules carry `qualifiedId`. Rule ids, resource types and persisted grants are unchanged (no migration).

  BREAKING CHANGES:

  - The old `instanceAccess` object forms are removed: `idParam` becomes `{ by: "id", idParam }`, `create: {...}` becomes `{ by: "create", ... }`, `parentScope` becomes `{ by: "parent", type, idParam }` or `{ by: "parentRecord", type, key }`, `bulkManage: { idsParam }` becomes `{ by: "bulk", idsParam }`, `typeScoped` becomes `{ by: "type" }`, `global: true` becomes `{ by: "global" }`.
  - `listKey` is removed. Use `{ by: "listFilter" }` and apply `readScopeOf({ context })` in the query. `context.listAccess`, `readableIdPage` and `fillReadablePage` are removed.
  - `recordKey` is now `{ by: "record", key }` and only for records keyed by the rule's own resource ids. A record keyed by parent ids (for example system ids) must use `parentRecord`.
  - `qualifyAccessRuleId` is removed. Use `rule.qualifiedId`.
  - `ai` and `docs` are required on every `user`, `public` and `authenticated` procedure; a `service` procedure may not carry `ai`.

- fe5dedc: Upgrade lucide-react to 1.91.0 (pinned exactly in `@checkstack/common`).

  BREAKING CHANGES:

  - The `LucideIconName` / `IconName` types follow lucide 1.91. 57 icons were renamed, for example `Trash2` is now `Trash`, `CircleAlert` is now `CircleExclamationPoint`, `TriangleAlert` is now `TriangleExclamationPoint`, `ShieldAlert` is now `ShieldExclamationPoint` and `Link2` is now `LinkHorizontal`. Plugins that name an icon in a route, setting, problem kind or alert type must use the new name.
  - Stored and authored names keep working: `DynamicIcon` maps an old name to its current one through the new `legacyLucideIconNames` / `resolveIconName` exports, so saved alert types, GitOps files and older plugins still show their icon.
  - New plugin scaffolds depend on lucide-react `^1.91.0`.

- fe5dedc: A procedure with no access rule no longer crashes a page. `resolveProcedureGate` threw for such procedures, so in rc.5 the system Checks tab ("Plugin contribution healthcheck.system-tab.checks failed to load") and the guest Home section crashed. It now returns a typed rule-less gate that every caller must handle, and the real access API agrees with the test persona API: a rule-less procedure admits every caller its userType admits, and a post-filtered read that needs sign-in no longer admits a guest.

  BREAKING CHANGES:

  - `resolveProcedureGate` and `resolveCallGate` return `ResolvedProcedureGate` (`ProcedureGate | NoRuleGate`) instead of throwing for a procedure with no access rule. Narrow on `kind === "noRule"` before reading `accessRule`.

- fe5dedc: Branded ids, `defineHook`, entity-driven triggers, framework-enforced GitOps lock.

  BREAKING CHANGES:

  - `createHook` is removed. Use `defineHook({ id, payload })` from `@checkstack/common`: the payload is a zod schema, so the type and the runtime check are one definition. Hook ids are unchanged.
  - `ArtifactTypeId`, `EntityKind` and `ToolName` are branded. Mint them with `defineArtifactType`, `defineEntity` and the tool registry; a plain string no longer type-checks. `produces` and `consumes` of an action take artifact type definitions (not strings), and `registerResource({ inherits: { parent } })` takes the parent resource definition. Persisted ids and tool names are byte-identical.
  - `defineEntity` takes `triggers` and `toPayload`; the extension point registers each trigger and derives the Stage-1 routing ids from the entity change. `registerChangeDeriver` and hand-written entity-driven trigger setups are removed. Trigger ids are unchanged (`${pluginId}.${id}`).
  - The AI tool registry is keyed by `ToolName`: `getTool`, `hasTool` and `unregister` take one, `resolveName` returns `ToolName | undefined`. Use the new `registry.findTool(anySpelling)` to resolve a name from outside.
  - GitOps lock: declare `gitops: { kind, idParam }` in a procedure's `meta`; the RPC pipeline rejects a write on a GitOps-managed object with FORBIDDEN before the handler runs. Hand-written `enforceNotGitOpsLocked` checks and the `GitOpsApi` client they used are removed. New `coreServices.gitopsLock`, `GitOpsLockService` and `assertNotGitOpsLocked`.
  - Every backend uses one shared drizzle config and `checkstack-migrate-generate` for `bun run generate`; the per-package `drizzle.config.ts` is removed. Migration folders are unchanged.

- fe5dedc: Single serializable `Gate`, synthesized settings routes and typed route placement.

  BREAKING CHANGES:

  - `PluginRoute` loses `accessRule`, `manageCapability`, `nav` and `isVisible` and takes a required `gate` (`{ procedure }`, `{ signedIn }`, `{ anyRule }`, `{ managesAnyTeam }`, `{ inAnyTeam }`, `{ public }`, `{ all }`, `{ any }`). One evaluator (`evaluateGate`) guards the route, the sidebar entry, the settings landing and the command palette. Use `{ procedure: <write procedure> }` where you used `accessRule` + `manageCapability`.
  - `AccessApi.useRouteAccess` is replaced by `useGateAccess(gate)` and `useGatePrincipal()`. `SettingsGate`, `evaluateSettingsGate`, `SettingsPrincipal` and `describeWhoCanChangeRoute` are removed; section gates are `Gate`s and `describeWhoCanChange({ gate })` is the single text entry.
  - Settings pages produce their routes: hand-written `/settings/<page>` route specs are removed, `defineSettingsPage` takes `routes`, `section.route` and `subRoutes`, and plugins export `settingsRouteMap(page)`. `iconName` is renamed `icon`. The frontend registers `settings.pages: [{ descriptor, load, ... }]`.
  - `RouteSpec` requires `ia`; a listed placement requires `icon` (a Lucide icon name); `parentRoute` is a local route key (or a route object for another plugin); `mount` is typed from `RESERVED_MOUNTS`. The `nav-visibility` helpers and the `missing-ia`, `nav-without-listed` and `settings-group-mismatch` audit kinds are removed.
  - Tour anchors are built with `navAnchor(...)` (same strings); the unused `tourNodeAnchor`, `tourNavAnchor` and `tourSettingsAnchor` helpers of `@checkstack/tips-common` are removed.
  - `@checkstack/telemetry-common`: `canSeeSignalsExplorer` is replaced by the `SIGNALS_EXPLORER_GATE` gate.
  - `@checkstack/catalog-common`: a system tab's `emptyState.actionId` is replaced by `emptyState.action`, a typed extension reference.

  Route ids, paths and legacy redirects are unchanged; six settings pages gain a `:section` deep-link route.

- fe5dedc: Settings, config schemas, secrets and registries share one shape.

  - `defineSettings` (in `@checkstack/common`) declares a plugin setting once (stored shape, version, migrations, default, access, AI descriptions) and emits the get and update procedures; `env.registerSettings` implements them and `coreServices.settings` reads and writes them from a handler.
  - `ConfigService` takes one object and a `Versioned`: `get({ id, config })`, `getRedacted`, `set({ id, config, data })`, `delete({ id })`.
  - One secret marker, `secret()` / `secret({ id })`; `configSecret` and `configString({ "x-secret": true })` are removed. `coreServices.secrets` (`resolver`, `internal`) replaces the three secret service references.
  - Queue plugins, cache plugins and integration providers use `{ id, label, description?, icon?, config: Versioned }`.
  - Config schemas are audited at registration in development and test; `createSingleOwnerExtensionPoint`, contributor-attributed contribution errors and `pluginmanager.listExtensionPoints` are new.

  BREAKING CHANGES:

  - `ConfigService.get/getRedacted/set/delete` take an object (`{ id, config, data }`) instead of positional `(id, schema, version, migrations)`. Wrap the schema, version and migrations in `new Versioned({ version, schema, migrations })`.
  - `configSecret(...)` and `configString({ "x-secret": true })` are removed. Use `secret()` (or `secret({ id })` for the extraction channel); stored values are unchanged.
  - `secretResolverRef`, `secretAdminRef` and `internalSecretsRef` are replaced by `coreServices.secrets` (`resolver`, `internal`).
  - `QueuePlugin` and `CachePlugin`: `displayName` is `label`; `configVersion`, `configSchema` and `migrations` are folded into `config: Versioned`.
  - `IntegrationProvider`: `displayName` is `label` and `connectionSchema` is `config`.
  - `registerRouter` no longer accepts a router that implements settings procedures emitted by `defineSettings`; the host implements them.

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

- fe5dedc: Problem story foundation: the problem page now leads with what is wrong in plain language and never shows a raw id.

  - `@checkstack/common`: `StoredText` (`StoredTextSchema`, `toStoredText({ ref, params })`, `resolveStoredText`) for text that is persisted as JSON and still translatable.
  - `@checkstack/frontend-api`: `useText()` resolves `StoredText`; the `DisplayNameRegistry` (`registerDisplayNameNamespace`, `FrontendPlugin.displayNames`, `useDefinitionNameLookup`) lets the owning plugin name its ids with a batched, deduplicated lookup; `usePluginClientFactory`.
  - `@checkstack/ui`: `DefinitionName`, `useDefinitionName(s)` (stored label, then registry, then "Unknown {noun}", skeleton while loading, raw id only as a tooltip).
  - `@checkstack/problems-common`: `ProblemStorySchema` (findings, groups, items, facts, links), `diffStories`, `defineStoryLinkResolver` and `resolveStoryLinks`; `ProblemDetail` gains `story`, `storyAtOpen` and `hasStory`, `ProblemSummary` gains `trend`.
  - `@checkstack/problems-backend-api` / `@checkstack/problems-backend`: `report()` accepts an optional `story`; stored in three new nullable columns (new migration), recomputed on every report and at close, with `trend`. Old rows read back a default story built from title and summary. An unknown kind shows "Unknown problem type" instead of its id.
  - `@checkstack/problems-frontend`: the problem page is rebuilt: headline and trend, action bar, grouped findings with then-to-now deltas, "Where to look" links resolved through their owners, timeline and technical details folded away; kinds without a story keep their evidence renderer in the findings position.
  - `@checkstack/healthcheck-backend`: test fixtures follow the new snapshot shape.

  BREAKING CHANGES:

  - `ProblemSnapshot` and `ProblemDetail` carry a required `story`; `DisplayNameNamespace.noun` is required.
  - `useText()` now accepts `Text | StoredText`.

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

- fe5dedc: An update changes only the fields it receives.

  Changing one setting of a log, metric or trace stream, an SLO, an anomaly rule, a health-check assignment, a status page theme, the script sandbox policy and several other settings through the API, the assistant or a form could reset fields the caller had not sent to their defaults. Every update now leaves an omitted field as it is, at every depth. Stored data is unchanged.

  For plugin authors: `partialUpdate(schema)`, `mergePartialUpdate({ schema, current, update })` and `wholeValue(schema)` in `@checkstack/common` build and apply an update input.

  BREAKING CHANGES:

  - `defineSettings` has no `update` mode any more: the update procedure always merges the fields it receives. Remove `update: "merge"` or `update: "replace"`.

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

- fe5dedc: @checkstack/common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

  BREAKING CHANGES:

  - Moved to `@checkstack/common/host`, which is for the platform only: `ApiProtocolPrefix`, `BACKEND_PLUGIN_TYPES`, `CheckstackPackageType`, `DEFAULT_API_VERSION`, `DEFAULT_DEV_PERSONA`, `DEV_ADMIN_IDENTITY`, `DEV_PERSONA_COOKIE`, `DEV_PERSONA_DESCRIPTIONS`, `DEV_PERSONA_ENV`, `DEV_PERSONA_TEAM`, `DEV_PERSONA_USERS`, `DOCS_BASE_PATH`, `DURATION_UNIT_LABELS`, `FIRST_PARTY_SCOPE`, `FRONTEND_PLUGIN_TYPES`, `GateCapabilityGap`, `HOST_SHARED_DEPENDENCIES`, `IA_LEVEL1`, `IA_SETTINGS_SECTIONS`, `IaSettingsSection`, `MENTION_SCHEME`, `MISSING_ERROR_TEXT`, `NON_LOADABLE_PACKAGE_TYPES`, `NpmPluginSource`, `OFFLINE_ERROR_TEXT`, `PLUGIN_API_VERSION`, `PLUGIN_PARTS`, `PLUGIN_PART_EXPORTS`, `PLUGIN_PART_SOURCES`, `PluginPart`, `PluginRuleError`, `acceptCorrelationId`, `apiRouterKey`, `auditChangeLevelGate`, `auditContractAiExposure`, `auditContractDocs`, `auditContractInputBounds`, `auditGateCapabilities`, `auditSettingsCapabilities`, `auditSettingsChangeGates`, `backendEntryFile`, `backendModuleSpecifier`, `bestDurationUnit`, `buildVersionedApiPath`, `clientDefinitionVersion`, `corePluginMetadata`, `deriveResourceCapabilities`, `describeDeprecation`, `devPersonaPrincipal`, `exportTarget`, `fieldKindOf`, `fillTextParams`, `findRemoteNameCollisions`, `formatApiVersionSegment`, `frontendEntryFile`, `gateRules`, `gateTeamTypes`, `getDeclaredClientApiVersion`, `getSecretId`, `githubPluginSourceSchema`, `hasBackendPart`, `hasFrontendPart`, `hostEnginesRange`, `iaNodeLabel`, `iaNodeParent`, `identityOfPersona`, `isContentHashedFileName`, `isContributedSettingsSection`, `isDefinitiveError`, `isExemptPlacement`, `isFirstPartyPackage`, `isIaNodeId`, `isNodePlacement`, `isReservedMountPath`, `isRoutePlacement`, `isSecretFieldPath`, `isSettingsPageDescriptor`, `isUnchangedStoredValue`, `isUnreachableError`, `mfRemoteName`, `midSentence`, `mountViolation`, `npmPluginSourceSchema`, `pairSecretItems`, `parseApiRouterKey`, `parseMentionHref`, `parsePluginAssetPath`, `personaFromCookieHeader`, `pluginAssetBase`, `pluginError`, `rangeMessage`, `readableJsonPath`, `readsGate`, `redactSchema`, `resolveIconName`, `resourceThing`, `routeFullPath`, `sanitizeSvg`, `schemaHasSecret`, `settingsPageGate`, `splitVersionedApiPath`, `stripApiVersionFromPath`, `subRouteSectionClash`, `tarballPluginSourceSchema`, `testRuleIds`, `versionApiUrl`.
  - No longer exported, because no plugin used them: `ACCESS_MODE_DESCRIPTORS`, `AccessModeDescribeContext`, `AccessModeDescriptor`, `AiExposureGap`, `AiToolEffectKind`, `AnyText`, `AssertMigrationChainOptions`, `CHECKSTACK_PACKAGE_TYPES`, `CLONE_NAME_SUFFIX`, `ContractBoundsIssue`, `ContractIssue`, `DOCS_SITE_URL`, `GLOSSARY`, `GROUP_MODE_WORD`, `GateData`, `GithubPluginSource`, `GlossaryEntry`, `HTTP_REASON_PHRASES`, `IaExemptPlacement`, `IaNodePlacement`, `IaRoutePlacement`, `LEGACY_OPERATORS`, `MAX_PATTERN_LENGTH`, `MAX_SUMMARY_LENGTH`, `OPERATOR_PHRASES`, `PLUGIN_ERROR_CODES`, `PluginAssetPath`, `PreviewPlaceholder`, `RemoteNameCollision`, `SERVER_ERROR_TEXT`, `STORED_SECRET_MARKER_PREFIXES`, `SYSTEM_FILTER_NAME_PARAM`, `SettingsCapabilityGap`, `SettingsChangeGateGap`, `TRANSPORT_STAGE_LABELS`, `TarballPluginSource`, `actualTypeOf`, `assertDottedId`, `assertMigrationChainFromV1`, `auditCollectorResultContract`, `auditInputSchemaBounds`, `auditPreviewSpec`, `auditProcedureAiExposure`, `auditProcedureDocs`, `buildMentionHref`, `buildRouteDefinition`, `checkJsonPathSyntax`, `configRegistry`, `declareClientApiVersion`, `deriveRuleId`, `describeAccessRuleAction`, `describeInstanceAccess`, `evaluateLegacyOperator`, `evaluateOperatorOnValue`, `extractJsonPathValue`, `extractPreviewPlaceholders`, `extractRouteParams`, `findUnboundedIdFields`, `findUnsafePatternConstruct`, `firstSentence`, `forbiddenWordsIn`, `formatIssuePath`, `gateLeaves`, `gateNeedsTeamFacts`, `gateProcedures`, `gateToData`, `hasSystemErrorCode`, `isAllowedIconUrl`, `isDeprecatedEntry`, `isListOperator`, `isNumericOperator`, `isStoredText`, `isTeamRole`, `isTextOperator`, `isUnrestrictedReadScope`, `isWholeValue`, `joinRoutePath`, `lazyInner`, `legacyLucideIconNames`, `listDefinedFieldKinds`, `listDefinedOptionsResolvers`, `niceCeiling`, `normalizeSettingsText`, `parseApiVersionSegment`, `parseConfigUpdate`, `parseQualifiedRuleId`, `pluginErrorDocPath`, `prettifyJsonPath`, `procedureEffect`, `procedureIsRuleless`, `procedureNeedsSignIn`, `qualifiedRuleId`, `readCapability`, `readConfigMarkers`, `renderDocsPlaceholders`, `requireDurationLiteral`, `resolveAnyText`, `resolveCallGate`, `resolveOperationType`, `resolveTimeExpression`, `ruleValueText`, `standardProcedureErrors`, `trimCharsStart`, `unfinishedReason`, `userTypeNeedsAuth`, `worseVerdict`.
  - The `audit*` functions are what `checkstack-scripts doctor` runs. Run the doctor instead of calling them. To write a mention use `buildMentionMarkdown`, to read a JSON path use `queryJsonPath`, and to declare migrations use `migrationChain`.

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

- fe5dedc: A custom time range reads as words ("30 days ago to 20 days ago", or two dates) in the top bar and on dashboards instead of "now-30d → now-20d". On a phone the button says "Custom".

  BREAKING CHANGES:

  - `describeTimeRange` needs `formatInstant`, which writes a fixed date. Pass `formatDateTime` from `@checkstack/ui` in a frontend.

- fe5dedc: Versioned migrations are a typed chain: `migrationChain<V1>().step(...)` passes each step the previous step's output, and `Versioned`, `defineSettings`, auth strategies and aggregated results require the chain to end in the schema's input shape, so a migration producing the wrong shape no longer compiles. A chain can declare real version-1 `examples`; a repo test migrates and validates every registered definition's examples. Stored data and migration behaviour are unchanged.

  BREAKING CHANGES:

  - `migrations` on `Versioned`, `defineSettings`, `AuthStrategy` and `VersionedAggregated` takes a `MigrationChain` built with `migrationChain<V1>().step(...)` instead of an array of `Migration`s.
  - `MigrationBuilder` is removed. Use `migrationChain`.
  - `Versioned.migrations` returns the erased `MigrationStep[]`; use `migrateRecord` to run them.

- fe5dedc: Settings links open what they name. A secret has the address `/settings/secrets/secret/<name>` and an integration provider `/settings/integrations/provider/<id>`, so a secret called "storage" and the Storage section no longer hide each other. "About this installation" has the tabs About, Updates and Usage reports, and Backstage is one page with the tabs Setup and Links. Every old address redirects, with its query and hash, so links in sent notifications and bookmarks keep working. Nothing has to be done after the upgrade.

  Pages with the same name got different ones: "Notification settings", "Automation settings", "Health check settings" and "Problem settings" are the settings pages.

  BREAKING CHANGES:

  - The route parameters of the secret and provider pages keep their names, but the paths changed. Build links with `resolveRoute`.
  - The Updates and Usage reporting settings pages are sections of `aboutSettingsPage`. The two Backstage settings pages are one, with the sections `setup` and `links`.
  - A settings page whose own route would hide one of its sections is refused by `bun run check:ia`, which names the route and the section.

- fe5dedc: Jobs and kinds of things have readable names. Every background job and worker brings a `label`, and the job table shows it: "Delete unused files" instead of a queue name. The table has a new first tab "Scheduled" with the next run of every repeating job. Jobs that were queued before this version get their name by looking up the job, so nothing has to be done after an upgrade.

  BREAKING CHANGES:

  - `label` is required in `env.registerJob` and `env.registerWorker` (`JobSpec` and `WorkerSpec` in `@checkstack/backend-api`). Write what the job does: "Delete unused files".
  - `labelPlural` is required in `defineResource` and `defineAccessRule` (`@checkstack/common`). There is no guess from the singular any more.
  - `QueueManager` in `@checkstack/queue-api` has a new method `labelJobs`, `listJobs` and `listSkippedJobs` return a `label` for each job, and `JobState` has the new value `scheduled`. A queue plugin returns the next runs of its schedules for it, and leaves them out of `pending`.
  - `JobSummaryDto` and the skipped jobs in `@checkstack/queue-common` have a required `label`.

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

- fe5dedc: Open the plugin install sources and make pinned-artifact titles translatable.

  BREAKING CHANGES:

  - `PluginSource` is an open envelope `{ type: string, ...fields }` (was a closed discriminated union). The dead `catalog` source and `CatalogPluginSource` are removed. The built-in `npm`, `tarball` and `github` schemas stay exported for the installers.
  - `PluginInstaller` now describes itself (`id`, `label: Text`, `description?`, `input: "form" | "upload"`, `fields`), and `PluginInstallerRegistry` gains `register({ installer, owner })` and `list()`. Plugins contribute install sources through the new `pluginInstallerExtensionPoint` (ids are qualified `<pluginId>.<id>`).
  - New `pluginmanager.listInstallSources` procedure; the install page builds its tabs from it instead of a hard-coded list (api-snapshot regenerated with `--accept-breaking`).
  - `PinnedArtifact` providers return `PinnedArtifactInput`, whose `title` is `Text`; the offline listing and export carry the resolved string.

  Persisted data is unchanged: `plugins.source` rows keep the same JSON (`type` plus fields), so installed plugins and reinstall keep working; no migration.

- fe5dedc: Frontend extension surface frozen for 1.0 (WP7 of the extensibility work).

  BREAKING CHANGES:

  - Slot ids follow ONE convention, `<pluginId>.<area>[.<name>]` (`core.<area>` for shell slots): the `plugin.` prefix is gone (`plugin.catalog.system-tabs` is `catalog.system-tabs`), camelCase ids are kebab-case (`dashboards.dataSource` is `dashboards.data-source`, `triage.wallLink.view` is `triage.wall-link.view`, `statuspage.widgetRenderer` is `statuspage.widget-renderer`, `voice.flowNodeEditor` is `voice.flow-node-editor`), the bare `dashboard` slot is `core.dashboard`, `core.home-section` is `core.home.section` and `forms.field-renderer` / `forms.options-resolver` are `core.forms.field-renderer` / `core.forms.options-resolver`. A plugin built against the old `*-common` carries the old id and must be rebuilt. Slot ids are not persisted in the database; the persisted dashboard widget ids (extension ids) are unchanged.
  - One ordering vocabulary: `order` (lower first, `SlotOrdering`). `priority` is renamed `order` in `DashboardSectionMetadata`, `TopBarActionsMetadata`, `SidebarTopBandMetadata`, `UserMenuItemsMetadata`, `AboutSectionsSlot` and `defineDashboardWidget`. `rank` is renamed `precedence` where it means override (`FieldRendererMetadata`, `defineFieldRenderer`).
  - `createSlot` defaults the metadata type to `SlotOrdering` instead of `undefined`; a filler may omit `metadata` whenever every field of the slot's metadata is optional, so adding an optional metadata field later is non-breaking. `SlotExtensionEntry.metadata` is `| undefined` for such slots.
  - The registry returns a slot's fillers in a deterministic order (`order`, then plugin id, then extension id) and the per-slot sort in `ExtensionSlot` is gone.
  - The registry rejects (throws) a duplicate plugin id (it used to warn and ignore), a duplicate `slot id + extension id`, a plugin installed at runtime whose extension ids, api refs, mention types or settings page ids are not prefixed with its plugin id, a plugin that provides a host-owned api (`core.logger`, `core.fetch`, `core.rpc`) or an api another plugin provides, and a runtime plugin whose routes sit under a reserved platform noun. `unregister` removes only the unregistering plugin's own extensions and its mention providers.
  - Eager `component` fillers render inside the per-plugin error boundary, like lazy ones.
  - `FrontendPlugin.apis` factories are resolved lazily and memoized (`createApiResolver`): `deps.get` works whichever plugin registered first and unrelated registrations no longer rebuild every API.
  - `RESERVED_MOUNTS` (a table naming first-party plugin ids) is replaced by `RESERVED_MOUNT_NOUNS` (the nouns only) plus `isReservedMountPath`; `MountOf<P>` is `/<P>` or a reserved noun. Only plugins bundled with the host may mount under a noun, enforced by the registry.
  - The `tour` field of `createFrontendPlugin` and `TOUR_CHAPTERS_SLOT_ID` / `PluginTour` are removed: list `defineTourChapters({ scope, contribution, stepDone })` (from `@checkstack/tips-common`) in `extensions`. `createFrontendPlugin` is the identity function.
  - `UserMenuItemsContext` is `{ userId }`: the raw `accessRules` list and `hasCredentialAccount` are removed (gate with `reads` or `accessApi.useGateAccess`).
  - `AppBannerSlot` (`core.shell.banner`) is added; the app shell no longer imports `@checkstack/announcement-frontend` (the announcement plugin fills the slot, and no longer re-exports `AnnouncementBanner`).
  - `TopBarScopeMetadata.kind` is an open `string`; `PaletteSlotResult` takes `Text` labels and an `IconName`; `MentionProvider.displayName` is `Text`.
  - The frontend loader takes the `default` export of a plugin module (or its single named plugin export) and fails on an ambiguous module instead of picking the first export; remote plugins load in parallel and register in a stable order; a remote that reuses a bundled plugin id is rejected loudly.
  - A slot context may not declare `key` or `ref` (compile error in `createSlot`).

- fe5dedc: A plugin can show its own logo without a core edit (H12).

  BREAKING CHANGES:

  - New `PluginIcon = IconName | { svg: string } | { url: string }`, `pluginIconSchema`, `sanitizeSvg({ svg })` and `isAllowedIconUrl({ url })` in `@checkstack/common`. `RegistryDefinition.icon`, `registryMetaDtoSchema.icon` and every registry, strategy, provider, kind, flow-node, problem-kind, AI tool and automation outcome `icon` field widen from the closed lucide/brand name (or a bare string) to `PluginIcon`; code that read these fields as an icon NAME must handle `{ svg }` / `{ url }` (render with `DynamicIcon`).
  - `DynamicIcon` (`@checkstack/ui`) now takes a `PluginIcon`; `{ svg }` is sanitized and rendered inline, `{ url }` as an `<img>`. `ActionCard`, `ConnectorTypePicker`, `ProviderCard` and `ProviderTypeIcon` icon props are `PluginIcon`.
  - The wire schema of the affected `icon` fields changed from a string to a string-or-object union; `api-snapshots` were regenerated with `--accept-breaking` (RC phase).

- fe5dedc: Label-like fields of slot metadata, IA nodes, settings groups and field hints are now `Text` (a plain string or a `defineMessages` ref), so a translation provider can be added after 1.0 without another definition change. Readers resolve with `resolveText` / `useText`.

  BREAKING CHANGES:

  - `@checkstack/common`: `IaLevel1Node.label`, `IaSettingsSection.label`, `SettingsGroupMeta.label` and the return type of `iaNodeLabel()` are `Text` (were `string`). `FieldUi.label/description/placeholder` and `FieldHelp.summary/details/example` are `Text`. The served JSON Schema keeps resolved strings; a message ref also records its key in the new `x-messages` hint.
  - `@checkstack/catalog-common`: `SystemTabMetadataBase.label`, `SystemTabEmptyState.title/description`, `SystemTabGlobalLink.label`, `SystemTabSectionMetadata.title`, `SystemActionState.label` and the `title` of the system settings and rail section slots are `Text`.
  - `@checkstack/healthcheck-common`: `EditorSavePart.label` and the `label` of `useEditorPartRegistration` are `Text`.
  - `@checkstack/triage-common`: `WallLinkViewMetadata.label` is `Text`.
  - `@checkstack/telemetry-common`: `SignalsExplorerTab.label` and `StreamSystemLinksSlotContext.title/description` are `Text`.
  - A plugin that reads these fields and renders them as a React child must call `resolveText(value)` first.

### Minor Changes

- fe5dedc: Single-package plugins: `checkstack.type: "plugin"` is ONE npm package whose `common`, `backend` and `frontend` parts live under `src/` and are exposed as the `./common`, `./backend` and `./frontend` entry points. The three-package form stays supported.

  - `@checkstack/common`: `installPackageMetadataSchema` accepts the `plugin` type (requires the three `exports`, rejects `checkstack.bundle`); new pure helpers (`PLUGIN_PARTS`, `backendEntryFile`, `frontendEntryFile`, `hasBackendPart`, `hasFrontendPart`).
  - `@checkstack/backend`: the loader imports a plugin's `./backend` entry point and the frontend asset route serves its built remote; one `plugins` row carries both, so no migration is needed and installed three-package plugins keep loading.
  - `@checkstack/frontend`: in-monorepo single-package plugins are discovered.
  - `@checkstack/scripts`: `doctor` audits the three parts of one package (new `layering` check), `plugin-pack` builds the frontend remote and writes one tarball to `.checkstack/pack/`, `bun run create --single`, and the single-package templates.
  - `@checkstack/dev-server`: `checkstack-dev` runs a single-package plugin with backend and frontend hot reload and co-loads its dependencies.
  - `@checkstack/drizzle-helper`: `checkstack-migrate-generate` reads `src/backend/schema.ts` of a single-package plugin.
  - `create-checkstack-plugin`: scaffolds one package by default; `--packages` scaffolds the three-package form.

- fe5dedc: Rule levels and the capability API (access redesign, wave 1).

  - `AccessLevel` is now `"read" | "operate" | "manage"`, ordered read < operate < manage. A new `isRuleGranted({ granted, rule })` is the single rule check: the wildcard `*`, the exact id, or a higher level of the same `<pluginId>.<resource>` (so `x.y.manage` satisfies `x.y.operate` and `x.y.read`). `isAccessRuleSatisfied` is now a thin wrapper over it.
  - The RPC middleware (`autoAuthMiddleware`, bulk and list filters, team-scoped checks, the OpenAPI router and the plugin upload route) uses `isRuleGranted`, so a role holding only `manage` now passes a procedure that requires `read`; implication is enforced in the backend, not only the frontend. Team grants still only know `read` and `manage`; an `operate` rule maps to `manage` there (`teamActionForLevel`) until a team Responder role exists.
  - New `defineCapabilities`, `resolveCapabilityClosure`, `rulesForCapabilities`, `validateCapabilityRegistry`, `presetForLevel` and `PRESET_ROLES` in `@checkstack/common`; plugins can register capabilities with `env.registerCapabilities(...)` and the loaded set is read with `env.pluginManager.getAllCapabilities()`.
  - New `bun run check:capabilities` script (report-only until every plugin declares capabilities).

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

- fe5dedc: Real names instead of raw plugin ids in the access UI. A plugin's display name is now declared once as `title` on its metadata (`definePluginMetadata`) and flows through `defineCapabilities` (`CapabilityDefinition.pluginTitle`), `auth.getCapabilities` group titles, the Guest access page, the Access checker and AI output, so group headings read "Health checks" and "GitOps" instead of "Healthcheck" and "Gitops". Resource types get a `label` / `labelPlural` on their access rule pair (`accessPair(..., { label })`), served by `auth.getResourceKinds` (`labelPlural` is new and additive), so the team page lists "Health checks" instead of "Healthcheck (healthcheck)". `bun run check:capabilities` reports a plugin with capabilities but no title. The frontend keeps no label map.
- fe5dedc: Deleting an object no longer leaves team grants behind. A procedure declares `deletes: { resourceType, idParam | resultsKey }` in its contract metadata and `autoAuthMiddleware` releases the grants after the handler succeeds, for every caller (users, applications, other plugins) and for bulk deletes (only ids reported `deleted` or `notFound`). It is declared on the delete procedures of every team-scoped type (systems, groups, environments, incidents, maintenances, health checks, SLOs, dependencies, dashboards, status pages, automations, telemetry sources, trace/log/metric streams, secrets); a conformance test fails when one is forgotten. `AuthService.deleteObjectRelations` is added to the S2S auth interface (mocked in test utils, a no-op in the dev auth fake).

  The auth plugin also sweeps orphan grants at boot and every six hours under an advisory lock: only object types with a registered resolver are examined, only ids the owning plugin did not return are deleted, a resolver that is missing or throws never deletes anything, type-level grants and tuples younger than ten minutes are kept, and a second run finds nothing. Telemetry sources now register a resource resolver. `auth.resolveResourceNames` returns the unknown ids in an additive optional `missing` list, and the team page and the user access sheet show such a grant as "Deleted incident" (type-aware) with a remove button instead of a raw id.

- fe5dedc: The four preset role descriptions now match what each preset includes (Viewer no longer claims to see everything: it cannot see users, roles, teams or platform settings), pinned against the real capability registry by a test. The Guest access page no longer promises that published status pages and wall screens work whatever you choose: they open for guests only while their capability is on, so "No guest access" really means none, and the copy says which goals include them.
- fe5dedc: Anomaly field sensitivity is a labelled level, and the per-field overrides editor is built on the shared field system.

  - A field override's `sensitivity` is one of `very-high`, `high`, `normal`, `reduced`, `low`, `very-low`, `minimal` (most to fewest alerts) instead of a free multiplier. A number is still accepted on input (older API calls and GitOps files) and read as the nearest level.
  - Stored anomaly templates and assignments move to settings version 2: the `0010_sensitivity_levels` migration converts every stored numeric sensitivity to its level, and version 1 records are also migrated on read.
  - The per-field form is one definition, `anomalyFieldConfigForm` in `@checkstack/anomaly-common`, used by the editor, the AI tools and GitOps. The editor shows each field's effective values, writes only what you change, keeps the relative change floor as a percentage, and shows validation problems on the field instead of in a toast.
  - `x-anomaly-sensitivity` on a result schema is typed as `AnomalySensitivityMultiplier` (`@checkstack/common`), so a plugin default off the level scale is a compile error.

  BREAKING CHANGES:

  - `AnomalyFieldConfig.sensitivity` and `PartialAnomalySettings.sensitivity` are now `AnomalySensitivity` levels, not numbers. Use `sensitivityMultiplier(level)` for the band multiplier and `sensitivityFromMultiplier(n)` to convert an old number.

- fe5dedc: Per-plugin API contract versions. Every plugin contract now carries its own version (default `1`, declared as `apiVersion` on the plugin metadata or `{ version }` on a second `createClientDefinition` / `rpc.registerRouter`) and is served at `/api/<pluginId>/v<N>/...` and `/rest/<pluginId>/v<N>/...`. The unversioned `/api/<pluginId>/...` and `/rest/<pluginId>/...` paths are a permanent alias of v1, so every existing client, 0.x URL and OAuth redirect URI keeps working. An unknown version returns a 404 that lists the versions the plugin serves.

  - OpenAPI (`/api/openapi.json`) is one document with versioned paths and `deprecated: true` flags.
  - The frontend client, backend `rpcClient.forPlugin`, the generated SDK and the AI/MCP tool calls address the versioned path of the contract they were built against.
  - New `meta.deprecated` on procedures, surfaced in OpenAPI, the SDK (JSDoc `@deprecated`), the API docs page and AI tool descriptions.
  - New `check:api-stability` / `generate:api-snapshots` guard (`api-snapshots/`) that fails when a procedure is removed or an incompatible schema change lands inside an existing contract version.
  - New policy page `developer-guide/architecture/api-versioning` and rule `.claude/rules/api-stability.md`; changesets are major-bump after 1.0.

- fe5dedc: Overhaul the API reference. Procedures gain an optional structured `docs` meta (summary, description, side effects, notes, errors, idempotency) shared by OpenAPI, the reference page, the SDK JSDoc and AI tools. A new `api-docs-backend` serves `getOverview`, `searchEndpoints` and `getEndpoint` (also exposed as AI tools with a `building-integrations` guidance section). The page gets a schema viewer (tree, example, raw JSON Schema), curl/fetch/SDK snippets with the real base URL, search and filters including a team-aware "my access" verdict, and a guarded Try it. `check:api-docs` fails CI when a procedure has no summary.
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

- fe5dedc: Secrets you set through the assistant are no longer kept in readable form.

  The arguments of a proposed change are encrypted while the change waits for your click and removed once it is applied, fails or expires. The confirm card, the audit log and the stored conversation show a mask instead of the value. The upgrade removes the arguments of closed proposals from earlier versions, and the stored tool calls of chat turns that set a secret, a health check or an automation. The text of those turns stays. Which fields of a health check or an action are secrets is read from the plugin's own settings, whatever their names. A card still shows the name of every stored secret a call uses, also when other text stands next to it, so you see what you approve. The assistant can no longer save the mask itself as a value.

  Plugin authors: `maskAroundSecretReferences` and `splitSecretReferences` from `@checkstack/secrets-common` hide a value but keep its `${{ secrets.NAME }}` references. `registryConfig` takes `validatedByOwner` for a config your own procedure validates.

  What you type into the chat yourself is still stored as you typed it. A change that fails is now recorded as failed in the AI audit log.

- fe5dedc: A regular expression or JSONPath in a check rule, an HTTP flow step or a log stream's trace-id rule can no longer slow down the server.

  - Patterns run in a matcher whose work grows with the length of the text, so an ordinary rule such as `error.*code.*timeout` is decided at once on any response. It finds the same matches and capture groups as before, also with inline flags such as `(?i:error)`.
  - Patterns with nested repeats, such as `(a+)+`, are now accepted. Backreferences (`\1`) are still refused in new rules, and so are patterns that repeat too much, such as `(a{1000}){1000}`.
  - A pattern or JSONPath that would need too much work on a response is reported as a rule error.
  - When a log stream's trace-id pattern is too slow, the remaining lines of that flush are stored without an extracted id and the server logs a warning. Other streams are not affected.
  - For plugin authors: `compileUserPattern` and `createPatternRunner` in `@checkstack/common` run a pattern that a user typed.

- fe5dedc: Installing a plugin from a GitHub release now works for private repositories: the file is downloaded through the GitHub API, which accepts the access token.

  An access token is only sent to the host it belongs to. That is `api.github.com`, unless the environment variable with the same name plus `_HOST` names another host. A token variable must be `GITHUB_TOKEN` or start with `GITHUB_TOKEN_`.

  If you install plugins from GitHub Enterprise with a token, set the host once, for example `GITHUB_TOKEN_HOST=github.example.com`. If your token variable has another name, rename it. Plugins that are already installed are not affected.

- fe5dedc: The limits a user sets for a connected app now hold on every route, and an access token can no longer change the account it belongs to.

  - A connected app (OAuth / MCP) may use what your teams give you only as far as the scopes you granted cover it, and its write level (read-only, create and change, everything) applies on the RPC and REST routes as it does over MCP. The administrator's limit is applied on every call.
  - A connected app that was granted read access only can no longer be treated as allowed to write because it carries no write level.
  - Your sessions and your tokens can no longer be listed with an access token or by a connected app. The Backstage team sync and the confirmation of Backstage identity matches need a signed-in person too; the previews stay open.
  - Procedures that change sign-in credentials, the contact address, sessions, tokens, notification channels or the members of a team answer `403` to a personal access token or a connected app. Do these signed in to Checkstack. A script that manages team members needs an application (API key) with the right role. Personal access tokens work as before for everything else.
  - A connected app opens the MCP server, not the chat of the app, and gets no private live updates.

  For plugin authors: declare `interactiveOnly: true` on a procedure only the person themselves may call (`defineSettings` takes `updateInteractiveOnly`, a hand-written AI tool takes `interactiveOnly`). `context.auth` applies the limits of the token by itself. Code that asks the auth service directly calls `credentialCoversRule`, and an HTTP handler that writes calls `credentialAllowsEffect`, both from `@checkstack/backend-api`.

- fe5dedc: You can see that an outbound proxy is stored, and remove it. After saving, the address with its password leaves the form and the page no longer says "Unsaved changes". An emptied "Bypass proxy for" list is saved as empty.

  For plugin authors: the read procedure of settings that have a secret field also returns `storedSecretFields`, the names of the secrets that hold a value. Pass it to `SettingsForm`, which then offers to keep, replace or clear each one.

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

- fe5dedc: Multi-step HTTP checks hide secrets in every form and still grade their rules correctly.

  - A secret is also hidden in the run where it appears URL-encoded or escaped inside JSON.
  - A rule on a hidden value is graded on the real value. Before, it was graded on the dots that replace it, so it could fail or pass by mistake.
  - Plugin authors: a collector can grade its own derived rules while it still has the real values, and report the outcomes with the optional `settledRuleStates`. `evaluateAssertionSet` takes them as `settledStates`.

- fe5dedc: Emptying a limit on the **Script safety** page removes the limit. Over the API, `setSandboxPolicy` takes `null` for a limit to remove it; a limit you leave out still keeps its value.
- fe5dedc: Administrators can disable and enable user accounts. A disabled account cannot
  sign in by any method, and its sessions, API tokens and connected AI tools stop
  working at once. They can also see and revoke another user's API tokens. Both
  are recorded in the identity audit log. `getUsers` leaves disabled accounts out
  unless `includeDisabled` is set.
- fe5dedc: Show automation artifacts in the UI.

  - An automation now has an **Artifacts** tab (`/automations/:automationId/artifacts`): the records its steps produced with their type, key (a system key shows the system's name and links to it), Open/Closed state with the closed time, created time and the producing run. Filter by state (open by default) and type, load older ones with "Load more", and expand a row to read the artifact's data. It needs the same access as the automation.
  - A system's Automations tab gains an **Automation records** section listing the open artifacts about that system, grouped by automation. It is hidden when there are none or you cannot read automations.
  - `@checkstack/automation-common` adds `AutomationEntityLinkSlot`, through which the plugin owning an entity kind resolves ids (such as artifact keys) to named links, and the `artifacts` route. Catalog contributes the `catalog.system` resolver.
  - `@checkstack/automation-frontend` exports `ArtifactDataView`, `artifactTypeLabel` and `artifactFiltersToParams` for other plugins' artifact surfaces.
  - `@checkstack/common` adds `APP_DOC_SLUGS.automations`.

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

- fe5dedc: Harden stored automation step credentials.

  - Changing a step's destination (the **Send webhook** step's URL) while keeping its stored secret now needs the global automation manage permission or `secrets.secret-reference.operate`; otherwise re-enter the secret. This matches the health-check rule.
  - A GitOps `Automation` spec with a literal secret value is still applied, but its sync status shows a warning to move the value to a `${{ secrets.<name> }}` reference. Kinds can report such warnings with the new optional `context.addWarning`.
  - Secret form fields show a stored secret as **Stored secret** with **Replace** and **Clear** instead of the internal marker (`isStoredSecretMarker` in `@checkstack/common`).
  - The AI assistant is told to keep stored-secret markers as they are and to use secret references instead of literal tokens.

- fe5dedc: Add the `backend-api` value to `checkstack.type` (`pluginPackageTypeSchema`): a plugin's backend contract package, installed with the plugin it belongs to, never loaded as a backend plugin. The plugin discovery skips it, and the plugin manager installs it before the backend that depends on it.
- fe5dedc: Add `omitted` to the result-envelope body section: the sentence that says why a piece of content (a screenshot) could not be captured. `text` is empty and viewers draw a placeholder.
- fe5dedc: The embed and Backstage settings pages (phase P1a).

  - `@checkstack/embed-frontend`: the Embeds settings page (Settings > Organization), which toggles each host surface and its widgets.
  - `@checkstack/backstage-frontend`: the Backstage links review (Settings > Organization), where a system manager sees the annotation claims, the suggestions and the ignored list, and can reject, restore or accept a link.
  - `@checkstack/common`: `/settings` reserves the `embed` and `backstage` mount nouns for the two new pages.
  - `@checkstack/ai-backend`: the bundled docs index follows the Backstage interface page.

- fe5dedc: System hub fixes for a team that owns a system without a global role, found in the 1.0 browser verification:

  - The Checks tab and the Overview's health-check card were empty for such a team although every call behind them succeeds: the hub's coarse read gate now also lets in a team grant on the system itself (what is attached to a system inherits read from it), while each query keeps its exact per-procedure gate.
  - `useProcedureAccess` (and so `useGatedQuery`) gates a call of a `listFilter` list like the backend does: the global rule or a team grant giving a readable object of the type. It treated the call as open and fired a guaranteed 403 (the Automations probe for a team with no automation). New `resolveCallGate` in `@checkstack/common`; the test personas use it too.
  - A `parentRecord` read (`getMaintenanceWindowsForRange`) no longer answers 403 to a team that owns the system when the result is simply empty; it is forbidden only when the caller has no grant of the parent type at all.
  - The health-check overview and its card gate their environment and maintenance-window lookups on the caller's access and name a system's own environments without the global environment rule.
  - The system rail lists a status page once per label instead of once per widget ("Test on Test" five times, "5 status page components").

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

- fe5dedc: Platform support for multi-step collectors.

  - `CollectorStrategy.compileAssertions({ config, result })`: rules a collector derives from its own config are graded by the stock evaluator ahead of the entry's stored rules, on every path (scheduled run, satellite ingest, Test now).
  - `CollectorStrategy.limitToStep` and the optional `upToStep: { collectorEntryId, stepId }` input of `testNow` run a multi-step collector only up to a step ("Run up to this step").
  - `execute` receives `registerSecretValue`: a value a collector learns during the run (an extracted token) joins the run's secrets and is masked from stored results, captures and messages.
  - New result-field meta `x-uncaptured` keeps an ephemeral field out of the run capture; a guard test requires it to be `x-ephemeral` too.
  - `isSensitiveHeaderName` and `MASKED_HEADER_VALUE` moved to `@checkstack/healthcheck-common` so plugins mask traces by the same rule as run captures (still re-exported by `healthcheck-backend`).

- fe5dedc: Add `runSandboxedProcess` (`@checkstack/backend-api/sandbox`): run one long-lived program in the script sandbox with its own policy, streaming stdout lines, killing the whole process group on timeout or abort. The sandbox network policy gains `denyCidrs` (extra ranges always dropped, validated before they reach the nftables ruleset text; an invalid allow or deny entry now throws instead of being written into the ruleset), and the filesystem layer can bind extra read-only paths.
- fe5dedc: A plugin that calls a helper such as `defineHook`, `defineAccessRule` or `createExtensionPoint` without its `plugin` now gets an error that names the function and the missing argument (CSP317), instead of "undefined is not an object". A helper package of your own can report it the same way with `declaringPluginId`.

  `resolveApiVersion` is no longer part of the plugin API: only the host calls it, so it moved to `@checkstack/common/host`. A plugin states its version as `apiVersion` in its metadata.

- fe5dedc: Confirm cards of hand-written assistant tools no longer show ids either. "Unknown <thing>" now only means that a record does not exist or you may not see it: records on later pages of a list are found, and a lookup that failed says that the name could not be loaded.

  Additive: `getTeamChannel` reads one team channel, `listPatterns` and `listAccountLinkRequests` accept `ids`, and `ai.names` supports `paging`, `partial` and `$ids`.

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

- fe5dedc: One duration formatter for the whole platform: `formatDuration({ ms, style, smallest, maxParts, fractional })` in `@checkstack/common`. The per-plugin copies delegate to it.

  BREAKING CHANGES:

  - `@checkstack/ui`: `formatDuration` is removed. Import `formatDuration` from `@checkstack/common`.
  - `@checkstack/automation-frontend`: `formatDuration` is removed. Use `runElapsed({ startedAt, finishedAt })` for a run's elapsed time, or `formatDuration` from `@checkstack/common`.

- fe5dedc: Slot metadata gates with one serializable `Gate`, the `?system=` filter has one helper set in `@checkstack/common`, and no frontend hard-codes an app path (every link goes through `resolveRoute`).

  BREAKING CHANGES:

  - `@checkstack/frontend-api`: slot metadata that used `accessRule` (`HomeSectionSlot`, `ShellRightPanelSlot` and the other gated slots) now takes `gate?: Gate`. `createSlot` rejects a metadata type carrying a bare `AccessRule`. Pass `gate: { anyRule: [rule] }` or `{ procedure }`.
  - `@checkstack/catalog-common`: system tab and `SystemSettingsSectionsSlot` metadata `readAccess` is renamed `readGate` and takes a `Gate`. `systemTabReadAccess` is removed; use the tab's `readGate`.
  - `@checkstack/telemetry-common`: `SignalsExplorerTabMetadata.access` is replaced by `gate: Gate` (the `{ procedure }` of the tab's multi-stream read).
  - `@checkstack/dashboards-common`: `EXPLORE_QUERY_PATH` is removed. Use `resolveRoute` with the dashboards explore route.
  - `@checkstack/automation-frontend`: `automationsForSystemHref` is removed. Use `systemFilterHref` from `@checkstack/common` with the automations route.

  `@checkstack/common` adds `SYSTEM_FILTER_PARAM`, `readSystemFilter`, `readSystemFilterName`, `writeSystemFilter`, `withoutSystemFilter` and `systemFilterHref`.

- fe5dedc: The automation definition column is typed from `AutomationDefinition`, so no cast erases it, and the definition upgrade writes only a definition that validates (a row that does not is logged and left unchanged). `@checkstack/common` adds `toRecord`, which replaces every `as unknown as Record<string, unknown>` cast.
- fe5dedc: Plugins declare the Checkstack host versions they support as `checkstack.engines` (a semver range of the platform release, e.g. `"^1.0.0"`).

  - The installer refuses a plugin whose range excludes the host, and a third-party plugin that declares none, in the validate step: before the artifact is stored, the `plugins` row is written or anything is migrated. First-party `@checkstack/*` packages ship with the host and may omit it.
  - At boot every runtime plugin's range is evaluated before any plugin is imported, registered, sorted or migrated. An incompatible plugin (and a plugin that needs it, and the rest of its bundle) leaves the load set, so none of its migrations run; the host keeps booting, logs the reason, records a failed `in-process-load` event and leaves its frontend remote out. A plugin installed before the field existed and still without it keeps loading.
  - `@checkstack/common` exports `enginesRangeSchema`, `hostEnginesRange` and `isFirstPartyPackage`; the `checkstack` block schema gains an optional `engines`.
  - Scaffolds (`create`, `create-checkstack-plugin`) emit `engines` as `^<host major>.0.0`, derived from the host version at scaffold time.
  - `checkstack-scripts doctor` (and so `plugin-pack`) gains a `compatibility` check (`engines` present, a valid bounded range that includes the host release the `@checkstack/*` dependencies belong to) and a `shared-deps` check (frontend dependencies on the Module Federation singletons match what the host shares; the vite config builds through `defineFederationRemote`).
  - `@checkstack/frontend-api` splits the shared-singleton declaration into `@checkstack/frontend-api/federation-shared` (re-exported by `/federation`) so tooling can read it without loading Vite.

  BREAKING CHANGES:

  - Installing a third-party plugin package without `checkstack.engines` is refused. Add `"checkstack": { "engines": "^<host major>.0.0" }` and re-pack.

- fe5dedc: Persona testing for plugin authors.

  `@checkstack/test-utils-frontend`:

  - `expectGateMatrix` / `buildGateMatrix` / `diffGateMatrix` evaluate every route gate of a plugin (its own routes and the ones synthesized from its settings pages and sections) for each dev persona (`admin`, `editor`, `viewer`, `guest`) without a browser, and assert which persona may open which page and see which sidebar entry. A mismatch lists every difference with the actual matrix.
  - `@checkstack/test-utils-frontend/playwright` now exports a `test` with a `persona` option (default `admin`) that signs the browser context in through the real dev-auth cookie before navigation, `asPersona` to switch mid-test, and `expectRoutePersonas` to visit each route as each persona and assert visible vs forbidden. `@playwright/test` is an optional peer dependency. `createPlaywrightConfig` also matches `*.e2e.ts` test files.

  `@checkstack/common`: `devPersonaPrincipal` derives the gate facts (`GatePrincipal`) of a dev persona from the same seed `checkstack-dev` writes.

  `@checkstack/scripts`: the frontend and single-package scaffolds ship a gate-matrix unit test (`gates.test.ts` over `route-audiences.ts`) and a persona e2e example (`e2e/personas.e2e.ts`).

- fe5dedc: `checkstack-dev --as <admin|editor|viewer|guest>` runs the dev instance as a persona. `admin` stays the default (every access rule). `editor` and `viewer` are real seeded users (role, team, team grants) authorized by the production auth path, and `guest` is the anonymous caller, so a plugin is exercised the way a team-scoped or read-only user would see it. A dev-only badge in the frontend switches persona without a restart.

  The dev server also gets an embedded Postgres: with no `--db-url` / `DATABASE_URL` it starts Postgres 16 in `./.checkstack/dev-db` and prints the location (it never picks up a Postgres just because one answers on `localhost:5432`); a configured but unreachable database is an error. New flags `--embedded-db` and `--db-dir`. The dev server now always co-loads the auth and notification plugins (and can resolve the in-memory queue and cache providers, so scheduled jobs run in dev), resolves co-loaded plugins' own dependencies, and runs their migrations on a fresh database.

- fe5dedc: Everything the plugin scaffolder produces works the first time: `bun install`, `bun run dev`, `test`, `lint`, `typecheck`, `generate`, `doctor` and `pack`, for the plain plugin and every family. CI proves it with the published packages in an environment that has nothing but Bun and git.

  - `bun run dev` runs the whole platform with its pages next to your plugin, so a health check type, a notification channel or a dashboard widget shows up where a user finds it. It needs no database, no encryption key and no `@checkstack/*-backend` of your own.
  - An error on save is shown with its file and line, in the terminal and in the browser, and the next save that compiles brings everything back. Requests wait while the backend restarts.
  - The scaffold asks for the author, the license and the repository (`--author`, `--license`, `--repository`) and no longer names Checkstack. It starts at version 0.1.0 and keeps its test files out of the package. Unknown options, an invalid scope and the id of a built-in plugin are refused with a clear message, and only Bun is needed (it used to call `npm`).
  - The published scaffolder contains `.gitignore` and the test setup again. npm leaves files with these names out of a package.
  - `doctor` also finds: Checkstack's author, license or repository on your plugin, the id of a built-in plugin, a second copy of React, zod or another shared package, an update schema that fills in defaults, every procedure that deletes a team-scoped resource without `deletes` (also `remove*`, bulk and global deletes), and contributions the host would refuse. A plugin in `devDependencies` is no finding any more.
  - `checkstack-scripts plugin-build` builds the frontend of a plugin. It needs no Node.js, never downloads a package during the build, and does not use the Vite config loader that Vite 9 removes.
  - `typeInto` in `@checkstack/test-utils-frontend` fills in a controlled field so React sees it, and test principals and personas accept access rule objects.
  - `@checkstack/tracestream-frontend` and `@checkstack/voice-frontend` ship their sources.

  This concerns plugin authors only; operators have nothing to do.

  BREAKING CHANGES:

  - `@checkstack/drizzle-helper` has no `drizzle.config.ts` any more. Use `"generate": "checkstack-migrate-generate"` as the script, as the scaffold does.
  - The `build` script of a frontend is `checkstack-scripts plugin-build`. Replace `vite build --configLoader runner` with it.
  - The dev server ignores `@checkstack/*-backend` packages your plugin lists to have a host. Remove them.
  - `scaffoldStandaloneWorkspace` and the standalone mode of the scaffolding functions take `ownership`.
  - Test principals and personas throw on an access rule id that is not qualified by its plugin.

- fe5dedc: Every link from the app to the docs is built by one helper, and a guard checks that its page and heading exist. The links behave the same for operators: the docs are served by every instance at `/checkstack/`, on the operator's own domain, and the "Which image do I need?" and "Learn more" links of the satellite dialog, the custom-domain link of the status page builder and the field-help "Learn more" links now open that same-origin copy (the docs of the running version) instead of the public site. Nothing needs to be done when upgrading.

  Plugin authors: `docsPath({ slug, anchor? })` takes an object and a slug from `APP_DOC_SLUGS` (it took the slug as a plain argument); `docsUrl({ slug, anchor? })` is the absolute address on the public docs site, for text read outside the app (also available as `@checkstack/common/docs-links`). A field help `docsPath` (`x-help`) now holds the value of `docsPath(...)` (a same-origin `/checkstack/...` path) instead of a path below the docs root, and the field-help link no longer opens the public site. `bun run check:docs-links` fails when a docs link is written by hand or points at a page or heading that does not exist.

- fe5dedc: Add the shared field system for config forms.

  - `@checkstack/common`: `field.*` builders (`text`, `textarea`, `number`, `percent`, `boolean`, `color`, `duration`, `enum`, `secret`, `code`, `keyValue`, `resource`, `options`, `custom`, `ui`) that attach labels, sections, More options, order, labelled enums, placeholders, examples and help to plain zod schemas; `defineForm` for sections and a summary line; duration helpers (`formatDuration`, `parseDurationLiteral`, `storedDurationToMs`, `msToStoredDuration`, ...) so `field.duration({ storedAs })` edits existing stored values without a data migration; `defineFieldKind`, `defineOptionsResolver`, `defineConfigRegistry` and the `registryConfig` contract marker.
  - `@checkstack/frontend-api`: the typed, ranked `FieldRendererSlot` (`defineFieldRenderer`), the `OptionsResolverSlot` (`defineOptionsResolverExtension`) and `useOptionalApi`.
  - `@checkstack/ui`: `SchemaForm` (error summary on submit, inline errors after the first submit then live, format errors on blur, sticky save bar, More options that lists changed values and opens on an error), the caller-scoped `ResourcePicker`, `FormHostProvider` for host values, and a unit-aware `DurationInput` with presets, a custom value and min/max validation. `DynamicForm` renders the new hints too and keeps its API.

- fe5dedc: Fix slow regular expressions on user- and config-supplied input (CodeQL js/polynomial-redos). `@checkstack/common` exports `trimTrailingSlashes`, a linear replacement for `value.replace(/\/+$/, "")`, now used everywhere that pattern was. `stripUnsafeMarkdownLinks` in notification-backend parses links with a linear scanner instead of a backtracking regex, with the same results.
- fe5dedc: `field.duration` takes `integer: true` for a column that stores a whole number of seconds, minutes, hours or days, so the form and the API reject fractions with a readable message. `toJsonSchema` now keeps the field hints of a schema behind `z.preprocess` or `.pipe(...)`, so a field under a preprocessed object no longer loses its duration or enum labels.
- fe5dedc: `registryConfig` accepts `typeKey` (a sibling key naming the part) for configs inside array items, and the AI dry run validates such configs per item. `field.duration` accepts `integer: true` to keep a whole-unit field whole. `DynamicForm` accepts `idPrefix`.
- fe5dedc: The script sandbox policy schema (`sandboxPolicySchema`) carries field hints: labelled enums, CPU time as a duration in seconds and byte caps with units. `@checkstack/script-packages-common` adds `sandboxPolicyForm` (the sandbox settings form, byte caps edited in MB) with `sandboxPolicyToFormValue` and `sandboxFormValueToPolicyInput`; the sandbox settings page renders it with `SchemaForm` and inline errors. The package size thresholds use the shared number input. The stored policy shape is unchanged.

  Fix: field hints on a `.prefault()`-wrapped field, and on the fields nested inside it, were dropped from the JSON Schema; `toJsonSchema` and `getConfigMeta` now see through `.prefault()`.

- fe5dedc: Add `planProcedureAccess` / `decideProcedureAccess`, the one procedure-access evaluator the real frontend access API and the test personas both run (a procedure without an access rule is decided by its user type and never throws), `readsGate` (the host gate of an extension's declared `reads`), and `procedureNeedsSignIn` / `procedureIsRuleless`.
- fe5dedc: GitOps kind names stay unqualified, but first-party names are reserved. The plugin loader sets `PluginMetadata.firstParty` from the package it loaded (a plugin cannot set it itself). A third-party plugin cannot register a kind named like a first-party kind (same name or a lookalike), may extend any kind only under its own namespace (its plugin id, optionally followed by a hyphenated suffix), and cannot use a namespace that reads like a first-party namespace or equals a field of the kind's own spec. A name a first-party plugin claims after a third-party plugin took it goes to the first-party plugin and the host logs a warning.
- fe5dedc: GitOps manifests now use `apiVersion: checkstack.dev/v1`, and the part before the `/` is the **namespace** of a kind. Objects are identified by namespace, kind and `metadata.name`, so a plugin's kind can reuse a name such as `System` without colliding with Checkstack's. Every reference names the `apiVersion` of its target.

  The former spelling (`checkstack.io/v1`, `checkstack.io/v1alpha1`, or a reference without `apiVersion`) is deprecated. Objects that are already synced keep syncing without a change and show a warning that names each place and what to write. New objects written that way are rejected by the sync, **Validate YAML**, `gitops.validateManifest` and the AI tools. An object that has synced in the current form is held to it.

  Existing data is migrated automatically. A kind outside Checkstack's namespace shows its namespace in the UI and has its JSON Schema at `/api/gitops/v1/schemas/<namespace>/<Kind>.json`.

  BREAKING CHANGES:

  - A reference is `{ apiVersion, kind, name }`; `entityRefSchema` and `extractEntityRefs` require `apiVersion`.
  - `entityRefTo(kind)` is now `entityRefTo({ apiVersion?, kind })`.
  - `ReconcileContext.resolveEntityRef` requires `apiVersion`; pass the reference's own.
  - `CHECKSTACK_API_VERSION` is `checkstack.dev/v1`.
  - A third-party plugin cannot register a kind in `checkstack.dev`, `checkstack.io` or a subdomain of them. Use a domain of your own. Its kind names no longer have to differ from Checkstack's.

- fe5dedc: Problems moves out from under Incidents and becomes its own level-1 entry in the sidebar, between Monitors and Incidents (`IaNodes.problems`, `IA_LEVEL1`). URLs do not change (`/problems`, `/problems/:problemId`), so no redirect is needed. Plugins that listed a route under `IaNodes.incidents` are unaffected.
- fe5dedc: Rules read the same everywhere, picks of timings suggest a sensible bound, and new rules no longer show errors right away.

  - `ruleSentence`, `ruleSubject`, `readableJsonPath` and `ruleValueText` in `@checkstack/common` are now the one rule-sentence implementation. `describeRule` (editor, review and AI summaries), the pick popover and the result viewer's rules panel all use it. Numbers are never quoted (`Status code is less than 400`). A JSONPath reads as a field (`Field completed in the response body is false`). A multi-value path always says its quantifier.
  - A picked measurement (a duration, size, percentage or number with a unit) suggests `is less than` a rounded headroom bound (`Execution time is less than 60 ms` for 22 ms) instead of equality with one reading. New helpers: `suggestMeasuredBound`, `niceCeiling` and `isMeasuredField`. `suggestRuleForValue` now takes `{ value, field }`.
  - Run outcomes now record the type of the configured value and the rule's match mode (`valueType`, `match` and `index`, all optional). The result envelope's rule outcomes carry `unit`, `match`, `index` and a typed `value`, so the rules panel shows the rule as it was written.
  - The rules panel shows each outcome in one sentence plus what was seen (`Got 200 (number).`), without repeating the rule or saying "mismatch".
  - Group members read in their group's terms, both in the rules panel and in the editor's live verdicts:
    - In a None of group, a member that holds shows as Matched / Matches (counts against), and one that does not as Did not match / Does not match. Both are neutral.
    - A miss inside a passing Any of group is not flagged.
  - The rule editor keeps a rule or group added after the latest Save or Test attempt neutral until its fields are left or the next attempt. New props: `attemptCount`, and `onShownValidChange`, which drives the issue counts. `onValidChange` still reports every issue.

- fe5dedc: A registration-time input-bounds audit replaces the 12 generated per-package `input-bounds.test.ts` files. Every string and array in a contract procedure input must be bounded: the plugin manager checks it at boot in development and test (`validateContractInputBounds`, like `enforceConfigBounds`), `bun run check:input-bounds` runs it over every `*-common` contract and is part of `bun run check`, and `auditContractInputBounds` is exported from `@checkstack/common`. The tests that pin exact limits and defaults (healthcheck, incident, maintenance, slo, anomaly and satellite list windows) stay.

  The audit found about 80 unbounded inputs, now bounded (automation definitions, script test env maps, the plugin install source, notification registration and delivery schedule fields, sandbox network allow list, status page theme, telemetry bindings, link URLs, service-only auth inputs and more). `signal-backend` asks `auth.filterUsersByAccessRule` in chunks of 1000 ids to stay within the new bound.

  BREAKING CHANGES:

  - An input that used to pass with an oversized string or array (for example a link URL over 2000 characters, an automation condition list over 200 entries, a plugin source field over its limit) is rejected with `BAD_REQUEST`. Stored data is not affected: only the contract inputs are validated.

- fe5dedc: Integration connections are created and edited on a full page instead of a dialog: `/settings/integrations/:providerId/new` and `/settings/integrations/:providerId/:connectionId` (`integrationRoutes.routes.connectionCreate` / `connectionEdit`, gated on `createConnection` / `updateConnection`), placed below the provider's connection list in the breadcrumbs (Integrations / Jira / Prod Jira). "New connection" and the row's "Edit" navigate there.

  The page has three sections: Connection (the name, with a hint to say where it points), the provider's settings (secrets stay blank to keep the stored value) and a new Test section. "Test connection" tries a new connection as drafted without saving it (`testProviderConnection`); while a stored secret is kept it tests the saved connection and says when your unsaved changes are not covered. The sticky save bar lists every blocker with a jump link instead of a silently disabled button, supports Ctrl/Cmd+S, and asks before leaving with unsaved changes. Server field errors still show inline. After a save the page returns to the connection list.

  `@checkstack/common`: a settings sub-route can name another sub-route as its breadcrumb `parent` (declared before it), so a full-page editor sits below the list it edits.

  The docs index now reflects the updated integrations concept page and the settings sub-route `parent` option.

- fe5dedc: "No owning team" is now the one label for something no team owns, on every page. `@checkstack/common` exports it as `NO_TEAM_LABEL`, with `owningTeamSummary` for the closed "Owning team" section of an editor. The owner badge stays empty while the owner is still loading or could not be read, instead of claiming that there is none.
- fe5dedc: Integrate the result viewer with the 1.0 line.

  - `defineCollectorResult` types the EXPLICITLY declared assertable fields: a default rule or a `contract.rule({ ... })` on a field that is not declared assertable does not compile, and `AssertableFieldOf<typeof contract>` names the declared fields.
  - One rule validator for every path (editor, `validateConfiguration`, `healthcheck.propose`, GitOps `Healthcheck`, create and update): it also rejects an operator that does not fit the field's kind and points to the JSON field for an unknown field.
  - `getDetailedHistory` takes `verdictFilter` (`failed` or `transport`) and `failingRuleKey`, applied in SQL, so the runs viewer's verdict and failing-rule filters count and paginate on the server.
  - Health-check problem evidence lists only the rules that decided the verdict, tagged when degraded; a degraded verdict opens a warning problem.
  - The result viewer's body-parser web worker is bundled again in production builds (its URL keeps the `./` prefix Vite needs).

- fe5dedc: Messages no longer show a record's id. Errors, dry-run summaries and confirm cards say the record's name where it is at hand, and else say it without the id ("This system no longer exists."). The id stays in the error's `data` or `cause` and in log lines.

  - `notFound({ what, id })` now reads "This <what> no longer exists." and carries `data: { id }`.
  - A dependency that would close a circle reports the systems as `data.systemIds` (`DependencyCycleErrorDataSchema`) instead of inside the message.
  - A maintenance window that an automation creates without a title is named after its system.
  - New: `noLongerExistsText({ thing })` in `@checkstack/common`.

- fe5dedc: Settings shell: every settings page is registered through a settings descriptor.

  - `createFrontendPlugin({ settings: { pages, sections } })` registers settings pages (`sectionLayout: "tabs" | "stack"`) and sections contributed to another plugin's page (with a lazy `load`, rendered by `SettingsContributedSections`, or owning their own route).
  - New hooks `useSettingsPage()` and `useSettingsSectionShown(id)`; new `SettingsPageLayout` and `SettingsSection` in `@checkstack/ui`.
  - The settings shell renders a left navigation with search over pages, sections and fields, grouped into Personal, Organization and Platform.
  - The command palette's settings results link sections as path segments (`/settings/<page>/<section>`).
  - `command-backend` registers the descriptors of host-owned pages without a backend plugin (Developer tools, Plugins).
  - `RESERVED_MOUNTS["/settings"]` drops `infrastructure` and adds `queue`, `logstream`, `metricstream` and `tracestream`.

  Not breaking relative to 0.x: `SettingsPageLayout`, the settings descriptors and `RESERVED_MOUNTS` are new in 1.0; the `/settings` list above is the final state.

- fe5dedc: Add opt-in findability telemetry (Settings > Platform > Findability, `/settings/findability`): aggregate, on-instance counters for search-then-navigate, dead ends (not found, quick back, empty-state exits) and time to reach a page from app start or Home, with an admin report.

  - Off by default. While off, browsers record and send nothing, and the server drops any batch.
  - Only per-day counters per route id are stored; no user id, session, raw URL or raw search text. Normalized search terms are kept only when the admin turns that on. Retention 7-365 days (default 90), swept hourly; "Delete collected data" clears everything.
  - `@checkstack/frontend-api`: new generic findability event bus (`emitFindabilityEvent`, `subscribeFindabilityEvents`, `useFindabilityPageEvent`). `NotFound` and `EmptyState` in `@checkstack/ui` and the command palette emit into it; with no subscriber emitting is a no-op.
  - `@checkstack/navigation-common`: new access rule `navigation.findability.manage` (not granted by default), routes `navigationRoutes`, settings descriptor `findabilitySettingsPage`, and procedures `getFindabilityStatus`, `recordFindability`, `getFindabilitySettings`, `setFindabilitySettings`, `getFindabilityReport`, `clearFindabilityData` (admin ones exposed to AI agents).
  - `@checkstack/common`: `navigation` may mount under `/settings`; new docs slug `findabilityTelemetry`.

  State and scale: counters live in the navigation plugin's `findability_daily` Postgres table (new migration) and are written with one atomic upsert-increment per key, so every pod reads and writes the same rows; settings live in the shared plugin config table. Nothing is duplicated and there is no pod-local state (the client-side buffer is per browser tab only).

- fe5dedc: Plugin authoring gets typed registration helpers.

  New: `env.registerJob`, `env.registerWorker` (with a typed `enqueue`), `env.onUserDeleted`, `registerInit({ clients })` with `optional(...)`, `notFound` / `orThrow`, `meta.emits` with `emitsSignal`, and `createMockRpcClient` / `mockApi` / `mockClient` in `@checkstack/test-utils-backend`. Queue names, consumer groups, recurring-job keys, signal ids and hook ids are unchanged.

  BREAKING CHANGES:

  - `@checkstack/signal-common`: `createSignal` requires `scope` (`"plugin"` or `{ resourceKey }`). Add `scope: "plugin"` to keep today's behavior.
  - `@checkstack/frontend-api`: the `signals:` registry on `createFrontendPlugin` is removed. Invalidation derives from the `resourceKey` in the signal envelope; delete the registry.
  - `@checkstack/auth-backend`: `authHooks.userDeleted` is removed. Use `env.onUserDeleted(handler)`.
  - `@checkstack/automation-backend`: `ActionDefinition.requiredAccessRules` takes access rule objects instead of qualified id strings, and `connectionProviderId` is typed `<pluginId>.<providerId>`.

- fe5dedc: Porcelain app shell: the classic header and sidebar are replaced in place.

  BREAKING CHANGES:

  - `NavbarLeftSlot`, `NavbarCenterSlot` and `NavbarRightSlot` are removed from `@checkstack/frontend-api`. Mount headless components (synchronizers, guards, registrars) on the new `ShellHeadlessSlot`, the search trigger on `TopBarSearchSlot` and top bar controls on `TopBarActionsSlot` (`metadata: { position: "notifications" | "account", priority? }`).

  Other changes:

  - The account menu no longer holds the theme, reduce motion and density toggles; they moved to the new Settings > Personal > Appearance page (`/settings/appearance`, `themeRoutes` in `theme-common`). Signed-out visitors keep the theme / reduce motion toggles in the top bar. Account menu priorities are now Profile 10, Notification preferences 20, Appearance 30, Help 40 (now with the Documentation link), About 50, Sign out 100; "Logout" is renamed "Sign out".
  - Incident and maintenance detail links carry the originating system as `?fromSystem=<id>` instead of `?from=<id>` (`from` belongs to the global time range). Old `?from=<id>` links are still read (`readFromSystemParam` / `FROM_SYSTEM_PARAM` in `catalog-common`).

  New:

  - Shell slots in `frontend-api`: `ShellHeadlessSlot`, `TopBarSearchSlot`, `TopBarScopeSlot`, `TopBarActionsSlot`, `ShellRightPanelSlot`, `SidebarTopBandSlot`, `IaBadgeSlot`, `NavItemDecoratorSlot`, `BreadcrumbActionsSlot`, `IaLandingStatSlot`.
  - Route options `scope` (`{ environment?, time? }`), `kiosk` and `recent` (starrable / recorded in Recent).
  - `useGlobalScope()` / `useGlobalScopeDefaults()` / `useReportDefaultEnvironment()`: environment and time range in the URL (`env`, `from`, `to`, `refresh`), sticky across navigation, with pause (signal-driven invalidations are buffered while paused). The time-range grammar (`TimeRangeSchema`, `resolveTimeRange`, presets, refresh intervals) moved to `@checkstack/common`; `dashboards-common` re-exports it.
  - `usePageContext()`, `useBreadcrumbLabel()`, `useDeclarePageSubjects()`, `useCrossAreaLink()` and `readNavigationOrigin()` for IA breadcrumbs and "Back to" links; `useKioskMode()` / `KIOSK_PARAM` for wall mode.
  - Shell: Starred / Recent band, six IA level-1 entries with an 88px labelled rail (icon above label, flyouts, `[` to toggle), top bar with search, freshness marker, environment picker (contributed by catalog), time range, Assistant panel toggle (`mod+J`), notifications and account menu; IA breadcrumbs; `/monitors`, `/explore` and `/settings` landing pages; `?kiosk` wall mode on Home and dashboards (forced dark theme via the new `ThemeProvider forcedTheme` prop, not persisted; clock; Esc exits; idle cursor hides).
  - `signal-frontend`: `useSignalActivity()` (throttled time of the newest signal).
  - `command-frontend`: the palette indexes every page the user can open (listed IA pages, param-less child pages, sections as `?tab=`) with their keywords; the exported `GlobalShortcuts` now navigates in-app instead of reloading.
  - `ai-frontend`: an Assistant right-hand panel (placeholder that opens the full assistant).
  - Catalog system, incident, maintenance and dashboard pages set their breadcrumb label and opt in to Starred / Recent.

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

- fe5dedc: Add the problems platform: one problem per episode of trouble, with a lifecycle, a permalink page and notifications at its start and end.

  - `defineProblemKind` (key, evidence, read gate and recovery time typed from one definition), `defineProblemLinkType` and `defineProblemEvidenceRenderer` in `@checkstack/problems-common`.
  - `problemsExtensionPoint` in `@checkstack/problems-backend`: `register(kind, { notify })` returns `{ report, deleteForSubject, findActive }`; `registerLinkType` returns `{ link, unlink, assertReadable, listLinked, deleteForObject }`; `registerMuteSource` returns `{ ended }`; `provideSystemDeletions` deletes a system's problems with it.
  - Lifecycle: open, recovering, closed and flapping with the recovery time R, the flap lookback W = max(1 h, 4 R) and the stable time S = max(30 min, 3 R). Reports are serialized per key with an advisory lock and deduplicated on `sourceEventId`; timers are queue jobs with deterministic ids plus a 60 s sweep.
  - Notifications go through an outbox written in the same transaction as the state change and dispatched with `FOR UPDATE SKIP LOCKED` and an idempotency key. Mutes: a problem that opens while muted stays silent, "recovered" is sent only when "opened" was, and a mute that ends while it is open sends one "still open".
  - Reads (`listProblems`, `getProblemCounts`, `getProblem`, `listProblemKinds`, `listLinkedProblems`) apply each kind's read gate in SQL before pagination. All procedures are AI tools, with a `problems` guidance section.
  - Pages: `/problems` (under Incidents), the permalink `/problems/:problemId` (then vs now evidence, timeline, flapping, earlier occurrences, links, header actions slot) and Settings > Platform > Problems (retention, 180 days by default). `ProblemsList` is exported for other plugins' pages.
  - `@checkstack/common`: `problems` may mount its settings page under `/settings`.

  State lives in the plugin's own Postgres tables (`problems`, `problem_events`, `problem_outbox`, `problem_links`, `problem_source_events`); every read returns the same answer on every pod, and nothing is held in process memory.

- fe5dedc: Health check editor and pages: the check timeout is a friendly duration input, an empty "Check items" state with a clear action and a save-bar note, phone cards for the systems a check runs on, the access block moved off the run history page, a named delete dialog, a type hint under the picker, "Could not complete" instead of "Transport failure", a plain note when a failed run has no recorded rule, and the Monitors card counts degraded checks and says "Not set up yet" when none exist.
- fe5dedc: Final pre-1.0 UI QA sweep. Dialog footers use the shared `DialogCancel`; the health check and satellite lists keep one visible action and move the rest into a row menu; percentage charts are capped at 100; detail pages that cannot find their record name what is missing; the system health status-page widget now publishes its public system labels (`defineWidgetType` accepts and forwards `publicSystemLabels`).

  Shared components: one clock convention everywhere (a 12-hour clock has no leading zero and a screen never mixes 12h and 24h; new `formatClockTime` and `formatWeekdayDateTime`), a date-only mode for `DateTimePicker`, `AccessDenied` with a clearer title and a way back to Home, a single-item breadcrumb trail is hidden, the save bar of a settings page built on the create kit reads "No changes" until something changes, the connector enable switch sits on the right, key-value rows stack on phones, sheet close buttons show a focus ring only on keyboard focus, and the Explore and Monitors hubs describe each card. `SettingsForm` no longer claims a never-saved secret is stored (new optional `storedSecretFields`).

  `SettingsForm` shows a secret as stored only when it is listed in the new `storedSecretFields` prop; callers that relied on every secret reading as stored must pass the stored keys.

- fe5dedc: Add helpers for bulk actions over more ids than one call takes (`chunk`, `runBulkAction`), and let the label of a system link be cleared.

  BREAKING CHANGES:

  - `LinksEditor` calls `onEdit` with `label: string | null`. Pass `null` on to remove the label.

- fe5dedc: Harden regular expressions against polynomial ReDoS (CodeQL js/polynomial-redos). Every regex that could backtrack super-linearly on long user or external input (chat titles, template spans, filter expressions, markdown links and tags, email checks, GitHub `Link` headers, YAML comment lines, syslog and log-number parsing, update messages, stack frames, RCON status lines, Telegram markdown, base64 padding and slugs) is rewritten as an equivalent linear regex or a small scanner. Results are unchanged for the input each call site receives; each rewrite is pinned against the original regex by differential tests and guarded by a timing test on a long adversarial input.

  `@checkstack/common` adds `trimChars`, `trimCharsStart`, `trimCharsEnd` (linear trimming of a character set) and `replaceMarkdownLinks` (a linear `[label](target)` replacer). `@checkstack/usage-reporting-common` adds linear stack-frame helpers (`lineColumnTailStart`, `lastLineTerminatorBefore`, `isRegexWhitespace`, `isLineTerminator`).

- fe5dedc: Add the shared `ResultEnvelope` contract (`ResultEnvelopeSchema` and its section, stage, timing, rule and group outcome schemas, plus `simpleTestEnvelope` and `TRANSPORT_STAGE_LABELS`). It describes one probe, test, script or connection result so every surface can render it with `ResultViewer` from `@checkstack/ui`.
- fe5dedc: A failed health-check run now explains itself.

  - Each check item has its own name. `CollectorStrategy.describeInstance` names one instance from its config and result (`GET https://api/health`, `“Player <*> joined the game” pattern`, `A example.com`, a script's first comment), implemented by every multi-instance collector. Items that would still read alike are numbered. Tabs, rule groups, the headline and the AI run tools use these names.
  - Rules are said in field labels, attributed to their item: `“Player <*> was kicked from the game” pattern: occurrences 1, expected less than 1`. New `explainRun` (healthcheck-common) builds the headline, item names and rule texts; `getRunById` and `getDetailedHistory` return it as the optional `explanation` field, and the run list rows and the rule filter use it.
  - The run detail groups rules under their check item when a check has several; a click on the item or a rule selects that item's tab. The headline wraps instead of being cut off.
  - The pattern-occurrence collector records the evidence: `pattern`, `lastMatchedLine` (credentials redacted, at most 500 characters) and `lastMatchedAt`. The pattern-metric collector records `pattern`. Older runs still parse and render.
  - Run-list rows no longer show a bare "None" for a run without an environment.
  - The result viewer's filter box appears only for a large or nested result.
  - New helpers: `ruleFailureClause` and `expectedPhrase` (common), `quoteInstanceValue`, `firstScriptLine` and `urlForInstanceName` (backend-api).

- fe5dedc: Load the new code when a runtime plugin is reinstalled at another version, without a restart or a page reload.

  - Every runtime install unpacks into its own store directory under `runtime_plugins/.store/`, linked from `runtime_plugins/node_modules/<package>`. The backend imports a runtime plugin through the link's real path, so a reinstalled version (and its own dependencies) is a fresh module instead of the cached old one. Unreferenced store directories are pruned.
  - Frontend remotes are built and served under a versioned base, `/assets/plugins/<package>/@<version>/` (`pluginAssetBase` / `parsePluginAssetPath` in `@checkstack/common`). The unversioned path still serves remotes built before this change; a version that is no longer installed gets a 404.
  - `/api/plugins`, the inlined boot list, the `pluginInstalled` hook and the `PLUGIN_INSTALLED` signal carry the installed `version`. `remoteEntryFor` and `loadSinglePlugin` take it, and the loader replaces an already registered remote (`registerRemotes(..., { force: true })`).
  - Usage-report error fingerprints drop the version segment, so a release keeps the same fingerprint.
  - `defineFederationRemote` builds a remote with that versioned base (from the plugin's `package.json` version). The helper it uses imports no other workspace package, so a plugin's `vite.config.ts` still loads.
  - `getLazyContribution` caches a component per loader, not only per id, so a page of a reinstalled plugin renders the new version instead of the component cached for the old one.

- fe5dedc: A configuration saved before a limit was tightened keeps working and can be saved again. Before, a health check whose timeout was above the new 10 minute limit failed every run after the upgrade, and other over-limit settings logged "save the config to fix" on every read while the save was refused.

  - A limit applies to new values only. A run, a delivery and an automation step use the stored value; an edit is refused only for the field that was changed to something above the limit. The same holds for a manifest in a Git repository that nobody touched.
  - New in `@checkstack/common` (and re-exported by `@checkstack/backend-api`): `parseConfigUpdate`, `isUnchangedStoredValue`, and `Versioned.validateUpdate`, `validateStored` and `parseStrictUpdateAssumingV1`. `parseStoredConfig` also tolerates a stored fraction of a field that is an integer now.
  - `prepareConfigSubmit`, `useConnectorSetup` and `useSchemaFormSections` in `@checkstack/ui` take the saved config as `stored`.
  - `validateDefinition` takes an optional `automationId`, the automation being edited.

- fe5dedc: Health check rules written before 1.0 give the same result as before. 1.0 compares missing fields, `null`, lists and numeric text differently, so after an upgrade a healthy check could turn unhealthy, for example with "`$.error` is not fatal" on a response without `error`, or "`$.items[*].status` includes up".

  - On the first start, every rule from before the upgrade is marked to keep its comparison (`legacyComparison`, healthcheck migration 0029). Its verdicts equal those of 0.149.0 for every operator and kind of value. A rule edited in a release candidate is left as it is.
  - Changing a rule's field, path or condition moves it to the current comparison; so does one click under its More options.
  - A Git manifest or API script that still sends the old rule keeps the comparison and the id of the stored one.

- fe5dedc: Settings descriptor model. Plugins describe a settings page once in their `*-common` package with `defineSettingsPage` / `defineSettingsSection` (groups Personal, Organization, Platform; OR-combined gates on a contract procedure, a global rule, a team `manageCapability`, sign-in, team membership or anonymous; fields; deep links `/settings/<page>/<section>#field-<id>`; diacritic-insensitive search) and register it with `registerSearchProvider({ settings })`.

  - `command.search` now also returns `type: "setting"` results for a non-empty query.
  - New `command.findSettings` agent tool: the settings pages and sections the caller may open, with breadcrumbs, deep links and the AI tools for each section.
  - `bun run check:manage-capabilities` now also audits exported settings descriptors (`auditSettingsCapabilities`).
  - command-common's contract moved to `rpc-contract.ts` (re-exported, no import change); `search` and `getCommands` declare `ai.exclude` as palette plumbing.
  - ai-backend contributes "Finding a setting" and "Managing secrets" guidance.

  BREAKING CHANGES:

  - `command.search` results can now have `type: "setting"` (new value of the result `type` union). API clients and code that switch exhaustively over the search result type must handle it.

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

- fe5dedc: The JSON Schema tree builder (`buildSchemaTree`, `schemaToExample`, `parseJsonSchema`, ...) moves from `@checkstack/api-docs-common` to `@checkstack/common`, and the schema viewer (`SchemaViewer`, `SchemaTree`) moves to `@checkstack/ui`, so the API reference and the GitOps Kind registry share one viewer. Schema nodes can carry an `x-added-by` badge.
- fe5dedc: The SLO health check picker offers only the checks assigned to the picked system.

  - `field.resource` takes `within: "<sibling field>"`: the picker then lists only the children of the resource picked in that field, through the type's inheritance edge, and nothing until one is picked. `defineForm` rejects a `within` that names an unknown field or the field itself.
  - `auth.pickResources` accepts an optional `withinParentIds` input that narrows the caller-scoped result to the children of those parents.
  - `ScopedResourcePicker` takes a `withinParentIds` prop.
  - `slo.createObjective` and the SLO GitOps kind reject a health check that is not assigned to the objective's system with a clear error. Before, any check id was accepted.

- fe5dedc: Storage platform plumbing: `storage` is a reserved settings noun (`/settings/storage`); the dependency-direction guard lists `storage` as a platform plugin; the real-protocol test stack gains a MinIO service (`itServices.minio`) for the S3 adapter tests.
- fe5dedc: A problem is never lost because of its story. Long texts, such as an error message or a URL, are shortened, and a malformed story is left out with a line in the log. Before, the whole problem was not opened.
- fe5dedc: Labels and descriptions on plugin definitions (routes and IA, settings pages and sections, slots, registry definitions, access resources, rules and capabilities, tour chapters, dashboard blocks, GitOps spec docs) are now `Text`: a plain string or a `MessageRef` made with the new plugin-scoped `defineMessages`. Adds `resolveText`, `resolveOptionalText` and `isMessageRef` to `@checkstack/common` and `useText` / `TextResolverProvider` to `@checkstack/frontend-api`. Consumers (sidebar, breadcrumbs, command palette, settings search, tour, API and AI output) resolve Text; persisted ids and API output stay unchanged. The incident, maintenance, catalog and navigation plugins declare their labels with `defineMessages`. The docs index is regenerated for the new Translatable labels sections.
- fe5dedc: Wall screen for Home and anonymous wall links.

  - `triage.getWall`: a wall snapshot for the signed-in caller (KPIs, one tile per system with state, duration and a 6-hour heartbeat strip, problems first, at most 200). Home renders it in kiosk mode (`/?kiosk`), forced dark, with a live clock, "Updated Xs ago" / "Paused at" freshness, and a "Session expired" state.
  - New `triageTimelineExtensionPoint`: domain plugins contribute per-system status strips (health checks: run history; maintenances: windows and the next start within 24 h). Gated per principal like issue sources.
  - `TriageSystemDirectory` gains optional `listReadableSystemIds` and `listSystemIdsForTeams`.
  - Wall links: `createWallLink` (AI-excluded), `listWallLinks`, `revokeWallLink` and the public `getWallLinkSnapshot` (`POST`, token in the body). Tokens are `ckwall_<id>_<secret>`, stored as a SHA-256 hash and carried in the URL fragment. The scope (systems or the creator's teams) is frozen and authorized at create time against what the creator can read; the anonymous reader returns a public-safe snapshot (names, statuses, durations, counts, strips; opaque tile keys). Optional expiry, `lastUsedAt`, a per-link rate limit of 30 reads a minute, at most 100 active links, and revocation of a deleted user's links.
  - New access rules `triage.wall-link.manage` ("Create and revoke wall links") and `triage.wall.read` (default, public).
  - New table `triage_wall_links` (migration).
  - Settings > Organization > Wall links (`/settings/wall-links`, `wallLinksSettingsPage`), registered for the command palette and `command.findSettings`; the anonymous wall page is `/triage/wall`.
  - `@checkstack/common`: `"triage"` is added to `RESERVED_MOUNTS["/settings"]` so triage can mount its settings page.

  State and scale: (1) wall links, the rate-limit window and `last_used_at` live in `triage_wall_links` in Postgres; the wall itself derives on read from the shared issue cache and the domain tables; (2) the rate-limit counter and `last_used_at` are updated in one atomic `UPDATE ... RETURNING` per read, so every pod enforces the same limit and reads the same values; (3) not duplicated.

- fe5dedc: Health-check strategies and collectors are now checked against each other by the compiler.

  - `HealthCheckStrategyBase` is the base class every strategy extends. Its `createClient` validates the stored config against `config` and only then calls the strategy's protected `connect(config, options)` with the parsed, typed config, so a strategy can no longer skip config validation. An invalid config rejects the returned promise.
  - `defineTransportPlugin<TClient>({ pluginMetadata })` (in `@checkstack/common`, re-exported from `@checkstack/backend-api`) declares a strategy plugin's transport ref, which carries the client type. `TransportPluginRef` and `TransportClientType` are exported too.
  - `CollectorStrategy`'s fourth generic is now the aggregated FIELDS (`typeof myAggregatedFields`): `aggregatedResult` is a `VersionedAggregated` of those fields and `mergeResult` takes and returns `InferAggregatedResult` of them, so a merge that returns an undeclared field does not compile.

  BREAKING CHANGES:

  - `CollectorStrategy.supportedPlugins` is `ReadonlyArray<TransportPluginRef<TClient>>`. List each strategy's transport ref (`[sshTransportPlugin]`) instead of its `PluginMetadata`.
  - `CollectorStrategy`'s fourth generic is the aggregated fields shape (`typeof fields`), not the inferred aggregate type.
  - Write a strategy as `class X extends HealthCheckStrategyBase<...>` with `transport` and `protected connect(config)`. Do not implement `HealthCheckStrategy` by hand or override `createClient`; `scripts/healthcheck-strategy-base.test.ts` fails the build when a strategy does.

- fe5dedc: `ActionCard` keeps the name on its own line on a phone; the badge sits below it. New: `EditorSectionJump`, one "Go to section" button for the sections of a long editor on a phone, `warningAnchor` on `EditorSaveBar`, which turns the warning into a link to where it is solved, and `findFieldElement`. In a result, check items that failed for the same reason share one line ("All 5 requests failed: connection refused"), and only a rule that failed is marked as the one that decided. The step panel keeps its header in place on a phone.

  A result envelope can say that a rule comes from a check item's own settings (`derived`), how many check items ran (`itemCount`) and what several of them are called (`itemErrors[].itemNoun`).

  BREAKING CHANGES:

  - `ItemErrorsPanel` takes the `result` instead of `itemErrors`.
  - `describeStepBadge` and `StepBadgeDescription` are no longer exported. Use `StepBadge`.

- fe5dedc: Permissions in the role editor have clearer names ("Manage" for everything that creates, changes and deletes). A capability can name the area it is shown under with the new optional `group`.
- fe5dedc: Test now no longer says "Passed" for a script check that returned `success: false`, threw or did not compile. A check item that could not complete now fails the test with its own message, exactly like a real run.

  - New shared `gradeCheckItem` / `collectorErrorOf` / `COLLECTOR_ERROR_KEY` in `@checkstack/healthcheck-common`: the run executor, satellite ingest and the editor's live re-grade all grade a check item through it.
  - `ResultEnvelope` gains an optional `itemErrors` list (items that could not complete, with their why); the health-check run envelope fills it.
  - The test panel says "Check completed" instead of "Request completed" for every check type, and the rule verdict chip no longer puts a space before its comma ("Passes, got 200").
  - The inline script starter no longer greets an empty system name in a test without a system.

- fe5dedc: Test now runs without unfinished rules (an empty group, a rule with no value) and says which it skipped in words, instead of failing with a raw schema path.
- fe5dedc: `userFacingError` and `userFacingErrorText` turn any failed request into a sentence for people, with the raw text apart. `isUnreachableError` and `isDefinitiveError` say whether trying again can help. `egressErrorText` words a failed outgoing connection. A failed connection test never answers with a system code any more: the sentence is the `message`, the code is under `details`.
- fe5dedc: `rangeMessage`, `midSentence` and `issueText` word the limits of a value and the place of a problem ("Step 2, URL: enter a full URL") the same way everywhere. A field renderer shows the problems inside its value itself; the form only shows a problem of the whole field.
- fe5dedc: One way to write a time. "5 min ago" in tables and labels and "5 minutes ago" in sentences come from one formatter that never counts seconds, durations read "1 min 30 s" everywhere, file sizes say KB and MB, and every time follows the viewer's 12 or 24 hour clock, in charts and in the time field too.

  New in `@checkstack/ui`: `OnOffBadge` (On or Off, never green), `NoValue` (a word, or a hyphen that a screen reader can read) and `formatMeasuredValue`. New in `@checkstack/common`: `GLOSSARY` with `forbiddenWordsIn`, `requiredMessage`, `loadErrorText`, and `MeasuredValue` with `measuredValueText` for a value that is stored with its type.

  BREAKING CHANGES:

  - `formatCompactAgo` and `formatCompactSpan` are gone from `@checkstack/ui`. Use `formatRelativeTime`, with `{ style: "long" }` in a sentence, or `formatDuration` for a length of time.
  - `formatRelativeTime` takes `{ style, now }` as its options.
  - `InstanceScopeBanner` is gone. Say in the text of the page that the numbers come from one server.
  - The compact style of `formatDuration` writes "1 min 30 s", not "1m 30s".

- fe5dedc: Helpers for the sentences many pages say: `doneText`, `CHANGES_SAVED`, `editorTitle` and `withoutFullStop`.
- fe5dedc: Queue and cache settings say how things are, in plain words:

  - One line shows the state ("Working, 12 jobs waiting") and at most one notice follows.
  - Before you save, one sentence says what happens to waiting jobs or to cached data.
  - The chosen queue and cache are shown by name instead of by their technical id.
  - Failed jobs fit a tablet without scrolling sideways. Entries and tips are under "Advanced".
  - "Queue lag" is now called "Too many waiting jobs".

  `registryEntryName` in `@checkstack/common` gives the readable name of a registered option.

  BREAKING CHANGES:

  - `@checkstack/queue-frontend` no longer exports `QueueLagAlert`. The queue page and the chip on Home show the same information.

- fe5dedc: The "First steps" tour chapter is now owned by the platform (`tips.first-steps`) instead of the anomaly plugin. Plugins contribute steps to a chapter they do not own with `defineTourStepContribution`: the catalog adds "Add a system", health checks "Attach a health check" and notifications "Connect a notification channel", each gated by its own contract procedure (team grants included). The chapter shows when at least one step is usable, a missing plugin simply adds no step, and steps are ordered by `order`. Stored progress and "don't ask again" for `anomaly.first-steps` move to the new id in a forward migration, and old `?chapter=anomaly.first-steps` links still open it.

  The tour is also isolated from the app: each tour surface has its own error boundary, malformed contributions are skipped with a console warning, and `planUsableGate` treats a missing gate as not usable instead of throwing.

- fe5dedc: Add the welcome tour: a per-person side panel of short chapters that say what the signed-in user can do, with a Home welcome card, a "new for you" prompt for features that became usable for them, a Help menu entry and assistant support (`tour.listMyChapters`). Every verdict (chapters, steps, actions) is derived from the contract and includes team-scoped access (team grants, creator grants, system inheritance), not just global rules. Each plugin contributes its own chapter; `check:tour` fails CI when a listed route has none. Replaces the Getting started checklist on Home with a First steps chapter.
- fe5dedc: Health-check and satellite extension contracts frozen for 1.0.

  BREAKING CHANGES:

  - The health-check contracts moved from `@checkstack/backend-api` to `@checkstack/healthcheck-backend-api` (no re-export): `HealthCheckStrategy`, `HealthCheckStrategyBase`, the collector contract and registry types, `VersionedAggregated` and the aggregation helpers, `baseStrategyConfigSchema`, both extension points. `backend-api` no longer depends on `healthcheck-common`; the dependency-direction guard now models a foundation layer (backend-api, frontend-api, common, ui) that may not depend on domain packages.
  - `coreServices.healthCheckRegistry`, `coreServices.collectorRegistry` and the matching `RpcContext` fields are gone. The health-check plugin owns the registries: use `healthcheckServices.healthCheckRegistry` / `healthcheckServices.collectorRegistry`. The registry service resolves qualified ids only. The plugin manager has no health-check uninstall special case; the owned-registry sweep removes contributions.
  - Object arguments: `createClient({ config, signal })`, `connect({ config, signal })`, `mergeResult({ existing, run })`, `mergeAverage|Rate|Counter|MinMax({ existing, ... })`, `merge*States({ a, b })`, `mergeAggregatedStates({ a, b })`, `getCollectorsForPlugin({ pluginId })`. `ConnectedClient.close()` is async (awaited within a 5 s window). `HealthCheckClientOptions` and `HealthCheckResult` are removed.
  - `CollectorResult.error` is `string | CollectorFailure`. `HealthCheckStrategy.category` is an open string with `categoryLabel`; the strategy DTO carries `category`, `categoryLabel`, `categoryOrder` (no closed enum). `setupInstructions` is `Text`. Strategy and collector DTOs carry registry metadata; collectors may declare `requiresCapabilities`. Extension-point `register()` returns `{ dispose() }`.
  - Satellite: plugins are discovered through `checkstack.satellite: true` in `package.json` (not by directory name); capability kinds are qualified (`logstream.forward`, `metricstream.forward`, `tracestream.forward`, `telemetry.pull`) and handlers declare `payloadVersion`; the wire carries optional protocol and payload versions; the check bridge is a single-owner extension point. The advertised satellite capability `telemetry-pull` (stored on the satellite row) is unchanged, so no data migration is needed.
  - `healthcheck.check.completed` / `.failed` hook `timestamp` is an ISO-8601 UTC string.

- fe5dedc: One durable, cluster-wide deletion contract replaces five ad-hoc callback seams, and the hook contract gains versioning.

  The catalog now emits `catalog.system.deleted` (`catalogHooks.systemDeleted`) and `catalog.group.deleted` (`catalogHooks.groupDeleted`) from the `catalog-system` / `catalog-group` entity tombstones, so every delete path (admin API, GitOps, automation) is covered, once per cluster. Problems, triage, status pages, AI memories and maintenance subscribe with `onHook` in work-queue mode; every subscription is unsubscribed when its plugin is uninstalled. The catalog hook `catalog.environment.removed` is renamed `catalog.environment.deleted` to match its export name (`environmentDeleted`); deliveries queued under the old id are still drained into the same consumer groups.

  `Hook` gains optional `version`, `description` and `legacyIds` (`defineHook`). The event bus drains the queues of a hook's `legacyIds`. `core.plugins.ready` carries `{}` and `core.accessRules.registered` a serializable access-rule schema (both travel over a durable bus).

  The system hub: a source id must be the contributing plugin's id or start with `<pluginId>.` (verified at registration), and a source can return open `sections` (titled lists of generic rows, qualified by the contributing plugin) in `readSituation`, so a new domain shows its part of a system without a catalog change. `SystemSituation` gains `sections`.

  The dependency-direction guard allows platform packages to depend on `@checkstack/catalog-backend-api` for these hooks only (`PLATFORM_ALLOWED_DOMAIN_CONTRACTS`).

  BREAKING CHANGES:

  - Removed `problemsExtensionPoint.provideSystemDeletions`, `statusPageSystemDeletionExtensionPoint` (and `@checkstack/status-page-backend`'s `system-deletion` exports), `aiSystemScopeExtensionPoint.provideSystemDeletions` and `AiSystemDeletedListener`, and triage's directory `onSystemDeleted`. Subscribe to `catalogHooks.systemDeleted` instead.
  - The hook id `catalog.environment.removed` is now `catalog.environment.deleted`; subscribers import `catalogHooks.environmentDeleted` and need no change.
  - `EntityHandle.inStateSince` / `inStateForMs` take `{ id, field }`.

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

### Patch Changes

- fe5dedc: Security fix: procedures scoped by a parent (`instanceAccess.parentScope`, for example "incidents for system X") now enforce their own access rule. Before, anyone who could read the system could call `incident.getIncidentsForSystem` (and the maintenance, SLO, health, dependency, anomaly and acknowledge equivalents) without holding `incident.incident.read`.

  A call is now allowed when the caller holds the procedure's own rule (anonymous: in the Anonymous role) and has access to every parent, or, for users and applications, when a team grants them the matching action on every parent (a team that can read system S may read S's incidents; a team that can manage S may do manage-level things on S's attached data). The bulk (`recordKey`) variant applies the same check per record. The frontend gate (`resolveProcedureGate`, `useProcedureAccess`) and the AI tool visibility follow the same rule.

  Callers who relied on system access alone now need the feature rule or a team grant, for example health-check configuration and association reads on a system need `healthcheck.healthcheck.read`.

- fe5dedc: `isDefault` on an access rule is documented as inert (deprecated; roles get access through capabilities). Dashboards that listed the replaced `users` role in their visible roles now point at Viewer (read from the auth `getReplacedRoles` procedure at boot, idempotent). Comments and tests now name the current `secrets.secret-reference.operate` rule.
- fe5dedc: A check rule saved by an older version no longer makes the health checks list fail to load.

  - A stored rule with a very long expected value, a long JSONPath or an object as value runs as before. The editor and the API show a text over the limit cut, and more than 100 rules shortened, and say so. Saving a check without changing its rules keeps them in full. To change the rules of such a check item, correct or remove the marked rule first.
  - A stored rule with a comparison that does not exist is shown in the editor and reports an error until you correct or remove it. It is no longer left out of the result.
  - Only a rule that the stored check already has keeps the comparison from before 1.0. A new or copied rule uses the current one.
  - Creating a check together with its system now checks the rules like every other save. An invalid rule was stored before and failed at run time.

- fe5dedc: Add contextual help to the config fields of every built-in automation action.

  - Each action field that needs more than its label now carries `x-help` (what it does, an example, how `{{ }}` templates apply, a common mistake). The automation editor shows it behind the "i" button and AI agents read the same text from `automation.getCapabilitySchema`.
  - `DynamicForm` now renders the help button for every field kind: pickers (with or without the template toggle), multi-type editors, secrets, booleans, arrays and JSON records, not only plain text, enum and number fields.
  - `getConfigMeta` merges metadata registered on an `.optional()` / `.default()` wrapper over the inner schema's metadata, so `withConfigMeta(requestTimeoutMs(), { ... })` no longer drops it.
  - The docs index reflects the extended `x-help` section of the config schema guide.

- fe5dedc: Faster first load on slow links: inline small shared chunks (about 570 boot requests become about 190, with a build guard that fails if a singleton module is duplicated), `modulepreload` the App chunk and start the session request at HTML parse time (reused by the auth client, one request), load `rehype-raw` (parse5), Ajv and `fast-xml-parser` on first use, and align `lucide-react` to one version.
- fe5dedc: Pin lucide-react in `@checkstack/common` to the exact version again (1.33.0). Its published icon-name type comes from lucide's icon list, so a range let external plugins resolve a newer lucide with renamed icons and fail to typecheck. A repo test now requires an exact pin. Also make the validator-loading test independent of which test loaded Ajv first.
- fe5dedc: Pin `lucide-react` to the version the platform is built with. `LucideIconName` is derived from lucide's `icons` export, and later lucide releases dropped names such as `CircleAlert` from it, so an external plugin workspace that resolved a newer lucide failed to typecheck the platform packages.
- fe5dedc: Allow the automation plugin to mount a settings page under `/settings` (`RESERVED_MOUNTS`).
- fe5dedc: `isContentHashedFileName` recognises every shape of Vite's 8-character base64url hash, including an all-lowercase one (`IncidentEditorPage-gsnfmvkv.js`), which an earlier "needs a digit or a capital" rule rejected and intermittently failed the frontend build. The un-hashed `mf-manifest.json` is excluded by name.
- fe5dedc: The branded id constructors (`artifactTypeId`, `entityKind`, `mintToolName`) mint through one internal helper. No behavior change.
- fe5dedc: API descriptions name things that exist: the example outcome id of an automation condition is `maintenance.maintenance_starts`, and doc comments use the current names of the instance access modes, hooks and wait steps.
- fe5dedc: A new plugin always gets one copy of what it shares with the platform.

  `react`, `react-dom`, `react-router` and `@tanstack/react-query` are peer dependencies with a caret range now, instead of dependencies pinned to one version. A plugin that installed a newer React 19 got a second copy, and its first test failed with "Invalid hook call". The `@orpc/*` and `better-auth` packages are pinned to the exact version the platform is tested with, so a new release of one of them cannot break new plugins.

  For plugin authors: scaffolded plugins need no change. A package that imported React without declaring it has to add it to its own dependencies.

- fe5dedc: Systems and checks are up, degraded or down in every text. Triggers, conditions, activities, SLO texts, templates and the descriptions of check types no longer say "healthy" or "unhealthy". Stored values and ids are unchanged.

  The menu, the tabs and the links all say "Logs, metrics and traces".

- fe5dedc: `DurationInput` ignores an empty unit choice from its select. Inside a form the select could report an empty value while the form seeded its defaults, which wiped the value (the GitOps provider editor opened with an empty "Sync every"). The sandbox policy's "When a layer can't be enforced" and "Network egress" descriptions are plain sentences now; the choices carry their own labels.
- fe5dedc: `field.resource` ids are bounded like every other resource id (`MAX_RESOURCE_ID_CHARS`), so a contract built from a form with a resource picker passes the input-bounds check.
- fe5dedc: Add the `healthCheckSettingsPage` descriptor (Settings > Platform > Health checks, gated on `setPlatformNotificationDefaults`) and its routes (`healthChecks`, `healthChecksSection`). Add `healthChecksIndexLegacyTarget` and `healthcheckLegacyRedirects` so `/health-checks?tab=configure` and `/healthcheck/config?tab=configure` lead to `/settings/health-checks`. `@checkstack/common` lists `healthcheck` under the reserved `/settings` mount.
- fe5dedc: Fix test and result surfaces found in a browser pass.

  - `extractErrorMessage` never returns a blank string. An error with an empty message (an SMTP connect refused on both `::1` and `127.0.0.1`) now falls back to its inner errors, cause or code, so a failed notification test shows why.
  - The notification channel card shows a failed test even when the channel returns a blank error.
  - Telemetry "Test connection" hides its verdict once the tested config is edited.
  - The pattern builder labels its samples "Example matches (3 of 6)" when there are more matches than samples.
  - Result viewer headers wrap the summary onto its own line in a narrow panel instead of truncating it to one letter.
  - A templated JSON body (`{ "title": {{ x | json }} }`) reopens in the JSON editor, not as plain text.
  - "Test this step" is shown for actions with a multi-type body, such as the webhook.
  - `createAutomation` and `updateAutomation` reject a step config that breaks its action's schema, listing every issue, as `validateDefinition` reports it.

- fe5dedc: Home reads ONE system status everywhere and words the rest of the triage labels with the Problems glossary.

  - Home's summary strip and the dashboard's "System health" widget now bucket each system by its resolved STATUS (`groupTone` derives the tone through `resolveSystemStatus`), so a system with a major incident counts as Degraded, never Critical, matching its row badge and the Systems list.
  - The triage capabilities read "View problems" and "Acknowledge problems", the issues rule reads "View triage problems and your tasks", `getIssueCount`'s docs say "Count current problems for the navigation badge", the `system.issues` AI description says "current system problems", the triage guidance says "Acknowledge problems", and the assistant's activity label reads "Gathering system problems". Persisted ids (rule ids, capability keys, the `system.issues` tool name) are unchanged.

- fe5dedc: Control characters in the source are written as escapes, so text search and the text checks no longer skip these files. No change in behavior.
- fe5dedc: The last pages follow the shared patterns.

  - All settings pages use one card style and two widths.
  - Lists that scrolled sideways on a phone become cards: systems in the catalog, systems of a health check, results of an automation, wall links, search statistics and error codes. The details of a result open in a dialog.
  - Everything that could not be loaded says so in the same words and offers "Try again".
  - The settings page "Search and navigation statistics" is now called "Search statistics", so its name fits the sidebar.
  - A page opened by its address starts at the top.

- fe5dedc: Problem kinds can read the evidence of an open problem (`findActiveEvidence`) and correct stored wording (`correctWording`). `unknownName` words a record that cannot be named.
- fe5dedc: The phone call channel shows the field for your number again. A setting whose value is tidied up after typing (`.transform()`) kept its label but lost its input. A form now says so when it cannot draw a setting, instead of leaving it out.
- fe5dedc: A JSONPath rule on a response that is a single value works: `$` returns the value, also `false`, `0` or `null`, and a deeper path finds nothing in it.
- fe5dedc: Make plugin install, upgrade and uninstall safe across instances.

  - A failed write to the plugin event history no longer fails an install or removes the stored package of an installed plugin.
  - An uninstall stops with CSP720, before deleting anything, when a server did not unload the plugin in time.
  - Each instance serves a plugin's frontend files from the version it runs.

- fe5dedc: Second admin polish pass.

  - Auth pages (sign in, register, reset, consent, errors) share one card heading; sign-in errors say it once.
  - Team members have text actions ("Make manager", "Remove") and the list grows instead of scrolling; role editor summary and capability order read better.
  - Announcement dates use the shared picker; the list columns carry text beside their icons.
  - Queue jobs show a readable queue name instead of a truncated id; the memory queue's test-only delay setting is advanced and plainly worded.
  - Storage, outbound network, usage reporting, plugin install and satellite pages lose deployment jargon and duplicate text.

- fe5dedc: Run explanations name the systems and environments a filter mentions instead of showing their ids.

  Notifications, triggers and templates say that something "keeps failing" or "keeps coming back" instead of "flapping"; the ids stay the same.

  The grouped systems list orders each group worst first, like the table, and shows its size as "6 systems".

- fe5dedc: Declare the plugin's display `title` in its plugin metadata and give every registered definition a human name, as the platform now requires. Also regenerates the docs index with the new "Display names for ids" developer guide page.
- fe5dedc: The "who can change this" line groups actions by verb ("manage teams, users, roles or applications") and keeps only the lower level when a resource is admitted at two levels. The sessions and AI agent cards on Profile now use the full page width like the other cards.
- fe5dedc: Settings pages list their sections again in the command palette and settings search, including sections other plugins contribute (for example Log streams on Telemetry). Route paths of settings pages are joined without a regular expression. The docs index reflects the settings and routing docs, which now describe generated settings URLs with examples.
- fe5dedc: Stop showing Settings > Organization > Telemetry to readers. The log, metric and trace stream detail pages (read-gated, opened from the Signals explorer) were placed under the stream lists in Settings > Organization > Telemetry, so a Viewer or a team member with read access got that settings trail in the breadcrumbs, sidebar highlight and command palette. They now sit under Explore > Signals; URLs and route ids are unchanged.

  The "settings show only what you can change" guard (`bun run check:manage-capabilities`) now also audits every route placed under an Organization or Platform settings page (`auditSettingsTreeRoutes`) and every settings sub-route with its own gate, and judges a gate by its structure (`auditChangeLevelGate`): every alternative of an `any` must be change-level, and an `all` is change-level when one clause is.

- fe5dedc: Add the `updates` platform plugin: a daily check for newer Checkstack releases with a selectable release line (stable or release candidates), an optional admin notification per new version, and a settings page at **Settings > Platform > Updates** with a "Check now" action. `CHECKSTACK_UPDATE_CHECK=off` forces the check off. An "Update available: <version>" line appears on the About page for callers who can read the status.

  `@checkstack/common` reserves the `/settings` mount for the `updates` and `outbound-proxy` plugins (settings-only plugins, like `usage-reporting`).

- fe5dedc: Contribute opt-in usage reporting metrics (bucketed sizes, health checks by strategy, incidents opened, automation runs, AI tool calls by tool name) through `usageMetricsExtensionPoint`. `backend-api` gains `coreServices.platformInfo` and an unhandled-error listener the backend notifies on genuine 500s; the backend registers the platform info service. Everything is inert unless a platform admin opts in.

  State and scale: counters live in Postgres (usage-reporting-backend), written write-behind in batches; one report per cluster per day from a scheduled queue job.

  Only first-party identifiers leave the installation: counter keys, gauge labels, page ids and error fingerprints that name a third-party plugin are dropped or folded into `other` / `third_party` / `unknown`, error classes are reduced to an allowlist, and `platformInfo.listLoadedPlugins` now returns both backend and frontend plugin rows (`type`). The report schema is versioned (`usageReportSchemas`) so the ingest Worker keeps accepting older versions, `basic.version`, runtime and infrastructure fields are strictly validated, and the unmeasured `nodes` field is removed. The consent level can no longer be changed by an AI agent.

- fe5dedc: The command palette lists a settings page once: a section or field named like its page is folded into the page, so "Theme" no longer shows twice with a "Theme > Theme" crumb.
- fe5dedc: A check's run history lives under Monitors > Health checks (`/health-checks/:configId/systems/:systemId`). The old `/systems/:systemId/health-checks/:configurationId` and `/healthcheck/history/...` links redirect.
- fe5dedc: App chrome, navigation and accessibility.

  - Skip to content link, and every page has exactly one h1 (including the sign-in and onboarding screens, and an Access denied screen that replaces a whole page).
  - Sign-in, sign-up and onboarding render with minimal chrome (brand only); the header button says "Sign in".
  - No hook-order error on a deep link (RouteGuard remounts when the access API is swapped).
  - Command palette: one row per page, commands grouped under Actions, unique shortcuts, settings breadcrumbs use ">".
  - Settings search doubles as the page picker; the separate mobile picker is gone.
  - Sentence case in buttons and headings; dates use the shared formatters.

- fe5dedc: Script packages and script safety are easier to understand:

  - Without packages the page shows only the first step. Afterwards it starts with what is installed.
  - Removing a package asks first and says what happens to scripts.
  - The package search uses the full width on a phone.
  - "Sandbox" is now "Script safety", with choices such as "Do not run the script" and "Only the addresses you list". Stored settings do not change.

## 0.25.0

### Minor Changes

- 49cf0c7: Contract-level AI exposure foundation. `@checkstack/common` adds `AiProcedureExposure` / `AiToolEffectKind` / `AiTransport`, the optional `ai` field on `ProcedureMetadata`, and the pure helpers `resolveAiToolPlaceholders`, `extractAiToolPlaceholders`, `isAiExposureRequired`, `auditProcedureAiExposure` and `auditContractAiExposure`. `@checkstack/backend-api` adds the `coreServices.contractRegistry` service (`getContracts()` returns the live plugin contract map, `onChange(listener)` returns an unsubscribe) which `@checkstack/backend` implements over the plugin manager's contract registry and notifies on runtime plugin registration and removal. A new CI guard `bun run check:ai-exposure` requires every public, authenticated or user procedure to declare `ai`.

### Patch Changes

- 49cf0c7: Make `{{tool:...}}` placeholder matching linear-time. Placeholder names are now limited to tool-name characters (letters, digits, `.`, `_`, `-`, up to 200 characters), which removes a polynomial-backtracking (ReDoS) pattern flagged by CodeQL. Adds `replaceAiToolPlaceholders` to `@checkstack/common` as the single placeholder primitive; ai-backend and the `check:ai-surface` guard now use it instead of their own regex copies.

## 0.24.1

### Patch Changes

- adeafe0: Reference what an earlier run produced for the same entity.

  When a run has a context key (the entity its trigger is about: a system, an incident, a Jira issue), `artifacts.<actionId>.<name>` is now pre-filled at run start, and in the pre-run conditions gate, with the newest artifact that action produced for the same context key in an earlier run of the automation. In-run results still overwrite it. A lifecycle automation can therefore resolve, in the "issue closed" run, the incident its "issue created" run opened: `{{ artifacts.incident.incident.incidentId }}`, with no search and no hand-copied ids. Runs without a context key are unchanged.

  The automation editor's variable scope now also lists producers that are not upstream of the cursor (another `choose` branch), marked "From an earlier run for the same <context>". New `ArtifactStore.findLatestPerAction` (one `DISTINCT ON` query per run start, served by the existing context lookup index). `automationTemplateExtensionPoint` is now exported from `@checkstack/automation-backend` so plugins can contribute templates as documented.

  State and scale: the seeded values are read from the shared `automation_artifacts` table at run start, so every pod sees the same earlier-run artifacts.

  Editor support for referencing artifacts:

  - Every artifact row in the autocomplete and the **fx** picker, down to the leaf fields, names its source step: _From step "Create Incident" in this run_, or _... in an earlier run for the same issue_.
  - The inline autocomplete (`TemplateValueInput`) now shows the highlighted item's description below the list, instead of only in a hover tooltip.
  - A producing step's card shows its reference (`create → artifacts.open_incident`), and trigger cards show their `id`.
  - `DynamicForm` labels a field with its JSON-schema `title` (zod `.meta({ title })`) when present. `JsonSchemaPropertyCore` gained `title`.

  New trigger hook `projectPayload(payload, config)`: hook-backed triggers can shape the run's `trigger.payload` per automation after `evaluateConfig` passed. A throw skips the firing.

## 0.24.0

### Minor Changes

- 88f4333: Role editor: alphabetised categories, bulk select, and role cloning

  Access-rule categories in the role dialog are now sorted alphabetically (by their
  rendered label, at both the category and the rule level) instead of following
  plugin registration order, so a category can be found by scanning rather than by
  reading the whole list.

  Each category gained **Select all** / **Clear** actions. They respect the same
  guards the individual checkboxes do - the anonymous role still cannot be granted
  rules no public endpoint uses, and a locked role stays read-only.

  Roles can be **cloned**: a new role seeded from an existing one's access rules,
  saved as a create. The dialog now takes an explicit `mode` rather than inferring
  "editing" from the presence of a role, which is what made the third state
  expressible at all.

  Adds a shared `buildClonedName` helper to `@checkstack/common` so every clone
  affordance in the product produces the same name shape.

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

- 88f4333: Link incidents and maintenances with `#` mentions

  Typing `#` in a markdown field now opens a picker over every mentionable record
  and inserts a reference. Referencing another record previously meant pasting a
  URL, which cannot be right everywhere: an admin URL is meaningless on a public
  status page, a status-page URL is meaningless in the admin UI, and neither works
  in an email.

  A mention therefore stores WHAT it points at, never where:
  `[Database upgrade](checkstack:maintenance/<id>)`. That is an ordinary markdown
  link - readable in the raw source, parsed unchanged by existing tooling - and
  only the href is resolved per render context.

  Resolution may REFUSE: a resolver returning nothing renders the label as plain
  text rather than a link. That is a confidentiality property, not a nicety - an
  internal-only incident referenced from a public status update must not become a
  link that confirms it exists. A renderer given no resolver links nothing.

  Incident and maintenance detail pages gained a **Referenced items** section,
  derived by scanning the authored markdown on each render. Nothing is stored
  twice, so an edit that drops a reference drops it from the list too.

  The platform owns the contract (`registerMentionRoutes` / `setMentionSearch` in
  `@checkstack/frontend-api`); each owning plugin registers its own type, so no
  plugin imports another. Search only ever offers records the caller may read.

  Scope: resolution is wired for the admin UI. Public status pages and notification
  bodies do not resolve mentions yet, so a mention renders there as plain text -
  the safe default above, not a broken link.

  Precisely: the admin resolver maps a well-formed reference to a route WITHOUT
  checking that the target still exists or that this viewer may read it, so a
  mention to a deleted or unreadable record links to a not-found or an access gate.
  That is deliberate - gating on the provider's fetched list would silently
  downgrade valid references to plain text (the incident search excludes resolved
  incidents by default), and silently dropping a valid link is worse than one that
  lands on a gate the backend already enforces. The confidentiality property is
  carried by the public renderers, which resolve nothing.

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

- 88f4333: Fix polynomial ReDoS in mention scanning

  The mention link pattern allowed a raw `[` inside the label, so a run of `[[[[`
  started a label scan at every bracket that could only fail at the closing `](` -
  quadratic in the input length (CodeQL `js/polynomial-redos`, HIGH). The
  documents scanned are operator-authored incident and maintenance update text, so
  the input is genuinely uncontrolled.

  Excluding a raw `[` costs nothing: `buildMentionMarkdown` escapes brackets, so a
  legitimate mention never contains one - a bracketed title arrives as `\[`, which
  the escape branch already matches.

  Guarded by a timing regression test. A quadratic pattern still returns the right
  answer, just far too slowly, so no correctness test could have caught this.

## 0.23.0

### Minor Changes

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

## 0.22.0

### Minor Changes

- f93ee7a: Derive frontend authorization gates from the RPC contract instead of hand-picking
  a hook per call site. The backend contract already declares, per procedure, both
  the access rule (`access`) and how it is instance-scoped (`instanceAccess`); the
  frontend gate was a hand re-encoding of that, which is how the "global-only
  team-grant" drift shipped (nothing enforced that the hook a page chose matched
  the mode the contract declared).

  New `resolveProcedureGate` (`@checkstack/common`) reads a contract procedure's
  metadata and returns the single gate the backend will enforce - classifying
  `global` / `idParam` / `create` / `typeScoped` / post-filtered `open`, deriving
  the object type from the rule and resolving the resource id from the input via
  the contract's declared path. `parentScope` is normalized into an `idParam`/`open`
  gate on a reconstructed parent rule + the parent type (the parent grant string the
  backend checks is exactly `${resourceType}.${action}`, so no contract change was
  needed). New `accessApi.useProcedureAccess(procedure, input)`
  (`@checkstack/frontend-api` / `@checkstack/auth-frontend`) dispatches on the
  derived gate; a call site can no longer gate on the wrong thing.

  Fix a latent `create.parent` gap: the create gate's global-RBAC path only checked
  the procedure's own manage rule, so a user with GLOBAL manage on the PARENT type
  (e.g. a global system manager creating an incident/maintenance/SLO "for" a system,
  which the backend authorizes via the parent gate) was not offered the create
  affordance. The derived create gate now also ORs global manage on the parent type.

  Migrate every `useCanCreate` create-button gate (catalog systems, health checks,
  incidents, maintenance, SLOs, automations, status pages) to `useProcedureAccess`
  on the owning create procedure, which also delivers the `create.parent` fix to
  each, then remove `useCanCreate` from the `AccessApi`.

  BREAKING CHANGES: `accessApi.useCanCreate(...)` is removed from
  `@checkstack/frontend-api`. Replace it with
  `accessApi.useProcedureAccess(SomeApi.contract.createX)` - the create procedure's
  `instanceAccess.create` supplies the object type and parent gate, so no more
  hand-passed `objectType` / `parentType`. The remaining hooks (`useAccess`,
  `useCanAccessType`, `useResourceAccess`, `useRouteAccess`, `useIsAuthenticated`)
  are unchanged: they gate surfaces/rows/routes that are not tied to a single
  procedure. No gate became more restrictive; the create fix makes global
  parent-managers correctly see create controls they were wrongly denied.

  Patch-level adaptations to the `AccessApi` interface change (no behavior change of
  their own): the host app's fallback `AccessApi` stubs (`@checkstack/frontend`) and
  Storybook's mock (`@checkstack/ui`) drop `useCanCreate` and add the new
  `useProcedureAccess` / `useSurfaceAccess` members so they match the interface, and
  a `@checkstack/catalog-common` doc comment now names `useProcedureAccess` instead
  of the removed hook.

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

## 0.21.0

### Minor Changes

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

## 0.20.0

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

## 0.19.0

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

## 0.18.0

### Minor Changes

- defb97b: feat(common): add the environments docs slug to APP_DOC_SLUGS

  Expose `APP_DOC_SLUGS.environments` so in-app deep links can point to the
  Environments concept page (used by the onboarding wizard's environments hint).
  Guarded by the existing docs-links contract test.

## 0.17.0

### Minor Changes

- 8cad340: Add point-of-use coaching across the feature config pages and onboarding.

  - The deep-link registry (`@checkstack/common`'s `APP_DOC_SLUGS`) now exposes
    the core-concept docs pages (systems and groups, health checks, SLOs,
    incidents). Each is verified against the real docs content by the existing
    `docs-links.test.ts` rename guard.
  - The catalog, health-check, SLO and incident config pages now carry a
    one-time, dismissable `TipBanner` with a concise orientation sentence and an
    inline "Learn more" deep-link to the matching concept page, so first-time
    visitors get oriented and returning users keep a persistent header
    subtitle plus a replayable banner. The same "Learn more" link is also added
    inside each page's existing concept `<Tip>` popover (catalog has no `<Tip>`,
    so it gains only the banner).
  - The first-run onboarding form now shows a LIVE per-criterion password
    checklist that ticks green as you type, replacing the static rules text and
    the submit-only destructive error list. The criteria live in
    `@checkstack/auth-common` (`PASSWORD_CRITERIA` / `evaluatePasswordCriteria`),
    kept in lock-step with `passwordSchema` and covered by a unit test.
  - The AI chat empty state now leads with orientation-style example prompts
    ("Explain SLOs and how they relate to health checks", "How do I add a system
    to the catalog?") alongside the existing task prompts; clicking one seeds the
    composer for editing. The prompts only appear when an AI integration is
    configured.

### Patch Changes

- 8cad340: fix(backend): quote and validate plugin schema identifiers in SQL

  Plugin schema identifiers are no longer interpolated raw into SQL. `pluginId` is
  now constrained to a safe charset (`pluginIdSchema` in `@checkstack/common`),
  `getPluginSchemaName` asserts that charset before producing a schema name, and
  the `SET LOCAL search_path` and `DROP SCHEMA` statements use `sql.identifier`
  (properly quoted and escaped) instead of string interpolation.

  This is defense in depth within an already-trusted boundary (installing a plugin
  is arbitrary code execution): no behavior changes for valid ids, but a
  malformed or hostile `pluginId` can no longer break out of a quoted identifier.

## 0.16.0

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

## 0.15.0

### Minor Changes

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

## 0.14.1

### Patch Changes

- 1fee9da: Republish the platform with correct internal cross-pins.

  The release pipeline's `version-packages` step ran `changeset version` (bumping every `package.json`) but never refreshed `bun.lock`, so the lockfile kept the pre-bump versions. Because `bun publish` resolves `workspace:*` from the lockfile, every published package pinned the _previous_ version of its `@checkstack/*` siblings (e.g. `@checkstack/backend-api@0.21.1` shipped depending on `@checkstack/cache-api@0.3.9` and `@checkstack/common@0.13.0` instead of `0.3.10` / `0.14.0`). That reintroduced the `backend-api -> cache-api -> backend-api` cycle for registry consumers and pinned `cache-api`/`queue-api` to a `common` version predating the `Logger`/`Migration` types they import.

  `version-packages` now runs `bun install --lockfile-only` after `changeset version`, so the lockfile matches the bumped versions before publish. This patch bump cascades through the dependency graph so every package republishes with its cross-pins resolved against the freshly-bumped versions.

## 0.14.0

### Minor Changes

- 13373ce: Break the publish-time dependency cycle between `@checkstack/backend-api` and `@checkstack/cache-api` / `@checkstack/queue-api`.

  `cache-api` and `queue-api` only ever used `Logger` and `Migration` from `backend-api` as `import type`, yet declared `@checkstack/backend-api` as a runtime dependency. In the monorepo this is harmless (everything resolves via `workspace:*`), but once published, `bun publish` freezes each `workspace:*` into a concrete pin of the _other_ package's then-current version. Because the dependency is mutual, a consumer installing these packages from the registry must resolve `backend-api -> cache-api -> backend-api -> ...` backward through release history until it reaches ancient versions that shipped raw `workspace:*` ranges and a long-removed `@checkstack/cache-api@0.1.0` pin - which fail to resolve. This surfaced as `bun install` errors (and a missing `checkstack-dev` binary) in freshly scaffolded standalone plugins.

  `Logger` and `Migration` now live in `@checkstack/common` (a dependency-free leaf package). `@checkstack/backend-api` re-exports both for backward compatibility, so existing `import type { Logger, Migration } from "@checkstack/backend-api"` call sites are unchanged. `cache-api` and `queue-api` now depend on `@checkstack/common` instead of `@checkstack/backend-api`, removing the cycle.

## 0.13.0

### Minor Changes

- 9dcc848: Cut initial-load JS: lazy plugin contributions, a hardened lazy-by-default contribution contract, on-demand Monaco, and a lighter icon/chart load.

  - Lazy plugin route pages: each plugin's route `element` references a `React.lazy`-wrapped page rendered inside a shared `<Suspense>` boundary. Plugins still register synchronously, so nav, slots, commands, API factories, and `foreignSignals` are available on first paint. This moves ~37 route-page chunks (~600 KB) out of the entry; the entry chunk drops from ~2.4 MB to ~190 KB. Auth flow pages stay eager. The `@checkstack/scripts` scaffold template generates lazy route pages too.
  - Hardened contribution contract (BREAKING, frontend plugin contract): plugins declare contributions lazily and let the framework own code-splitting, Suspense, and per-plugin error isolation. Routes use `load: () => import("./Page").then((m) => ({ default: m.Page }))` instead of `element: <Page />` (`element` is still accepted for the rare page that must paint without a chunk fetch; provide exactly one). Slot extensions accept either an eager `component` or a lazy `load`; new `getLazyContribution` + `ExtensionComponent` exports from `@checkstack/frontend-api` render either kind. This also fixes runtime-installed plugins: `ExtensionSlot` subscribes to the plugin registry, and the API registry rebuilds when the plugin set changes (`getPlugins()` returns an immutable snapshot via `useSyncExternalStore`). A per-plugin error boundary contains a bad contribution.
  - On-demand Monaco: the `@checkstack/ui` barrel no longer pulls the `@codingame/*` / `monaco-languageclient` stack into the initial load. `CodeEditor` lazy-loads its Monaco-backed editor behind `React.lazy` + Suspense, `validateTypeScriptSources` imports the editor API via in-body `await import(...)`, and the "vscode services ready" signal moved to a Monaco-free module. The ~10 MB editor body loads only when a `CodeEditor` mounts. A `react-vendor` `manualChunks` split was added for stable vendor caching.
  - lucide-react 1.x + lighter icons/charts (BREAKING for icon consumers): lucide-react unified from three drifting ranges to `^1.17.0`. lucide v1 removed brand icons, so the GitHub/GitLab marks are vendored in `@checkstack/ui` (`GithubIcon`, `GitlabIcon`, `brandIcons`); a new `IconName` type (`LucideIconName | BrandIconName`) in `@checkstack/common` is canonical, accepted by `AuthStrategy.icon` and the card components, so data-driven brand names keep working. `DynamicIcon` no longer eagerly imports lucide's ~1600-icon map (~1 MB) - it lives in a `React.lazy` `iconRegistry` chunk fetched on first data-driven render, while statically named-imported icons tree-shake normally. The recharts-backed health-check charts (~300 KB) and the `HealthCheckSystemOverview` drawer leave the initial load.

  BREAKING CHANGES:

  - Frontend plugin contract: routes/slot contributions are lazy-by-default (`load` instead of `element`/eager elements) as described above.
  - Any external consumer importing a brand icon from `lucide-react` (e.g. `import { Github } from "lucide-react"`) must switch to the vendored `@checkstack/ui` brand icons or a custom SVG.

  This is a beta minor.

- 9dcc848: Move primary navigation into a left sidebar, and serve the user guide in-app.

  Feature navigation (a ~20-item user-menu dropdown) now lives in a persistent left sidebar (a slide-over drawer on mobile), grouped by section with the active route highlighted; the user menu keeps only account actions. A route opts into the sidebar with new `nav` metadata (`{ group, icon, label?, order?, accessRule? }`) on its registration, co-located with path + access + title. The sidebar filters entries with the same access check as page guards. `@checkstack/common` gains `isAccessRuleSatisfied` and a centralized set of in-app doc slugs (`APP_DOC_SLUGS` + `docsPath`, with a test asserting each resolves to a real docs page); `@checkstack/auth-frontend` exports `useAccessRules`.

  The backend now serves the Astro Starlight docs build same-origin at `/checkstack/*` (the same artifact deployed to GitHub Pages), so the user guide is available inside the app including for self-hosted / air-gapped installs (served verbatim, no rebuild, no link rewriting; from `CHECKSTACK_DOCS_DIST`, before the SPA catch-all, degrading gracefully when absent; the Docker image builds and ships `docs/dist`; Vite proxies `/checkstack` in dev). The "Docs" link is a shell-owned external sidebar entry under the Documentation group (book icon), opening `/checkstack/user-guide/` in a new tab; the group renders even when no plugin route contributes to it.

  BREAKING (plugin authors): `UserMenuItemsSlot` is no longer the way to add navigation - registering a top user-menu item no longer surfaces it anywhere. Add `nav` to the page's route instead. `UserMenuItemsBottomSlot` (account items) is unchanged. All bundled plugins have been migrated.

  This is a beta minor.

- 9dcc848: Align workspace dependency versions and migrate React Router to v7.

  BREAKING CHANGES (React Router v7): All frontend packages now depend on `react-router-dom@^7.16.0`. Previously the workspace declared four divergent ranges (`^6.20.0`, `^6.22.0`, `^7.1.1`, `^7.14.2`), which resolved both `react-router@6` and `react-router@7` into a single bundle. Everything is now unified on v7. The public imports the app uses (`BrowserRouter`, `Routes`, `Route`, `Link`, `NavLink`, `MemoryRouter`, `useNavigate`, `useParams`, `useSearchParams`, `useLocation`) are unchanged between v6 and v7, so no source rewrites were required - but any out-of-tree plugin still on react-router v6 should upgrade to v7 (see the React Router v6 -> v7 upgrade guide) to share the host's single router instance via the import map.

  Other unified ranges (no API change): `react` -> `^18.3.1`, the `@orpc/*` family (`contract`, `server`, `client`, `tanstack-query`, `openapi`, `zod`) -> `^1.14.4`, and `better-auth` -> `^1.6.13`.

  Removed the pre-rename `@orpc/react-query` leftover from `@checkstack/frontend-api`; its `createRouterUtils` / `RouterUtils` / `ProcedureUtils` now come from `@orpc/tanstack-query` (the package already in use).

  Stale in-range runtime deps pulled up to current published versions: `hono` `^4.12.23`, `@tanstack/react-query` (+devtools) `^5.100.14`, `date-fns` `^4.4.0`, `jose` `^6.2.3`, `tar` `^7.5.16`, `semver` `^7.8.1`, `@xyflow/react` `^12.11.0`.

### Patch Changes

- 9dcc848: Assorted bug fixes and small hardening across the platform.

  - announcement-backend: `updateAnnouncement` now invalidates the active-announcements and admin-list caches (it was missing the `invalidateAllActive` / `invalidateListAll` calls), so an edited announcement no longer stays stale up to the 45s TTL.
  - anomaly-backend: anomaly/drift state transitions (confirmations, recoveries, self-resolutions) now log at `debug` instead of info/warn - they are already surfaced via the `ANOMALY_STATE_CHANGED` signal, so logging them louder just added noise; genuine failure paths stay `warn`.
  - backend: the `/api/:pluginId/*` dispatcher now populates `requestHeaders` on the per-request RPC context, so a handler that re-enters the router as the originating user (e.g. an AI tool's user-scoped client) can forward the caller's session cookie / bearer - previously the loopback failed with "Authentication required". Guarded by a real end-to-end integration test. The HTTP server idle timeout is also raised (default 255s, configurable via `CHECKSTACK_SERVER_IDLE_TIMEOUT_SECONDS`, clamped 0-255, reset on each streamed chunk) so long AI chat SSE turns are not severed mid-stream.
  - backend: a request for an unknown plugin id (`/api/<unknown>/...`) now returns `404 Not Found` instead of `500` (and logs at warn, not error, since it is a client request) - an unknown _procedure_ on a known plugin already 404'd. The in-app docs namespace `/checkstack/*` now serves Starlight's own `404.html` with a real 404 status for a missing doc, instead of falling through to the SPA catch-all and 200-ing the app shell. Both guarded by tests.
  - automation-common: remove polynomial-time backtracking from `toShellEnvKey`'s underscore-trim (CodeQL `js/polynomial-redos`); a negative look-behind anchors the trailing run, keeping the trim linear.
  - common + script-packages-common: the pure transport-safe sandbox-policy schema (`sandboxPolicySchema` and its sub-schemas + inferred types) moved to `@checkstack/common` (the neutral base), removing two inverted deps that existed only to reach the shape; `@checkstack/backend-api` continues to re-export it. The schema is no longer exported from `@checkstack/script-packages-common`. Pure refactor, no behavior change.
  - catalog-backend: reject duplicate system names (a `CONFLICT` on create/rename, enforced by a pre-write check AND a new DB unique index on `systems.name`, migration 0004 which first resolves pre-existing duplicates by suffixing).
  - catalog-frontend: detail-page cleanups (use `<NotFound />` not `<AccessDenied />` on the not-found branch, a readable key/value metadata list via `normalizeMetadata`, runtime locale via `formatDate`); and stop the browse view re-rendering on every health report (adopt a new statuses report only when a value actually changed, via `healthStatusesEqual`, so rows stay stable and interactive).
  - healthcheck-backend: fix the daily-rollup retention step failing with an `ON CONFLICT` mismatch (SQLSTATE 42P10) after `environmentId` joined the `health_check_aggregates` unique constraint - the rollup now groups by (day, environmentId, sourceId) and uses a single exported conflict-target constant (`DAILY_AGGREGATE_CONFLICT_TARGET`) kept in lock-step with the schema by a unit test.
  - automation-frontend: the service-account picker's "Learn more" links are now absolute URLs to the deployed Astro docs site (they 404ed as in-app relative paths). The Monaco script editor double-init crash is fixed (serialized cold init, a guarded `monacoGuard` accessor, theme/type effects gated on `apiReady`).
  - auth-frontend: bound the desktop user-menu popover height (`max-h-[var(--radix-popover-content-available-height)]` + `overflow-y-auto`) so it no longer clips on short viewports, and fold the standalone `Account > Profile` item into a focusable name/email header (`profileHref` on `UserMenu`); the now-empty `Account` group no longer renders.
  - satellite-frontend: picked up via the sidebar-nav migration (account-only user menu).

  (Related UI fixes - the Monaco editor following the app theme, the `DynamicOptionsField` no-flash fix, the shared `Spinner`, GFM tables, and the user-menu popover bound - land their `@checkstack/ui` bump in the UI/perf changesets where `@checkstack/ui` is already minored.)

  This is a beta patch.

## 0.12.0

### Minor Changes

- 6d52276: feat(automation): expose `trigger.actor` so automations can filter on who/what caused an event

  Every platform event now carries an **actor** - the user, application (API
  client), service (backend-to-backend), or `system` (background /
  unauthenticated) that caused it - and the automation engine surfaces it to
  automations as `trigger.actor`. This lets a trigger filter gate on the
  origin of the event it reacts to:

  ```text
  {{ trigger.actor.type == "system" }}      # auto-created by the platform
  {{ trigger.actor.type == "user" }}         # a human
  {{ trigger.actor.id == "app-deploybot" }}  # a specific application
  ```

  `trigger.actor` is available on **every** trigger - it is injected by the
  platform, not declared per trigger - and editor autocomplete + Run Script
  context types include `trigger.actor.{type,id,name}`.

  How it works:

  - **`@checkstack/common`** adds the canonical `Actor` type / `ActorSchema`
    and `SYSTEM_ACTOR`.
  - **`@checkstack/backend-api`** adds `resolveActor(user)` and a
    `HookEventMeta` envelope. The hook listener / `onHook` signature gains an
    optional second `meta` argument (additive, backward compatible).
  - **`@checkstack/backend`** wraps emitted hooks in an envelope so the actor
    travels with the payload through the distributed queue, unwrapping it
    before delivery. The RPC emit path captures the authenticated caller;
    background emits default to the system actor. Raw/legacy queue data is
    treated as a system-actor payload, so delivery stays backward compatible.
  - **`@checkstack/automation-backend`** threads the actor into the dispatch
    scope (`trigger.actor`), available to trigger filters, top-level
    conditions, and all run templates, and persisted in the run's scope
    snapshot. Manual runs are attributed to the invoking user.
  - **`@checkstack/automation-common`** / **`@checkstack/automation-frontend`**
    expose `trigger.actor` in the editor variable scope and the generated
    Run Script `context.trigger.actor` types.

  No database migration and no per-trigger schema changes: the actor rides as
  event-envelope metadata and in the run scope snapshot.

## 0.11.0

### Minor Changes

- f23f3c9: Add the canonical `PaginationInput` zod schema and `PaginatedResult`
  output factory in `@checkstack/common`. `PaginationInput` is an
  integer-clamped `{ limit: 1-100 (default 20), offset: >= 0 (default 0) }`
  shape that composes with `.extend({...})` for domain-specific filters
  (e.g. `unreadOnly` on notifications). `PaginatedResult(itemSchema)`
  returns the standard `{ items, total, limit, offset }` envelope. The
  existing `PaginationInputSchema` / `paginatedOutput` / `PaginatedResponse`
  exports are now marked `@deprecated` and will be removed once the
  follow-up sweep migrates every `*-common` consumer to the canonical
  contract.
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

## 0.10.0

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

## 0.9.0

### Minor Changes

- 42abfff: Add practical-significance floors to anomaly detection.

  Two new schema annotations — `x-anomaly-min-absolute-delta` and `x-anomaly-min-relative-delta` — let plugin authors and operators suppress alerts whose statistical deviation is large but practical impact is negligible. Both floors must clear in addition to the existing μ ± Nσ trigger; defaults are 0 (disabled) so existing behaviour is unchanged.

  This is the fix for cases like a 6 ms latency baseline whose σ ≈ 1 ms causes routine 20 ms blips to fire as anomalies despite Δ=14 ms being operationally irrelevant. With `min-absolute-delta: 50` and `min-relative-delta: 0.5`, those blips stay silent while a 6 ms → 200 ms spike still fires.

  Built-in plugins ship with sensible defaults applied to every per-run field: 50 ms + 50 % for ms-unit fields, 5 percentage points for `%`-unit fields, 1 + 25 % for counter fields, 1 GB + 5 % for disk fields, 50 MB + 10 % for memory fields, 1 day for TLS expiry, 0.5 + 25 % for load average, 1 + 5 % for Minecraft TPS. Operators can override per-system or per-field via the assignment UI.

## 0.8.0

### Minor Changes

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

## 0.7.0

### Minor Changes

- 8d1ef12: Phase 2 of anomaly detection: trend drift detection.

  The background baseline analyzer now computes a linear regression slope across each field's chronologically-ordered history and runs a `detectDrift` evaluator that catches gradual "creeping degradation" never reaching the 3σ spike threshold. Drifts share the same `anomalies` table as spike anomalies via a new `kind` column (`spike` | `drift`, default `spike`); the existing suspicious → anomaly → recovered lifecycle is reused, ticking at the analyzer's hourly cadence with a default 2-run confirmation window.

  User-facing additions: a Trend Drift toggle and threshold slider on both the template and assignment anomaly settings panels (with per-field overrides), drift rows in the System Anomaly widget, dashed regression-line overlays on the auto-generated line charts, and a new `ANOMALY_TREND_DETECTED` signal for live UI updates. Plugin authors can disable drift per chartable field via `x-anomaly-drift-enabled: false` or tighten/loosen it via `x-anomaly-drift-threshold`.

## 0.6.5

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

## 0.6.4

### Patch Changes

- 67158e2: Standardize package metadata, unify AJV versions to 8.18.0, and enforce monorepo architecture rules via updated ESLint configuration. This ensures consistent package discovery and runtime dependency safety across the platform.

## 0.6.3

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

## 0.6.2

### Patch Changes

- f676e11: Add script execution support and migrate CodeEditor to Monaco

  **Integration providers** (`@checkstack/integration-script-backend`):

  - **Script** - Execute TypeScript/JavaScript with context object
  - **Bash** - Execute shell scripts with environment variables ($EVENT*ID, $PAYLOAD*\*)

  **Health check collectors** (`@checkstack/healthcheck-script-backend`):

  - **InlineScriptCollector** - Run TypeScript directly for health checks
  - **ExecuteCollector** - Bash syntax highlighting for command field

  **CodeEditor migration to Monaco** (`@checkstack/ui`):

  - Replaced CodeMirror with Monaco Editor (VS Code's editor)
  - Full TypeScript/JavaScript IntelliSense with custom type definitions
  - Added `generateTypeDefinitions()` for JSON Schema → TypeScript conversion
  - Removed all CodeMirror dependencies

  **Type updates** (`@checkstack/common`):

  - Added `javascript`, `typescript`, and `bash` to `EditorType` union

## 0.6.1

### Patch Changes

- 0b9fc58: Fix workspace:\* protocol resolution in published packages

  Published packages now correctly have resolved dependency versions instead of `workspace:*` references. This is achieved by using `bun publish` which properly resolves workspace protocol references.

## 0.6.0

### Minor Changes

- db1f56f: Add ephemeral field stripping to reduce database storage for health checks

  - Added `x-ephemeral` metadata flag to `HealthResultMeta` for marking fields that should not be persisted
  - All health result factory functions (`healthResultString`, `healthResultNumber`, `healthResultBoolean`, `healthResultArray`, `healthResultJSONPath`) now accept `x-ephemeral`
  - Added `stripEphemeralFields()` utility to remove ephemeral fields before database storage
  - Integrated ephemeral field stripping into `queue-executor.ts` for all collector results
  - HTTP Request collector now explicitly marks `body` as ephemeral

  This significantly reduces database storage for health checks with large response bodies, while still allowing assertions to run against the full response at execution time.

## 0.5.0

### Minor Changes

- 8a87cd4: Refactored `accessPair` interface for cleaner access rule definitions

  The `accessPair` function now uses a more intuitive interface where each level (read/manage) has its own configuration object:

  ```typescript
  accessPair(
    "incident",
    {
      read: {
        description: "View incidents",
        isDefault: true,
        isPublic: true,
      },
      manage: {
        description: "Manage incidents",
      },
    },
    { idParam: "systemId" }
  );
  ```

  Also added `instanceAccess` field to `ProcedureMetadata` allowing bulk endpoints to share the same access rule as single endpoints with different filtering strategies.

## 0.4.0

### Minor Changes

- 83557c7: ## EditorType Definition

  - Added `EditorType` enum for multi-type editor support (json, yaml, xml, markdown, formdata, raw)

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

- f533141: Enforce health result factory function usage via branded types

  - Added `healthResultSchema()` builder that enforces the use of factory functions at compile-time
  - Added `healthResultArray()` factory for array fields (e.g., DNS resolved values)
  - Added branded `HealthResultField<T>` type to mark schemas created by factory functions
  - Consolidated `ChartType` and `HealthResultMeta` into `@checkstack/common` as single source of truth
  - Updated all 12 health check strategies and 11 collectors to use `healthResultSchema()`
  - Using raw `z.number()` etc. inside `healthResultSchema()` now causes a TypeScript error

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

## 0.0.3

### Patch Changes

- f5b1f49: Added generic `TransportClient` interface for health check strategy transport abstraction.

## 0.0.2

### Patch Changes

- d20d274: Initial release of all @checkstack packages. Rebranded from Checkmate to Checkstack with new npm organization @checkstack and domain checkstack.dev.

## 0.2.0

### Minor Changes

- a65e002: Add compile-time type safety for Lucide icon names

  - Add `LucideIconName` type and `lucideIconSchema` Zod schema to `@checkstack/common`
  - Update backend interfaces (`AuthStrategy`, `NotificationStrategy`, `IntegrationProvider`, `CommandDefinition`) to use `LucideIconName`
  - Update RPC contracts to use `lucideIconSchema` for proper type inference across RPC boundaries
  - Simplify `SocialProviderButton` to use `DynamicIcon` directly (removes 30+ lines of pascalCase conversion)
  - Replace static `iconMap` in `SearchDialog` with `DynamicIcon` for dynamic icon rendering
  - Add fallback handling in `DynamicIcon` when icon name isn't found
  - Fix legacy kebab-case icon names to PascalCase: `mail`→`Mail`, `send`→`Send`, `github`→`Github`, `key-round`→`KeyRound`, `network`→`Network`, `AlertCircle`→`CircleAlert`

## 0.1.0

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
