# @checkstack/backend-api

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/cache-api@1.0.1
  - @checkstack/queue-api@1.0.1
  - @checkstack/signal-common@1.0.1
  - @checkstack/template-engine@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: Add the plugin test harness to `@checkstack/test-utils-backend`: `createTestPlugin` runs a backend plugin's real `register()` and `init()` against fake core services and captures what it registered (routers, jobs, workers, settings, access rules, resources, extension-point contributions, emitted hooks). `callRouter` / `callRouterError` call a registered procedure through the real middleware chain as an admin, user, team-scoped user, service, application or anonymous principal. `createFakeAuth` and the recording proxy used by the registry scripts are exported too, and `scripts/lib/capture-registrations.ts` now builds on them.

  `createMockRpcContext` moves here from `@checkstack/backend-api`.

  BREAKING CHANGES:

  - `@checkstack/backend-api/test-utils` is removed. Import `createMockRpcContext` from `@checkstack/test-utils-backend` and add it to your `devDependencies`.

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

- fe5dedc: Requests are held to a size limit that fits what they carry.

  - Every path accepts a request body of up to 5 MiB unless it declares another limit. Before, `/api` accepted 128 MiB and `/rest` up to the upload ceiling. A larger body gets `413 Payload Too Large`.
  - Plugin uploads, speech uploads and telemetry ingestion keep their higher limits. The LDAP sign-in form accepts 64 KiB, chat platform callbacks 256 KiB and Twilio webhooks 64 KiB.
  - The MCP server answers a request without a valid token before it reads the body, so that answer carries no request id.
  - `/rest` responses carry the same security headers as `/api` responses.

  BREAKING CHANGES:

  - A raw handler registered with `rpc.registerHttpHandler` accepts 5 MiB instead of 128 MiB. Pass `maxBodyBytes` for a route that takes more.

- fe5dedc: Typed object arguments for every remaining plugin-facing helper, `Text` for user-visible foundation labels, a bound event bus and a required integration-provider `config`, finishing the 1.0 foundation surface.

  BREAKING CHANGES:

  - One typed object per call. `emitHook({ hook, payload })` (also `context.emitHook`), `onHook({ hook, listener, options? })`, `eventBus.emit({ hook, payload, meta? })`, `eventBus.emitLocal({ hook, payload, meta? })`, `eventBus.subscribe({ hook, listener, options? })`, `settings.set({ def, value })`, `withScopedTransaction({ db, run })`, `notFound({ what, id?, message? })`, `orThrow({ value, what, id?, message? })`, `rpcClientAs({ applicationId })`, `rpcClientAsUser({ userId })`, `signalService.broadcast({ signal, payload })`, `sendToUser({ signal, userId, payload })`, `sendToUsers({ signal, userIds, payload })`, `sendToAuthorizedUsers({ signal, userIds, payload, pluginMetadata, accessRule })`, worker `enqueue({ data, priority?, startDelay?, jobId? })` and `handler: ({ data, job }) => ...`, `findBlockingCidr({ ip, denyCidrs })`, `new SsrfBlockedError({ host, blockedIp, cidr })`, `withConfigMeta({ schema, meta })` and `createForPlugin({ data, pluginId })`. Every in-repo caller is migrated; `scripts/plugin-facing-object-args.test.ts` fails when a plugin-facing export grows a second positional parameter (the health-check, notification, queue and cache shapes stay on its allow-list until their own reshapes).
  - `coreServices.eventBus` is bound to the plugin that requested it: `subscribe` no longer takes a `pluginId`, and every subscription made through it is tracked and removed when the plugin is uninstalled (like `onHook`). The unbound bus is `hostServices.eventBus` (`HostEventBus`, `subscribe({ pluginId, ... })`) from `@checkstack/backend-api/host`, for the platform plugins that ship with the host. `createMockEventBus()` implements the bound shape.
  - User-visible foundation strings are `Text`: `PluginResourceKind.label` and `labelPlural`, `VerificationIssueResult.message` (resolve with `resolveText`), and the integration provider `documentation.setupGuide`. `ReadinessCheck` and `env.registerReadinessCheck` keep `name` as the stable probe id and gain an optional `label: Text`; the `/ready` snapshot reports the resolved `label` per probe.
  - `IntegrationProvider` extends `RegistryDefinition` directly: `config` is required (no `Omit` hack, default `TConnection` is `unknown`), and the `listProviders` output drops `hasConnectionSchema` (every provider has connections).
  - `ConfigRegistryValidator` is unchanged: it already has the additive `configOf` and is registered through an owned registry keyed by registry id, so a duplicate registry validator throws.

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

- fe5dedc: `createTDigest` and the platform metrics are declared with Checkstack's own types, so a new major of `tdigest` or `@opentelemetry/api` does not break a plugin.

  BREAKING CHANGES:

  - `createTDigest()` and `deserializeTDigest()` return a `TDigestSketch` with `push`, `percentile` and `toArray`; the other methods of the library are gone.
  - `getPlatformMeter()` and the instruments it creates are `PlatformMeter`, `MetricCounter` and `MetricHistogram` instead of OpenTelemetry's types, and every call takes one object: `createCounter({ name, description, unit })`, `counter.add({ value, attributes })` and `histogram.record({ value, attributes })`.

- fe5dedc: `RealUser` declares every field it has. It used to accept any property, so a misspelled `user.accessRule` compiled as `unknown` and read as "not set" in authorization code. The one thing the platform kept in undeclared properties, which token signed a request in, is now the typed field `credential`.

  BREAKING CHANGES:

  - `RealUser` has no index signature. Reading or setting a field it does not declare is a type error, and the user record's other columns (`image`, `emailVerified`, `createdAt`, `updatedAt`) are no longer on the principal.
  - `principal.viaOAuthToken` is `principal.credential?.kind === "oauth-token"` (with the granted `scopes`), and `principal.personalAccessTokenId` is the `tokenId` of `{ kind: "personal-access-token" }`.
  - `MCP_WRITE_TOOLS_MARKER` is removed from `@checkstack/auth-common`. Use `writeToolsLevelFromScopes(credential.scopes)`.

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

- fe5dedc: SECURITY: a Checkstack service token can no longer leave the instance.

  `coreServices.fetch.fetch(url)` added the plugin's service token, which grants full access, to a request to any host, and the documentation recommended it for external APIs. No shipped plugin used it. The member is gone, and every client that carries a credential (plugin, application and user clients) now refuses another host and does not follow a redirect to one.

  BREAKING CHANGES:

  - `@checkstack/backend-api`: `Fetch` has no `fetch(url)` any more. Call an external API with `outboundNetworkRef` from `@checkstack/outbound-proxy-backend-api`, and a URL a user typed with the guarded fetch. `forPlugin(pluginId)` is unchanged.
  - `@checkstack/backend-api`: `AuthService.getCredentials()` is removed. Use the typed `clients` of `registerInit`.
  - `@checkstack/test-utils-backend`: `createMockFetch()` has no `fetch` member.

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

- fe5dedc: Resource deletion is one generic, typed foundation hook, and the platform-to-catalog dependency exception is gone.

  BREAKING CHANGES:

  - `catalogHooks` (`catalog.system.deleted`, `catalog.group.deleted`, `catalog.environment.deleted`) is removed from `@checkstack/catalog-backend-api`. Subscribe to `coreHooks.resourceDeleted` (`core.resource.deleted`) from `@checkstack/backend-api` instead: the payload is `{ resourceType, ids }` (a qualified resource type and at least one id, validated by zod). A domain plugin filters on the owner's exported constant (`catalogResourceTypes.system`, `.group`, `.environment` from `@checkstack/catalog-common`); a platform plugin removes what it stores for the ids and imports no catalog package. Deliveries queued under the old hook ids at upgrade time are not drained; the cleanups are idempotent and the existing dangling-reference migrations cover rows left behind.
  - `PLATFORM_ALLOWED_DOMAIN_CONTRACTS` is removed from `@checkstack/scripts`: `check:dependency-direction` now has no allow-list, and problems, triage, ai and status-page no longer depend on `@checkstack/catalog-backend-api`.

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

- fe5dedc: The script sandbox runs on `bwrap` only, and a confined shell script starts in the working directory you set.

  With filesystem confinement on, a shell script whose working directory the sandbox does not show still starts in its temporary folder, and the run now says so in a note.

  BREAKING CHANGES:

  - `nsjail` is no longer used, and the `CHECKSTACK_SANDBOX_MACVLAN_IP`, `_NM` and `_GW` variables are ignored. Install `bwrap`, `slirp4netns` and `nft` for network allowlists.
  - `SandboxCapabilities` no longer has `netEgressIface` or `netEgressAddressing`, and `wrapper` can no longer be `"nsjail"`.

- fe5dedc: Branded ids, `defineHook`, entity-driven triggers, framework-enforced GitOps lock.

  BREAKING CHANGES:

  - `createHook` is removed. Use `defineHook({ id, payload })` from `@checkstack/common`: the payload is a zod schema, so the type and the runtime check are one definition. Hook ids are unchanged.
  - `ArtifactTypeId`, `EntityKind` and `ToolName` are branded. Mint them with `defineArtifactType`, `defineEntity` and the tool registry; a plain string no longer type-checks. `produces` and `consumes` of an action take artifact type definitions (not strings), and `registerResource({ inherits: { parent } })` takes the parent resource definition. Persisted ids and tool names are byte-identical.
  - `defineEntity` takes `triggers` and `toPayload`; the extension point registers each trigger and derives the Stage-1 routing ids from the entity change. `registerChangeDeriver` and hand-written entity-driven trigger setups are removed. Trigger ids are unchanged (`${pluginId}.${id}`).
  - The AI tool registry is keyed by `ToolName`: `getTool`, `hasTool` and `unregister` take one, `resolveName` returns `ToolName | undefined`. Use the new `registry.findTool(anySpelling)` to resolve a name from outside.
  - GitOps lock: declare `gitops: { kind, idParam }` in a procedure's `meta`; the RPC pipeline rejects a write on a GitOps-managed object with FORBIDDEN before the handler runs. Hand-written `enforceNotGitOpsLocked` checks and the `GitOpsApi` client they used are removed. New `coreServices.gitopsLock`, `GitOpsLockService` and `assertNotGitOpsLocked`.
  - Every backend uses one shared drizzle config and `checkstack-migrate-generate` for `bun run generate`; the per-package `drizzle.config.ts` is removed. Migration folders are unchanged.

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

- fe5dedc: Everything an installed plugin names belongs to its own namespace. The ids built-in plugins stored before this rule (`memory`, `bullmq`, `redis`, the speech library entries) stay valid as they are, so no stored setting changes.

  BREAKING CHANGES:

  - Services have one owner. A plugin cannot provide a service of the platform or of another plugin, and the services and extension points of a plugin that does not ship with the platform start with its plugin id.
  - Queue and cache backends, speech library entries and AI script contexts of such a plugin are `<pluginId>.<id>`.
  - A plugin emits only hooks that start with its own plugin id, plus the shared `core.resource.*` events.
  - A top-level HTTP segment (`registerHttpHandler({ mount })`) starts with `<pluginId>-`.
  - `createOwnedRegistry`: the new id mode `"legacy"` keeps the bare ids of built-in plugins, and `"global"` requires `notNamespaced`.

- fe5dedc: Installed plugins can be upgraded and downgraded in place, and a broken one never stops the platform.

  What operators notice, with nothing to do:

  - Installing a newer or older version over an installed plugin replaces it on every instance without a restart. The preview says "Upgrade ... from 1.0.0 to 1.1.0", the data is kept, and the old version keeps running when the new one does not start.
  - Events and jobs that arrive while a plugin is being replaced wait for the new version. An uninstall discards them and cancels the plugin's schedules. A version that renames the plugin takes the data along, and gives it back when it does not start.
  - An id an installed plugin had before stays reserved while that plugin is installed, so nobody else can take over data an administrator still has to decide about.
  - The Plugins page shows per plugin whether it runs on every instance, why not, and a link to the explanation. A success message appears only when the plugin really runs. The API says the same: `pluginmanager.install` answers `success: true` only when every running instance runs the new version, with `change`, `version`, `previousVersion`, `instances` and `pendingInstances` as the details.
  - A plugin that cannot be restored, loaded, migrated or initialized is left out together with the plugins that need it. Before, some of these kept Checkstack from starting.
  - A plugin can no longer take the id of a built-in or another installed plugin, and an uninstall never drops a schema that belongs to somebody else. When a release brings a built-in plugin with the id of an installed one, the installed plugin's tables are moved to a schema of their own, nothing is deleted, and the Plugins page says what to do.
  - A plugin made of several packages is restored correctly after a container restart, and uploading a package again no longer damages the installed one.

  BREAKING CHANGES:

  - `registerCleanup` and the `pluginDeregistering` hook receive a third `reason`, `"upgrade"`: another version of the plugin takes over. Stop what runs in the process and keep shared data.
  - `env.registerRouter` is removed. Use `rpc.registerRouter`. A second router for one API version is an error.
  - `os` and `baseContractBuilder` are no longer exported from `@checkstack/backend-api`. Build routers with `implementContract`; the host refuses any other router, because its procedures would run without authorization.
  - `registerExtensionPoint` must be called from `register()`.
  - A plugin whose contract team-scopes a resource it never registers with `env.registerResource` no longer starts.
  - `createTestPlugin` runs the same checks as the host, so a plugin that would not start fails its test.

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

- fe5dedc: @checkstack/backend-api exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

  BREAKING CHANGES:

  - Moved to `@checkstack/backend-api/host/dev-state`, which is for the platform only: `DevStatePaths`, `devStateEnvDefaults`, `devStatePaths`.
  - Moved to `@checkstack/backend-api/host`, which is for the platform only: `ExtensionPointContribution`, `ExtensionPointListing`, `JobPayload`, `JobPayloadSchema`, `LegacyProcedureGoneError`, `RequestAuthenticator`, `SandboxPolicyProvider`, `assertNoSecretTemplatableConflict`, `checkContribution`, `clientDefinitionOf`, `createJobClaims`, `isOptionalClient`, `logSandboxCapabilitiesAtStartup`, `normalizeContribution`, `readGlobalSandboxDefault`, `registerSandboxPolicyProvider`, `resetSandboxPolicyProvider`, `unregisterAllRegistriesByOwner`, `writeGlobalSandboxDefault`.
  - Moved to `@checkstack/backend-api/host/recording-proxy`, which is for the platform only: `REGISTRATION_METHOD`, `RegistrationRecorder`, `createRecordingProxy`.
  - No longer exported, because no plugin used them: `GLOBAL_SANDBOX_DEFAULT_CONFIG_ID`, `JobClaims`, `MAX_RETRY_AFTER_MS`, `MIN_RETRY_AFTER_MS`, `PluginContext`, `SandboxUnavailableError`, `emitProcedureSignals`, `escapeLikePattern`, `formatSecretPath`, `globalSandboxDefaultSettings`, `listOwnedRegistryNames`.
  - `unregisterAllRegistriesByOwner` and the sandbox policy provider are in `/host`, so a plugin cannot remove another plugin's contributions or replace the sandbox policy. Your registry's own `unregisterByOwner` stays.

  Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.

- fe5dedc: Make the job queue behave as documented on every backend.

  What happens on upgrade, automatically: every pod uses the selected queue backend from the start (until now all queues created during boot ran in memory after a restart, whatever was selected). Waiting, prioritized and delayed jobs and recurring schedules that an earlier release left in Redis are taken over and delivered once, also while old and new pods run side by side. Failed jobs stay listed for seven days. Completed jobs that earlier releases never removed are deleted in the background, and a queue that no pod opened for 30 days is deleted. Changing the queue backend or its configuration now moves waiting, delayed and retried jobs and all schedules; what could not be moved is shown after saving.

  BullMQ backend:

  - Every consumer group receives every job. A broadcast reaches every pod, and two plugins that listen to the same event no longer take events from each other.
  - Failing jobs are retried with the consumer's `maxRetries`, after 2, 4, 8, ... seconds.
  - A higher priority runs first.
  - Any string is a job id, also one with `:`. An id is free again when its job finished.
  - Finished jobs are removed (completed after an hour, failed after seven days). The group of a pod that died disappears after five minutes; a worker group nobody consumes is kept for a week.
  - The platform reconnects after a Redis outage, starts while Redis is still down, and can shut down during an outage.
  - Counts and the job list cover all consumer groups. Delayed jobs are counted on their own and no longer raise the queue lag.

  The queue backend scaffold is a complete in-memory queue now, with schedules, and runs the contract tests. `nextCronRun` in `@checkstack/queue-api` helps a backend whose broker has no schedules.

  Nothing below concerns people who only run Checkstack; it is for plugin authors.

  BREAKING CHANGES:

  - `onHook` and `eventBus.subscribe` require `options.mode`. `broadcast` is no longer the default and takes no `maxRetries`: use `work-queue` with a `workerGroup` for everything that writes or calls out, and `broadcast` for state of the process.
  - A failed subscription, such as a duplicate `workerGroup`, keeps the plugin from starting instead of being logged. Give every subscription of a plugin its own group.
  - Work-queue listeners and workers are retried on BullMQ too. Make them idempotent: `meta.eventId` (new) and `job.id` stay the same for every delivery.
  - `Queue.consume` resolves to a `QueueSubscription`; call its `close()` to stop one consumer.
  - `priority` is an integer from 0 to 1000, higher first. Other values are refused.
  - An enqueue with a `jobId` that is running now runs once more afterwards. Enqueue ids and read the current state in the handler.
  - Job data is JSON on the in-memory backend too. Use `z.coerce.date()` in a payload schema that takes a date.
  - Scheduling a recurring job again with the same interval keeps its next run and no longer runs at once. Enqueue a job when you want a run now.
  - `QueueManager.getInFlightJobCount` is removed; read `processing` of `getAggregatedStats`.
  - A queue backend implements `movePending` and `importPending`, reports `delayed` in `QueueStats`, and passes `describeQueueContract` from `@checkstack/test-utils-backend`.

- fe5dedc: Nobody is told about the past after a downtime or an upgrade.

  Work that was due while no instance ran, or that an earlier release left in Redis, used to run whenever it was found. Now messages, on-call pages and automations about something more than an hour old are left out (a phone call after 15 minutes, "recovered" and held digests after a day). Cleanups and syncs always run. A problem that is still there is reported as soon as a check confirms it. Automation runs whose next step is that late end as failed and say why. The queue page shows what was left out in the last week.

  BREAKING CHANGES:

  - `staleAfterSeconds` is required on `registerWorker`, on `onHook` and `eventBus.subscribe` with `mode: "work-queue"`, and on `onEntityChanged` with work-queue delivery. Use `OUTWARD_STALE_AFTER_SECONDS` for work that tells somebody or starts something, `"never"` for cleanups.
  - A queue backend sets `dueAt` on `QueueJob` and `PendingJob`. Keep it across retries and moves.
  - Implementations of `QueueManager` add `recordSkippedJob` and `listSkippedJobs`.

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

- fe5dedc: Every plugin-defined id now carries a REQUIRED human name, so the UI never has to show a raw id.

  BREAKING CHANGES:

  - `FilterDefinition.label` (automation-backend-api), `ReadinessCheck.label` and `PluginReadinessCheck.label` (backend-api), git-ops `EntityKindDefinition.label`, `TriageIssueSource.title`, `TriageTaskSource.title`, `TriageTimelineProvider.title`, `CallConversationEngine.displayName`, `StorageNamespaceDefinition.title`, `ProblemMuteSource.noun` and `NotificationAcknowledgeAction.label` are required (previously optional and defaulted to the id or the name).
  - New required fields: `PinnedArtifactProvider.label` (outbound-proxy-backend-api), `EntityLinkProvider.label` (embed-backend-api) and `PublicHostResolver.label` (backend-api).
  - `HomeSectionMetadata.title` and `DashboardSectionMetadata.title` (frontend-api) are required.
  - Add the missing field to every registration; see `plans/problem-page/NAME-INVENTORY.md` for the full before and after.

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

- fe5dedc: Health-check strategies and collectors are now checked against each other by the compiler.

  - `HealthCheckStrategyBase` is the base class every strategy extends. Its `createClient` validates the stored config against `config` and only then calls the strategy's protected `connect(config, options)` with the parsed, typed config, so a strategy can no longer skip config validation. An invalid config rejects the returned promise.
  - `defineTransportPlugin<TClient>({ pluginMetadata })` (in `@checkstack/common`, re-exported from `@checkstack/backend-api`) declares a strategy plugin's transport ref, which carries the client type. `TransportPluginRef` and `TransportClientType` are exported too.
  - `CollectorStrategy`'s fourth generic is now the aggregated FIELDS (`typeof myAggregatedFields`): `aggregatedResult` is a `VersionedAggregated` of those fields and `mergeResult` takes and returns `InferAggregatedResult` of them, so a merge that returns an undeclared field does not compile.

  BREAKING CHANGES:

  - `CollectorStrategy.supportedPlugins` is `ReadonlyArray<TransportPluginRef<TClient>>`. List each strategy's transport ref (`[sshTransportPlugin]`) instead of its `PluginMetadata`.
  - `CollectorStrategy`'s fourth generic is the aggregated fields shape (`typeof fields`), not the inferred aggregate type.
  - Write a strategy as `class X extends HealthCheckStrategyBase<...>` with `transport` and `protected connect(config)`. Do not implement `HealthCheckStrategy` by hand or override `createClient`; `scripts/healthcheck-strategy-base.test.ts` fails the build when a strategy does.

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

- fe5dedc: Queue workers parse every job with a required `payload` zod schema before the handler runs, and event-bus hooks parse every delivery with the hook's `payload` schema before a listener runs. A job is enqueued on one pod and handled on another (possibly a newer release), so its data is now validated instead of trusted.

  A job or hook delivery that does not match its schema is logged with the worker id, queue and job id and moved straight to failed without retries (`UnrecoverableJobError`, honoured by the BullMQ and in-memory queue backends), so a malformed job no longer crashes the handler or causes a retry storm. Every worker in the repo declares its payload schema; schemas accept the shapes older releases enqueued (the health-check job's `environmentId` defaults to `null` for jobs queued before it existed).

  BREAKING CHANGES:

  - `env.registerWorker` requires a `payload` zod schema; the handler and `enqueue` types are inferred from it. Declare `payload: z.object({...})` instead of `registerWorker<T>(...)`.
  - `@checkstack/queue-api` exports `UnrecoverableJobError` / `isUnrecoverableJobError`; a custom queue backend must move such a failure to failed without retrying.

- fe5dedc: Fix runtime uninstall tearing down and deleting by the npm package name instead of the plugin id the package registered under. A runtime plugin registers its routers, cleanup handlers, hook subscriptions, jobs, collectors, access rules, extension points, settings, `plugin_<id>` schema and `plugin_configs` rows under `metadata.pluginId` (`widget`), but uninstall looked everything up by the package name (`@acme/widget-backend`), so cleanup handlers never ran, routers, HTTP handlers, jobs and in-memory access rules stayed mounted, the plugin's schema was never dropped even when the user chose to delete its data, and its access rules and role mappings were never removed from the database.

  Uninstall now resolves the plugin id from the new `plugins.metadata_plugin_id` column (written by every instance when it loads the backend part, filled on the first boot after the upgrade) and tears down and deletes by it, for a single-package plugin, a three-package bundle (only the backend package has a plugin id) and a backend-only package. Hook subscriptions made through `onHook` and `env.onUserDeleted`, started jobs and workers, health-check strategies and offered extension points are now removed on uninstall too. The `plugins` row, artifacts and the browser signal keep using the package name.

  BREAKING CHANGES:

  - `coreHooks.pluginDeregistrationRequested` payload `pluginId` is renamed `packageName` (the npm package name).
  - `coreHooks.pluginDeregistering` payload `pluginId` is replaced by `packageName` and an optional `metadataPluginId`; read `metadataPluginId` for anything keyed by plugin id.
  - `coreHooks.pluginDeregistered` payload `pluginId` is replaced by `packageName` and an optional `metadataPluginId`; orphan cleanup keyed by plugin id (access rules, schema, settings) must use `metadataPluginId` and skip the hook when it is absent (a `common` or `frontend` package registers nothing).
  - `coreHooks.pluginInstallationRequested`, `pluginInstalling` and `pluginInstalled` payload `pluginId` is renamed `packageName`. `pluginInitialized` keeps `pluginId` and now always carries the plugin id.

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

- fe5dedc: Health-check and satellite extension contracts frozen for 1.0.

  BREAKING CHANGES:

  - The health-check contracts moved from `@checkstack/backend-api` to `@checkstack/healthcheck-backend-api` (no re-export): `HealthCheckStrategy`, `HealthCheckStrategyBase`, the collector contract and registry types, `VersionedAggregated` and the aggregation helpers, `baseStrategyConfigSchema`, both extension points. `backend-api` no longer depends on `healthcheck-common`; the dependency-direction guard now models a foundation layer (backend-api, frontend-api, common, ui) that may not depend on domain packages.
  - `coreServices.healthCheckRegistry`, `coreServices.collectorRegistry` and the matching `RpcContext` fields are gone. The health-check plugin owns the registries: use `healthcheckServices.healthCheckRegistry` / `healthcheckServices.collectorRegistry`. The registry service resolves qualified ids only. The plugin manager has no health-check uninstall special case; the owned-registry sweep removes contributions.
  - Object arguments: `createClient({ config, signal })`, `connect({ config, signal })`, `mergeResult({ existing, run })`, `mergeAverage|Rate|Counter|MinMax({ existing, ... })`, `merge*States({ a, b })`, `mergeAggregatedStates({ a, b })`, `getCollectorsForPlugin({ pluginId })`. `ConnectedClient.close()` is async (awaited within a 5 s window). `HealthCheckClientOptions` and `HealthCheckResult` are removed.
  - `CollectorResult.error` is `string | CollectorFailure`. `HealthCheckStrategy.category` is an open string with `categoryLabel`; the strategy DTO carries `category`, `categoryLabel`, `categoryOrder` (no closed enum). `setupInstructions` is `Text`. Strategy and collector DTOs carry registry metadata; collectors may declare `requiresCapabilities`. Extension-point `register()` returns `{ dispose() }`.
  - Satellite: plugins are discovered through `checkstack.satellite: true` in `package.json` (not by directory name); capability kinds are qualified (`logstream.forward`, `metricstream.forward`, `tracestream.forward`, `telemetry.pull`) and handlers declare `payloadVersion`; the wire carries optional protocol and payload versions; the check bridge is a single-owner extension point. The advertised satellite capability `telemetry-pull` (stored on the satellite row) is unchanged, so no data migration is needed.
  - `healthcheck.check.completed` / `.failed` hook `timestamp` is an ISO-8601 UTC string.

- fe5dedc: Open the plugin install sources and make pinned-artifact titles translatable.

  BREAKING CHANGES:

  - `PluginSource` is an open envelope `{ type: string, ...fields }` (was a closed discriminated union). The dead `catalog` source and `CatalogPluginSource` are removed. The built-in `npm`, `tarball` and `github` schemas stay exported for the installers.
  - `PluginInstaller` now describes itself (`id`, `label: Text`, `description?`, `input: "form" | "upload"`, `fields`), and `PluginInstallerRegistry` gains `register({ installer, owner })` and `list()`. Plugins contribute install sources through the new `pluginInstallerExtensionPoint` (ids are qualified `<pluginId>.<id>`).
  - New `pluginmanager.listInstallSources` procedure; the install page builds its tabs from it instead of a hard-coded list (api-snapshot regenerated with `--accept-breaking`).
  - `PinnedArtifact` providers return `PinnedArtifactInput`, whose `title` is `Text`; the offline listing and export carry the resolved string.

  Persisted data is unchanged: `plugins.source` rows keep the same JSON (`type` plus fields), so installed plugins and reinstall keep working; no migration.

### Minor Changes

- fe5dedc: Rule levels and the capability API (access redesign, wave 1).

  - `AccessLevel` is now `"read" | "operate" | "manage"`, ordered read < operate < manage. A new `isRuleGranted({ granted, rule })` is the single rule check: the wildcard `*`, the exact id, or a higher level of the same `<pluginId>.<resource>` (so `x.y.manage` satisfies `x.y.operate` and `x.y.read`). `isAccessRuleSatisfied` is now a thin wrapper over it.
  - The RPC middleware (`autoAuthMiddleware`, bulk and list filters, team-scoped checks, the OpenAPI router and the plugin upload route) uses `isRuleGranted`, so a role holding only `manage` now passes a procedure that requires `read`; implication is enforced in the backend, not only the frontend. Team grants still only know `read` and `manage`; an `operate` rule maps to `manage` there (`teamActionForLevel`) until a team Responder role exists.
  - New `defineCapabilities`, `resolveCapabilityClosure`, `rulesForCapabilities`, `validateCapabilityRegistry`, `presetForLevel` and `PRESET_ROLES` in `@checkstack/common`; plugins can register capabilities with `env.registerCapabilities(...)` and the loaded set is read with `env.pluginManager.getAllCapabilities()`.
  - New `bun run check:capabilities` script (report-only until every plugin declares capabilities).

- fe5dedc: Real names instead of raw plugin ids in the access UI. A plugin's display name is now declared once as `title` on its metadata (`definePluginMetadata`) and flows through `defineCapabilities` (`CapabilityDefinition.pluginTitle`), `auth.getCapabilities` group titles, the Guest access page, the Access checker and AI output, so group headings read "Health checks" and "GitOps" instead of "Healthcheck" and "Gitops". Resource types get a `label` / `labelPlural` on their access rule pair (`accessPair(..., { label })`), served by `auth.getResourceKinds` (`labelPlural` is new and additive), so the team page lists "Health checks" instead of "Healthcheck (healthcheck)". `bun run check:capabilities` reports a plugin with capabilities but no title. The frontend keeps no label map.
- fe5dedc: Deleting an object no longer leaves team grants behind. A procedure declares `deletes: { resourceType, idParam | resultsKey }` in its contract metadata and `autoAuthMiddleware` releases the grants after the handler succeeds, for every caller (users, applications, other plugins) and for bulk deletes (only ids reported `deleted` or `notFound`). It is declared on the delete procedures of every team-scoped type (systems, groups, environments, incidents, maintenances, health checks, SLOs, dependencies, dashboards, status pages, automations, telemetry sources, trace/log/metric streams, secrets); a conformance test fails when one is forgotten. `AuthService.deleteObjectRelations` is added to the S2S auth interface (mocked in test utils, a no-op in the dev auth fake).

  The auth plugin also sweeps orphan grants at boot and every six hours under an advisory lock: only object types with a registered resolver are examined, only ids the owning plugin did not return are deleted, a resolver that is missing or throws never deletes anything, type-level grants and tuples younger than ten minutes are kept, and a second run finds nothing. Telemetry sources now register a resource resolver. `auth.resolveResourceNames` returns the unknown ids in an additive optional `missing` list, and the team page and the user access sheet show such a grant as "Deleted incident" (type-aware) with a remove button instead of a raw id.

- fe5dedc: Team roles gain Responder (read and operate) between Viewer and Editor, and Owner is an Editor that may also share. `@checkstack/common` exports the pure access engine (`evaluateAccess`, `teamRolesSatisfying`, `TEAM_ROLES`, `isPrivateObject`, `inheritedRoleSatisfies`); `TeamAccessAction` is now `read | operate | manage` and an `operate` rule is checked at `operate` instead of being treated as `manage`. `instanceAccess` modes (`parentScope`, `typeScoped`, `create.parent`) and `objectRef.action` accept the new levels, and `objectRef` accepts `share`.

  `@checkstack/backend-api` adds the inheritance extension point `resourceResolverRegistry.inheritance` (`ResourceInheritanceRegistry`, `ResourceInheritanceEdge`): a domain plugin registers `{ childType, parentType, kind, parentsOf, childrenOf }` so its type follows a team's role on its systems, and calls `linksChanged` after link changes. `AuthService.check`, `listAccessibleObjectIds` and `hasAnyTypeGrant` accept `operate`.

  BREAKING CHANGES:

  - Type level only: `TeamAccessAction` gains `operate`. Code that switched exhaustively over `"read" | "manage"` must handle it.

- fe5dedc: Per-plugin API contract versions. Every plugin contract now carries its own version (default `1`, declared as `apiVersion` on the plugin metadata or `{ version }` on a second `createClientDefinition` / `rpc.registerRouter`) and is served at `/api/<pluginId>/v<N>/...` and `/rest/<pluginId>/v<N>/...`. The unversioned `/api/<pluginId>/...` and `/rest/<pluginId>/...` paths are a permanent alias of v1, so every existing client, 0.x URL and OAuth redirect URI keeps working. An unknown version returns a 404 that lists the versions the plugin serves.

  - OpenAPI (`/api/openapi.json`) is one document with versioned paths and `deprecated: true` flags.
  - The frontend client, backend `rpcClient.forPlugin`, the generated SDK and the AI/MCP tool calls address the versioned path of the contract they were built against.
  - New `meta.deprecated` on procedures, surfaced in OpenAPI, the SDK (JSDoc `@deprecated`), the API docs page and AI tool descriptions.
  - New `check:api-stability` / `generate:api-snapshots` guard (`api-snapshots/`) that fails when a procedure is removed or an incompatible schema change lands inside an existing contract version.
  - New policy page `developer-guide/architecture/api-versioning` and rule `.claude/rules/api-stability.md`; changesets are major-bump after 1.0.

- fe5dedc: Give the integration and script-package contracts their own packages, so a plugin never depends on another plugin's runtime

  `@checkstack/integration-backend-api` holds what an integration provider or an action with a stored connection needs. `@checkstack/script-packages-backend-api` holds `scriptPackageRootRef`, the service that tells a script runner where the installed npm packages are, on a core instance and on a satellite. A plugin loaded by a satellite can now depend on that service; a dependency the satellite does not have fails the load with the service's name instead of handing `undefined` to `init`.

  BREAKING CHANGES:

  - `integrationProviderExtensionPoint`, `connectionStoreRef`, `ConnectionStore`, `IntegrationProvider`, `ConnectionOption`, `GetConnectionOptionsParams`, `ProviderDocumentation`, `TypedProviderConnection`, `parseConnectionConfig` and `ConnectionConfigInvalidError` moved from `@checkstack/integration-backend` to `@checkstack/integration-backend-api`.
  - `TestConnectionResult` is removed: use `ConnectionTestOutcome` from `@checkstack/common`.
  - `defineIntegrationProvider` and the `Erased*` / `Registered*` provider types are no longer exported. Pass the provider to `integrationProviderExtensionPoint.register(...)`.
  - `ResolutionRootStatus` is now `ScriptPackageRoot` in `@checkstack/script-packages-backend-api`. A plugin asks `scriptPackageRootRef` instead of calling `resolveResolutionRoot*`.
  - `EMPTY_MASKING_CONTEXT` and `SecretMaskingContext` are exported by `@checkstack/backend-api` only.
  - The unused `automationRegistriesRef` and `automationArtifactStoreRef` services are removed.

- fe5dedc: Overhaul the API reference. Procedures gain an optional structured `docs` meta (summary, description, side effects, notes, errors, idempotency) shared by OpenAPI, the reference page, the SDK JSDoc and AI tools. A new `api-docs-backend` serves `getOverview`, `searchEndpoints` and `getEndpoint` (also exposed as AI tools with a `building-integrations` guidance section). The page gets a schema viewer (tree, example, raw JSON Schema), curl/fetch/SDK snippets with the real base URL, search and filters including a team-aware "my access" verdict, and a guarded Try it. `check:api-docs` fails CI when a procedure has no summary.
- fe5dedc: Sign-in limits count each person separately.

  - Without a reverse proxy, limits use the address the connection comes from, so people no longer share one counter and lock each other out.
  - In production, Checkstack logs a warning while `CHECKSTACK_TRUSTED_PROXY_HOPS` is not set. Set it to the number of your reverse proxies.

- fe5dedc: Signing out a session or signing out everywhere now also ends its live connection at once, so private notifications no longer reach that device. Connections are also checked every two minutes, which covers expired sessions and deleted accounts.

  New hook `coreHooks.signInsRevoked`.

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

- fe5dedc: Deleting a private system no longer makes what was attached to it visible. An incident, a maintenance, a health check or anything else that was private only through the system becomes private itself, and the teams of the system keep the role they had on it. If that cannot be stored, the system is not deleted.

  The same now happens when an edit takes something off its last system: a health check that is unassigned, a log, metric or trace stream that is unlinked, or a status page that stops showing any system stays private and keeps its teams. Switch off **Private** in its **Access** section to make it visible.

  A plugin that deletes an object other things are attached to calls the new service procedure `auth.keepChildrenPrivate` first. A plugin whose objects inherit access from a system calls `registration.beforeLinksChange({ id, parentIds })` before an edit that can remove a link.

- fe5dedc: You can see that an outbound proxy is stored, and remove it. After saving, the address with its password leaves the form and the page no longer says "Unsaved changes". An emptied "Bypass proxy for" list is saved as empty.

  For plugin authors: the read procedure of settings that have a secret field also returns `storedSecretFields`, the names of the secrets that hold a value. Pass it to `SettingsForm`, which then offers to keep, replace or clear each one.

- fe5dedc: Script sandbox:

  - With an egress allowlist or the metadata block on a rootless host, the sandbox setup no longer reads any file that the script can write to.
  - When the sandbox policy cannot be read (or a satellite has not received one yet), a host that cannot enforce the sandbox now refuses the script. Before, it ran the script with whatever protection was left.
  - A timeout, too much output and the end of a run now stop every program the script started, also on hosts without namespaces.
  - Host names resolve in the rootless egress sandbox on Docker Compose networks and on hosts with a local stub resolver, so browser checks work there. With an allowlist, add `10.0.2.3/32` if scripts must resolve names on such a host.

- fe5dedc: A shell script the sandbox refuses to run fails its health check.

  - The item reports that the script could not run, with the sandbox's reason. Before, it looked like a script that had finished, and a check without a rule on the exit code stayed healthy.
  - What the sandbox could not enforce for script checks is written to the server or satellite log.
  - Testing such a script in the editor shows the reason as an error.
  - Plugin authors: the result of `defaultShellScriptRunner` has an `error` when the script never started.

- fe5dedc: Emptying a limit on the **Script safety** page removes the limit. Over the API, `setSandboxPolicy` takes `null` for a limit to remove it; a limit you leave out still keeps its value.
- fe5dedc: One delivery channel with unreadable settings no longer stops all notifications.

  Settings that cannot be decrypted or no longer fit the channel now affect that channel only. The others keep sending, and the channel is shown as failing with the reason, so an administrator can save it again.

  For plugin authors: `config.getMany` takes `onUnreadable`, which is told about a broken row instead of failing the call.

- fe5dedc: Changes to groups, environments and systems reach everything that follows them.

  - A status page that is private only through a group or an environment stays private when the last private system leaves it. The teams of that system keep their role on the page.
  - Adding a system to a group applies to the access of the status pages that show the group right away, not after up to a minute.
  - When the systems of a status page cannot be read, access to it is refused with an error. The page no longer counts as one that shows no systems.
  - Deleting a system updates automations that wait for the first or for all systems of a group, an environment or a list. The next outage triggers them again.
  - The "Update system metadata" step keeps changes that somebody else makes at the same time. It refuses a system that is managed in Git, and open pages show the result at once.
  - For plugin authors: a resource registration has `beforeLeave` and `regrouped`, and `links` accepts `viaContainers`, for objects whose links follow a group of their parents.

- fe5dedc: Sign-ins are never linked to an existing user by email. An LDAP, SAML or GitHub identity that is not connected yet but whose email belongs to an existing user creates an admin-approved link request (Settings > Organization > Teams and access > Link requests); users connect further sign-in methods themselves under Settings > Profile > Sign-in methods (OAuth via `linkSocial`, SAML via RelayState, LDAP via the connect form). Users an admin created who never signed in are connected on their first sign-in. Email addresses become verified when the identity provider asserts the stored address (never for `@ldap.local` placeholders), and admins can mark them verified (single and bulk). Approvals, denials, connects and verifications are recorded in an identity audit log. Disabling a sign-in strategy is refused when no administrator could sign in afterwards, and `bun run auth:break-glass` re-enables password login or approves a link request from the command line.

  BREAKING CHANGES:

  - `linkExistingAccountsByEmail` is removed from the LDAP (config v5) and SAML (config v4) strategy configs; stored configs are migrated and the field dropped.
  - `upsertExternalUser` no longer accepts `linkExistingAccountsByEmail` and fails with `FORBIDDEN` when it creates a link request. Pass `linkIntent` from a Connect and `emailIsPlaceholder` for a synthesized email; the output adds `linked`.
  - GitHub (better-auth) no longer links an OAuth account to an existing user implicitly.
  - `getEnabledStrategies` returns the new required field `supportsConnect`; `getUsers` returns `emailVerified` and `invitedPending`; `getCurrentUserProfile` returns `emailVerified` and `emailIsPlaceholder`.
  - `updateStrategy` fails with `PRECONDITION_FAILED` when disabling a strategy would lock every administrator out.
  - `AuthStrategy` gains an optional `supportsLinkIntent`.
  - `@checkstack/auth-ldap-backend` exports `ldapConfigV5` and `ldapStrategy` instead of `ldapConfigV4`; `@checkstack/auth-saml-backend` exports `samlConfigV4` and `samlStrategy` instead of `samlConfigV3`.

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

- fe5dedc: Add `FieldHelp` and `LabelWithHelp`: a small "i" toggletip next to a field label that opens a short popover with a summary, details, an example and a docs link (keyboard accessible, no animation in low-power mode). `DynamicForm` renders it for any field that declares the new `x-help` schema extension, and `configString({ "x-help": { ... } })` carries it through `toJsonSchema`. Fix the expression field hint so `{{ }}` never wraps apart, and add a one-click "Remove them for me" fix when `{{ }}` is typed into an expression.
- fe5dedc: A model service can no longer fill the memory of the server with its answer: an answer over 64 MB ends the turn with a clear error. An answer that breaks off while it streams is now reported and logged like other errors of the service.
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

- fe5dedc: Add `runSandboxedProcess` (`@checkstack/backend-api/sandbox`): run one long-lived program in the script sandbox with its own policy, streaming stdout lines, killing the whole process group on timeout or abort. The sandbox network policy gains `denyCidrs` (extra ranges always dropped, validated before they reach the nftables ruleset text; an invalid allow or deny entry now throws instead of being written into the ruleset), and the filesystem layer can bind extra read-only paths.
- fe5dedc: Add `ContractRouter<C>`, the type of the router `implementContract(contract)` builds and `rpc.registerRouter` takes. Annotating a router factory with it keeps the emitted declaration portable in an isolated install (TS2883). `callRouter` accepts a router entry typed this way (a possibly lazy procedure). Scaffolded packages declare `@types/bun`, which the shared tsconfigs load, and the scaffolded router factory is annotated, so a plugin installed from npm typechecks and packs.
- fe5dedc: One copy of every shared module: `VisibilityBadge` moves to `@checkstack/ui`, the ingest response builders (`jsonResponse`, `badRequest`, ...) to `@checkstack/ingest-utils`, the stream environment check to `catalogEnvironmentExists` in `@checkstack/catalog-common`, and the late-bound hook pattern to `createLateBoundHook` in `@checkstack/backend-api`.
- fe5dedc: Keep the development backend's plugin and package caches outside the checkout, so installing or uninstalling a runtime plugin no longer stalls the Vite dev server.

  - New `CHECKSTACK_RUNTIME_PLUGINS_DIR` setting chooses where runtime plugins are unpacked. The default is unchanged (`runtime_plugins/` under the backend's working directory).
  - `bun run dev` now starts the backend through `src/dev.ts`, which points `CHECKSTACK_RUNTIME_PLUGINS_DIR` and `CHECKSTACK_DATA_DIR` at `~/.cache/checkstack/dev/<checkout>/<namespace>/` (or `XDG_CACHE_HOME`) unless they are set. Both folders are caches rebuilt from the database on boot, so nothing is lost; the old `core/backend/runtime_plugins` and `core/backend/.data` folders in a checkout can be deleted.
  - `devStatePaths` / `devStateEnvDefaults` in `@checkstack/backend-api/dev-state` compute those folders.
  - The PR preview uses its own namespace folder for both, and seeds its script-package store from the dev instance's actual store (it looked in `<repo>/.data`, where the dev backend never wrote). `--wipe` removes the preview's folder.

- fe5dedc: A plugin that was renamed keeps its data.

  `previousPluginIds` never worked: the plugin started with empty tables next to its old ones. The old tables, their migration history, the stored settings and what roles and teams were granted now move to the new id automatically, on the next start or when the new version is installed. Where an earlier version already created an empty set of tables, it is put aside and the old data is used. Nothing is dropped.

  If both the old and the new id hold data, nothing is changed and the plugin keeps running. Administrators see a banner with two buttons to choose which data to use; the other data stays in the database.

  For plugin authors: ids that other plugins store about yours (strategies, actions, source types, widgets) are not renamed. Keep them stable.

- fe5dedc: Opening Home or a notification page no longer reads the stored channel settings one row at a time. The notification pages made about 50 database reads (the enabled flag, the settings, the layout and the person's own choice, once per channel, some of them twice); they now make one or two. Nothing changes for operators: the stored rows, their versions and the answers are the same, and the upgrade needs no action.

  Plugin authors: `ConfigService` has a new `getMany({ entries })` that reads several rows of one shape in a single query and answers what `get` answers for each. A test double that implements `ConfigService` by hand needs the method too (`createMemoryConfig` from `@checkstack/test-utils-backend` has it). Use `getMany` wherever a page needs one row per item of a list.

- fe5dedc: Searches match `_` and `%` literally. Name searches in the command palette,
  pickers and lists treated them as wildcards (a search for `a_b` also found
  `aXb`). `@checkstack/backend-api` now exports `escapeLikePattern`,
  `containsPattern` and `prefixPattern`, and every LIKE search uses them.
- fe5dedc: The AI dry run now validates the opaque plugin configs a contract carries. `integration.createConnection` / `updateConnection`, `notification.updateDeliveryStrategy`, `auth.updateStrategy` and `telemetry.createSource` / `updateSource` mark their config with `registryConfig`, and the owning backends contribute a validator through the new `configRegistryValidatorExtensionPoint` (`@checkstack/backend-api`). A drafted config is checked against the provider, strategy or source type schema before the confirm card, and every issue (unknown type, unknown field, wrong type, out-of-range value) comes back at once with its path and a fix. New exports: `integrationProviderRegistry`, `notificationStrategyRegistry`, `authStrategyRegistry`, `telemetrySourceTypeRegistry`.
- fe5dedc: Jobs that share a worker can be told apart. The list of jobs shows what each schedule works on: "Sync from Git: acme/platform", "Run a health check: API uptime on Checkout (Production)", the automation a schedule starts, and the telemetry source it reads.

  A worker with one schedule per record names them with the new optional `nameSchedules` of `env.registerWorker`.

- fe5dedc: GitOps repository provider types are a registry. GitHub and GitLab are built in, and a plugin can add a provider type through `gitopsProviderTypeExtensionPoint`. Each type brings its own config form, served by the new `listProviderTypes` procedure. The provider editor renders that form:

  - the sync interval is a duration field (at least 1 minute);
  - the access token is a write-only secret you can keep, replace or clear;
  - errors show inline on their field.

  `createProvider` and `updateProvider` take `{ type, config }` and `{ id, config }`. The config is validated against the type's form (also in the AI dry run), and an update replaces the whole config, so a cleared optional field is actually cleared. `listProviders` reports `hasAuthToken`.

  The provider `type` column becomes text through a forward-only migration; stored values are unchanged.

  `gitops-common` adds `toGitOpsSpec`, which derives a GitOps kind's spec schema from the form that also drives the editor and the contract. `backend-api` adds `configValidationError`, a `BAD_REQUEST` error whose issues the frontend maps onto form fields.

- fe5dedc: Add `resolveCallerReadScope({ context, rule })`, the caller's read scope for one access rule (the same verdict as the `listFilter` middleware), for handlers that filter across several resource types. Add `runDeclaredProcedureEffects` / `runDeclaredEffects` and the `WriteCaller` type, so a shared write function called outside the RPC pipeline (GitOps) runs a procedure's declared `emits` and `deletes` exactly once; the RPC middleware uses the same routine.
- fe5dedc: GitOps manifests now use `apiVersion: checkstack.dev/v1`, and the part before the `/` is the **namespace** of a kind. Objects are identified by namespace, kind and `metadata.name`, so a plugin's kind can reuse a name such as `System` without colliding with Checkstack's. Every reference names the `apiVersion` of its target.

  The former spelling (`checkstack.io/v1`, `checkstack.io/v1alpha1`, or a reference without `apiVersion`) is deprecated. Objects that are already synced keep syncing without a change and show a warning that names each place and what to write. New objects written that way are rejected by the sync, **Validate YAML**, `gitops.validateManifest` and the AI tools. An object that has synced in the current form is held to it.

  Existing data is migrated automatically. A kind outside Checkstack's namespace shows its namespace in the UI and has its JSON Schema at `/api/gitops/v1/schemas/<namespace>/<Kind>.json`.

  BREAKING CHANGES:

  - A reference is `{ apiVersion, kind, name }`; `entityRefSchema` and `extractEntityRefs` require `apiVersion`.
  - `entityRefTo(kind)` is now `entityRefTo({ apiVersion?, kind })`.
  - `ReconcileContext.resolveEntityRef` requires `apiVersion`; pass the reference's own.
  - `CHECKSTACK_API_VERSION` is `checkstack.dev/v1`.
  - A third-party plugin cannot register a kind in `checkstack.dev`, `checkstack.io` or a subdomain of them. Use a domain of your own. Its kind names no longer have to differ from Checkstack's.

- fe5dedc: Shutdown hooks accept `phase: "quiesce"` (runs after the server stops listening and before the request drain, to stop intake or end long-lived streams). New `runOnce` helper to share one idempotent stop function between a shutdown hook and a cleanup handler, and `trackSubprocess` / `killTrackedSubprocesses` so script sandbox children are killed when the process exits. `WsConnection.close` takes an optional close code and reason. The ESM and shell script runners now track their child processes.
- fe5dedc: Add `env.registerShutdownHook({ name, run, timeoutMs? })` so a plugin can flush buffered state and stop timers when the backend shuts down on SIGTERM/SIGINT. Hooks run in reverse dependency order with a per-hook timeout and error isolation; `run` receives an `AbortSignal` and the deadline.
- fe5dedc: Add strategy templates: ready-made starting points for a new health check.

  A strategy declares `templates` (`StrategyTemplate`: label, description, icon, optional config and the collectors to start with, and an optional `featured` position). Every built-in strategy ships one; the featured ones are Website or API (HTTP), Port (TCP), Database (PostgreSQL), TLS certificate, TypeScript script and Shell script.

- fe5dedc: Team channels now receive notifications about automations, telemetry sources, the queue, GitOps providers and script packages. Each of these targets registers a read-access resolver: automations and telemetry sources are team-scoped (the global read rule, a grant, or the team's own grant), the others are rule-gated (the read rule for people, a vouching manager for teams). Before, team channels failed closed on them and never got those notifications.

  The notification resource access extension point, `principalKey` and the generic `createRuleGatedAccessResolver` / new `createResourceGatedAccessResolver` now live in `@checkstack/backend-api` (re-exported from notification-backend), so plugins below notification-backend can register without a dependency cycle.

- fe5dedc: Pick a Slack or Discord team channel from a list.

  - `NotificationTeamDestination` gains `canList({ strategyConfig })`; the picker is offered only when the strategy can list with its current config. A list option now fills `Partial<TTeamAddress>`, merged into what the manager typed. A failing `list` shows an empty picker instead of an error.
  - Slack: with the admin's bot token (`channels:read`, `groups:read`), team managers pick a channel from the workspace's list. A team address may now be a channel only; the bot posts to it (alerts, threads and digests).
  - Discord: new optional admin fields **Bot token** and **Server ID**. Team managers pick a text or announcement channel from the server's list and the bot posts there (alerts, resolution edits and digests).
  - Read-only team members no longer receive the stored team channel address.
  - Microsoft Teams does not serve team channels (Graph cannot post to a channel as an application); use the Webhook channel with a Teams Workflows webhook.

- fe5dedc: Additive: NotificationStrategy gains optional sendDigest and interactions, payloads gain thread and interactive, results gain threadRoot; adds the notificationAcknowledgeActionExtensionPoint and coreServices.rpcClientAsUser.
- fe5dedc: Honors the vendor's rate-limit retry hint on HTTP 429. `parseRetryAfter` in `@checkstack/backend-api` reads a vendor JSON body (Discord `retry_after`, Telegram `parameters.retry_after`) or the `Retry-After` header (seconds or HTTP date), clamps it to 1 second to 1 hour and defaults to 60 seconds. `postJson` returns it as `retryAfterMs` on a 429, and the Slack (webhook and bot), Discord, Microsoft Teams, Webex, Pushover, Telegram, Gotify and webhook strategies pass it on as `NotificationDeliveryResult.retryAfterMs` so the queue waits as long as the vendor asked.
- fe5dedc: `NotificationPayload` gains `urgency` (`"normal"` | `"page"`) and `callFlowId`. A page is never held for quiet hours or digests; the voice channel reads `callFlowId` to pick its call flow.
- fe5dedc: Render notifications natively and safely on every channel from one shared model.

  - `NotificationPayload` gains optional `fields`, `source`, `timestamp` and `imageUrl`. `toRichNotification` and the escaping helpers in `@checkstack/notification-backend` validate and bound them once.
  - Discord: severity-coloured embed, linked title, fields, footer, timestamp and `allowed_mentions` none.
  - Slack: Block Kit with fallback text and neutralised `<!channel>`.
  - Teams: Adaptive Card with facts and an action button.
  - Telegram: HTML parse mode, bold title, severity emoji, inline link button, previews off, 4096 limit.
  - Email: facts table, source / time line, image, http(s)-only links, safe `From` and subject headers, full plain-text part.
  - Webhook: additive optional `source`, `fields`, `occurredAt`, `imageUrl` (version stays 1).
  - Pushover, Gotify, Webex, Backstage: same content within each service's limits.

- fe5dedc: Answers of other servers are limited in size: 32 MiB by default in every shared
  client, with a larger limit for a Backstage catalog and package metadata. New
  `boundedFetch` and `createBoundedFetch` in `@checkstack/backend-api`.
- fe5dedc: Answers from other servers are read up to a size limit, so a large answer
  cannot exhaust the server's memory. The webhook action records only the start
  of an answer. New `withBoundedBody` and `readTruncatedText` helpers.
- fe5dedc: Platform-wide TLS trust and proxy for outbound requests: `setOutboundTrustProvider` / `resolveOutboundCa` add configured certificates to the system roots on every HTTPS request of the guarded fetch (including its pinned transport) and `createExternalFetch`; `installGlobalFetchTrust` does the same for the process-wide `fetch`; `setOutboundProxyProvider` lets `createExternalFetch` use the proxy configured in the UI when no proxy is passed (the `HTTPS_PROXY` environment stays the fallback). `resolveEgressProxy` is exported. `env.registerSettings` takes a `beforeChange` hook (patch, stored value, caller, request context) to authorize or validate an update before it is stored.

  Behavior note: `createExternalFetch` without an explicit `proxyUrl` / `noProxy` now uses the proxy configured in Settings > Outbound network before falling back to the `HTTPS_PROXY` environment.

- fe5dedc: Porcelain email and notification chrome. `wrapInEmailLayout` now renders an ink header with the Checkstack mark (or the admin logo) and an outlined importance label (info neutral grey, warning degraded, critical down), a flat surface card on the warm ground background with a 1px border (no grid pattern, no shadow), cobalt links and one ink call-to-action button (still overridable with `primaryColor` / `accentColor`). Affected subjects show a status glyph shape plus the status word ("Up", "Degraded", "Down", "No data") instead of a coloured dot. New exports: `EMAIL_COLORS`, `EMAIL_IMPORTANCE_BADGES` and `EMAIL_SUBJECT_STATUS`.

  The SMTP layout's default button colour is now ink (`#17191C`), and a stored value equal to the old blue default (`#3b82f6`) is treated as not customised, so existing installs move to ink too; a custom brand colour is kept. Slack attachment colours use the Porcelain status hexes: info `#575C64` (neutral grey, was blue), warning `#B56A00`, critical `#C42A1C`.

  Upgrade notes (not a breaking change to any package API):

  - `wrapInEmailLayout` (`@checkstack/backend-api`) renders a different layout: every email and notification mail changes look (ink header, flat card, ink call-to-action button). Anything that matches on the old HTML or inline colours must be updated.
  - `@checkstack/notification-smtp-backend`: the default button colour is now ink (`#17191C`); a stored button colour equal to the old blue default (`#3b82f6`) is treated as not customised and also becomes ink. A custom brand colour is kept.
  - `@checkstack/notification-slack-backend`: attachment colours changed to the Porcelain status hexes (info `#575C64`, warning `#B56A00`, critical `#C42A1C`).

- fe5dedc: Pages, static files and well-known documents send security headers and refuse to be framed by other sites.

  Public status pages, custom domains and wall links can still be embedded. A plugin can allow framing for its own public pages with `publicPathExtensionPoint.allowFraming`.

- fe5dedc: The built-in trigger consumer, the health-check executor, the rollup consumer and the telemetry pull worker and reconcile job are registered through `env.registerWorker` / `env.registerJob` with their historic queue and group names pinned. `backend-api` exports `WorkerRegistrar`; `test-utils-backend` adds `createWorkerRegistrar`, `stubRpcClient` and call capture on `createMockRpcClient`. Dependency mutations declare `meta.emits`.
- fe5dedc: Sentence-case the backend-registered display names that users see: automation trigger, action and event names ("Create incident", "System created"), health-check strategy, collector and chart metric names ("Avg response time"), access-rule descriptions, notification group titles and email action labels. The fallback label for an unannotated collector field is sentence case too. The public status page hero and status rows show the status as glyph plus word instead of a coloured stripe or tinted fill. A new unit test (`scripts/check-display-name-case.test.ts`) fails when a backend registers a Title Case display name.

  Upgrade notes (not a breaking change to any package API):

  - display text only; ids, keys and stored values are unchanged. Anything that matches on the old display text (for example automation action names such as "Create Incident", collector names or chart labels) must use the sentence-case text.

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

- fe5dedc: An update changes only the fields it receives.

  Changing one setting of a log, metric or trace stream, an SLO, an anomaly rule, a health-check assignment, a status page theme, the script sandbox policy and several other settings through the API, the assistant or a form could reset fields the caller had not sent to their defaults. Every update now leaves an omitted field as it is, at every depth. Stored data is unchanged.

  For plugin authors: `partialUpdate(schema)`, `mergePartialUpdate({ schema, current, update })` and `wholeValue(schema)` in `@checkstack/common` build and apply an update input.

  BREAKING CHANGES:

  - `defineSettings` has no `update` mode any more: the update procedure always merges the fields it receives. Remove `update: "merge"` or `update: "replace"`.

- fe5dedc: Push checks platform support: a health-check strategy can declare `capabilities.execution: "push"` (default `"pull"`, so every existing strategy is unchanged).

  - `healthcheck-backend-api`: new `execution` capability with `strategyExecution` / `isPushStrategy`, optional `createObservationClient` and `loadLastObservation` on a strategy, and the `healthcheckServices.pushRunRecorder` service (`PushRunRecorder`) through which a push plugin records a received call or a synthesized missed call as a run.
  - `healthcheck-backend`: the executor, the schedule reconciler (which now takes the strategy `registry` and cancels a stale job), adaptive timeouts and the slow-check classifier skip push strategies; a satellite assignment of a push check is refused with a clear message (associate, create-and-assign, check defaults); "Test now" grades the last received call instead of probing; the run recorder reuses the shared post-run path and can stamp a run at its deadline.
  - `backend-api` and `backend`: `rpc.registerHttpHandler({ handler, mount: { segment, secretPathSegments }, maxBodyBytes })` mounts a handler at a short, stable `/api/<segment>` path that does not carry the plugin id. It runs before platform authentication, never shadows a plugin, is never served on a custom public domain, may declare a body limit below the platform default, and has its secret path segments redacted from request logs.
  - `healthcheck-frontend`: the check editor hides the location pickers and the check interval for a push check.

  - `healthcheck-backend-api`: collectors can set `defaultRulesWhenUnruled` so an entry with no rules is graded by the contract defaults on every path; strategies can implement `expectedIntervalSeconds`, which the platform stores as a push check's `intervalSeconds`. `PushRunRecorder` calls take an `idempotencyKey` and report `duplicate`.
  - `healthcheck-backend`: new nullable `health_check_runs.idempotency_key` (unique where set; migration 0028, existing rows untouched) so a retried or recovered push run records once; push runs carry the source label "Push".

- fe5dedc: An optional secret that was never saved no longer reads as "stored" on an edit page. Each read view now lists the secret fields that really hold a value, and only those are kept when a secret input is left blank. `@checkstack/backend-api` exports `storedSecretFieldsOf`.

  Contract additions: `storedSecretFields` is a new field on the integration connection view, on `getDeliveryStrategies`, on `getStrategies` (sign-in methods) and on the storage adapter info; `storedAddressSecretFields` is new and required on a team channel.

- fe5dedc: Plain-language pass over automation, integrations, notifications, the assistant, on-call and voice, from the pre-release visual QA.

  - Phone providers (SIP, Twilio) and the OpenAI-compatible connection are grouped into sections with plain labels and help; protocol fields sit under "Advanced". Settings validation messages are plain sentences.
  - Notification channel setup shows the real Acknowledge button address with a Copy button instead of a plugin-id placeholder. Failed sends use one shared wording (`egressErrorText`), so a DNS or connection failure never reaches a person as `getaddrinfo ENOTFOUND`.
  - Email: the SMTP username is a plain field instead of a masked secret. A data migration (version 3) decrypts the stored username; nothing is lost. `@checkstack/backend-api` exports `withDecryptedField` for such migrations.
  - Automation run detail: readable timestamps, no `trigger.payload` or step-id jargon, a breadcrumb that names the automation. Editor summaries read as sentences.
  - On-call: unified timeline order and time format, readable time zones, clearer escalation labels, the page notification says "View on-call page" and never falls back to a raw system id.
  - Voice: call script preview describes steps in words, "step" replaces "node", settings sections are reachable through tabs.
  - Assistant: labeled change mode, a "Connect an AI provider" action when no connection exists, "Assistant skills" title.
  - American English throughout ("canceled", "organization", "behavior").

- fe5dedc: Move the registration-recording proxy to `@checkstack/backend-api/recording-proxy`, so both `checkstack-scripts doctor` and `createTestPlugin` use one copy without a package cycle. Scaffolded common and frontend packages get a `test` script.
- fe5dedc: A failed health-check run now explains itself.

  - Each check item has its own name. `CollectorStrategy.describeInstance` names one instance from its config and result (`GET https://api/health`, `“Player <*> joined the game” pattern`, `A example.com`, a script's first comment), implemented by every multi-instance collector. Items that would still read alike are numbered. Tabs, rule groups, the headline and the AI run tools use these names.
  - Rules are said in field labels, attributed to their item: `“Player <*> was kicked from the game” pattern: occurrences 1, expected less than 1`. New `explainRun` (healthcheck-common) builds the headline, item names and rule texts; `getRunById` and `getDetailedHistory` return it as the optional `explanation` field, and the run list rows and the rule filter use it.
  - The run detail groups rules under their check item when a check has several; a click on the item or a rule selects that item's tab. The headline wraps instead of being cut off.
  - The pattern-occurrence collector records the evidence: `pattern`, `lastMatchedLine` (credentials redacted, at most 500 characters) and `lastMatchedAt`. The pattern-metric collector records `pattern`. Older runs still parse and render.
  - Run-list rows no longer show a bare "None" for a run without an environment.
  - The result viewer's filter box appears only for a large or nested result.
  - New helpers: `ruleFailureClause` and `expectedPhrase` (common), `quoteInstanceValue`, `firstScriptLine` and `urlForInstanceName` (backend-api).

- fe5dedc: Fix runtime frontend hot-load after a plugin install or uninstall. The backend used to forward `PLUGIN_INSTALLED` / `PLUGIN_DEREGISTERED` only for plugin ids ending in `-frontend`, but the install hook fires only for backend packages (never for a bundle's frontend sibling) and carries package names, so no browser ever loaded a runtime plugin without a reload, for a single-package plugin or a three-package bundle, and the uninstall signal carried a package name where the registry expects a plugin id.

  Now the decision comes from the shared `plugins` row (`checkstack.type` `frontend` or `plugin` on a runtime-installed package), not a name suffix, so every pod agrees. `pluginInstalled` is emitted by `hydrateAndLoadPlugin` for every package that is loaded or serves a frontend remote, and both hooks carry `hasFrontendRemote`. The signals carry the package name, the browser loads by package name and remembers which plugin id each remote registered so it can unload by package name.

  BREAKING CHANGES:

  - The `PLUGIN_INSTALLED` and `PLUGIN_DEREGISTERED` payload is `{ packageName }` instead of `{ pluginId }`.
  - The frontend loader's `unloadPlugin` takes `{ packageName }` instead of a plugin id.

- fe5dedc: Load the new code when a runtime plugin is reinstalled at another version, without a restart or a page reload.

  - Every runtime install unpacks into its own store directory under `runtime_plugins/.store/`, linked from `runtime_plugins/node_modules/<package>`. The backend imports a runtime plugin through the link's real path, so a reinstalled version (and its own dependencies) is a fresh module instead of the cached old one. Unreferenced store directories are pruned.
  - Frontend remotes are built and served under a versioned base, `/assets/plugins/<package>/@<version>/` (`pluginAssetBase` / `parsePluginAssetPath` in `@checkstack/common`). The unversioned path still serves remotes built before this change; a version that is no longer installed gets a 404.
  - `/api/plugins`, the inlined boot list, the `pluginInstalled` hook and the `PLUGIN_INSTALLED` signal carry the installed `version`. `remoteEntryFor` and `loadSinglePlugin` take it, and the loader replaces an already registered remote (`registerRemotes(..., { force: true })`).
  - Usage-report error fingerprints drop the version segment, so a release keeps the same fingerprint.
  - `defineFederationRemote` builds a remote with that versioned base (from the plugin's `package.json` version). The helper it uses imports no other workspace package, so a plugin's `vite.config.ts` still loads.
  - `getLazyContribution` caches a component per loader, not only per id, so a page of a reinstalled plugin renders the new version instead of the component cached for the old one.

- fe5dedc: Scripts and browser checks work on hosts with AppArmor (Ubuntu, Debian).

  - Docker's default AppArmor profile denies the mounts the script sandbox makes, so every script run failed with "bwrap: Failed to make / slave: Permission denied". The compose files, the Kubernetes example, the installation guides and the start command of a new satellite now set `apparmor=unconfined`. It changes nothing on other hosts.
  - Checkstack builds the sandbox once at startup instead of only checking whether namespaces can be created. If that fails, the log and the refused run say why and which setting is missing. With "Run the script anyway", scripts now run on such a host too; they failed before.

  An installation that runs scripts on such a host needs the new line in its own compose file or start command.

- fe5dedc: Fix: `catalog.updateSystem` ignored `description: null` and `metadata: null`, so those fields could never be cleared although the contract says null clears. Null now clears (description to empty, metadata to `{}`) and an omitted field still leaves the value unchanged; `catalog.updateGroup` clears `metadata` the same way. New `resolvePatchField` helper in `@checkstack/backend-api` keeps the three states apart, and a repo-wide guard fails on a handler that collapses an input null into undefined. The delete docs now say deletes are idempotent (a success does not prove the system existed) and list what reacts to a deleted system.
- fe5dedc: A configuration saved before a limit was tightened keeps working and can be saved again. Before, a health check whose timeout was above the new 10 minute limit failed every run after the upgrade, and other over-limit settings logged "save the config to fix" on every read while the save was refused.

  - A limit applies to new values only. A run, a delivery and an automation step use the stored value; an edit is refused only for the field that was changed to something above the limit. The same holds for a manifest in a Git repository that nobody touched.
  - New in `@checkstack/common` (and re-exported by `@checkstack/backend-api`): `parseConfigUpdate`, `isUnchangedStoredValue`, and `Versioned.validateUpdate`, `validateStored` and `parseStrictUpdateAssumingV1`. `parseStoredConfig` also tolerates a stored fraction of a field that is an integer now.
  - `prepareConfigSubmit`, `useConnectorSetup` and `useSchemaFormSections` in `@checkstack/ui` take the saved config as `stored`.
  - `validateDefinition` takes an optional `automationId`, the automation being edited.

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

- fe5dedc: Keep team-private incidents and maintenances out of every per-system read. `getIncidentsForSystem`, `getBulkIncidentsForSystems`, `getMaintenancesForSystem`, `getBulkMaintenancesForSystems`, the system hub's situation and activity, and the published status page widgets (list and detail) now drop a private incident or maintenance the caller cannot read. Before, the system gate let any reader of an attached system, anonymous visitors of the public endpoints included, receive it in full.

  `@checkstack/backend-api` adds `filterReadableObjectIds`, `keepReadableObjects` and `keepReadableObjectsByKey`: batched, fail-closed filters with the same decision as the `{ by: "id" }` gate, for objects reached through another gate.

- fe5dedc: Add the `coreServices.rateLimiter` core service: a fixed-window limit shared by every pod (`take({ key, max, windowMs })`), backed by the same atomic Postgres upsert as the verification-code limits, namespaced per plugin and failing closed. `createFakeRateLimiter` in `@checkstack/test-utils-backend` stands in for it in unit tests.

  The health check "Test now" limit (10 per user per minute) now uses it, so concurrent requests on several pods can no longer exceed the limit (the cache-based counter was a non-atomic read-then-write).

- fe5dedc: Limit two lists to what the caller can read.

  - `anomaly.listAnomalyRules` lists per-system exceptions and open anomaly counts only for systems the caller can read; a check listed only because of an unreadable system is omitted.
  - `listStreamsForPicker` (log, metric and trace streams) lists only the streams the caller can read; team-private streams no longer appear for a global reader without a team role, and a creator-only caller gets an empty list.

  `@checkstack/backend-api` adds `resolveCallerReadScope({ context, rule })`, the `listFilter` read scope for handlers gated another way (e.g. `{ by: "type" }`).

- fe5dedc: New `env.registerServiceFactory({ ref, factory: ({ consumer }) => service })` for a plugin-provided service that is bound to each consuming plugin (the way the logger and the event bus are bound). The storage platform uses it so the namespace a plugin registers belongs to that plugin.
- fe5dedc: App shell follow-ups.

  - Starred rows can be reordered by dragging a handle or by keyboard (Space, arrow keys, Space); rows jump instead of sliding under reduced motion.
  - Starred and Recent systems show a status glyph (health-check plugin, `NavItemDecoratorSlot`). (Not breaking, new in 1.0: `NavItemDecoratorContext` gained a required `siblingIds` field; one shared bulk read serves every row.)
  - The command palette lists Recent first when the query is empty (new `PaletteResultsSlot`, filled by the navigation plugin).
  - The right panel opens as a sheet on narrow screens, and a panel can declare `accessRule` in its `ShellRightPanelSlot` metadata; the Assistant toggle, shortcut and panel now appear only for users who may use the assistant.
  - `listStarred` and `listRecent` only return resources the caller can still read (read access is checked per resource type through the new `ResourceResolver.readAccessRuleId`). (Not breaking, the navigation plugin is new in 1.0: resource items whose type has no registered resolver, or whose resolver sets no `readAccessRuleId`, are no longer returned. Catalog systems, dashboards, incidents and maintenances set it.)
  - Removed duplicated "Back to ..." / "All ..." links that repeated the breadcrumb on the log, metric and trace stream detail pages, provider connections, automation edit and run detail.

- fe5dedc: Sign-in methods get a setup page each. Settings > Sign-in > Sign-in strategies is now a list of compact rows (icon, name, Enabled / Disabled / Not configured badge, how many accounts signed in with it, and a Set up or Edit link) instead of expandable cards with long inline forms. Each method opens `/settings/sign-in/strategy/<id>`, built on the shared connector setup kit: a collapsible "Before you start" section with the method's setup steps and the URLs to register at the identity provider (GitHub callback URL, SAML ACS and metadata URLs) with copy buttons, the method's settings in sections, a Test section and a Status switch that explains a disabled method cannot be used to sign in. Saving still refuses a change that would leave no administrator with a working sign-in method, and says so in full next to the Status switch.

  - `@checkstack/auth-common`: new `auth.testStrategy({ id, config? })` procedure returning `{ ok, message, details?, durationMs? }`. It tests a DRAFT configuration without saving it (a blank secret uses the stored one) and has the same authorization as `auth.updateStrategy` (`auth.strategies` manage, global). `auth.getStrategies` now also returns `userCount` (one grouped query), `setupUrls` and `testable` per strategy. New settings sub-route `strategyEdit`.
  - `@checkstack/backend-api`: `AuthStrategy` gains optional `test({ config })` (check a draft against the real system; resolve `ok: false` for a transport or handshake failure) and `setupUrls({ baseUrl })` (the URLs to register at the identity provider), plus the `AuthStrategyTestResult` and `AuthStrategySetupUrl` types.
  - `@checkstack/auth-ldap-backend`: the test connects, binds with the service account and runs the user search once, reporting how many entries matched (never their data). Entry point: `testLdapConfig`.
  - `@checkstack/auth-saml-backend`: the test fetches the IdP metadata URL fresh (or parses the pasted metadata, or checks the manual URL and certificate) and reports the entity ID and signing certificate expiry; an expired certificate fails. The ACS URL now comes from one shared helper used by the sign-in and the setup page. Entry point: `testSamlConfig`.
  - `@checkstack/auth-github-backend`: the test checks the client ID and secret format only and says so (GitHub cannot verify them without a sign-in). Entry point: `testGithubConfig`.
  - `@checkstack/ui`: `useConnectorSetup` / `ConnectorSetupLayout` accept `leadSections` and a `lead` slot for sections that come before the schema's (such as "Before you start").
  - `@checkstack/auth-frontend`: the old expandable `AuthStrategyCard` is removed. It was an internal component, not part of the package's public API.

- fe5dedc: Speech library: whisper models use the one library mechanism, the init-container prefetch runs the platform's own code, files can be uploaded for air-gapped installs, and whisper-cli is portable and fast.

  BREAKING CHANGES:

  - The RPCs `getSpeechRecognition`, `enableSpeechRecognition` and `removeSpeechModel` and their schemas (`SpeechRecognitionSettings`, `SpeechModelInfo`, `SpeechInstances`, ...) are removed. Install, switch and uninstall a whisper model with `installSpeechEntry({ entryId: "whisper-cpp", variantId })` and `uninstallSpeechEntry`; the model state is the ordinary per-server state of the `whisper-cpp` entry.
  - `installSpeechEntry` input `modelId` is renamed `variantId`.
  - `SpeechLibraryEntry` gains `variants` (installs exactly one of several artifacts); `SpeechLibraryEntryStatus` gains `variants`, `files` and `engineProblem`.
  - The old model store, its `speech-model.selected` config row, the `speech-pod.<pod>` report rows and the `<dataDir>/voice/models` folder are gone. Existing installs keep working: at the first start the selected model is imported as an install row (`speech_installs`), and a model file already on a server's disk is re-hashed and kept, so it is not downloaded again.
  - `bun run core/voice-backend/src/library/prefetch.ts` is replaced by `bun run core/voice-speech-prefetch/src/main.ts`, which needs `DATABASE_URL` (and `ENCRYPTION_MASTER_KEY`) like the app.

  What is new:

  - **Upload for air-gapped installs**: "Install without internet access" on a library card lists the pinned files; each upload is streamed (`PUT /api/voice/speech-upload/<entry>/<sha256>`) into the shared `voice-speech` storage, checked against the pinned SHA-256 and size (a mismatch stores nothing) and then installed by every server with no network. Needs large-file storage (the page points to Settings > Storage) and the voice provider manage rule.
  - **Prefetch uses the real platform code**: the init-container command runs the app's reconciler with the saved outbound network settings (mirror rules, proxy, trusted certificates), the shared storage and the database lease, for every installed entry including whisper models.
  - **Download lease fix**: the lease compared its `timestamp without time zone` expiry with SQL `now()`, so on a server not on UTC a fresh lease looked expired and two pods could download the same file. It now binds the instant. Integration test against Postgres in `Europe/Berlin` and a repo guard against `now()` comparisons.
  - **whisper-cli performance**: built with runtime CPU feature dispatch (`GGML_BACKEND_DL` + `GGML_CPU_ALL_VARIANTS`) instead of a baseline-only build: about 25 to 35 percent faster on arm64, portable to old CPUs.
  - **Platform**: `registerHttpHandler(handler, path, { maxBodyBytes })` lets one route accept a large streamed body (every other route keeps the default, host ceiling `CHECKSTACK_MAX_UPLOAD_BYTES`, default 2 GiB); `decryptConfigSecrets` is shared by the config service and headless readers; `createHeadlessStorageService` builds the storage service outside the plugin host.

  State and scale: the desired state (`speech_installs`), per-pod status and the lease are Postgres rows; the model file is per pod by design (the file whisper opens), "ready" is derived from the verified file on that pod, and with large-file storage it is downloaded once and shared.

- fe5dedc: Upgrade safety of the 1.0 config bounds, and paging for the GitOps status lists.

  - `@checkstack/backend-api` exports `parseStoredConfig({ schema, data, onBoundViolation })` and `Versioned.parseStoredAssumingV1({ rawData, onBoundViolation })`. Bounds enforce on WRITE; a READ of a stored config that only violates bound-type issues (`too_big`, `too_small`, string format or regex) keeps the stored value, still applies defaults to the rest, and reports the field paths once. Any other issue still throws.
  - `ConfigService.get` (auth strategies, integration connections, notification channels, queue and cache configs) uses it, so a config stored by 0.x that exceeds a tightened bound no longer fails to load after the upgrade.
  - The health-check run executor (strategy and collector configs) and the telemetry source runner and derive dispatcher read stored configs the same way.
  - GitOps status page: the Sync errors and Orphaned lists page through their entries (Previous / Next, using `total`) instead of showing only the first 100.

- fe5dedc: `NotificationStrategy` gets an optional `team` field (`NotificationTeamDestination`): a versioned team address, a secret-free `describe`, `toRecipient` mapping the address onto `send()`'s `contact` and `userConfig`, an optional destination picker (`list`) and instructions. Strategies that declare it can serve team channels.
- fe5dedc: Charts, overviews and health checks no longer show a gap where older data was
  rolled up into hourly buckets. A window that reaches past the minute retention
  is answered in hours. A log pattern created by hand counts as new only once a
  line matched it. `backend-api` adds `withReadSnapshot`.
- fe5dedc: Deleting a log stream removes everything it owns, also the pattern variable
  numbers and data that another pod was still writing. Data left behind by earlier
  deletions is removed automatically. `backend-api` adds `lockParentRow`,
  `writeWhileParentExists` and `findOrphanedParentIds`.
- fe5dedc: Integration-test databases now apply plugin migrations exactly as the runtime does (`"public".` references stripped by the shared `prepareRuntimeMigrationsFolder`, now exported from `@checkstack/backend-api`), so a migration that only works at startup can no longer pass or fail differently in tests.
- fe5dedc: Connections that open their own TLS socket now honor Settings > Outbound network > Trusted certificates. Each of them gets a per-configuration option "Trust Checkstack's certificates" (default on, also for existing configurations through a config migration): the HTTP, PostgreSQL, MySQL, Redis and gRPC health checks, LDAP sign-in (`tlsOptions.trustCheckstackCertificates`) and the SMTP notification channel. With it on the connection trusts the system roots plus the Trusted certificates, read per connection so a change applies without a restart; a failing provider falls back to the system roots. The TLS health check is intentionally excluded.

  `@checkstack/backend-api` exports `resolveOutboundCaIf` and `withTrustCheckstackCertificates`. Config versions: HTTP 3 to 4, PostgreSQL 2 to 3, MySQL 2 to 3, Redis 2 to 3, gRPC 2 to 3, LDAP 5 to 6, SMTP 1 to 2. A new guard (`scripts/outbound-tls-trust-guard.test.ts`) fails when backend code builds TLS options without the resolver.

- fe5dedc: A failed run says what failed, where and why in plain words, also when an older release stored it. A run that could not connect names the address and the cause ("Could not connect to orders-db:5432: connection refused"), and a multi-step request names the step and the field ("Check out: status code 500, expected 200") instead of `steps.check_out.statusCode`.

  New: a collector can put result fields that depend on its settings in words (`describeResult`), and a strategy can say where it connects to (`describeTarget`, answered by `HealthCheckStrategyBase` for the usual field names). `getDetailedHistory` takes `latestFailureOf`: the newest run that did not pass of each listed check, in one read.

- fe5dedc: Add `createExternalFetch` to `@checkstack/backend-api`: a fetch for calls to the public internet that adds no Checkstack auth header, applies a configured egress proxy (falling back to the `HTTPS_PROXY` / `NO_PROXY` environment) and enforces a timeout. `egress-proxy-env` now also exports `noProxyExempts`.

  Fix the usage report leaking a service credential: it was sent through `coreServices.fetch`, which adds the internal service JWT `Authorization` header to the request to the public usage endpoint. It now goes through `createExternalFetch` with the proxy settings read from `@checkstack/outbound-proxy-common`.

- fe5dedc: Contribute opt-in usage reporting metrics (bucketed sizes, health checks by strategy, incidents opened, automation runs, AI tool calls by tool name) through `usageMetricsExtensionPoint`. `backend-api` gains `coreServices.platformInfo` and an unhandled-error listener the backend notifies on genuine 500s; the backend registers the platform info service. Everything is inert unless a platform admin opts in.

  State and scale: counters live in Postgres (usage-reporting-backend), written write-behind in batches; one report per cluster per day from a scheduled queue job.

  Only first-party identifiers leave the installation: counter keys, gauge labels, page ids and error fingerprints that name a third-party plugin are dropped or folded into `other` / `third_party` / `unknown`, error classes are reduced to an allowlist, and `platformInfo.listLoadedPlugins` now returns both backend and frontend plugin rows (`type`). The report schema is versioned (`usageReportSchemas`) so the ingest Worker keeps accepting older versions, `basic.version`, runtime and infrastructure fields are strictly validated, and the unmeasured `nodes` field is removed. The consent level can no longer be changed by an AI agent.

- fe5dedc: Script errors no longer show the temporary scratch path: `scrubScratchPaths` replaces it, `user.mjs` reads "your script", and a syntax error names its line and column.
- fe5dedc: Add generic verification codes as a platform service, `coreServices.verification`. A plugin issues a 6-digit code bound to the signed-in user, a purpose and a subject (`issue({ userId, purpose, subject, requester, action })` returns `{ challengeId, code, expiresAt, message }`), delivers it itself, and confirms what the user types (`confirm({ userId, purpose, challengeId, code })`). Codes are stored as a peppered HMAC in the new core `verification_challenges` table, expire (default 10 minutes), lock after `maxAttempts` wrong entries (spent atomically in Postgres), are single use, and a re-issue replaces the open code. Issue rate limits (5 per hour per user, 3 per hour per subject) live on the shared platform cache. Every outcome is written to the `verification_events` audit table; an hourly core job sweeps expired codes and events older than 90 days. `buildVerificationMessage` words the message so it names who asked.

  Harden internal JWT verification: internal tokens are now stamped with the `checkstack:internal` issuer, and verification rejects any token that carries an audience, a foreign issuer or no expiry. Tokens minted before the upgrade (no issuer) stay valid until they expire.

  `NotificationContactResolution`'s `user-config` variant gains `fallbackToEmail`, for strategies that can reach a user without the configured field.

- fe5dedc: A notification channel that knows who answered (a phone call placed to the recipient) can resolve an acknowledge handle without a chat-account link: `directAcknowledgeServiceRef` runs the stored action as the handle's recipient, with the same replay protection and access checks as a chat button click. `NotificationSendContext` now carries `notificationId` so a strategy can make its delivery idempotent.
- fe5dedc: The collector duplicate guard now also covers `updateConfiguration` (excluding the check being edited) and is atomic: collectors may implement `duplicateKey`, and create/update hold a transaction-scoped Postgres advisory lock per key around "check, then write", so two concurrent creates yield one `CONFLICT`. The `pattern-occurrence` collector keys on stream + pattern. No schema change.

  BREAKING CHANGES:

  - `healthcheck.updateConfiguration` now runs the same duplicate guard as create (excluding the check being edited): an update that would make a check duplicate another (log pattern alerts: same stream and pattern) fails with `CONFLICT`. Create and update are serialized per key, so two concurrent creates yield exactly one `CONFLICT`.

- fe5dedc: One alert per log pattern. Collectors may implement `checkDuplicate`; `validateConfiguration` reports it and `createConfiguration` / `createAndAssign` reject a duplicate with `CONFLICT` (editing is only covered by `validateConfiguration`). The new `logstream.listPatternAlerts` procedure looks up a pattern's alerts on the server as the caller, replacing the browser-side filter. The "Alert when this pattern appears" dialog shows and links an existing alert instead of the form, and the bell is hidden for users who cannot create a health check and manage a system. The guidance `logstream.log-pattern-alerts` mentions the duplicate check.

  BREAKING CHANGES:

  - `healthcheck.createConfiguration` and `healthcheck.createAndAssign` now reject a duplicate with `CONFLICT` when the collector reports one (for the log-pattern occurrence collector: a second alert on the same stream and pattern). API clients and scripts that created several identical alerts must handle the error or update the existing check.

- fe5dedc: One durable, cluster-wide deletion contract replaces five ad-hoc callback seams, and the hook contract gains versioning.

  The catalog now emits `catalog.system.deleted` (`catalogHooks.systemDeleted`) and `catalog.group.deleted` (`catalogHooks.groupDeleted`) from the `catalog-system` / `catalog-group` entity tombstones, so every delete path (admin API, GitOps, automation) is covered, once per cluster. Problems, triage, status pages, AI memories and maintenance subscribe with `onHook` in work-queue mode; every subscription is unsubscribed when its plugin is uninstalled. The catalog hook `catalog.environment.removed` is renamed `catalog.environment.deleted` to match its export name (`environmentDeleted`); deliveries queued under the old id are still drained into the same consumer groups.

  `Hook` gains optional `version`, `description` and `legacyIds` (`defineHook`). The event bus drains the queues of a hook's `legacyIds`. `core.plugins.ready` carries `{}` and `core.accessRules.registered` a serializable access-rule schema (both travel over a durable bus).

  The system hub: a source id must be the contributing plugin's id or start with `<pluginId>.` (verified at registration), and a source can return open `sections` (titled lists of generic rows, qualified by the contributing plugin) in `readSituation`, so a new domain shows its part of a system without a catalog change. `SystemSituation` gains `sections`.

  The dependency-direction guard allows platform packages to depend on `@checkstack/catalog-backend-api` for these hooks only (`PLATFORM_ALLOWED_DOMAIN_CONTRACTS`).

  BREAKING CHANGES:

  - Removed `problemsExtensionPoint.provideSystemDeletions`, `statusPageSystemDeletionExtensionPoint` (and `@checkstack/status-page-backend`'s `system-deletion` exports), `aiSystemScopeExtensionPoint.provideSystemDeletions` and `AiSystemDeletedListener`, and triage's directory `onSystemDeleted`. Subscribe to `catalogHooks.systemDeleted` instead.
  - The hook id `catalog.environment.removed` is now `catalog.environment.deleted`; subscribers import `catalogHooks.environmentDeleted` and need no change.
  - `EntityHandle.inStateSince` / `inStateForMs` take `{ id, field }`.

- fe5dedc: New WebSocket health check: `ws://` and `wss://` with headers, subprotocols and a bearer token; connection, message (send and expect a reply, `firstMessageMs`) and close (`closeCode`) items. Direct connections are pinned to the address the egress guard validated, which closes the DNS rebind gap; with `HTTP_PROXY` or `HTTPS_PROXY` the proxy is the egress boundary. `@checkstack/backend-api` now exports `resolveEgressProxy` from its main entry.

### Patch Changes

- fe5dedc: Security fix: procedures scoped by a parent (`instanceAccess.parentScope`, for example "incidents for system X") now enforce their own access rule. Before, anyone who could read the system could call `incident.getIncidentsForSystem` (and the maintenance, SLO, health, dependency, anomaly and acknowledge equivalents) without holding `incident.incident.read`.

  A call is now allowed when the caller holds the procedure's own rule (anonymous: in the Anonymous role) and has access to every parent, or, for users and applications, when a team grants them the matching action on every parent (a team that can read system S may read S's incidents; a team that can manage S may do manage-level things on S's attached data). The bulk (`recordKey`) variant applies the same check per record. The frontend gate (`resolveProcedureGate`, `useProcedureAccess`) and the AI tool visibility follow the same rule.

  Callers who relied on system access alone now need the feature rule or a team grant, for example health-check configuration and association reads on a system need `healthcheck.healthcheck.read`.

- fe5dedc: A contract procedure may reference another plugin's access rule (for example anomaly reading a health check configuration). The boot validator and the authorization middleware now qualify a rule by the plugin that owns it (`rule.pluginId`) instead of the contract's plugin, which fixed the "Contract validation failed" boot error for `anomaly.getAnomalyConfig`. Adds tests for the validator.
- fe5dedc: p95 latency is correct when many runs take the same time. One slow run in an hour of 1 ms runs used to raise p95 almost to the slow run's time, on charts and in automation conditions. Hours that are already stored keep their old value until they leave the time window.
- fe5dedc: One error that no code handled no longer stops all checks and notifications of an instance or a satellite. It is logged with its stack trace and counted in the metric `checkstack_process_unhandled_errors_total`. After a rejected promise or a broken connection the process keeps running. After any other error it shuts down in order and exits with code `1`, so a supervisor starts it again. Errors during the start still end the process.
- fe5dedc: Team grants and roles stay consistent. Two changes to one team's role at the
  same time leave one role, an object keeps one owner, a grant for a team that
  does not exist is refused, and `writeRelation`, `removeRelation` and
  `setObjectPublic` no longer accept `*` as an object id. The deletion of a user
  or a team reaches other plugins even if the instance stops right after: a team
  deletion is announced by the new `authGrantHooks.teamDeleted` hook.
- fe5dedc: System hub fixes for a team that owns a system without a global role, found in the 1.0 browser verification:

  - The Checks tab and the Overview's health-check card were empty for such a team although every call behind them succeeds: the hub's coarse read gate now also lets in a team grant on the system itself (what is attached to a system inherits read from it), while each query keeps its exact per-procedure gate.
  - `useProcedureAccess` (and so `useGatedQuery`) gates a call of a `listFilter` list like the backend does: the global rule or a team grant giving a readable object of the type. It treated the call as open and fired a guaranteed 403 (the Automations probe for a team with no automation). New `resolveCallGate` in `@checkstack/common`; the test personas use it too.
  - A `parentRecord` read (`getMaintenanceWindowsForRange`) no longer answers 403 to a team that owns the system when the result is simply empty; it is forbidden only when the caller has no grant of the parent type at all.
  - The health-check overview and its card gate their environment and maintenance-window lookups on the caller's access and name a system's own environments without the global environment rule.
  - The system rail lists a status page once per label instead of once per widget ("Test on Test" five times, "5 status page components").

- fe5dedc: Every network check now refuses cloud-metadata and link-local addresses and connects to the address it checked. TLS still verifies the configured name.

  A gRPC check with an IPv6 address now connects to the configured port.

  A check whose target is only a link-local or cloud-metadata address now fails. IPv6 unique-local hosts and private IPv4 work as before, and so does a DNS name server on port 53 at a link-local address.

- fe5dedc: A plugin that calls a helper such as `defineHook`, `defineAccessRule` or `createExtensionPoint` without its `plugin` now gets an error that names the function and the missing argument (CSP317), instead of "undefined is not an object". A helper package of your own can report it the same way with `declaringPluginId`.

  `resolveApiVersion` is no longer part of the plugin API: only the host calls it, so it moved to `@checkstack/common/host`. A plugin states its version as `apiVersion` in its metadata.

- fe5dedc: Docs now match the code, and the AI docs index reflects them: the GitOps pages list the registered kinds (Environment, Group and Automation, no `View`) and no longer claim webhook-triggered sync; the script sandbox page names `fail` as the default `onUnavailable`, describes the metadata block as a default-on toggle and lists every rootless egress host requirement; the Docker, Docker Compose and Kubernetes installation guides carry the seccomp profile and `/proc` unmask the sandbox needs; the first health check guide quotes the real default thresholds (degraded after 2 failed runs, unhealthy after 5); the status page and AI propose/apply pages describe the one status rule and readable confirm cards.

  The sandbox no longer offers the rootless egress path on a host without `/dev/net/tun` (Docker's default), so an allow-listed script run reports the unenforceable layer instead of failing at spawn.

- fe5dedc: A public status page shows one overall verdict. The page header and the banner widget now use the same rollup (`rollupOverallStatus`) and the same words, and a page with a banner widget no longer shows a second, different banner above it (it said "Major outage" over "Partial system outage").

  Messages that tell you where a page is now name real settings pages: the API reference and the OpenAPI description point to Settings > Teams and access > Applications, the sandbox readiness hint to Settings > Script packages > Sandbox. `check:docs-ui-paths` now also checks such locations in source text. The docs index reflects the updated status page and UI guard docs.

- fe5dedc: A new plugin always gets one copy of what it shares with the platform.

  `react`, `react-dom`, `react-router` and `@tanstack/react-query` are peer dependencies with a caret range now, instead of dependencies pinned to one version. A plugin that installed a newer React 19 got a second copy, and its first test failed with "Invalid hook call". The `@orpc/*` and `better-auth` packages are pinned to the exact version the platform is tested with, so a new release of one of them cannot break new plugins.

  For plugin authors: scaffolded plugins need no change. A package that imported React without declaring it has to add it to its own dependencies.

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

- fe5dedc: A list on the unversioned REST path, such as `GET /rest/incident/listIncidents?limit=10`, returns the number of items that `limit` asks for, as it did in 0.x. It returned the whole list. A `limit` that is not a positive whole number is refused.
- fe5dedc: `RpcContext.responseHeaders` is now populated for `/api/*` and `/rest/*` calls and merged onto the response, as its documentation always described. Each `set-cookie` is appended separately. As a result, the correlation id echo (`x-correlation-id`) now reaches clients too.
- fe5dedc: Messages no longer show a record's id. Errors, dry-run summaries and confirm cards say the record's name where it is at hand, and else say it without the id ("This system no longer exists."). The id stays in the error's `data` or `cause` and in log lines.

  - `notFound({ what, id })` now reads "This <what> no longer exists." and carries `data: { id }`.
  - A dependency that would close a circle reports the systems as `data.systemIds` (`DependencyCycleErrorDataSchema`) instead of inside the message.
  - A maintenance window that an automation creates without a title is named after its system.
  - New: `noLongerExistsText({ thing })` in `@checkstack/common`.

- fe5dedc: A health-check run recorded before the run-explanation feature now reads by its real log pattern, not "Pattern occurrence #1".

  A pattern-occurrence or pattern-metric result that predates the `pattern` evidence field is named from the check's CURRENT config: `CollectorStrategy.describeInstance` falls back to a config-resolved text (`instanceText`), and the platform resolves it in ONE batched lookup per collector (`CollectorStrategy.resolveInstanceText`) for the whole run page, so an old run is never an N+1. A configured instance that was since removed keeps its numbered name.

- bbd7a96: Update `ws` to 8.23.4 and `hono` to 4.13.26, which fix known vulnerabilities.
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

- fe5dedc: A plugin installed from npm typechecks the `@checkstack/*` sources it depends on. The `@types/*` packages those sources import (`pg`, `semver`, `sanitize-html`, `tdigest`, `handlebars`, `inquirer`, `ssh2`, `nodemailer`) are now dependencies instead of devDependencies, and `@checkstack/tsconfig` ships the `vite-env.d.ts` its frontend config references.
- fe5dedc: User-facing text uses American English throughout (canceled, color, behavior, labeled, catalog). Stored status values keep their spelling.
- fe5dedc: Migrate every call site to the one-object queue and cache signatures (`queue.enqueue({ data, options })`, `consume({ consumer, options })`, `scheduleRecurring({ data, options })`, `cancelRecurring({ jobId })`, `cache.get({ key })` / `set({ key, value, ttlMs })`, `CachedScope.wrap({ key, loader })`, `invalidate({ key })`, `invalidatePrefix({ prefix })`, `onError({ op, error })`) and the matching test fakes. No behaviour change.
- fe5dedc: Harden regular expressions against polynomial ReDoS (CodeQL js/polynomial-redos). Every regex that could backtrack super-linearly on long user or external input (chat titles, template spans, filter expressions, markdown links and tags, email checks, GitHub `Link` headers, YAML comment lines, syslog and log-number parsing, update messages, stack frames, RCON status lines, Telegram markdown, base64 padding and slugs) is rewritten as an equivalent linear regex or a small scanner. Results are unchanged for the input each call site receives; each rewrite is pinned against the original regex by differential tests and guarded by a timing test on a long adversarial input.

  `@checkstack/common` adds `trimChars`, `trimCharsStart`, `trimCharsEnd` (linear trimming of a character set) and `replaceMarkdownLinks` (a linear `[label](target)` replacer). `@checkstack/usage-reporting-common` adds linear stack-frame helpers (`lineColumnTailStart`, `lastLineTerminatorBefore`, `isRegexWhitespace`, `isLineTerminator`).

- fe5dedc: Fix the rootless script-sandbox egress path (slirp4netns). The launcher deadlocked on its FIFO handshake, so every allowlisted script run on a rootless host hung until its timeout; and once past that, `nft` could not load the egress filter inside the bwrap sandbox (bwrap runs the command in a nested user namespace without CAP_NET_ADMIN over the network namespace), so the run would have failed closed anyway. The launcher now creates the user + network namespace itself with `unshare --map-root-user`, loads the filter there as its root, brings up `tap0`, then execs `bwrap --share-net`, which drops all capabilities and keeps the supervisor uid, so the script cannot flush the filter. The rootless path is only offered when `nft` is on PATH.
- fe5dedc: Script error messages are cleaned of the server's scratch path with a linear scan instead of a regex, so text that repeats `checkstack-script-` can no longer make the cleanup slow (CodeQL polynomial ReDoS).
- fe5dedc: Updates dependencies with known security problems: mysql2, sanitize-html, cron-parser, Module Federation and several build tools. Saved schedules keep their times.

  `@checkstack/queue-api` has a new `parseCron({ cronPattern, after, timezone })`, so plugins read cron patterns the same way as the platform.

- fe5dedc: The same sentence reads the same everywhere.

  - Questions: "Delete Payments?", what is lost, "This cannot be undone.", and a button that repeats the verb. Delete, Remove, Revoke and Disconnect are used for what they mean.
  - "Could not load the systems.", "Enter a name.", "Choose a system.", "Changes saved.", "Team created." and "Could not delete the team" have one form each.
  - "New" opens an editor, "Create" saves it, "Add" puts an existing thing on a list. An editor is titled with the name of the thing it edits.
  - A missing value is a dash everywhere, with "No value" for screen readers.
  - Error messages end with a full stop, and all text is American English.

- fe5dedc: The GitOps pages are easier to read.

  - The Sync status tab is one list. It opens on items whose file is no longer in Git, with "Keep in Checkstack" and "Delete".
  - A new provider asks for its type instead of choosing one, `?type=` opens the form of one type, and Save also waits for unfinished lines of a list.
  - The Kind registry is now called "GitOps file reference" (same address) and is linked from the GitOps page.
  - What a file in Git owns says "Managed in Git" everywhere, with a link to the file. `GIT_MANAGED_LABEL` and `GIT_MANAGED_REASON` hold the wording.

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
  - @checkstack/common@1.0.0
  - @checkstack/signal-common@1.0.0
  - @checkstack/cache-api@1.0.0
  - @checkstack/queue-api@1.0.0
  - @checkstack/template-engine@1.0.0

## 0.38.0

### Minor Changes

- 8b8bc53: Add ratio checks to the Metric Window collector. Set an optional `denominatorMetricName` (with `denominatorLabelFilters`, `numeratorField`, `denominatorField` and `minDenominator`) to divide one selection by another over the same whole-minute window, for error rates (5xx / all requests), saturation (backends / max connections) and mean latency (histogram `_sum` / `_count`). Counter increases stay reset-aware on both sides. New result fields: `ratio` (anomaly-enabled, lower is better), `ratioEvaluated`, `denominatorValue` and `denominatorSampleCount`. A ratio whose denominator has no samples, is 0, or is below `minDenominator` is skipped (`ratio` 0, `ratioEvaluated` false), so low traffic does not page.

  Collectors can now implement an optional `validateConfig` hook for rules that need live data. `validateConfiguration` (and so `healthcheck.propose`) runs it after the schema parse; the Metric Window collector uses it to reject `increase` / `ratePerSecond` on a gauge with a clear fix. The check editor offers the denominator with the same searchable metric and label pickers as the numerator, and the metric-stream plugin contributes AI guidance on building ratio checks and on the "no data reads as 0" trap.

  BREAKING CHANGE: `MetricWindowCollector`'s constructor takes an options object (`new MetricWindowCollector({ now, lookupMetricType })`) instead of a positional clock.

### Patch Changes

- @checkstack/healthcheck-common@1.22.1

## 0.37.1

### Patch Changes

- Updated dependencies [4df3788]
  - @checkstack/healthcheck-common@1.22.0

## 0.37.0

### Minor Changes

- 49cf0c7: Contract-level AI exposure foundation. `@checkstack/common` adds `AiProcedureExposure` / `AiToolEffectKind` / `AiTransport`, the optional `ai` field on `ProcedureMetadata`, and the pure helpers `resolveAiToolPlaceholders`, `extractAiToolPlaceholders`, `isAiExposureRequired`, `auditProcedureAiExposure` and `auditContractAiExposure`. `@checkstack/backend-api` adds the `coreServices.contractRegistry` service (`getContracts()` returns the live plugin contract map, `onChange(listener)` returns an unsubscribe) which `@checkstack/backend` implements over the plugin manager's contract registry and notifies on runtime plugin registration and removal. A new CI guard `bun run check:ai-exposure` requires every public, authenticated or user procedure to declare `ai`.
- 49cf0c7: Add the `listKey` pre-handler hook `context.listAccess[listKey].filterReadableIds({ ids })` and the `fillReadablePage` helper. The hook runs the exact per-id read decision the `listKey` post-filter makes (the post-filter now calls the same internal helper, so enforcement is unchanged and still runs on the final output). `fillReadablePage` pages an ordered source until `limit` readable rows are collected, with a scan cap, so a limited list no longer returns fewer rows to team-scoped callers.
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

### Patch Changes

- 49cf0c7: Add `toInputJsonSchema` (zod input mode; `toJsonSchema` gains an optional `io`). AI tool input schemas (serializer, MCP `tools/list`, the `check:ai-surface` guard) now use it, so fields with a `.default()` are no longer advertised as required and strict MCP clients can omit them. Output schemas are unchanged. The `check:ai-surface` guard now also rejects chat-only approval wording in tool descriptions.
- 4a4dce4: Fix every external notification channel (Discord, email, Slack, ...) failing with "Service 'notification' is not allowed to call this endpoint".

  The service allowlist added to `AuthApi.getUserById` left out the `notification` plugin, which resolves the recipient before each external delivery, `sendTransactional`, and the per-channel test send. `notification` is now on the allowlist. The scope matcher is extracted into `isServiceAllowedByScope` in `@checkstack/backend-api`, and notification-backend pins its access with a test against the real contract, since mocked RPC clients bypass the middleware check.

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
  - @checkstack/common@0.25.0
  - @checkstack/healthcheck-common@1.21.0
  - @checkstack/cache-api@0.3.23
  - @checkstack/queue-api@0.4.3
  - @checkstack/signal-common@0.3.4
  - @checkstack/template-engine@0.5.1

## 0.36.0

### Minor Changes

- b946952: Hide team-private objects from anonymous visitors on every read path. No configuration changes are needed.

  Before, an anonymous caller was decided by the `anonymous` role's global rule alone, so a team-private system, health check, SLO, or group was visible to logged-out visitors whenever that role held the read rule. Anonymous callers hold no team grants, so they now see an object only when the role holds the rule AND the object is not private. Public (non-private) objects stay visible exactly as before, and public status pages are unaffected.

  - `backend-api`: new `AuthService.filterPublicObjectIds({ objectType, objectIds })` returns the ids without the privacy marker (order preserved, fails closed). The RPC middleware applies it to every anonymous `idParam`, `listKey`, `recordKey`, and `parentScope` check. Custom `AuthService` implementations (test fakes) must add the method.
  - `auth-common`: new service-only `listPrivateObjectIds({ objectType })` procedure and the `privateObjectIdsCacheKey` shared cache key.
  - `auth-backend`: serves `listPrivateObjectIds` cache-first on the shared platform cache and invalidates the per-type entry on `setObjectPublic`, a private `setOwner`, and `deleteObjectRelations`.
  - `backend`: the auth client reads the per-type private-id set from the shared cache and falls back to the S2S call on a miss.
  - `catalog-common` (`filterCatalogIdsForCaller`), `command-backend` (command palette search), `slo-backend` (cross-system SLO lists), and `healthcheck-backend` (`getHistory` / `getRunStats`): their anonymous fallbacks now hide private objects too.

  State and scale: the source of truth is the shared `relation_tuple` table; the per-type private-id set is cached only on the shared platform cache (60s TTL safety net) and invalidated cluster-wide on every privacy write, so every pod returns the same answer.

- b946952: Harden the SSH, PostgreSQL, MySQL, and Container health-check transports. Every new option is optional and defaults to the previous behavior, so stored check configs keep working unchanged.

  - **SSH**: new optional `hostKeyFingerprint` (`SHA256:...` as printed by `ssh-keygen -lf`, or an MD5 hex fingerprint). When set, a server presenting a different host key fails the run with a clear host-key verification error (a transport failure). Command stdout/stderr are now buffered up to 1 MiB each; larger output is truncated with a `[output truncated ...]` marker while the exit code is kept. The SSH connection is destroyed when the handshake fails or the run times out.
  - **PostgreSQL**: new optional `sslRejectUnauthorized` (default `false`, the previous behavior) and `sslCa` (PEM). Queries are bounded by a server-side `statement_timeout` and a client `query_timeout` equal to the check timeout, and the connection is closed when the run times out or the connect fails.
  - **MySQL**: new optional `ssl` (default off), `sslRejectUnauthorized` (default `false`), and `sslCa`. Queries carry a per-query timeout equal to the check timeout, and the connection is closed when the run times out.
  - **Container**: runtime API responses are capped at 5 MiB before JSON parsing (a larger response is a transport failure). New opt-in operator env var `CHECKSTACK_CONTAINER_SOCKET_ALLOWLIST` (comma-separated absolute socket paths) restricts which unix sockets checks may use; unset keeps the previous behavior.
  - **Execution engine**: the hard-timeout timer is now cleared as soon as a run settles, the run aborts an `AbortSignal` on timeout, and a client whose build completes after the timeout is closed instead of leaked.
  - **backend-api**: `HealthCheckStrategy.createClient` accepts an optional second argument `{ signal?: AbortSignal }` (`HealthCheckClientOptions`), and `CollectorStrategy.execute` receives an optional `signal`. Both are optional, so existing strategies and collectors compile and behave unchanged.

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

- b946952: Remediate fixable dependency vulnerabilities and two CodeQL findings.

  - Bump `better-auth` and `@better-auth/*` to the 1.7.x line containing the fix for GHSA-r4xp-prcw-77qf, plus `react-router`, `hono`, `fast-xml-parser`, `tar` (v8), `happy-dom` (v21) and `minimatch` (v11). New or raised security overrides: `cross-spawn`, `glob`, `ws`, `minimatch`.
  - Better Auth 1.7.3+ reverted the 1.7.0-1.7.2 account `issuer` schema. `auth-backend` migration `0013` follows the upstream upgrade guide: it drops the `(issuer, account_id)` unique index, makes `issuer` nullable (kept for rolling-deploy safety), and adds a `(provider_id, account_id)` unique index. No user action is needed; the migration runs automatically on startup.
  - The plugin tarball reader moved to the tar 8 `entries()` API, which also caps the decompression ratio of uploaded tarballs.
  - The OAuth `state` signing key is now derived from the deployment secret with HKDF. OAuth connect flows that are in flight during the upgrade (10 minute window) must be restarted.
  - Auth settings change detection compares the serialized settings directly instead of hashing them.

- b946952: Re-enter stored secrets when a health check's destination changes.

  Config fields that define where a probe connects or sends credentials can now carry `x-destination` metadata (`isDestinationSchema` in `@checkstack/backend-api`). The HTTP (`proxyUrl`, request collector `url`), Jenkins (`baseUrl`), MySQL, PostgreSQL, Redis, SNMP, RCON, and SSH (`host`, `port`) strategies mark theirs.

  `updateConfiguration` now rejects, with `FORBIDDEN` and a "Re-enter <secret> when changing <destination>" message, an edit that changes a destination field while keeping a stored secret (blank = keep existing, or an unchanged secret reference), unless the caller holds the global `healthcheck.healthcheck.manage` rule, holds `secrets.secret.use.manage`, or is a service. Previously a team-scoped manager could point a check at a new host and the platform would send the stored credential there. Re-entering or clearing the secret passes, and edits that change no destination are unaffected. The rule is documented on the procedure's `accessNote`.

- b946952: Close the DNS-rebinding window in `createGuardedFetch`. No configuration changes are needed.

  - `backend-api`: `createGuardedFetch` now sends each request through a pinned `node:http`/`node:https` transport by default. The host is resolved once, every returned address is validated against the deny list (including IPv6 spellings of a denied IPv4 address), and the connection is made to exactly that validated address, so a short-TTL name can no longer pass the check and then connect to `169.254.169.254` or loopback. The hostname is kept for the `Host` header, TLS SNI and certificate verification, and the returned `Response` behaves like `fetch` (all headers incl. multiple `set-cookie`, streaming body, gzip/deflate/br/zstd decoding, abort via `signal`, redirects re-validated per hop). When an `HTTP_PROXY`/`HTTPS_PROXY` environment proxy applies to the target (and `NO_PROXY` does not exempt it), the request keeps going through `fetch` so proxied deployments keep working. New helper `resolveAndValidateAddresses` returns every validated address for a host.
  - `satellite`: the Prometheus pull executor uses the pinned transport in production (previously it always passed the global `fetch`).
  - `integration-webhook-backend`: the "Send Webhook" automation action uses the pinned transport in production (previously it always passed the global `fetch`).

  HTTP health checks intentionally stay on native `fetch` (HTTP/2 and timing), so a narrow DNS-rebind window remains for health checks only.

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

- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [f99ca21]
  - @checkstack/healthcheck-common@1.20.0
  - @checkstack/common@0.24.1
  - @checkstack/template-engine@0.5.0
  - @checkstack/cache-api@0.3.22
  - @checkstack/queue-api@0.4.2
  - @checkstack/signal-common@0.3.3

## 0.35.4

### Patch Changes

- 34f82c1: Security: remediate all fixable vulnerabilities flagged by the daily scan (#519).

  Lock-file refresh within existing curated ranges clears most findings (vite, undici, sharp, dompurify, fast-uri, brace-expansion, smol-toml, source-map-js, postcss-selector-parser, shell-quote, handlebars, @grpc/grpc-js, hono, storybook, sanitize-html). One curated range change: `nodemailer` 9 → 10 in `@checkstack/notification-smtp-backend` (all fixes for its 5 advisories live on the 10.x line; the plugin only uses `createTransport`/`Transporter`, verified against 10.1.7). Range floors re-pinned to the resolved minimums by `bun update -r`. Trivy fs scan now reports zero fixable findings.

## 0.35.3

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

- b8a00da: Fix the notification strategy access rule id mismatch. The registry checked `{ownerPluginId}.strategy.{id}.use` while the emitted rule carried the unqualified id `strategy.{id}.manage`, so the two never matched. Both now derive from the same `AccessRule` object and use the qualified id `{ownerPluginId}.strategy.{id}.manage`, which also makes the rule rows participicate in the plugin-deregistered cleanup sweep. `getStrategiesForUser` additionally honours the `"*"` admin wildcard.

## 0.35.2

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
  - @checkstack/healthcheck-common@1.19.3

## 0.35.1

### Patch Changes

- @checkstack/healthcheck-common@1.19.2

## 0.35.0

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
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0
  - @checkstack/healthcheck-common@1.19.1
  - @checkstack/cache-api@0.3.21
  - @checkstack/queue-api@0.4.1
  - @checkstack/signal-common@0.3.2
  - @checkstack/template-engine@0.4.13

## 0.34.1

### Patch Changes

- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
  - @checkstack/healthcheck-common@1.19.0

## 0.34.0

### Minor Changes

- 6c8b36b: Promote the SSRF-guarded, redirect-revalidating fetch into backend-api as
  `createGuardedFetch` / `GuardedFetchError`: scheme allow-list, host validation
  on EVERY redirect hop, spec-correct redirect semantics (301/302/303 downgrade
  to GET and drop the body; 307/308 preserve the method and refuse
  non-replayable stream bodies), and `maxRedirects: 0` returning the 3xx as-is
  for callers that must not follow.

  The Prometheus scrape executor now uses it: previously the scraper validated
  only the ORIGINAL host and then followed redirects blindly, so a compliant
  target could redirect a scrape to an internal address; every hop is now
  re-validated. (The AI probe-url tool and the notification egress validator
  deliberately keep their own guards - both are STRICTER than the shared
  default: probe-url blocks all private ranges and metadata hostnames by name,
  notification egress fails closed on any redirect.)

  Credential headers (`authorization`, `proxy-authorization`, `cookie`) are now
  stripped from the forwarded request when a redirect crosses to a different
  origin (scheme, host, or port), matching browser / undici behavior. Previously
  the manual follower re-sent every request header verbatim, so a redirecting
  target (e.g. a Prometheus scrape endpoint) could replay the configured bearer
  to another host. Same-origin redirects keep the credentials.

- 6c8b36b: Promote the t-digest percentile helpers from healthcheck-backend into
  backend-api (`createTDigest`, `serializeTDigest`, `deserializeTDigest`,
  `mergeTDigestStates`, `percentileFromState`, ...), so any plugin can maintain
  mergeable percentile sketches; tracestream's per-operation p95 buckets are the
  first new consumer. healthcheck-backend now imports the shared module (the
  local copy is removed, no behavior change).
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

### Patch Changes

- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
  - @checkstack/healthcheck-common@1.18.0
  - @checkstack/queue-api@0.4.0
  - @checkstack/common@0.23.0
  - @checkstack/cache-api@0.3.20
  - @checkstack/signal-common@0.3.1
  - @checkstack/template-engine@0.4.12

## 0.33.0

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

- Updated dependencies [a74fa01]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
  - @checkstack/healthcheck-common@1.17.0
  - @checkstack/signal-common@0.3.0
  - @checkstack/cache-api@0.3.19
  - @checkstack/common@0.22.0
  - @checkstack/queue-api@0.3.19
  - @checkstack/template-engine@0.4.11

## 0.32.1

### Patch Changes

- @checkstack/healthcheck-common@1.16.2

## 0.32.0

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

- @checkstack/healthcheck-common@1.16.1

## 0.31.1

### Patch Changes

- 43e4484: Add a database query profiler to the OpenTelemetry/Prometheus metrics layer.

  Two new scoped-db duration histograms answer "how long do queries take, and how long is a connection held", labelled by BOUNDED attributes only:

  - `checkstack.db.query.duration` (`schema`, `operation`) — wall-clock of a standalone scoped query (`BEGIN` + `SET LOCAL search_path` + query + `COMMIT`), recorded at the scoped-db proxy seam for every `.then`/`.execute`/`$count` path.
  - `checkstack.db.transaction.duration` (`schema`) — connection-hold time of a `withScopedTransaction` batch, the guard against a batch pinning a pooled connection (e.g. slow non-DB work wrapped in a transaction).

  For the per-statement drill-down (which exact SQL is hot, not just which operation kind), the host optionally exports Postgres' `pg_stat_statements` view: `checkstack.db.statements.{calls,exec_time_ms,rows}` counters plus a `mean_exec_time_ms` gauge, bounded to the top-N statements by total execution time (`CHECKSTACK_DB_STATEMENTS_TOP_N`, default 25). It is self-disabling: when metrics are enabled the backend probes the connected database once and, if `pg_stat_statements` is not active (extension absent or the role cannot read the view), registers nothing and logs a single info line — a clean no-op with zero cost. The whole layer remains off unless `CHECKSTACK_METRICS_ENABLED` is set.

  The `@checkstack/ai-backend` bump is the regenerated docs search index reflecting the expanded observability page.

- 43e4484: Link the "Checkstack" wordmark in email notification footers to
  https://checkstack.dev.

  The footer text ("This is an automated notification from Checkstack.") now
  renders "Checkstack" as a link to the public site. The footer string is still
  HTML-escaped first and only the trusted anchor is injected, so a custom footer
  cannot introduce markup; a custom footer that does not mention "Checkstack" is
  left untouched.

- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
  - @checkstack/healthcheck-common@1.16.0

## 0.31.0

### Minor Changes

- f93ee7a: Fuse authorization into the RPC call so a frontend gate can't drift from - or be
  forgotten alongside - the procedure it guards. This is the structural endpoint of
  the contract-derived gating work: instead of pairing `client.X.useMutation()` with
  a separate `useProcedureAccess(X)`, the gate is welded to the call.

  - `useGatedMutation` / `useGatedQuery` (`@checkstack/frontend-api`): the plugin
    client's mutation/query hooks now have gate-fused variants that derive the
    authorization verdict from the SAME contract procedure and input the call uses
    and return it as `{ allowed, accessLoading }` on the result. A control cannot
    obtain `mutate` without the verdict, and a gated query stays disabled until the
    caller is authorized (no guaranteed-403 fetch). The id a mutation gates on is
    passed as `gateInput` (e.g. `{ id }`), the same id `mutate` will send.
  - `accessApi.useSurfaceAccess(procedure)` (`@checkstack/auth-frontend`): the
    coarse "can the user reach this management surface" gate, DERIVED from a
    representative procedure of the page (its access rule + object/parent type from
    the contract) instead of hand-passed `objectType`/`parentType` that can drift.
    Generalizes the hand-authored `useCanAccessType` surface gate.
  - Runtime gating-drift detector (`@checkstack/backend-api`): the auth middleware
    logs, in dev/e2e only (no-op in production), when a real user is denied a
    global-only gate - a candidate for the "shown-but-denied" drift class. A
    belt-and-suspenders net for hand-rolled/dynamic call paths the fused hooks
    don't cover.

  The automation editor is the reference surface: its create/update gates are fused
  directly into the create/update mutations, so there is no separate gate hook to
  keep in sync, and its surface gate uses `useSurfaceAccess`. The run-detail page's
  "Cancel run" control is also fused onto
  `cancelRun` - a real drift fix: it previously gated on a bare
  `useAccess(automation.manage)` (the GLOBAL rule), so a team-scoped manager with a
  grant on the automation but no global rule saw no Cancel button even though the
  `parentScope`d backend would authorize them; the fused gate derives the verdict
  from the page's `automationId`, so they now see it. A
  `checkstack/prefer-gated-mutation` lint rule (dev tooling, scoped, `warn`) nudges
  raw `.useMutation()` toward the fused variant so fusion is the default and raw
  mutations become the deliberate, greppable exception (the remaining raw automation
  mutations - per-row toggle/delete gated via `useResourceAccess`, and the
  stateless `renderTemplate` utility - carry a documented suppression).

  No behavior change for existing call sites: `useMutation` / `useQuery` /
  `useCanAccessType` are unchanged and remain for per-row arrays, non-procedure
  gates, and compound controls.

- d0eddc9: Cut the per-tick database work of the health-check executor by batching
  scoped-database queries, and fix a dashboard "Recent activity" rendering bug.

  The scoped-database proxy has to wrap every standalone query in its own
  transaction so `SET LOCAL search_path` applies to it, which means a hot path
  issuing many sequential queries pays the `BEGIN` / `SET LOCAL` / `COMMIT`
  round-trips once per query and checks a connection out that many times. Two
  changes remove most of that overhead on the health-check path:

  - **New `withScopedTransaction` helper (`@checkstack/backend-api`).** A reusable
    primitive for running several scoped queries under a SINGLE `SET LOCAL
search_path` transaction, plus `ScopedTransaction` / `ScopedQueryRunner`
    types so a helper can accept either the scoped db or a transaction handle.
    Use it on any scoped-db hot path that issues 2+ queries in sequence.
  - **`getSystemHealthStatus` is now batched.** It was a `1 + N` read fan-out (one
    associations query, then one run-window query per enabled check) run as `1 +
N` separate proxy transactions. It now runs as ONE transaction. This is the
    hottest read on the platform - each check tick reads it several times, and the
    dashboard, RPC router, and AI system-signals all call it - so the reduction in
    transaction volume and connection churn is broad. The reads are also now a
    single consistent snapshot.
  - **The executor's run + aggregate writes are batched.** Each persisted run
    previously issued the run `INSERT`, the aggregate `SELECT`, and the aggregate
    `UPSERT` as three separate proxy transactions; they now run in one
    transaction and commit atomically (the run and the aggregate it feeds can no
    longer be persisted apart).

  Behaviour is unchanged: the derived health status, transition detection, and
  signals are identical; only the number of database transactions per tick drops.

  Also fixes a dashboard bug where the "Recent activity" feed generated React keys
  from `configurationName` plus a millisecond timestamp, so results from different
  systems sharing a check name that completed in the same millisecond collided on
  one key and React mis-reconciled the list (visually duplicated/omitted entries).
  Keys are now derived from the system, configuration, and environment ids.

- d0eddc9: Add opt-in OpenTelemetry metrics with a Prometheus exporter so a performance
  investigation can be grounded in real numbers from a running instance instead of
  guesses.

  The layer is **off by default and free when off**: the instruments are OTel
  no-ops until a `MeterProvider` is registered, so the hot paths pay nothing until
  you opt in.

  - **`@checkstack/backend-api` gains an `instrumentation` module** exporting lazy,
    memoized instrument accessors any plugin can record through:
    `dbTransactionsCounter`, `dbQueriesCounter`, `healthcheckExecutionHistogram`,
    `healthcheckPhaseHistogram`, `queueEnqueuedCounter`, `queueProcessedCounter`.
    Each looks up its instrument once and is a no-op until the host registers a
    provider, so callers can record unconditionally.
  - **`@checkstack/backend` owns the SDK bootstrap.** `startMetrics()` registers a
    global `MeterProvider` + Prometheus exporter when `CHECKSTACK_METRICS_ENABLED`
    is set (host `127.0.0.1`, port `9464` by default, both overridable via
    `CHECKSTACK_METRICS_HOST` / `CHECKSTACK_METRICS_PORT`). The exporter runs its
    OWN HTTP server, NOT a route on the app, so it carries no app-auth surface. It
    also registers host-owned observable instruments:
    `checkstack.db.pool.connections` (admin/lock pool active/idle/waiting) and
    `checkstack.runtime.event_loop_delay` (setInterval-drift histogram = JS-thread
    block time).
  - **The scoped-DB proxy records DB transactions/queries per plugin schema**, so
    `db_transactions_total` minus `db_queries_total` per schema is exactly the
    number of batched transactions - a live check that `withScopedTransaction`
    batching is taking effect.
  - **The health-check executor records execution + per-phase histograms**
    (`connect`, `wait`, ...) so a high `connect` p95 with a low `wait` points at
    connection establishment rather than a slow target or a CPU-bound platform.
  - **The in-memory queue records enqueued/processed counters** per queue and
    status.

  No behaviour changes when disabled. Enable with `CHECKSTACK_METRICS_ENABLED=1`
  and scrape `http://127.0.0.1:9464/metrics`. See the backend observability guide
  for the full metric list and interpretation.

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

- d0eddc9: Rework health-check scheduling to one recurring job per
  `(configuration, system, environment)` slice and add a slow-check bulkhead so a
  slow or unreachable check can no longer starve the healthy ones.

  Previously a single recurring job per `(configuration, system)` fanned out over
  every environment sequentially inside one tick, so the job held a concurrency
  slot for the sum of all its environments, and a slow environment stalled its
  siblings. Now each environment slice is its own recurring job that holds a slot
  only for its own probe. A convergence reconciler (k8s-controller style) derives
  the desired per-env job set from Postgres + catalog membership and converges the
  queue toward it (schedule missing, cancel orphans, reschedule interval changes),
  so it is self-healing across pods and stays correct as catalog membership
  changes. It runs at boot, and system-scoped after an assignment or GitOps
  change. `run_now` enqueues one one-off job per effective environment.

  The system rollup (the bare `<systemId>` health entity every badge, SLO rule and
  dependency map reads) is recomputed by an event-driven, debounced consumer that
  subscribes to per-environment health changes and recomputes once per system per
  window, instead of inline on every tick. Notifications stay owned by the
  per-environment runs, so the rollup notification is structurally deduplicated.

  The bulkhead classifies each slice's recent runs: a slice whose last K runs were
  slow transport failures (held its slot ~the full timeout) is admitted to a
  capped, pod-local lane (single-flight per slice) and probed with a timeout shrunk
  toward its own healthy-latency baseline, or DEFERRED (recording nothing, freeing
  the slot) when the lane is full or a prior run is still in flight. The adaptive
  timeout has four deadlock guardrails: no baseline means no shrink, the baseline
  uses only healthy runs, every Nth suspect run re-probes at the full timeout, and
  an absolute floor. A healthy slice is never gated and always runs at the full
  timeout. A new `checkstack.healthcheck.deferred{reason}` counter records
  bulkhead deferrals.

  Measured with the scale harness (240 checks, 20% unreachable, concurrency 10, 5s
  timeout, 35s): with the bulkhead off the queue backlog climbs unbounded to 774
  while 60 slow checks pin slots; with it on the backlog stays bounded (drains to
  0), completions roughly triple (288 → 862), and slot-pinning timeouts drop
  (60 → 12) as 207 suspect runs are deferred.

  `@checkstack/test-utils-backend` gains a `withTransactionMock` helper that adds a
  `.transaction(cb)` passthrough to a mock database, so tests can exercise code
  that batches reads/writes through `withScopedTransaction`.

  BREAKING CHANGE: the internal `HealthCheckJobPayload` now requires an
  `environmentId` field and recurring health-check job IDs are per-environment
  (`healthcheck:<config>:<system>[:<env>]`). This is an internal queue contract
  with no external package API surface; on upgrade the reconciler cancels the
  old-format jobs and schedules the per-environment set at boot.

- Updated dependencies [8aae4e2]
- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [8aae4e2]
- Updated dependencies [f93ee7a]
  - @checkstack/healthcheck-common@1.15.0
  - @checkstack/common@0.22.0
  - @checkstack/cache-api@0.3.19
  - @checkstack/queue-api@0.3.19
  - @checkstack/signal-common@0.2.17
  - @checkstack/template-engine@0.4.11

## 0.30.0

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

### Patch Changes

- Updated dependencies [390d9cf]
- Updated dependencies [fc64fad]
- Updated dependencies [9d30324]
  - @checkstack/healthcheck-common@1.14.0

## 0.29.1

### Patch Changes

- Updated dependencies [c55d7c6]
- Updated dependencies [c55d7c6]
  - @checkstack/healthcheck-common@1.13.0
  - @checkstack/common@0.21.0
  - @checkstack/cache-api@0.3.18
  - @checkstack/queue-api@0.3.18
  - @checkstack/signal-common@0.2.16
  - @checkstack/template-engine@0.4.10

## 0.29.0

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
  - @checkstack/healthcheck-common@1.12.0
  - @checkstack/cache-api@0.3.17
  - @checkstack/queue-api@0.3.17
  - @checkstack/signal-common@0.2.15
  - @checkstack/template-engine@0.4.9

## 0.28.0

### Minor Changes

- e819276: Fix JSONPath collector assertions: the executor previously evaluated every
  assertion with a flat field lookup, so a `Body (JSONPath)` assertion compared
  against `undefined` and the configured path was silently ignored (`Exists`
  always failed, `Not Exists` always passed). The executor now parses the source
  field as JSON and extracts the configured path via `jsonpath-plus` (with
  expression evaluation disabled - filter/script expressions are rejected).
  Fail-closed: a non-JSON body, missing expression, or invalid path fails the
  assertion with a diagnostic, never the collection.

  Also adds `isEmpty` / `isNotEmpty` to the JSONPath operator set (and the
  AssertionBuilder), treating `[]`, `{}`, `""`, and missing values as empty - so
  "no errors reported" is a single `$.errors Is Empty` assertion, and "key exists
  but is empty" is `Exists` + `Is Empty` on the same path.

## 0.27.1

### Patch Changes

- Updated dependencies [0cac684]
  - @checkstack/healthcheck-common@1.11.0

## 0.27.0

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

- eab80e3: Add an instance-namespace runtime mode so a secondary backend instance can run
  alongside the default one on shared external infrastructure without colliding.

  - `@checkstack/backend-api` now exposes `coreServices.instanceRuntime`
    (`InstanceRuntime { namespace, isDefault }`) plus `parseInstanceNamespace` /
    `createInstanceRuntime` / `instanceNamespaceSchema`. The core backend reads
    `CHECKSTACK_INSTANCE_NAMESPACE` at boot (validated, failing fast on a bad
    value), registers the service, and advertises a non-empty namespace on
    `/api/config`.
  - Plugin-author contract: a plugin that keeps state on infrastructure SHARED
    across instances (redis key space, shared cache prefix, consumer group, topic)
    MUST fold `instanceRuntime.namespace` into that key/name. Namespace rather than
    suppress: user-visible behaviour keeps running in a secondary instance, only
    the shared keys change. See the new "Parallel instances and namespacing"
    developer-guide page.
  - `@checkstack/queue-bullmq-backend` is the reference implementation: it folds
    the namespace into the effective redis key prefix (`checkstack:` becomes
    `checkstack:preview:` under the `preview` namespace), isolating queues, jobs,
    schedulers and consumer groups. The default instance's prefix is byte-for-byte
    unchanged.
  - The admin frontend shows a slim "preview instance" banner when the runtime
    config carries a non-empty `instanceNamespace`.

### Patch Changes

- Updated dependencies [52c55bf]
- Updated dependencies [d9f4654]
- Updated dependencies [21e0d88]
- Updated dependencies [52c55bf]
- Updated dependencies [e430fbe]
- Updated dependencies [d2d49cf]
- Updated dependencies [0d912a3]
  - @checkstack/healthcheck-common@1.10.0
  - @checkstack/common@0.19.0
  - @checkstack/cache-api@0.3.16
  - @checkstack/queue-api@0.3.16
  - @checkstack/signal-common@0.2.14
  - @checkstack/template-engine@0.4.8

## 0.26.1

### Patch Changes

- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
  - @checkstack/common@0.18.0
  - @checkstack/healthcheck-common@1.9.0
  - @checkstack/cache-api@0.3.15
  - @checkstack/queue-api@0.3.15
  - @checkstack/signal-common@0.2.13
  - @checkstack/template-engine@0.4.7

## 0.26.0

### Minor Changes

- 2e20792: Serve public status pages from the lean bundle, and stop the SPA entry pulling the whole UI kit

  Public status pages used to render inside the full admin app on same-origin
  paths, so opening one booted every plugin (and its eager slot components) and the
  entire `@checkstack/ui` barrel.

  - **Lean public bundle for public paths.** New platform extension point
    `publicPathExtensionPoint` lets a plugin declare same-origin public path
    prefixes; the backend advertises them via `/api/config` and the inlined boot
    blob. The SPA entry now loads the minimal public bundle (no admin app, no
    plugin loader, no eager plugin components) for those paths, driving the slug
    from the URL. A status page no longer loads any admin frontend code.
  - **Entry no longer imports the `@checkstack/ui` barrel.** `ThemeProvider` /
    `DensityProvider` moved from `main.tsx` into each bundle's root (`App` and
    `public-app`), cutting the critical-path preload from ~280 KB to ~0.5 KB gz on
    both bundles (the barrel now loads only inside the bundle that needs it).
  - **public-app provider fix.** Added the missing `ToastProvider` (required by
    `PerformanceProvider`) so the public bundle renders standalone.
  - **Local plugins load as parallel chunks.** The bundled plugins moved from one
    eager `import.meta.glob` chunk to per-plugin lazy chunks downloaded in
    parallel. They are still registered before first render (the shell chrome
    depends on plugin-contributed APIs such as the auth plugin's `auth.api`), and
    remote plugins continue to load after first paint and register reactively.
  - **Tree-shakeable barrels.** `@checkstack/ui`, `auth-frontend`,
    `command-frontend`, `signal-frontend`, and `announcement-frontend` now declare
    `sideEffects` (CSS only), so importing one provider/hook no longer drags a
    whole package's components into the shell. `AnnouncementBanner` also lazy-loads
    its Markdown renderer, keeping ~98 KB of react-markdown out of first paint.

  BREAKING CHANGE: status-page route ids now match the `statuspage` plugin id (the
  frontend route registry requires this). URLs change: the admin builder moves from
  `/status-pages` to `/statuspage` (and `/status-pages/:id` to `/statuspage/:id`),
  and the public page moves from `/status/:slug` to `/statuspage/view/:slug`. Update
  any bookmarks or external links to published status pages.

### Patch Changes

- Updated dependencies [2e20792]
  - @checkstack/healthcheck-common@1.8.1
  - @checkstack/signal-common@0.2.12
  - @checkstack/cache-api@0.3.14
  - @checkstack/common@0.17.0
  - @checkstack/queue-api@0.3.14
  - @checkstack/template-engine@0.4.6

## 0.25.0

### Minor Changes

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

- 8cad340: Encryption key rotation support plus fail-loud secret decryption.

  Non-breaking: existing single-key (`ENCRYPTION_MASTER_KEY` only) setups keep
  working unchanged. The ciphertext format (`iv:authTag:ciphertext`, AES-256-GCM)
  is unchanged - no key-id prefix - so old values stay decodable.

  - **Multi-key decryption for rotation.** `decrypt()` now trial-decrypts with the
    primary `ENCRYPTION_MASTER_KEY` first, then each key in the optional
    comma-separated `ENCRYPTION_MASTER_KEY_PREVIOUS` list, in order. Only when ALL
    configured keys fail the GCM tag does it raise the hard error. New encryption
    always uses the primary key. Every key is validated (32-byte hex) with zod;
    key material is never logged.
  - **Fail-loud, fail-closed decrypt in `ConfigService`.** Previously a failed
    decrypt silently substituted the raw CIPHERTEXT in place of the plaintext
    secret, so downstream consumers used ciphertext as the secret and operators
    never learned decryption broke. Now the failure is surfaced via the structured
    `Logger` at error level (with the config key and plugin, never the secret or
    ciphertext) and a typed `DecryptionError` is thrown, failing the whole config
    read so the operator sees it. A new exported `DecryptionError` type lets
    callers detect this.
  - **Re-encryption tooling.** New `bun run --filter @checkstack/backend
reencrypt-secrets` command (and reusable `reencryptAllSecrets` helper) walks
    the local secret backend `secrets` table and config-service `x-secret` fields
    in `plugin_configs`, decrypts each value with whichever configured key
    authenticates, and re-encrypts it onto the current primary key. After running
    it with zero failures, the operator can safely drop the demoted key from
    `ENCRYPTION_MASTER_KEY_PREVIOUS`. External backends (e.g. Vault) are out of
    scope - rotate those through their own mechanism.

  No schema change. State note: all encrypted state lives in shared Postgres
  (`secrets`, `plugin_configs`); reads return the same answer on every pod because
  key resolution and trial-decryption are pure functions of the env-configured
  keys and the stored ciphertext.

- 8cad340: feat(healthcheck-http): SSRF egress guard for the in-process HTTP collector

  The HTTP healthcheck strategy runs in-process on the trusted core (whenever a
  check is local or not satellite-only), so it now applies a secure-by-default
  egress guard before connecting:

  - Denies the cloud-metadata + link-local ranges by default (the same
    `ALWAYS_BLOCKED_CIDRS` the script sandbox enforces), so a check can no longer
    be pointed at `http://169.254.169.254/...` to read instance credentials.
  - Keeps RFC1918 / internal probing ALLOWED by default (a monitoring tool's job).
  - Resolves the target host to IP(s) and checks the CONNECTED IP, pinning the
    request to the validated IP to resist DNS-rebind.
  - Operator-extensible: the new optional `egressDenyCidrs` field on the HTTP
    strategy config adds further CIDRs on top of the always-on block.

  `@checkstack/backend-api` exports a reusable `resolveAndValidateHost` /
  `pinUrlToIp` SSRF guard plus `DEFAULT_EGRESS_DENY_CIDRS`.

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

- 8cad340: fix(backend-api): sanitize notification email HTML

  `markdownToHtml()` now sanitizes its output with an email-safe allow-list before
  returning. Notification bodies can be influenced by operator- or user-controlled
  content (incident titles/descriptions, integration payloads), and `marked` does
  not sanitize, so the rendered HTML could previously carry `<script>`, `on*`
  event-handler attributes, or `javascript:`/`data:` URLs into an email body.

  The sanitizer keeps ordinary formatting (emphasis, lists, tables, code,
  headings, and `http`/`https`/`mailto` links) and removes anything executable,
  matching the intent the frontend already enforces with `rehype-sanitize`. A new
  `sanitizeEmailHtml()` helper is exported for reuse.

- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
  - @checkstack/healthcheck-common@1.8.0
  - @checkstack/common@0.17.0
  - @checkstack/cache-api@0.3.14
  - @checkstack/queue-api@0.3.14
  - @checkstack/signal-common@0.2.11
  - @checkstack/template-engine@0.4.6

## 0.24.1

### Patch Changes

- 2ec8f64: Security: auto-remediated fixable vulnerabilities flagged by the daily scan.

  - `hono` 4.12.23 → 4.12.25 (CVE-2026-54286, CVE-2026-54287, CVE-2026-54288, CVE-2026-54289, CVE-2026-54290)
  - `nodemailer` 9.0.0 → 9.0.1 (GHSA-p6gq-j5cr-w38f)
  - `dompurify` 3.4.3 → 3.4.11 (CVE-2026-49458, CVE-2026-49459, CVE-2026-49978, GHSA-76mc-f452-cxcm, GHSA-cmwh-pvxp-8882)
  - `protobufjs` 7.5.8 → 7.6.3 (CVE-2026-48712, CVE-2026-54269)
  - `undici` 7.24.7 → 7.28.0 (CVE-2026-9678, CVE-2026-9697)

## 0.24.0

### Minor Changes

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

### Patch Changes

- @checkstack/healthcheck-common@1.7.1

## 0.23.0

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

- Updated dependencies [551eaa9]
- Updated dependencies [d2077bd]
  - @checkstack/healthcheck-common@1.7.0
  - @checkstack/common@0.16.0
  - @checkstack/cache-api@0.3.13
  - @checkstack/queue-api@0.3.13
  - @checkstack/signal-common@0.2.10
  - @checkstack/template-engine@0.4.5

## 0.22.0

### Minor Changes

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

- Updated dependencies [079369a]
  - @checkstack/template-engine@0.4.4
  - @checkstack/healthcheck-common@1.6.2

## 0.21.7

### Patch Changes

- @checkstack/healthcheck-common@1.6.1

## 0.21.6

### Patch Changes

- Updated dependencies [0b6f01b]
  - @checkstack/healthcheck-common@1.6.0

## 0.21.5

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

- Updated dependencies [56e7c75]
  - @checkstack/common@0.15.0
  - @checkstack/healthcheck-common@1.5.4
  - @checkstack/cache-api@0.3.12
  - @checkstack/queue-api@0.3.12
  - @checkstack/signal-common@0.2.9
  - @checkstack/template-engine@0.4.3

## 0.21.4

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

## 0.21.3

### Patch Changes

- @checkstack/cache-api@0.3.11
- @checkstack/common@0.14.1
- @checkstack/healthcheck-common@1.5.3
- @checkstack/queue-api@0.3.11
- @checkstack/signal-common@0.2.8
- @checkstack/template-engine@0.4.2

## 0.21.2

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1
  - @checkstack/cache-api@0.3.11
  - @checkstack/healthcheck-common@1.5.2
  - @checkstack/queue-api@0.3.11
  - @checkstack/signal-common@0.2.8
  - @checkstack/template-engine@0.4.2

## 0.21.1

### Patch Changes

- 13373ce: Break the publish-time dependency cycle between `@checkstack/backend-api` and `@checkstack/cache-api` / `@checkstack/queue-api`.

  `cache-api` and `queue-api` only ever used `Logger` and `Migration` from `backend-api` as `import type`, yet declared `@checkstack/backend-api` as a runtime dependency. In the monorepo this is harmless (everything resolves via `workspace:*`), but once published, `bun publish` freezes each `workspace:*` into a concrete pin of the _other_ package's then-current version. Because the dependency is mutual, a consumer installing these packages from the registry must resolve `backend-api -> cache-api -> backend-api -> ...` backward through release history until it reaches ancient versions that shipped raw `workspace:*` ranges and a long-removed `@checkstack/cache-api@0.1.0` pin - which fail to resolve. This surfaced as `bun install` errors (and a missing `checkstack-dev` binary) in freshly scaffolded standalone plugins.

  `Logger` and `Migration` now live in `@checkstack/common` (a dependency-free leaf package). `@checkstack/backend-api` re-exports both for backward compatibility, so existing `import type { Logger, Migration } from "@checkstack/backend-api"` call sites are unchanged. `cache-api` and `queue-api` now depend on `@checkstack/common` instead of `@checkstack/backend-api`, removing the cycle.

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0
  - @checkstack/cache-api@0.3.10
  - @checkstack/queue-api@0.3.10
  - @checkstack/healthcheck-common@1.5.1
  - @checkstack/signal-common@0.2.7
  - @checkstack/template-engine@0.4.1

## 0.21.0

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

- 9dcc848: Cut initial-load JS: lazy plugin contributions, a hardened lazy-by-default contribution contract, on-demand Monaco, and a lighter icon/chart load.

  - Lazy plugin route pages: each plugin's route `element` references a `React.lazy`-wrapped page rendered inside a shared `<Suspense>` boundary. Plugins still register synchronously, so nav, slots, commands, API factories, and `foreignSignals` are available on first paint. This moves ~37 route-page chunks (~600 KB) out of the entry; the entry chunk drops from ~2.4 MB to ~190 KB. Auth flow pages stay eager. The `@checkstack/scripts` scaffold template generates lazy route pages too.
  - Hardened contribution contract (BREAKING, frontend plugin contract): plugins declare contributions lazily and let the framework own code-splitting, Suspense, and per-plugin error isolation. Routes use `load: () => import("./Page").then((m) => ({ default: m.Page }))` instead of `element: <Page />` (`element` is still accepted for the rare page that must paint without a chunk fetch; provide exactly one). Slot extensions accept either an eager `component` or a lazy `load`; new `getLazyContribution` + `ExtensionComponent` exports from `@checkstack/frontend-api` render either kind. This also fixes runtime-installed plugins: `ExtensionSlot` subscribes to the plugin registry, and the API registry rebuilds when the plugin set changes (`getPlugins()` returns an immutable snapshot via `useSyncExternalStore`). A per-plugin error boundary contains a bad contribution.
  - On-demand Monaco: the `@checkstack/ui` barrel no longer pulls the `@codingame/*` / `monaco-languageclient` stack into the initial load. `CodeEditor` lazy-loads its Monaco-backed editor behind `React.lazy` + Suspense, `validateTypeScriptSources` imports the editor API via in-body `await import(...)`, and the "vscode services ready" signal moved to a Monaco-free module. The ~10 MB editor body loads only when a `CodeEditor` mounts. A `react-vendor` `manualChunks` split was added for stable vendor caching.
  - lucide-react 1.x + lighter icons/charts (BREAKING for icon consumers): lucide-react unified from three drifting ranges to `^1.17.0`. lucide v1 removed brand icons, so the GitHub/GitLab marks are vendored in `@checkstack/ui` (`GithubIcon`, `GitlabIcon`, `brandIcons`); a new `IconName` type (`LucideIconName | BrandIconName`) in `@checkstack/common` is canonical, accepted by `AuthStrategy.icon` and the card components, so data-driven brand names keep working. `DynamicIcon` no longer eagerly imports lucide's ~1600-icon map (~1 MB) - it lives in a `React.lazy` `iconRegistry` chunk fetched on first data-driven render, while statically named-imported icons tree-shake normally. The recharts-backed health-check charts (~300 KB) and the `HealthCheckSystemOverview` drawer leave the initial load.

  BREAKING CHANGES:

  - Frontend plugin contract: routes/slot contributions are lazy-by-default (`load` instead of `element`/eager elements) as described above.
  - Any external consumer importing a brand icon from `lucide-react` (e.g. `import { Github } from "lucide-react"`) must switch to the vendored `@checkstack/ui` brand icons or a custom SVG.

  This is a beta minor.

- 9dcc848: Layered OS-level script sandbox, secure and fail-closed by default (epic #247).

  Script and shell health checks and the `run_shell` / `run_script` automation actions now run inside a layered OS-level sandbox by default. The sandbox lives in `core/backend-api/src/script-sandbox/` (the single source of truth) and is enforced inside the shared runners, so it applies wherever a job runs.

  Layers:

  - Resource caps (CPU / memory / PID / FD / file-size, via `prlimit` on capable Linux; ESM JS-heap cap via `--max-old-space-size`; portable wall-clock timeout) and an OOM-safe streaming output cap.
  - Privilege drop via a NON-ROOT supervisor model: the shipped images run the supervisor as non-root uid `65532`, so every sandboxed script inherits non-root and can never be host-root; filesystem + network confinement is delivered by ROOTLESS `bwrap`/`nsjail` via unprivileged user namespaces. `enforced.privilege` is truthful (true only when the child cannot run as host-root). Runners no longer pass `uid`/`gid` to `Bun.spawn` (a silent no-op and a forward-compat hazard).
  - Filesystem isolation (`scratch-only` / `scratch-plus-ro`) confining the child to its per-run scratch dir over a read-only base; the interpreter path is RO-bound so the runtime execs, and `TMPDIR` is pinned to the in-namespace tmpfs.
  - Network egress control: `deny` (routeless loopback-only netns), `allowlist` (real plumbed egress via macvlan OR rootless slirp4netns + an in-kernel nftables filter), and an always-on metadata / link-local block (`169.254.0.0/16`, `fe80::/10`, `fc00::/7`). No-blackhole invariant: `enforced.network` is never true when egress is actually severed or unfiltered; unpluggable egress degrades to surfaced host net.
  - Per-run fork-bomb containment via RLIMIT*NPROC inside the fresh per-run user+PID namespace; a centralized forbidden-env denylist (`LD_PRELOAD`, `LD_LIBRARY_PATH`, `DYLD*_`, `NODE*OPTIONS`, `BUN*_`, caller `PATH` overrides).
  - A validated tuned seccomp profile (`deploy/seccomp/checkstack-userns.json`) and a live `clone(CLONE_NEWUSER|CLONE_NEWNET)` capability probe (not the static sysctl), shipped by default in both Dockerfiles, `docker-compose.yml`, and `deploy/k8s/checkstack-sandbox.yaml`.

  Global policy and operator surface:

  - The global sandbox policy lives in ONE durable row owned by `script-packages` (its `ConfigService` row in shared `plugin_configs`). A single process-wide provider serves every runner; the two script plugins no longer register competing providers. A dedicated admin-only `script-sandbox.manage` permission gates both reading and writing the policy. New `getSandboxPolicy` / `setSandboxPolicy` endpoints and a Settings -> Script Sandbox admin UI (`enabled`, `onUnavailable`, network/filesystem/privilege modes, allow list, metadata block, resource caps). The startup capability/readiness log is emitted in-process by `script-packages-backend` (no fragile init-order RPC self-loop), and on a host that cannot enforce a layer a one-time startup warning explains the two local-dev paths (Docker, or set the global policy to `degrade`).
  - Satellite relay: the WS protocol carries the resolved policy in the `authenticated` message and a `sandbox_policy` push-on-change; a satellite caches the last relayed policy and resolves every run through it.

  BREAKING CHANGES (platform in BETA, shipped as minor):

  - Scripts run sandboxed by default. The shipped global default is FAIL-CLOSED (`onUnavailable: "fail"`): when a requested layer cannot be enforced the run is REFUSED (clean `exitCode: -1`, never an unsandboxed spawn) rather than silently degrading. Deployments on hosts that cannot enforce a layer (no bubblewrap, user namespaces blocked, no `/proc` unmask) must run the official images with the documented runtime flags (the bundled seccomp profile + `systempaths=unconfined`, or k8s `procMount: Unmasked`), or set the global policy to `degrade`. On macOS / restricted containers the strong layers degrade to the portable subset and are surfaced per run.
  - Default network posture is deny-egress (`allowlist` with an empty allow list, which resolves to the routeless `deny` path). Scripts calling external endpoints fail until those destinations are allowlisted in the global default. The always-on metadata / link-local block applies even under looser modes.
  - The per-action / per-check `sandbox` config override and the transport `ScriptRequest.sandbox` field are removed; policy is global-only, so an automation/check author can no longer weaken the sandbox on their own item. Stored configs carrying a stray `sandbox` key are tolerated (stripped on parse).
  - The shared runners' `run()` no longer accepts a `sandbox` option; callers rely on the global policy provider.
  - A satellite fails closed (most restrictive profile) until it receives the first relayed policy; a relay-read failure or an older core keeps it fail-closed. A relay failure can never loosen a satellite's sandbox.

  State and scale: the global policy is a single durable Postgres row read identically on every pod. Capability detection is per-process, deterministic from the host kernel, and surfaced per run via the `EffectiveSandbox` report (a Linux pod and a macOS satellite may legitimately differ). `CHECKSTACK_SANDBOX_UID/GID` and macvlan addressing are genuinely per-host infrastructure, surfaced per run, not the queryable policy. The satellite's policy cache is satellite-local transport state. No new pod-local current-state.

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
  - @checkstack/healthcheck-common@1.5.0
  - @checkstack/common@0.13.0
  - @checkstack/template-engine@0.4.0
  - @checkstack/cache-api@0.3.9
  - @checkstack/queue-api@0.3.9
  - @checkstack/signal-common@0.2.6

## 0.20.0

### Minor Changes

- a57f7db: fix(backend): give advisory locks a dedicated connection pool to prevent pool-starvation deadlock

  Both the session-lock service and `withXactLock` HOLD a Postgres connection for
  the lock's whole lifetime while the gated work runs on a _different_ connection.
  Both lock and work were drawing from the single shared `adminPool` (which, with
  no explicit config, defaulted to `max: 10` and `connectionTimeoutMillis: 0` -
  wait forever). Under concurrency >= pool size, every slot became a lock-holding
  connection waiting for a work connection that could never free up: a permanent
  deadlock. It surfaced as all connections stuck `idle in transaction` on
  `pg_advisory_xact_lock` and every API request hanging into an upstream 502,
  only after the server had been running long enough to hit that concurrency
  (e.g. a burst of health-check evaluations or incident dedups).

  Advisory locks now run on a dedicated `lockPool`, separate from `adminPool`, so
  the acquire graph is acyclic (`lockPool -> adminPool`, never back) and the
  deadlock class is impossible. `AdvisoryLockService` gains a pooled
  `withXactLock({ key, fn })` method (lock on the lock pool, work on the admin
  pool); healthcheck's per-system serializer, incident's dedup-create, and the
  automation single-mode concurrency lock now use it. The deadlock-prone
  standalone `withXactLock({ db, ... })` helper is REMOVED.

  Both pools are explicitly configured with `connectionTimeoutMillis` so any
  future exhaustion fails fast and self-heals instead of hanging, and both get a
  pool-level `error` handler (an idle pooled client whose backend dies otherwise
  crashes the pod). The lock pool additionally sets
  `idle_in_transaction_session_timeout` and `lock_timeout` so a stalled critical
  section is reaped server-side (auto-releasing the lock) rather than stranding a
  key forever. The advisory-lock service also now removes its per-client error
  listener on release (it previously leaked one listener per acquisition on each
  reused pooled connection - an unbounded `MaxListenersExceeded` leak).

  New env vars (all optional): `DATABASE_POOL_MAX` (default 20),
  `DATABASE_LOCK_POOL_MAX` (default 10), `DATABASE_POOL_CONNECTION_TIMEOUT_MS`
  (default 10000), `DATABASE_POOL_IDLE_TIMEOUT_MS` (default 30000),
  `DATABASE_LOCK_IDLE_TX_TIMEOUT_MS` (default 30000), `DATABASE_LOCK_TIMEOUT_MS`
  (default 30000). Size pools off
  `N_pods * (DATABASE_POOL_MAX + DATABASE_LOCK_POOL_MAX) <= max_connections`.

  BREAKING CHANGE: the standalone `withXactLock({ db, key, fn })` export is
  removed - use `coreServices.advisoryLock.withXactLock({ key, fn })` instead.
  `IncidentService`'s constructor now requires an `AdvisoryLockService` as its
  second argument, and the healthcheck `createHealthEntitySerializer` /
  `executeHealthCheckJob` / `setupHealthCheckWorker` helpers take `advisoryLock`
  instead of `db` for the serializer.

### Patch Changes

- @checkstack/cache-api@0.3.8
- @checkstack/queue-api@0.3.8

## 0.19.0

### Minor Changes

- 270ef29: Fix automation provider actions and `secretEnv` script actions throwing in production.

  The automation dispatch engine resolved provider-action dependencies (the integration connection store, the secret resolver) through a `getService` that was a throwing stub, so Jira / Teams / Webex actions and `secretEnv` script actions threw at execute time in production. The whole dispatch test suite stubbed `getService`, so the break was invisible.

  Root cause: the plugin `env` exposed `registerService` but no resolver, so the dispatch path (the only context that resolves arbitrary cross-plugin refs outside an RPC handler) had nothing real to call.

  Changes:

  - `@checkstack/backend-api`: add `getService<S>(ref: ServiceRef<S>): Promise<S>` to the plugin `env` (`BackendPluginRegistry`). It resolves a service registered by any plugin through the real `ServiceRegistry` using the calling plugin's identity, and throws a clear error if the ref is not registered (never silently `undefined`). **NEW PLUGIN-AUTHOR CONTRACT**: `env.getService` is now available to resolve arbitrary cross-plugin service refs at init / afterPluginsReady time.
  - `@checkstack/backend`: implement `env.getService` in both the plugin loader and the runtime single-plugin registration path, backed by `ServiceRegistry.get(ref, { pluginId })`.
  - `@checkstack/automation-backend`: wire the dispatch `getService` to `env.getService` (was a throwing stub). This also activates run-wide provider-credential masking, because resolving the connection store / secret resolver now flows through the run's masking interceptor.

  Also fixes a test-only seam where the `core/backend` test preload registered a no-op `registerRouter`, silently disabling oRPC router registration across the suite.

- 270ef29: Fix suspend/resume durability + complete the run-wide secret-masking guarantee.

  A panel review confirmed several defects in the automation dispatch engine's suspend/resume durability and in the run-wide masking choke point. These survived because the unit suite stubbed the seam under test; the fixes ship with tests that exercise the real suspend / sweep / resume paths.

  Suspend/resume durability:

  - **Stalled sweeper no longer re-runs intentional waits.** `findStalledRunIds` now joins `automation_runs` and returns only `status = 'running'` runs, and suspend-finalisation no longer clobbers the run's `lastActionPath` checkpoint to `null`. Previously any wait longer than the stale window (>60s) was re-walked from the top every sweep cycle, re-firing pre-wait side effects and leaking wait locks. The wait-aware sweeps now also run before the stalled-run sweep.
  - **Stalled recovery refuses a run holding a live wait lock.** `recoverStalledRun` now only recovers a genuinely-`running` run with no wait lock; a crash-mid-wait recovery is left to the wait/resume paths instead of re-walking from the top and creating a duplicate lock + duplicate delay job.
  - **Cancelled runs can no longer resurrect.** `resumeRun` guards on `status === 'waiting'` (mirroring `checkWaitUntil`) and drops any stale lock for a non-waiting run, so `wakeWaitingRuns` / delay-expiry / a racing queue job can't wake a cancelled or terminal run. `cancelActiveRuns` (restart mode) now deletes the cancelled runs' wait locks + run-state in the same operation.
  - **Concurrency check-then-create is serialized.** The `mode` check + `createRun` now run under a transaction-scoped advisory lock keyed on `(automationId, scope)`, so two concurrent fires can't both pass a `single`-mode "no active run" check and double-run.

  Masking guarantee (now genuinely covers scope + artifacts):

  - **The run-wide masking choke point now also masks the durable scope snapshot and produced artifacts.** The `RunSecretRegistry` is threaded into `RunStateStore.upsert` (masks `scopeSnapshot`) and `ArtifactStore.record` (masks `data`) so a resolved connection credential threaded into `scope.variables` or surfaced into an artifact is redacted before persist - and therefore cannot reach a read-only user via `getRunScopeForReplay`. **GUARANTEE CHANGE**: run-wide masking now covers step output, run error, scope snapshot, and artifact data for every action.
  - **`testConnection` / `testProviderConnection` mask provider errors.** These RPCs run outside a dispatch run, so they build a per-call mask set from the resolved/submitted connection config and run any provider error through it before returning, so a provider error echoing a token can't cross back to the browser.
  - **Short secrets surface a warning.** `setSecret` now warns when a value is shorter than `MIN_MASKABLE_LENGTH` (4) that it cannot be auto-redacted (the threshold is intentionally not lowered).

  Internal:

  - `@checkstack/backend-api`: `withXactLock`'s `fn` now receives the transaction handle `tx` so a critical section can run on the locked connection; the doc clarifies why running on the pool inside the lock window is still safe. The incident dedup caller's comment is corrected accordingly. `RunStore` gains `findWaitLocksByRun`.

- 270ef29: Fix several correctness defects around distributed coordination and stored-data handling.

  - Dwell `for:` timers now fire via an atomic `DELETE ... RETURNING` claim, so two pods (or the stalled sweeper vs the queue consumer) can no longer both fire the same dwell.
  - Postgres session-level advisory locks now keep connection affinity. A shared `AdvisoryLockService` (backed by a dedicated pooled client) replaces the previous acquire/release-on-different-connection pattern that leaked locks. Used by the script-packages installer election, the automation run resume + stalled sweeper, and (via a new transaction-scoped `withXactLock`) incident dedup.
  - A storage migration that crashed mid-flight is now resumed on startup under the installer-election lock, instead of permanently wedging installs.
  - Distributed script-package blobs carry a `blobSha256` and are verified before extraction (the SRI `integrity` hashes the npm tarball, not the transported archive). Backward-safe: entries without the field skip verification until a re-install regenerates the manifest.
  - Archive extraction rejects zip-slip paths (absolute or `..` entries) before writing anything.
  - `incident.create` with `dedupe_open_for_system` serializes its check-then-create per system, so concurrent triggers for the same system can't both open a duplicate incident.
  - Seeded auto-incident filter expressions JSON-encode interpolated ids so a quote/backslash can't corrupt the expression.
  - Stored jsonb snapshots (dwell `actorSnapshot`, wait-lock `waitConfig`) are validated with zod on load and degrade safely instead of flowing through as the wrong type.

- b995afb: Harden the advisory-lock service against holder-connection termination.

  A session-level advisory lock is held on a dedicated checked-out pool client.
  If that backend is terminated (admin kill, failover, network drop) while the
  lock is held, `pg` emits an `'error'` on the client; with no listener attached
  that error is re-thrown by the EventEmitter and crashes the pod. The service
  now attaches an error listener to the held client so the loss degrades
  gracefully - the session lock is auto-released server-side when the backend
  dies, and the key simply becomes acquirable again.

  Also de-flaked the advisory-lock integration test: it now terminates only the
  lock-holding backend (found via `pg_locks`) instead of every backend in the
  database - the old blanket kill also tore down the pool's idle connections,
  whose async errors flaked the run and left the pool unusable.

- 270ef29: Add in-UI script testing for automation `run_script` / `run_shell` actions.

  A new `testScript` RPC runs a TypeScript or shell script against an
  editable, auto-seeded sample context using the same sandboxed runner the
  real action uses, so operators can test scripts directly in the editor
  without dispatching a whole automation. Surfaces beneath any script field
  flagged `x-script-testable` via the new `ScriptTestPanel` /
  `ContextSampleEditor` components in `@checkstack/ui` and the
  `scriptTestRenderer` prop threaded through `DynamicForm`.

  - `@checkstack/automation-common`: adds the `testScript` contract +
    `ScriptTest*` schemas (gated by `automation.manage`).
  - `@checkstack/automation-backend`: implements `testScript` reusing the
    shared ESM / shell runners; central-only, time-bounded.
  - `@checkstack/backend-api`: new `x-script-testable` config-schema
    metadata propagated to the frontend JSON Schema.
  - `@checkstack/ui`: new `ScriptTestPanel` + `ContextSampleEditor`
    components and a `scriptTestRenderer` prop on `DynamicForm`.
  - `@checkstack/automation-frontend`: wires the test panel into the action
    editor.
  - `@checkstack/integration-script-backend`: marks the `run_script` /
    `run_shell` script fields as testable.

- 270ef29: Activate npm packages in script execution: thread the managed
  `resolutionRoot` into every user-script call site so an allowlisted package
  can actually be `import`ed.

  - `@checkstack/backend-api`: the ESM runner now always writes a per-run
    `bunfig.toml` with `[install] auto = "disable"` and runs with that dir as
    CWD. Without this Bun silently auto-installs any imported package from the
    registry (verified), defeating the allowlist; with it, imports resolve
    only against the reconciled `current/node_modules` (when a `resolutionRoot`
    is set) and otherwise fail fast.
  - `@checkstack/script-packages-backend`: `resolveResolutionRoot` /
    `resolveResolutionRootFromStore` / `resolveResolutionRootForHost` decide a
    host's resolution-root status (`none` / `ready` / `notReady`) from the
    local `<store>/current`.
  - `run_script` (integration-script-backend), the inline-script collector
    (healthcheck-script-backend, core + satellite), and the in-UI `testScript`
    / `testCollectorScript` endpoints all resolve the root per run and pass it
    to the runner; `run_script` surfaces a clear "npm packages not ready"
    error when configured-but-unsynced. Shell paths are unaffected (no module
    resolution).

  An opt-in end-to-end test (`CHECKSTACK_E2E_NETWORK=1`) proves an allowlisted
  package imports successfully through the real `run_script` action execute
  path, with non-network degradation tests running always.

  BREAKING CHANGES: `@checkstack/backend-api`'s `defaultEsmScriptRunner` now
  always disables Bun auto-install for the user subprocess. A script that
  previously relied on Bun silently fetching an un-vendored package from the
  registry at import time will now fail to resolve it. This is intentional -
  package availability is governed by the admin allowlist - but any caller
  depending on the old implicit auto-install behavior must add the package to
  the allowlist instead. The new `EsmScriptRunOptions.resolutionRoot` field is
  optional and additive (defaults to today's `os.tmpdir()` behavior when
  unset), so the runner API itself is source-compatible.

- 270ef29: Add the per-host script-package reconciler and the runner resolution root.

  - `@checkstack/backend-api`: `EsmScriptRunOptions.resolutionRoot` - when
    set, the per-run temp dir is created inside it so module resolution walks
    up to `<resolutionRoot>/node_modules` and user scripts can `import`
    managed npm packages. Defaults to today's `os.tmpdir()` behavior when
    unset (backward-compatible; isolation unchanged - the subprocess still
    only sees `SAFE_ENV_VARS`).
  - `@checkstack/script-packages-backend`: content-addressed cache archive
    (tar+gzip per package), pure delta diff (`computeMissingBlobs`), atomic
    `current` symlink swap, the host reconciler (`reconcileToHash` -
    idempotent: pull only missing blobs, materialize a versioned tree via
    `bun install --offline`, atomically flip `current`), the concrete fs/Bun
    adapter, the central install resolver, and the `script-packages.changed`
    broadcast hook. An opt-in end-to-end test
    (`CHECKSTACK_E2E_NETWORK=1`) proves resolve -> publish -> cold reconcile
    (no registry) -> offline materialize -> import.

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

- 270ef29: Secrets platform Phase 3: just-in-time secret delivery to satellites + source-side masking, and central-execution injection for healthcheck collectors.

  - New satellite WS messages `request_run_secrets` / `run_secrets`: just
    before a satellite runs a collector that declares a `secretEnv`, it asks
    core for that collector's resolved env; core resolves ONLY the secrets the
    collector's OWN persisted assignment declares (least-privilege — the
    satellite cannot choose) and replies with the env map (or a clear error).
    The satellite injects it memory-only for the run and drops it on
    completion. Secrets never ride the persisted assignment and never touch
    disk.
  - Source-side masking: the satellite runs `maskSecrets` over the collector's
    stdout/stderr/result/error using the run's delivered values BEFORE the
    result leaves the satellite (defense in depth).
  - `CollectorStrategy.execute` gains an optional `secretEnv`. The
    inline-script and shell collectors inject it into the runner
    (`process.env` / `$VAR`) and mask the values out of their output.
  - Healthcheck collectors running centrally (the queue executor) also resolve
    - inject `secretEnv` via `secretResolverRef`, closing the gap where a
      centrally-run secretEnv collector got no secrets. A missing required
      secret fails the run clearly in all paths.

### Patch Changes

- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
  - @checkstack/healthcheck-common@1.4.0
  - @checkstack/cache-api@0.3.7
  - @checkstack/queue-api@0.3.7

## 0.18.0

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
- Updated dependencies [35bc682]
  - @checkstack/common@0.12.0
  - @checkstack/healthcheck-common@1.3.0
  - @checkstack/signal-common@0.2.5
  - @checkstack/cache-api@0.3.6
  - @checkstack/queue-api@0.3.6

## 0.17.1

### Patch Changes

- Updated dependencies [ba07ae2]
  - @checkstack/healthcheck-common@1.2.0
  - @checkstack/cache-api@0.3.5
  - @checkstack/queue-api@0.3.5

## 0.17.0

### Minor Changes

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

### Patch Changes

- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
  - @checkstack/common@0.11.0
  - @checkstack/healthcheck-common@1.1.2
  - @checkstack/signal-common@0.2.4
  - @checkstack/cache-api@0.3.4
  - @checkstack/queue-api@0.3.4

## 0.16.0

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

- a06b899: Extract shared `EsmScriptRunner` + `ShellScriptRunner` utilities, fix HIGH-severity privilege amplification in the integration TS provider, and harden the integration shell setupGuide example.

  **SECURITY FIX (HIGH)**

  The integration TS provider (`@checkstack/integration-script-backend` → `scriptProvider`) previously executed user scripts via `new Function(script)` in the satellite's main V8 isolate. A user with `integrationAccess.manage` could read `globalThis.process.env` directly (`DATABASE_URL`, `JWT_SECRET`, queue credentials, signing keys, …) and exfiltrate them through `result.id` — which round-trips into `delivery_logs.externalId` and is readable via the `getDeliveryLog` ORPC procedure. The same permission grants no legitimate API to those secrets; this was a privilege amplification.

  The provider now runs user scripts in a fresh Bun subprocess (matching the healthcheck inline-script collector model). The subprocess receives only a curated `SAFE_ENV_VARS` whitelist (`PATH`, `HOME`, `USER`, `LANG`, `LC_ALL`, `LC_CTYPE`, `TZ`, `TMPDIR`, `HOSTNAME`, `SHELL`) — backend secrets are no longer visible to user code. Filesystem reads, network calls (`fetch`), and the rest of the Node/Bun standard library continue to work, just in an isolated process.

  **BREAKING CHANGE (`@checkstack/integration-script-backend`)**

  User scripts can no longer read the satellite process's environment variables (`process.env.DATABASE_URL` etc. return `undefined`). Scripts that legitimately need configuration should accept it via the provider's `script` field input, not by introspecting the host environment. The full Node/Bun stdlib remains available; only the env scrub is new.

  **REFACTOR — new shared utilities in `@checkstack/backend-api`**

  Both the healthcheck and integration plugins had near-identical inline implementations of "run a user script in a subprocess sandbox" (ESM path) and "run a user shell script through `sh -c`" (shell path). These are now canonical, single-source-of-truth utilities:

  - **`defaultEsmScriptRunner.run({ script, context, timeoutMs, helperModuleName?, helperFunctionName? })`** — writes the user module to a fresh `mkdtemp` directory along with a generated runner module, spawns a Bun subprocess with `pickSafeEnv()`, parses the result back through a UUID-tagged stderr marker, and tears everything down in `finally` (`clearTimeout` + `proc.kill()` + recursive `rm`). The optional `helperModuleName` / `helperFunctionName` pair drops a sibling `_helpers.mjs` file and rewrites `import { <fn> } from "<module>"` to point at it (this is the trick that makes `@checkstack/healthcheck` / `@checkstack/integration` resolve at runtime even though they're not real npm packages).
  - **`defaultShellScriptRunner.run({ script, timeoutMs, cwd?, env? })`** — invokes `sh -c <script>` via `Bun.spawn` with `SAFE_ENV_VARS` (user-supplied `env` merged on top), `Promise.race` timeout with `proc.kill()` on expiry, and the same `clearTimeout` + `proc.kill()` cleanup in `finally`.

  Both runners expose `EsmScriptRunner` / `ShellScriptRunner` interfaces so tests can inject mocks without touching the spawn path. The four call sites (`plugins/healthcheck-script-backend/src/inline-script-collector.ts`, `strategy.ts` and `plugins/integration-script-backend/src/provider.ts`, `shell-provider.ts`) collapse from full inline implementations to ~8-line adapters.

  **FIXES**

  - Integration shell provider's `setupGuide` example replaced the unsafe `curl -d "{\"title\": \"$PAYLOAD_TITLE\"}"` JSON interpolation with a `jq -n --arg title "$PAYLOAD_TITLE" '{title: $title}'` pattern. The previous example demonstrated a shell-injection vulnerability whenever event payload values contained shell-special or JSON-special characters (which they can, since payloads come from other plugins / events / GitOps reconciles).
  - The shared shell runner adds `clearTimeout` + idempotent `proc?.kill()` in `finally`, fixing a leaked event-loop timer in the integration shell provider's previous inline implementation.

  **TESTS**

  - New `core/backend-api/src/esm-script-runner.test.ts` covering `normaliseUserScript` + `rewriteHelperImports` across both healthcheck and integration helper-module names, including regex-metacharacter escape coverage.
  - The plugin-local `inline-script-normaliser.test.ts` was deleted; the same coverage (plus more) lives at the canonical location with the utility.
  - Integration TS provider console-logging tests updated: in the subprocess model, `console.warn` and `console.error` both write to stderr (Bun matches Node), so the provider forwards every stderr line to `logger.error`. `console.log({…})` uses Bun's native `util.inspect` format rather than `JSON.stringify`, so the JSON-logging test now asserts on substring presence instead of strict serialisation.

  2047 tests pass, lint + typecheck clean.

### Patch Changes

- @checkstack/cache-api@0.3.3
- @checkstack/queue-api@0.3.3
- @checkstack/healthcheck-common@1.1.1

## 0.15.3

### Patch Changes

- 1909a61: Address open CodeQL code-scanning findings:

  - **`@checkstack/ui` (`LinksEditor`)**: validate URL scheme on render and on
    add; only `http:` / `https:` URLs are accepted, defeating stored XSS via
    `javascript:` / `data:` schemes in user-supplied hotlinks
    (`js/xss-through-dom`).
  - **`@checkstack/backend-api` (`markdownToPlainText`)**: decode HTML entities
    before stripping tags, then strip tags in a loop until the output
    stabilizes. Decoding `&amp;` last avoids reintroducing tag delimiters
    via `&amp;lt;` round-trips (`js/double-escaping`,
    `js/incomplete-multi-character-sanitization`).
  - **`@checkstack/backend` (`createScopedWsRegistry`)**: drop the
    identity-replacement on the path suffix; the leading-slash invariant
    is documented on `WebSocketRouteRegistry` (`js/identity-replacement`).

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

  - @checkstack/cache-api@0.3.2
  - @checkstack/queue-api@0.3.2

## 0.15.2

### Patch Changes

- Updated dependencies [9016526]
  - @checkstack/common@0.10.0
  - @checkstack/healthcheck-common@1.1.0
  - @checkstack/signal-common@0.2.3
  - @checkstack/cache-api@0.3.1
  - @checkstack/queue-api@0.3.1

## 0.15.1

### Patch Changes

- Updated dependencies [42abfff]
- Updated dependencies [aa89bc5]
  - @checkstack/common@0.9.0
  - @checkstack/queue-api@0.3.0
  - @checkstack/cache-api@0.3.0
  - @checkstack/healthcheck-common@1.0.2
  - @checkstack/signal-common@0.2.2

## 0.15.0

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

### Patch Changes

- Updated dependencies [50e5f5f]
  - @checkstack/common@0.8.0
  - @checkstack/queue-api@0.2.18
  - @checkstack/cache-api@0.2.4
  - @checkstack/healthcheck-common@1.0.1
  - @checkstack/signal-common@0.2.1

## 0.14.1

### Patch Changes

- 302cd3f: fix: resilient startup routing + /health and /ready endpoints

  Three fixes that together eliminate startup-race errors during boot and
  hot-reload, plus a new readiness API for plugins.

  1. **TrieRouter swap (root cause).** Hono's default `SmartRouter` freezes
     its matcher on the first request — any later `app.add()` throws
     `MESSAGE_MATCHER_IS_ALREADY_BUILT`. Plugins register routes during
     `init()` (and at runtime via `loadSinglePlugin`), so an early request
     during boot would silently lock the matcher with only the module-load
     routes, and every later route registration would fail. The backend
     now uses `TrieRouter`, which is incremental — routes can be added at
     any time, including after thousands of requests have been served.
     This also future-proofs runtime plugin install.

  2. **Init gating + fail-loud.** Non-bypass requests now `await` an
     `initPromise` (with a 30s timeout that returns 503 + Retry-After) so
     no traffic reaches Hono before plugins finish registering routes.
     Init failures crash the process via `process.exit(1)` so docker/k8s
     restart cleanly instead of silently serving a half-initialized
     backend.

  3. **`/assets/*` fall-through.** The production frontend asset handler
     now calls `next()` instead of `c.notFound()` on miss, so
     plugin-asset routes registered later (`/assets/plugins/:pluginName/*`)
     actually get a chance to match.

  ### New: platform endpoints under `/.checkstack/*`

  - `GET /.checkstack/health` — liveness, always 200 once the process is up.
  - `GET /.checkstack/ready` — readiness, 503 until init completes and all
    critical probes pass; 200 otherwise. Returns `{ ready, checks: [...] }`
    with per-probe status, message/error and duration.

  The leading `.checkstack/` prefix namespaces platform-level endpoints
  away from plugin `/api/*`, runtime frontend assets, and the SPA wildcard,
  leaving room for additional operator endpoints in the future.

  ### New: plugin readiness API

  Plugins can contribute readiness probes via the new
  `coreServices.readinessRegistry` service:

  ```ts
  registerInit({
    deps: { readiness: coreServices.readinessRegistry },
    async init({ readiness }) {
      readiness.register({
        name: "queue.connected",
        critical: true,
        check: async () => ({
          ok: pool.isConnected(),
          message: pool.isConnected() ? undefined : "queue pool not connected",
        }),
      });
    },
  });
  ```

  Probes run in parallel, throwing probes are reported as `ok: false`,
  and non-critical probes don't block readiness.

  - @checkstack/cache-api@0.2.3
  - @checkstack/queue-api@0.2.17
  - @checkstack/common@0.7.0
  - @checkstack/healthcheck-common@1.0.0
  - @checkstack/signal-common@0.2.0

## 0.14.0

### Minor Changes

- 32d52c6: Bulk notifications affecting multiple systems and collapse lifecycle events into a single card.

  Notifications now carry an optional `subjects` array (the entities they affect) and an optional `collapseKey` (so related notifications collapse into one row per recipient). Incidents, maintenances, anomalies, healthchecks, and dependency-impact events route through these new fields, so an incident affecting three systems produces one in-app notification + one external send per subscriber instead of three. Lifecycle updates for the same entity (created → updated → resolved) also collapse, with an expandable "+N updates" timeline.

  Subject kinds are namespaced as `<pluginId>.<localKind>` and built via type-safe helpers exported from each domain's common package (`createSystemSubject`, `incidentCollapseKey`, etc.). The frontend kind registry (`registerSubjectKind`) lets plugins bind icon + label for their kinds; unknown kinds fall back to a generic chip.

  All notification strategies (SMTP, Slack, Discord, Teams, Telegram, Pushover, Gotify, Webex, Backstage) render the affected subjects natively in their format (HTML cards, Slack blocks, Discord embed fields, adaptive cards, markdown lists, etc.).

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

### Patch Changes

- 32d52c6: Fix and improve password reset flow + email branding:

  - **Fix**: password reset emails were failing with "Malformed password reset URL: missing token parameter". Better-auth puts the reset token in the URL path (`/reset-password/{token}`), not as a `?token=` query param, so the previous URL-parsing logic always failed. Now uses the `token` argument better-auth passes to `sendResetPassword` directly.
  - **UX**: the reset password page now validates the token on load via a new anonymous `validateResetToken` endpoint, so users see "Invalid Link" / "Link Expired" before typing a password rather than after submitting. Tokens are 24-char nanoid-style values (~143 bits of entropy), so exposing validity does not enable enumeration.
  - **Fix**: transactional notifications were hardcoded to `importance: "critical"`, causing password reset emails to display a misleading "CRITICAL" badge. The `sendTransactional` contract now accepts an optional `importance` field that defaults to `"info"`.
  - **Branding**: redesigned the email layout (`wrapInEmailLayout`) with a Checkstack-style engineering aesthetic — dark header with grid pattern, monospace importance badge, hardened CTA button (Outlook VML fallback + explicit text color), and force-light color scheme to prevent client auto-inversion from breaking text legibility.

- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
  - @checkstack/healthcheck-common@1.0.0
  - @checkstack/cache-api@0.2.2
  - @checkstack/queue-api@0.2.16

## 0.13.1

### Patch Changes

- Updated dependencies [208ad71]
  - @checkstack/signal-common@0.2.0
  - @checkstack/healthcheck-common@0.13.0
  - @checkstack/cache-api@0.2.1
  - @checkstack/queue-api@0.2.15

## 0.13.0

### Minor Changes

- 8d1ef12: ## Infrastructure Configuration Shell & Cache System

  ### New Packages

  - **`@checkstack/cache-api`**: Core cache abstractions — `CacheProvider` interface, `createScopedCache` factory for plugin key isolation, `CachePlugin`/`CacheManager` lifecycle interfaces.
  - **`@checkstack/cache-common`**: Shared cache types, RPC contract (`getPlugins`, `getConfiguration`, `updateConfiguration`), access rules, and plugin metadata.
  - **`@checkstack/cache-backend`**: Cache settings RPC router — exposes plugin discovery, configuration read/write endpoints with access-gated authorization.
  - **`@checkstack/cache-frontend`**: Cache configuration tab component for the Infrastructure Settings page.
  - **`@checkstack/infrastructure-common`**: Infrastructure tab registry, routes, and shared types for the IDE-style configuration shell.
  - **`@checkstack/infrastructure-frontend`**: Infrastructure Settings page with vertical tab bar, per-tab access control, and user menu integration.

  ### Modified Packages

  - **`@checkstack/backend-api`**: Added `cachePluginRegistry` and `cacheManager` to `RpcContext` and `coreServices`.
  - **`@checkstack/backend`**: Registered cache services in boot sequence, added cache config loading, extended dependency sorter for cache plugin ordering.
  - **`@checkstack/queue-frontend`**: Refactored from standalone `/queue/config` route to an infrastructure tab. Queue settings now live inside the Infrastructure Settings page.

  ### Architecture

  The former monolithic Queue Config page is replaced by a pluggable Infrastructure Settings shell (`/infrastructure/config`). Plugins register configuration tabs via `registerInfrastructureTab()` with their own access rules, icons, and components. The shell evaluates per-tab access and only renders tabs the user can see.

### Patch Changes

- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
  - @checkstack/healthcheck-common@0.12.0
  - @checkstack/common@0.7.0
  - @checkstack/cache-api@0.2.0
  - @checkstack/signal-common@0.1.10
  - @checkstack/queue-api@0.2.14

## 0.12.0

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

### Patch Changes

- Updated dependencies [26d8bae]
- Updated dependencies [26d8bae]
  - @checkstack/healthcheck-common@0.11.0
  - @checkstack/queue-api@0.2.13

## 0.11.1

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
- Updated dependencies [3c34b07]
  - @checkstack/common@0.6.5
  - @checkstack/healthcheck-common@0.10.1
  - @checkstack/signal-common@0.1.9
  - @checkstack/queue-api@0.2.12

## 0.11.0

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

### Patch Changes

- Updated dependencies [54a5f80]
  - @checkstack/healthcheck-common@0.10.0
  - @checkstack/queue-api@0.2.11

## 0.10.1

### Patch Changes

- Updated dependencies [1f191cf]
  - @checkstack/healthcheck-common@0.9.0
  - @checkstack/queue-api@0.2.10

## 0.10.0

### Minor Changes

- 23c80bc: ### Jira Data Center Support

  Added support for on-premise Jira Data Center installations alongside existing Jira Cloud support:

  - **Authentication mode switching**: New `authMode` field (`cloud` | `datacenter`) on connection configuration. Cloud uses Basic Auth (email + API token), Data Center uses Bearer Auth (Personal Access Token).
  - **API version routing**: Automatically selects REST API v3 for Cloud and v2 for Data Center.
  - **Description format**: Cloud uses Atlassian Document Format (ADF), Data Center uses plain text.
  - **Connection schema v2**: Backward-compatible — defaults to `cloud` mode for existing connections.

  ### DynamicForm `x-hidden-when` Conditional Visibility

  New generic platform feature for conditionally hiding form fields based on sibling field values:

  - Added `x-hidden-when` metadata extension to `ConfigMeta` and `JsonSchemaProperty`.
  - DynamicForm automatically hides fields and skips their validation when conditions match.
  - Used by Jira integration to hide the email field when `authMode` is `datacenter`.

### Patch Changes

- @checkstack/queue-api@0.2.9

## 0.9.0

### Minor Changes

- c0c0ed2: Introduce generic "Login Flows" to allow authentication strategies to define their own interaction patterns (form, redirect, or oauth) during registration. This fixes an issue where LDAP login attempts were incorrectly routed through the standard social login flow by instead providing a dedicated credential collection form for LDAP.

### Patch Changes

- @checkstack/queue-api@0.2.8

## 0.8.2

### Patch Changes

- 67158e2: Standardize package metadata, unify AJV versions to 8.18.0, and enforce monorepo architecture rules via updated ESLint configuration. This ensures consistent package discovery and runtime dependency safety across the platform.
- Updated dependencies [67158e2]
  - @checkstack/common@0.6.4
  - @checkstack/healthcheck-common@0.8.4
  - @checkstack/queue-api@0.2.7
  - @checkstack/signal-common@0.1.8

## 0.8.1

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
  - @checkstack/common@0.6.3
  - @checkstack/queue-api@0.2.6
  - @checkstack/healthcheck-common@0.8.3
  - @checkstack/signal-common@0.1.7

## 0.8.0

### Minor Changes

- 869b4ab: ## Health Check Execution Improvements

  ### Breaking Changes (backend-api)

  - `HealthCheckStrategy.createClient()` now accepts `unknown` instead of `TConfig` due to TypeScript contravariance constraints. Implementations should use `this.config.validate(config)` to narrow the type.

  ### Features

  - **Platform-level hard timeout**: The executor now wraps the entire health check execution (connection + all collectors) in a single timeout, ensuring checks never hang indefinitely.
  - **Parallel collector execution**: Collectors now run in parallel using `Promise.allSettled()`, improving performance while ensuring all collectors complete regardless of individual failures.
  - **Base strategy config schema**: All strategy configs now extend `baseStrategyConfigSchema` which provides a standardized `timeout` field with sensible defaults (30s, min 100ms).

  ### Fixes

  - Fixed HTTP and Jenkins strategies clearing timeouts before reading the full response body.
  - Simplified registry type signatures by using default type parameters.

### Patch Changes

- @checkstack/queue-api@0.2.5

## 0.7.0

### Minor Changes

- 3dd1914: Migrate health check strategies to VersionedAggregated with \_type discriminator

  All 13 health check strategies now use `VersionedAggregated` for their `aggregatedResult` property, enabling automatic bucket merging with 100% mathematical fidelity.

  **Key changes:**

  - **`_type` discriminator**: All aggregated state objects now include a required `_type` field (`"average"`, `"rate"`, `"counter"`, `"minmax"`) for reliable type detection
  - The `HealthCheckStrategy` interface now requires `aggregatedResult` to be a `VersionedAggregated<AggregatedResultShape>`
  - Strategy/collector `mergeResult` methods return state objects with `_type` (e.g., `{ _type: "average", _sum, _count, avg }`)
  - `mergeAggregatedBucketResults`, `combineBuckets`, and `reaggregateBuckets` now require `registry` and `strategyId` parameters
  - `HealthCheckService` constructor now requires both `registry` and `collectorRegistry` parameters
  - Frontend `extractComputedValue` now uses `_type` discriminator for robust type detection

  **Breaking Change**: State objects now require `_type`. Merge functions automatically add `_type` to output. The bucket merging functions and `HealthCheckService` now require additional required parameters.

### Patch Changes

- @checkstack/queue-api@0.2.4

## 0.6.0

### Minor Changes

- 48c2080: Migrate aggregation from batch to incremental (`mergeResult`)

  ### Breaking Changes (Internal)

  - Replaced `aggregateResult(runs[])` with `mergeResult(existing, run)` interface across all HealthCheckStrategy and CollectorStrategy implementations

  ### New Features

  - Added incremental aggregation utilities in `@checkstack/backend-api`:
    - `mergeCounter()` - track occurrences
    - `mergeAverage()` - track sum/count, compute avg
    - `mergeRate()` - track success/total, compute %
    - `mergeMinMax()` - track min/max values
  - Exported Zod schemas for internal state: `averageStateSchema`, `rateStateSchema`, `minMaxStateSchema`, `counterStateSchema`

  ### Improvements

  - Enables O(1) storage overhead by maintaining incremental aggregation state
  - Prepares for real-time hourly aggregation without batch accumulation

### Patch Changes

- Updated dependencies [f676e11]
  - @checkstack/common@0.6.2
  - @checkstack/signal-common@0.1.6
  - @checkstack/queue-api@0.2.3

## 0.5.2

### Patch Changes

- 0b9fc58: Fix workspace:\* protocol resolution in published packages

  Published packages now correctly have resolved dependency versions instead of `workspace:*` references. This is achieved by using `bun publish` which properly resolves workspace protocol references.

- Updated dependencies [0b9fc58]
  - @checkstack/common@0.6.1
  - @checkstack/queue-api@0.2.2
  - @checkstack/signal-common@0.1.5

## 0.5.1

### Patch Changes

- Updated dependencies [db1f56f]
  - @checkstack/common@0.6.0
  - @checkstack/signal-common@0.1.4
  - @checkstack/queue-api@0.2.1

## 0.5.0

### Minor Changes

- 66a3963: Add `SafeDatabase` type to prevent Drizzle relational query API usage at compile-time

  - Added `SafeDatabase<S>` type that omits the `query` field from Drizzle's `NodePgDatabase`
  - Updated `DatabaseDeps` to use `SafeDatabase` for all plugin database injection
  - Updated `RpcContext.db` and `coreServices.database` to use the safe type
  - Updated test utilities to use `SafeDatabase`

  This change prevents accidental usage of the relational query API (`db.query`) which is blocked at runtime by the scoped database proxy.

### Patch Changes

- Updated dependencies [2c0822d]
  - @checkstack/queue-api@0.2.0

## 0.4.1

### Patch Changes

- 8a87cd4: Fixed anonymous user access to public endpoints with instance-level access rules

  The RPC middleware now correctly checks if anonymous users have global access via the anonymous role before denying access to single-resource public endpoints. Also added support for contract-level `instanceAccess` override allowing bulk endpoints to share the same access rule as single endpoints.

- Updated dependencies [8a87cd4]
  - @checkstack/common@0.5.0
  - @checkstack/queue-api@0.1.3
  - @checkstack/signal-common@0.1.3

## 0.4.0

### Minor Changes

- 83557c7: ## Multi-Type Editor Schema Support

  - Added `editorTypes` support to zod-config for multi-type editor fields
  - Extended schema-utils to handle editor type annotations

### Patch Changes

- Updated dependencies [83557c7]
  - @checkstack/common@0.4.0
  - @checkstack/queue-api@0.1.2
  - @checkstack/signal-common@0.1.2

## 0.3.3

### Patch Changes

- d94121b: Add group-to-role mapping for SAML and LDAP authentication

  **Features:**

  - SAML and LDAP users can now be automatically assigned Checkstack roles based on their directory group memberships
  - Configure group mappings in the authentication strategy settings with dynamic role dropdowns
  - Managed role sync: roles configured in mappings are fully synchronized (added when user gains group, removed when user leaves group)
  - Unmanaged roles (manually assigned, not in any mapping) are preserved during sync
  - Optional default role for all users from a directory

  **Bug Fix:**

  - Fixed `x-options-resolver` not working for fields inside arrays with `.default([])` in DynamicForm schemas
  - @checkstack/queue-api@0.1.1

## 0.3.2

### Patch Changes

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

- Updated dependencies [180be38]
- Updated dependencies [7a23261]
  - @checkstack/queue-api@0.1.0
  - @checkstack/common@0.3.0
  - @checkstack/signal-common@0.1.1

## 0.3.1

### Patch Changes

- Updated dependencies [9a27800]
  - @checkstack/queue-api@0.0.6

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

- 827b286: Add array assertion operators for string array fields

  New operators for asserting on array fields (e.g., playerNames in RCON collectors):

  - **includes** - Check if array contains a specific value
  - **notIncludes** - Check if array does NOT contain a specific value
  - **lengthEquals** - Check if array length equals a value
  - **lengthGreaterThan** - Check if array length is greater than a value
  - **lengthLessThan** - Check if array length is less than a value
  - **isEmpty** - Check if array is empty
  - **isNotEmpty** - Check if array has at least one element

  Also exports a new `arrayField()` schema factory for creating array assertion schemas.

### Patch Changes

- f533141: Enforce health result factory function usage via branded types

  - Added `healthResultSchema()` builder that enforces the use of factory functions at compile-time
  - Added `healthResultArray()` factory for array fields (e.g., DNS resolved values)
  - Added branded `HealthResultField<T>` type to mark schemas created by factory functions
  - Consolidated `ChartType` and `HealthResultMeta` into `@checkstack/common` as single source of truth
  - Updated all 12 health check strategies and 11 collectors to use `healthResultSchema()`
  - Using raw `z.number()` etc. inside `healthResultSchema()` now causes a TypeScript error

- aa4a8ab: Fix anonymous users not seeing public list endpoints

  Anonymous users with global access rules (e.g., `catalog.system.read` assigned to the "anonymous" role) were incorrectly getting empty results from list endpoints with `instanceAccess.listKey`. The middleware now properly checks if anonymous users have global access before filtering.

  Added comprehensive test suite for `autoAuthMiddleware` covering:

  - Anonymous endpoints (userType: "anonymous")
  - Public endpoints with global and instance-level access rules
  - Authenticated, user-only, and service-only endpoints
  - Single resource access with team-based filtering

- Updated dependencies [9faec1f]
- Updated dependencies [f533141]
  - @checkstack/common@0.2.0
  - @checkstack/signal-common@0.1.0
  - @checkstack/queue-api@0.0.5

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

### Patch Changes

- 97c5a6b: Fix collector lookup when health check is assigned to a system

  Collectors are now stored in the registry with their fully-qualified ID format (ownerPluginId.collectorId) to match how they are referenced in health check configurations. Added `qualifiedId` field to `RegisteredCollector` interface to avoid re-constructing the ID at query time. This fixes the "Collector not found" warning that occurred when executing health checks with assigned systems.

- Updated dependencies [8e43507]
  - @checkstack/common@0.1.0
  - @checkstack/queue-api@0.0.4
  - @checkstack/signal-common@0.0.4

## 0.1.0

### Minor Changes

- f5b1f49: Added collector registry lifecycle cleanup during plugin unloading.

  - Added `unregisterByOwner(pluginId)` to remove collectors owned by unloading plugins
  - Added `unregisterByMissingStrategies(loadedPluginIds)` for dependency-based pruning
  - Integrated registry cleanup into `PluginManager.deregisterPlugin()`
  - Updated `registerCoreServices` to return global registries for lifecycle management

### Patch Changes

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

- Updated dependencies [f5b1f49]
  - @checkstack/common@0.0.3
  - @checkstack/queue-api@0.0.3
  - @checkstack/signal-common@0.0.3

## 0.0.2

### Patch Changes

- d20d274: Initial release of all @checkstack packages. Rebranded from Checkmate to Checkstack with new npm organization @checkstack and domain checkstack.dev.
- Updated dependencies [d20d274]
  - @checkstack/common@0.0.2
  - @checkstack/queue-api@0.0.2
  - @checkstack/signal-common@0.0.2

## 1.1.0

### Minor Changes

- a65e002: Add compile-time type safety for Lucide icon names

  - Add `LucideIconName` type and `lucideIconSchema` Zod schema to `@checkstack/common`
  - Update backend interfaces (`AuthStrategy`, `NotificationStrategy`, `IntegrationProvider`, `CommandDefinition`) to use `LucideIconName`
  - Update RPC contracts to use `lucideIconSchema` for proper type inference across RPC boundaries
  - Simplify `SocialProviderButton` to use `DynamicIcon` directly (removes 30+ lines of pascalCase conversion)
  - Replace static `iconMap` in `SearchDialog` with `DynamicIcon` for dynamic icon rendering
  - Add fallback handling in `DynamicIcon` when icon name isn't found
  - Fix legacy kebab-case icon names to PascalCase: `mail`→`Mail`, `send`→`Send`, `github`→`Github`, `key-round`→`KeyRound`, `network`→`Network`, `AlertCircle`→`CircleAlert`

### Patch Changes

- b4eb432: Fixed TypeScript generic contravariance issue in notification strategy registration.

  The `register` and `addStrategy` methods now use generic type parameters instead of `unknown`, allowing notification strategy plugins with typed OAuth configurations to be registered without compiler errors. This fixes contravariance issues where function parameters in `StrategyOAuthConfig<TConfig>` could not be assigned when `TConfig` was a specific type.

- Updated dependencies [a65e002]
  - @checkstack/common@0.2.0
  - @checkstack/queue-api@1.0.1
  - @checkstack/signal-common@0.1.1

## 1.0.0

### Major Changes

- 81f3f85: ## Breaking: Unified Versioned<T> Architecture

  Refactored the versioning system to use a unified `Versioned<T>` class instead of separate `VersionedSchema`, `VersionedData`, and `VersionedConfig` types.

  ### Breaking Changes

  - **`VersionedSchema<T>`** is replaced by `Versioned<T>` class
  - **`VersionedData<T>`** is replaced by `VersionedRecord<T>` interface
  - **`VersionedConfig<T>`** is replaced by `VersionedPluginRecord<T>` interface
  - **`ConfigMigration<F, T>`** is replaced by `Migration<F, T>` interface
  - **`MigrationChain<T>`** is removed (use `Migration<unknown, unknown>[]`)
  - **`migrateVersionedData()`** is removed (use `versioned.parse()`)
  - **`ConfigMigrationRunner`** is removed (migrations are internal to Versioned)

  ### Migration Guide

  Before:

  ```typescript
  const strategy: HealthCheckStrategy = {
    config: {
      version: 1,
      schema: mySchema,
      migrations: [],
    },
  };
  const data = await migrateVersionedData(stored, 1, migrations);
  ```

  After:

  ```typescript
  const strategy: HealthCheckStrategy = {
    config: new Versioned({
      version: 1,
      schema: mySchema,
      migrations: [],
    }),
  };
  const data = await strategy.config.parse(stored);
  ```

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

- 71275dd: fix: Anonymous and non-admin user authorization

  - Fixed permission metadata preservation in `plugin-manager.ts` - changed from outdated `isDefault` field to `isAuthenticatedDefault` and `isPublicDefault`
  - Added `pluginId` to `RpcContext` to enable proper permission ID matching
  - Updated `autoAuthMiddleware` to prefix contract permission IDs with the pluginId from context, ensuring that contract permissions (e.g., `catalog.read`) correctly match database permissions (e.g., `catalog-backend.catalog.read`)
  - Route now uses `/api/:pluginId/*` pattern with Hono path parameters for clean pluginId extraction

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
- Updated dependencies [b55fae6]
- Updated dependencies [8e889b4]
- Updated dependencies [81f3f85]
  - @checkstack/common@0.1.0
  - @checkstack/queue-api@1.0.0
  - @checkstack/signal-common@0.1.0
