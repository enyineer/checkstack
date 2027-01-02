# @checkstack/backend

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/api-docs-common@1.0.1
  - @checkstack/auth-common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/cache-api@1.0.1
  - @checkstack/cache-utils@1.0.1
  - @checkstack/pluginmanager-common@1.0.1
  - @checkstack/queue-api@1.0.1
  - @checkstack/secrets-common@1.0.1
  - @checkstack/signal-backend@1.0.1
  - @checkstack/signal-common@1.0.1
  - @checkstack/updates-backend-api@1.0.1

## 1.0.0

### Major Changes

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

- fe5dedc: Plugins declare the Checkstack host versions they support as `checkstack.engines` (a semver range of the platform release, e.g. `"^1.0.0"`).

  - The installer refuses a plugin whose range excludes the host, and a third-party plugin that declares none, in the validate step: before the artifact is stored, the `plugins` row is written or anything is migrated. First-party `@checkstack/*` packages ship with the host and may omit it.
  - At boot every runtime plugin's range is evaluated before any plugin is imported, registered, sorted or migrated. An incompatible plugin (and a plugin that needs it, and the rest of its bundle) leaves the load set, so none of its migrations run; the host keeps booting, logs the reason, records a failed `in-process-load` event and leaves its frontend remote out. A plugin installed before the field existed and still without it keeps loading.
  - `@checkstack/common` exports `enginesRangeSchema`, `hostEnginesRange` and `isFirstPartyPackage`; the `checkstack` block schema gains an optional `engines`.
  - Scaffolds (`create`, `create-checkstack-plugin`) emit `engines` as `^<host major>.0.0`, derived from the host version at scaffold time.
  - `checkstack-scripts doctor` (and so `plugin-pack`) gains a `compatibility` check (`engines` present, a valid bounded range that includes the host release the `@checkstack/*` dependencies belong to) and a `shared-deps` check (frontend dependencies on the Module Federation singletons match what the host shares; the vite config builds through `defineFederationRemote`).
  - `@checkstack/frontend-api` splits the shared-singleton declaration into `@checkstack/frontend-api/federation-shared` (re-exported by `/federation`) so tooling can read it without loading Vite.

  BREAKING CHANGES:

  - Installing a third-party plugin package without `checkstack.engines` is refused. Add `"checkstack": { "engines": "^<host major>.0.0" }` and re-pack.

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

- fe5dedc: Real names instead of raw plugin ids in the access UI. A plugin's display name is now declared once as `title` on its metadata (`definePluginMetadata`) and flows through `defineCapabilities` (`CapabilityDefinition.pluginTitle`), `auth.getCapabilities` group titles, the Guest access page, the Access checker and AI output, so group headings read "Health checks" and "GitOps" instead of "Healthcheck" and "Gitops". Resource types get a `label` / `labelPlural` on their access rule pair (`accessPair(..., { label })`), served by `auth.getResourceKinds` (`labelPlural` is new and additive), so the team page lists "Health checks" instead of "Healthcheck (healthcheck)". `bun run check:capabilities` reports a plugin with capabilities but no title. The frontend keeps no label map.
- fe5dedc: Deleting an object no longer leaves team grants behind. A procedure declares `deletes: { resourceType, idParam | resultsKey }` in its contract metadata and `autoAuthMiddleware` releases the grants after the handler succeeds, for every caller (users, applications, other plugins) and for bulk deletes (only ids reported `deleted` or `notFound`). It is declared on the delete procedures of every team-scoped type (systems, groups, environments, incidents, maintenances, health checks, SLOs, dependencies, dashboards, status pages, automations, telemetry sources, trace/log/metric streams, secrets); a conformance test fails when one is forgotten. `AuthService.deleteObjectRelations` is added to the S2S auth interface (mocked in test utils, a no-op in the dev auth fake).

  The auth plugin also sweeps orphan grants at boot and every six hours under an advisory lock: only object types with a registered resolver are examined, only ids the owning plugin did not return are deleted, a resolver that is missing or throws never deletes anything, type-level grants and tuples younger than ten minutes are kept, and a second run finds nothing. Telemetry sources now register a resource resolver. `auth.resolveResourceNames` returns the unknown ids in an additive optional `missing` list, and the team page and the user access sheet show such a grant as "Deleted incident" (type-aware) with a remove button instead of a raw id.

- fe5dedc: Per-plugin API contract versions. Every plugin contract now carries its own version (default `1`, declared as `apiVersion` on the plugin metadata or `{ version }` on a second `createClientDefinition` / `rpc.registerRouter`) and is served at `/api/<pluginId>/v<N>/...` and `/rest/<pluginId>/v<N>/...`. The unversioned `/api/<pluginId>/...` and `/rest/<pluginId>/...` paths are a permanent alias of v1, so every existing client, 0.x URL and OAuth redirect URI keeps working. An unknown version returns a 404 that lists the versions the plugin serves.

  - OpenAPI (`/api/openapi.json`) is one document with versioned paths and `deprecated: true` flags.
  - The frontend client, backend `rpcClient.forPlugin`, the generated SDK and the AI/MCP tool calls address the versioned path of the contract they were built against.
  - New `meta.deprecated` on procedures, surfaced in OpenAPI, the SDK (JSDoc `@deprecated`), the API docs page and AI tool descriptions.
  - New `check:api-stability` / `generate:api-snapshots` guard (`api-snapshots/`) that fails when a procedure is removed or an incompatible schema change lands inside an existing contract version.
  - New policy page `developer-guide/architecture/api-versioning` and rule `.claude/rules/api-stability.md`; changesets are major-bump after 1.0.

- fe5dedc: Overhaul the API reference. Procedures gain an optional structured `docs` meta (summary, description, side effects, notes, errors, idempotency) shared by OpenAPI, the reference page, the SDK JSDoc and AI tools. A new `api-docs-backend` serves `getOverview`, `searchEndpoints` and `getEndpoint` (also exposed as AI tools with a `building-integrations` guidance section). The page gets a schema viewer (tree, example, raw JSON Schema), curl/fetch/SDK snippets with the real base URL, search and filters including a team-aware "my access" verdict, and a guarded Try it. `check:api-docs` fails CI when a procedure has no summary.
- fe5dedc: Installing a plugin from a GitHub release now works for private repositories: the file is downloaded through the GitHub API, which accepts the access token.

  An access token is only sent to the host it belongs to. That is `api.github.com`, unless the environment variable with the same name plus `_HOST` names another host. A token variable must be `GITHUB_TOKEN` or start with `GITHUB_TOKEN_`.

  If you install plugins from GitHub Enterprise with a token, set the host once, for example `GITHUB_TOKEN_HOST=github.example.com`. If your token variable has another name, rename it. Plugins that are already installed are not affected.

- fe5dedc: GitHub and GitLab providers keep syncing from the right host while instances of version 0.x still run during an upgrade, also when the first start of the new version stops halfway.

  A plugin can now name migrations that must be committed together, in `drizzle/commit-together.json`. All others are still committed one by one.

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

- fe5dedc: `checkstack-dev --as <admin|editor|viewer|guest>` runs the dev instance as a persona. `admin` stays the default (every access rule). `editor` and `viewer` are real seeded users (role, team, team grants) authorized by the production auth path, and `guest` is the anonymous caller, so a plugin is exercised the way a team-scoped or read-only user would see it. A dev-only badge in the frontend switches persona without a restart.

  The dev server also gets an embedded Postgres: with no `--db-url` / `DATABASE_URL` it starts Postgres 16 in `./.checkstack/dev-db` and prints the location (it never picks up a Postgres just because one answers on `localhost:5432`); a configured but unreachable database is an error. New flags `--embedded-db` and `--db-dir`. The dev server now always co-loads the auth and notification plugins (and can resolve the in-memory queue and cache providers, so scheduled jobs run in dev), resolves co-loaded plugins' own dependencies, and runs their migrations on a fresh database.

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

- fe5dedc: GitOps kind names stay unqualified, but first-party names are reserved. The plugin loader sets `PluginMetadata.firstParty` from the package it loaded (a plugin cannot set it itself). A third-party plugin cannot register a kind named like a first-party kind (same name or a lookalike), may extend any kind only under its own namespace (its plugin id, optionally followed by a hyphenated suffix), and cannot use a namespace that reads like a first-party namespace or equals a field of the kind's own spec. A name a first-party plugin claims after a third-party plugin took it goes to the first-party plugin and the host logs a warning.
- fe5dedc: Graceful shutdown on SIGTERM/SIGINT: readiness flips to 503, the server stops accepting connections, in-flight requests drain, plugin shutdown hooks and cleanup handlers run in reverse dependency order, then queue workers, the cache and the database pools close. A second signal or `CHECKSTACK_SHUTDOWN_TIMEOUT_MS` (default 25s) forces exit 1. New optional `CHECKSTACK_SHUTDOWN_READINESS_DELAY_MS`.

  State and scale: no new state; every pod drains its own connections and queue workers, and unfinished queue jobs are re-delivered by the queue backend, so a read returns the same answer on every pod.

- fe5dedc: A registration-time input-bounds audit replaces the 12 generated per-package `input-bounds.test.ts` files. Every string and array in a contract procedure input must be bounded: the plugin manager checks it at boot in development and test (`validateContractInputBounds`, like `enforceConfigBounds`), `bun run check:input-bounds` runs it over every `*-common` contract and is part of `bun run check`, and `auditContractInputBounds` is exported from `@checkstack/common`. The tests that pin exact limits and defaults (healthcheck, incident, maintenance, slo, anomaly and satellite list windows) stay.

  The audit found about 80 unbounded inputs, now bounded (automation definitions, script test env maps, the plugin install source, notification registration and delivery schedule fields, sandbox network allow list, status page theme, telemetry bindings, link URLs, service-only auth inputs and more). `signal-backend` asks `auth.filterUsersByAccessRule` in chunks of 1000 ids to stay within the new bound.

  BREAKING CHANGES:

  - An input that used to pass with an oversized string or array (for example a link URL over 2000 characters, an automation condition list over 200 entries, a plugin source field over its limit) is rejected with `BAD_REQUEST`. Stored data is not affected: only the contract inputs are validated.

- fe5dedc: Adopt the `instanceAccess` union and the `listFilter` read scope.

  Every list and search that used the `listKey` post-filter (34 endpoints) now applies the caller's read scope inside its query, so pages and totals count only readable rows. Health-check and dependency bulk reads keyed by system id (`getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHeartbeat`, `getBulkSystemHealthMatrix`, `getBulkWarnings`) now authorize on `catalog.system` read instead of a type nobody holds grants on, so team-scoped callers see their systems. Redundant `registerAccessRules` calls are gone (the router registers the rules its contract uses). The scaffold templates use the new API. Rule ids and persisted grants are unchanged.

- fe5dedc: Adds coreServices.rpcClientAsUser: an RPC client that acts as a given user. Its short-lived token resolves live to a real user principal (roles, access rules, teams), so every call goes through normal access-rule and team enforcement, and fails closed.
- fe5dedc: Pass the settings `beforeChange` hook through `env.registerSettings`, and download plugin tarballs and registry metadata (npm, GitHub) through `createExternalFetch`, so the configured proxy and trusted certificates apply to plugin installs.
- fe5dedc: Plugin authoring gets typed registration helpers.

  New: `env.registerJob`, `env.registerWorker` (with a typed `enqueue`), `env.onUserDeleted`, `registerInit({ clients })` with `optional(...)`, `notFound` / `orThrow`, `meta.emits` with `emitsSignal`, and `createMockRpcClient` / `mockApi` / `mockClient` in `@checkstack/test-utils-backend`. Queue names, consumer groups, recurring-job keys, signal ids and hook ids are unchanged.

  BREAKING CHANGES:

  - `@checkstack/signal-common`: `createSignal` requires `scope` (`"plugin"` or `{ resourceKey }`). Add `scope: "plugin"` to keep today's behavior.
  - `@checkstack/frontend-api`: the `signals:` registry on `createFrontendPlugin` is removed. Invalidation derives from the `resourceKey` in the signal envelope; delete the registry.
  - `@checkstack/auth-backend`: `authHooks.userDeleted` is removed. Use `env.onUserDeleted(handler)`.
  - `@checkstack/automation-backend`: `ActionDefinition.requiredAccessRules` takes access rule objects instead of qualified id strings, and `connectionProviderId` is typed `<pluginId>.<providerId>`.

- fe5dedc: New `pluginmanager.listExtensionPoints` lists every extension point with what each plugin registered (also an AI read tool). Settings procedures from `defineSettings` are merged into a plugin router by the host. The navigation findability settings and the queue lag thresholds are `defineSettings` definitions; their procedure names and persisted ids are unchanged.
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

- fe5dedc: Push checks platform support: a health-check strategy can declare `capabilities.execution: "push"` (default `"pull"`, so every existing strategy is unchanged).

  - `healthcheck-backend-api`: new `execution` capability with `strategyExecution` / `isPushStrategy`, optional `createObservationClient` and `loadLastObservation` on a strategy, and the `healthcheckServices.pushRunRecorder` service (`PushRunRecorder`) through which a push plugin records a received call or a synthesized missed call as a run.
  - `healthcheck-backend`: the executor, the schedule reconciler (which now takes the strategy `registry` and cancels a stale job), adaptive timeouts and the slow-check classifier skip push strategies; a satellite assignment of a push check is refused with a clear message (associate, create-and-assign, check defaults); "Test now" grades the last received call instead of probing; the run recorder reuses the shared post-run path and can stamp a run at its deadline.
  - `backend-api` and `backend`: `rpc.registerHttpHandler({ handler, mount: { segment, secretPathSegments }, maxBodyBytes })` mounts a handler at a short, stable `/api/<segment>` path that does not carry the plugin id. It runs before platform authentication, never shadows a plugin, is never served on a custom public domain, may declare a body limit below the platform default, and has its secret path segments redacted from request logs.
  - `healthcheck-frontend`: the check editor hides the location pickers and the check interval for a push check.

  - `healthcheck-backend-api`: collectors can set `defaultRulesWhenUnruled` so an entry with no rules is graded by the contract defaults on every path; strategies can implement `expectedIntervalSeconds`, which the platform stores as a push check's `intervalSeconds`. `PushRunRecorder` calls take an `idempotencyKey` and report `duplicate`.
  - `healthcheck-backend`: new nullable `health_check_runs.idempotency_key` (unique where set; migration 0028, existing rows untouched) so a retried or recovered push run records once; push runs carry the source label "Push".

- fe5dedc: Freeze the queue and cache backend contracts for 1.0. `api-snapshots/queue.v1.json` and `api-snapshots/cache.v1.json` were regenerated with `--accept-breaking` (the queue and cache RPC shapes below changed inside the unreleased v1).

  New: backends declare what they are. `QueuePlugin.capabilities` (`distributed`, `persistent`, `recurring`, `delay`, `priority`) and `CachePlugin.capabilities` (`distributed`, `persistent`, `stats`, `listEntries`) are required, and the in-process backend declares `isDefault`. The platform never branches on a backend id any more: the settings pages warn for any backend whose `capabilities.distributed` is `false`, the managers start a fresh install on the backend that declares `isDefault` (at most one, and its config must parse `{}`; a second one throws naming both plugins), and the cache runtime panel offers stats and entries from the declared `stats` / `listEntries`. The ids `memory`, `bullmq` and `redis` are persisted data and stay as they are, so stored configuration keeps working.

  New: declared lifecycle and connection tests. `CacheProvider.close?()` replaces the `"stop" in provider` duck typing; `CacheProvider.testConnection?()` and `Queue.testConnection()` answer with a `ConnectionTestOutcome`. New `queue.testConnection` and `cache.testConnection` RPCs and a Test panel on both settings tabs check a draft before it is saved; `setActiveBackend` refuses to switch when the check fails. When the plugin that contributed the ACTIVE backend is uninstalled, the managers close and drop what they built from it, log an error and report `unavailable` (`getActiveState()`, `status` / `unavailableReason` on `getConfiguration`) instead of serving a dead backend; reinstalling the plugin rebuilds it from the stored configuration. A contributor that forgets `contributes: [queueBackendExtensionPoint]` / `[cacheBackendExtensionPoint]` now fails its boot with a clear message (`scripts/extension-point-ordering.test.ts` checks it statically).

  BREAKING CHANGES:

  - `QueuePlugin.createQueue({ name, config, logger })` (was `createQueue(name, config, logger)`) and `CachePlugin.createProvider({ config, logger })` (was `createProvider(config, logger)`). `CreateQueueArgs` and `CreateProviderArgs` are exported.
  - `QueuePlugin` and `CachePlugin` require `capabilities`; `label` and `description` are `Text`, `icon` is optional.
  - `Queue.enqueue({ data, options })`, `consume({ consumer, options })`, `scheduleRecurring({ data, options })`, `cancelRecurring({ jobId })`, `getRecurringJobDetails({ jobId })` take one object. `EnqueueOptions` and `ScheduleRecurringOptions` are exported. `Queue.testConnection()` returns `Promise<ConnectionTestOutcome>` (was `Promise<void>` that threw).
  - `CacheProvider.get({ key })`, `set({ key, value, ttlMs })`, `delete({ key })`, `deleteByPrefix({ prefix })`, `has({ key })`. `getStats` and `listEntries` are implemented if and only if the plugin declares `capabilities.stats` / `capabilities.listEntries`. `stop()` is replaced by `close()`.
  - `CachedScope` (`@checkstack/cache-utils`): `wrap({ key, loader, ttlMs })`, `wrapMany({ ids, keyFor, loader, ttlMs })`, `wrapManyBatched({ ids, keyFor, load, ttlMs })`, `invalidate({ key })`, `invalidatePrefix({ prefix })` and `onError({ op, error })`.
  - `QueueManager.setActiveBackend({ pluginId, config })` and `CacheManager.setActiveBackend({ pluginId, config })`; both managers gain `testBackend({ pluginId, config })` and `getActiveState()`.
  - `UnrecoverableJobError({ message, cause })` takes one object.
  - `queue.getPlugins` and `cache.getPlugins` answer the shared registry metadata (`label`, `description`, `icon`, ...) plus `capabilities` and `isDefault`: `displayName` is now `label`. `getConfiguration` and `updateConfiguration` add `status` (`active` or `unavailable`) and `unavailableReason`. `PluginConfigForm` in `@checkstack/ui` takes `label` instead of `displayName`.
  - `createMockQueueManager` (`@checkstack/test-utils-backend`) follows the new `Queue` and `QueueManager` shapes.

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

- fe5dedc: Plugin-defined ids are shown by their display names everywhere. New display-name namespaces: `plugin` (pluginmanager-frontend, backed by the new `pluginmanager.getPluginTitles` procedure), `automationTrigger`, `automationAction` and `artifactType` (automation-frontend), `notificationStrategy` (notification-frontend), `resourceType`, `accessRule` and `authProvider` (auth-frontend).

  Raw ids no longer appear in automation run details, the trigger and template owner badges, the role editor, linked-account requests, team resource grants and coverage, resource pickers, delivery attempts, log pattern chips, storage backend labels, dashboard "not installed" messages, satellite readiness and the cache runtime panel. Home sections require a title. The `checkstack/no-raw-id-display` lint rule now flags `IdText` used as a definition label and names guessed from ids, `renderProblemEvidence` fails when a renderer prints a plugin-defined id, and the E2E id-leak scanner flags `<pluginId>.<slug>` text.

- fe5dedc: Scripts, pipelines and SDK clients written for Checkstack 0.x keep working. The unversioned paths (`/api/<plugin>/...`, `/rest/<plugin>/...`) answer the way 0.x did: a renamed procedure is still found, a renamed input field is still understood and a response still holds the fields it had. A procedure whose feature is gone answers `410` with what to use instead. The versioned paths (`/api/<plugin>/v1/...`) are unchanged.

  - New in `@checkstack/backend-api`: the `LegacyApi` type with `legacyRename`, `legacyInputFields`, `legacyBareId`, `legacyOutput`, `legacyWholeList` and `legacyGone`, passed as `rpc.registerRouter({ router, contract, legacyApi })`.
  - A test compares the recorded 0.149.0 contracts with the current ones, so a difference cannot ship without a translation.

- fe5dedc: Add the `coreServices.rateLimiter` core service: a fixed-window limit shared by every pod (`take({ key, max, windowMs })`), backed by the same atomic Postgres upsert as the verification-code limits, namespaced per plugin and failing closed. `createFakeRateLimiter` in `@checkstack/test-utils-backend` stands in for it in unit tests.

  The health check "Test now" limit (10 per user per minute) now uses it, so concurrent requests on several pods can no longer exceed the limit (the cache-based counter was a non-atomic read-then-write).

- fe5dedc: Supports `env.registerServiceFactory` for plugin-provided services bound to the consuming plugin (boot and runtime-installed plugins).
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

- fe5dedc: Contribute opt-in usage reporting metrics (bucketed sizes, health checks by strategy, incidents opened, automation runs, AI tool calls by tool name) through `usageMetricsExtensionPoint`. `backend-api` gains `coreServices.platformInfo` and an unhandled-error listener the backend notifies on genuine 500s; the backend registers the platform info service. Everything is inert unless a platform admin opts in.

  State and scale: counters live in Postgres (usage-reporting-backend), written write-behind in batches; one report per cluster per day from a scheduled queue job.

  Only first-party identifiers leave the installation: counter keys, gauge labels, page ids and error fingerprints that name a third-party plugin are dropped or folded into `other` / `third_party` / `unknown`, error classes are reduced to an allowlist, and `platformInfo.listLoadedPlugins` now returns both backend and frontend plugin rows (`type`). The report schema is versioned (`usageReportSchemas`) so the ingest Worker keeps accepting older versions, `basic.version`, runtime and infrastructure fields are strictly validated, and the unmeasured `nodes` field is removed. The consent level can no longer be changed by an AI agent.

- fe5dedc: Add generic verification codes as a platform service, `coreServices.verification`. A plugin issues a 6-digit code bound to the signed-in user, a purpose and a subject (`issue({ userId, purpose, subject, requester, action })` returns `{ challengeId, code, expiresAt, message }`), delivers it itself, and confirms what the user types (`confirm({ userId, purpose, challengeId, code })`). Codes are stored as a peppered HMAC in the new core `verification_challenges` table, expire (default 10 minutes), lock after `maxAttempts` wrong entries (spent atomically in Postgres), are single use, and a re-issue replaces the open code. Issue rate limits (5 per hour per user, 3 per hour per subject) live on the shared platform cache. Every outcome is written to the `verification_events` audit table; an hourly core job sweeps expired codes and events older than 90 days. `buildVerificationMessage` words the message so it names who asked.

  Harden internal JWT verification: internal tokens are now stamped with the `checkstack:internal` issuer, and verification rejects any token that carries an audience, a foreign issuer or no expiry. Tokens minted before the upgrade (no issuer) stay valid until they expire.

  `NotificationContactResolution`'s `user-config` variant gains `fallbackToEmail`, for strategies that can reach a user without the configured field.

- fe5dedc: Jobs and kinds of things have readable names. Every background job and worker brings a `label`, and the job table shows it: "Delete unused files" instead of a queue name. The table has a new first tab "Scheduled" with the next run of every repeating job. Jobs that were queued before this version get their name by looking up the job, so nothing has to be done after an upgrade.

  BREAKING CHANGES:

  - `label` is required in `env.registerJob` and `env.registerWorker` (`JobSpec` and `WorkerSpec` in `@checkstack/backend-api`). Write what the job does: "Delete unused files".
  - `labelPlural` is required in `defineResource` and `defineAccessRule` (`@checkstack/common`). There is no guess from the singular any more.
  - `QueueManager` in `@checkstack/queue-api` has a new method `labelJobs`, `listJobs` and `listSkippedJobs` return a `label` for each job, and `JobState` has the new value `scheduled`. A queue plugin returns the next runs of its schedules for it, and leaves them out of `pending`.
  - `JobSummaryDto` and the skipped jobs in `@checkstack/queue-common` have a required `label`.

- fe5dedc: Installing, upgrading and uninstalling a plugin says beforehand what changes, in words:

  - The dialog names the plugin by its display name and says what it brings, that it can read and change all data, which version it replaces and that no restart is needed. You type the display name to confirm.
  - A plugin that cannot work here is refused with the reason. Before, the confirm button stayed active although the install had to fail.
  - Uninstalling names every plugin that stops working too, and says what happens to the data.
  - Problems are sentences. What the server reported is behind "Details".
  - The Plugins page shows the plugins you installed first and folds the built-in ones. Built-in plugins show the Checkstack release, installed ones the version of their server package, the same on the About page.

  BREAKING CHANGES:

  - `groupPackagesByFeature` takes `titles` and `releaseVersion`, and a `PluginFeature` has `installedByYou` and an optional `version`.
  - `pluginOriginLabel` is removed. Use `installedByYou`.
  - `pluginmanager.list` also returns `releaseVersion`, and both previews return `titles` (display names by package name).
  - `GET /api/about` returns `releaseVersion` and `plugins` (`title`, `version`, `installed`). `coreVersion` and package names are gone.

- fe5dedc: Plugin migrations now build indexes on existing tables online and automatically. Before a plugin's pending migrations run, the runner finds plain `CREATE [UNIQUE] INDEX` statements whose table already exists and builds them with `CREATE INDEX CONCURRENTLY IF NOT EXISTS` outside the migration transaction, so writes are never blocked. The statements are rewritten to `IF NOT EXISTS` in the runtime copy of the migrations folder (committed files stay untouched), which makes the transactional migration a no-op for them. An `INVALID` index left by an interrupted build is dropped and rebuilt; a failed build (for example a UNIQUE index over duplicate rows) falls back to the normal transactional migration with a warning. Each plugin's migration pass now also runs under a per-schema session advisory lock, so only one pod builds when several start at once. Users no longer need a manual pre-upgrade step for large tables such as the health-check run history.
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

- fe5dedc: A contract procedure may reference another plugin's access rule (for example anomaly reading a health check configuration). The boot validator and the authorization middleware now qualify a rule by the plugin that owns it (`rule.pluginId`) instead of the contract's plugin, which fixed the "Contract validation failed" boot error for `anomaly.getAnomalyConfig`. Adds tests for the validator.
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

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: Sign-in limits count each person separately.

  - Without a reverse proxy, limits use the address the connection comes from, so people no longer share one counter and lock each other out.
  - In production, Checkstack logs a warning while `CHECKSTACK_TRUSTED_PROXY_HOPS` is not set. Set it to the number of your reverse proxies.

- fe5dedc: A change to roles, teams, health checks or other cached data is no longer undone by a read that was running at that moment. This now also holds for changes that clear a group of entries, and between several servers that share a Redis cache.

  `CacheProvider.isShared` (optional) tells whether other instances see what this one writes.

- fe5dedc: When the database fails while a server follows a change of the cache settings, the server keeps its cache and tries again. Before, it ran without a cache until the next restart.
- fe5dedc: A status page's own domain serves only that page as soon as `Host` or `X-Forwarded-Host` names it, whatever the other header says. This also applies to live connections. Proxies that rewrite `Host` and set `X-Forwarded-Host` keep working.
- fe5dedc: Checkstack now works in UTC on every database connection. On a PostgreSQL server with another time zone, stored times were off by the server's offset: checks could pause after a restart, new runs were missing from history, and limits counted the wrong window. Times stored before this version are not rewritten.

  Losing a database connection, for example when PostgreSQL restarts, no longer ends the process. The work in progress fails and the next query uses a new connection.

- fe5dedc: The key rotation command (`reencrypt-secrets`) now moves the secrets of the local store and the credentials of GitOps providers to the new key. Before, it skipped them and still said that the old key could be dropped. It now ends with an error when it cannot find a store, and lists rows it could not decrypt.

  If you rotated the key before this version, put the old key back into `ENCRYPTION_MASTER_KEY_PREVIOUS`, run the command again, and drop the old key when it says so.

- fe5dedc: A `GET` request to a procedure under its name from 0.x can only read. A `GET` that would change something is refused with `405`, as it already was under the current names. Use `POST` for those calls.
- fe5dedc: Signing out a session or signing out everywhere now also ends its live connection at once, so private notifications no longer reach that device. Connections are also checked every two minutes, which covers expired sessions and deleted accounts.

  New hook `coreHooks.signInsRevoked`.

- fe5dedc: The log entry of a failed database query shows the statement and the reason, but no longer the values it was called with.
- fe5dedc: When Redis comes back without its data while Checkstack keeps running, the recurring schedules (health checks, on-call and notification sweeps, telemetry pulls) are created again within about a minute. Before, they stopped until an instance was restarted. The jobs that waited in Redis are still lost, so give Redis a persistent volume.

  When the schedules cannot be checked twice in a row, the log says so once with a warning.

  A queue backend can implement the new optional method `Queue.storageId` to get the same protection.

- fe5dedc: Saving the queue settings no longer blocks a queue whose running job adds another job to the same queue, as on-call pages and delivery retries do. New jobs go to the new queue at once. Saving waits up to 30 seconds for running jobs; longer ones finish in the background.
- fe5dedc: Requests are held to a size limit that fits what they carry.

  - Every path accepts a request body of up to 5 MiB unless it declares another limit. Before, `/api` accepted 128 MiB and `/rest` up to the upload ceiling. A larger body gets `413 Payload Too Large`.
  - Plugin uploads, speech uploads and telemetry ingestion keep their higher limits. The LDAP sign-in form accepts 64 KiB, chat platform callbacks 256 KiB and Twilio webhooks 64 KiB.
  - The MCP server answers a request without a valid token before it reads the body, so that answer carries no request id.
  - `/rest` responses carry the same security headers as `/api` responses.

  BREAKING CHANGES:

  - A raw handler registered with `rpc.registerHttpHandler` accepts 5 MiB instead of 128 MiB. Pass `maxBodyBytes` for a route that takes more.

- fe5dedc: While an instance shuts down, requests and queue jobs in progress can still call the API of their own instance, so they finish instead of failing. Connections from outside are refused as before. `INTERNAL_URL` is documented with its real default, `http://localhost:3000`.
- fe5dedc: The queue and cache settings ask for the Redis password again when you change the host or the port, for the connection test and for saving. The stored password is no longer sent to another server.
- fe5dedc: One error that no code handled no longer stops all checks and notifications of an instance or a satellite. It is logged with its stack trace and counted in the metric `checkstack_process_unhandled_errors_total`. After a rejected promise or a broken connection the process keeps running. After any other error it shuts down in order and exits with code `1`, so a supervisor starts it again. Errors during the start still end the process.
- fe5dedc: Upgrading an installation whose incidents were changed after they were created no longer stops with a duplicate number. A unique index is now created after the migration that changes the rows it covers. An upgrade that already stopped there continues by itself on the next start.
- fe5dedc: Two fixes for plugins you installed yourself:

  - A plugin whose tables have the same name as tables of Checkstack no longer takes those tables over when it is installed.
  - A plugin that waits for another plugin is tried again when the plugins on that server change, not every 30 seconds. This saves memory, downloads and repeated errors in the log.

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

- fe5dedc: Keep tables readable and writable while an upgrade fills a new column of a large table. Each migration is now committed by itself, unless its plugin names several that belong together.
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

- fe5dedc: Add the `backend-api` value to `checkstack.type` (`pluginPackageTypeSchema`): a plugin's backend contract package, installed with the plugin it belongs to, never loaded as a backend plugin. The plugin discovery skips it, and the plugin manager installs it before the backend that depends on it.
- fe5dedc: Serve the frontend with correct HTTP caching: content-hashed `/assets/*` are `immutable` for a year, the HTML shells, root files and un-hashed plugin files are `no-cache` with a deterministic content `ETag` (`304` on `If-None-Match`), and a missing `/assets/...` file is a `404` instead of the SPA `index.html`. The runtime-plugin asset lookup is cached on the shared platform cache and invalidated on plugin install, update and uninstall.
- fe5dedc: Checkstack runs on Bun 1.5.0. The server and satellite images now name the exact Bun version they were tested on, instead of picking up whatever version is newest when the image is built.
- fe5dedc: Register the plugin manager and API docs capabilities. These two have no backend plugin of their own, so their capabilities are now registered by the core backend (`registerCoreCapabilities`) next to their access rules, and they appear in roles, presets and the capability registry.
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

- fe5dedc: The automation definition column is typed from `AutomationDefinition`, so no cast erases it, and the definition upgrade writes only a definition that validates (a row that does not is logged and left unchanged). `@checkstack/common` adds `toRecord`, which replaces every `as unknown as Record<string, unknown>` cast.
- fe5dedc: A public status page shows one overall verdict. The page header and the banner widget now use the same rollup (`rollupOverallStatus`) and the same words, and a page with a banner widget no longer shows a second, different banner above it (it said "Major outage" over "Partial system outage").

  Messages that tell you where a page is now name real settings pages: the API reference and the OpenAPI description point to Settings > Teams and access > Applications, the sandbox readiness hint to Settings > Script packages > Sandbox. `check:docs-ui-paths` now also checks such locations in source text. The docs index reflects the updated status page and UI guard docs.

- fe5dedc: Remove the unused `/vendor/*` route. Nothing built or requested the vendor bundle it served.
- fe5dedc: Register resources with `env.registerResource`: the access rules, the resource resolver and the inheritance edge are declared together, and the read rule id of a resolver is derived instead of repeated. No behaviour change; persisted rule ids, resource types and grants are identical. Catalog group and environment resolvers now also carry a read rule id.
- fe5dedc: `createTDigest` and the platform metrics are declared with Checkstack's own types, so a new major of `tdigest` or `@opentelemetry/api` does not break a plugin.

  BREAKING CHANGES:

  - `createTDigest()` and `deserializeTDigest()` return a `TDigestSketch` with `push`, `percentile` and `toArray`; the other methods of the library are gone.
  - `getPlatformMeter()` and the instruments it creates are `PlatformMeter`, `MetricCounter` and `MetricHistogram` instead of OpenTelemetry's types, and every call takes one object: `createCounter({ name, description, unit })`, `counter.add({ value, attributes })` and `histogram.record({ value, attributes })`.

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

- fe5dedc: The cache works from `afterPluginsReady` on. Until now it only started after every plugin had, so what plugins wrote or invalidated while starting was dropped: with Redis, permissions cached by the previous version stayed in use for up to a minute after an upgrade. An invalidation made even earlier is carried out as soon as the cache serves.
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

- fe5dedc: Saving or testing the queue or cache settings with the password field left empty uses the stored password. Before, the connection test failed, or the running instance switched to a connection without the password. The settings page now says that a password is stored, and the API no longer sends the submitted password back.
- fe5dedc: A new plugin always gets one copy of what it shares with the platform.

  `react`, `react-dom`, `react-router` and `@tanstack/react-query` are peer dependencies with a caret range now, instead of dependencies pinned to one version. A plugin that installed a newer React 19 got a second copy, and its first test failed with "Invalid hook call". The `@orpc/*` and `better-auth` packages are pinned to the exact version the platform is tested with, so a new release of one of them cannot break new plugins.

  For plugin authors: scaffolded plugins need no change. A package that imported React without declaring it has to add it to its own dependencies.

- fe5dedc: Every link from the app to the docs is built by one helper, and a guard checks that its page and heading exist. The links behave the same for operators: the docs are served by every instance at `/checkstack/`, on the operator's own domain, and the "Which image do I need?" and "Learn more" links of the satellite dialog, the custom-domain link of the status page builder and the field-help "Learn more" links now open that same-origin copy (the docs of the running version) instead of the public site. Nothing needs to be done when upgrading.

  Plugin authors: `docsPath({ slug, anchor? })` takes an object and a slug from `APP_DOC_SLUGS` (it took the slug as a plain argument); `docsUrl({ slug, anchor? })` is the absolute address on the public docs site, for text read outside the app (also available as `@checkstack/common/docs-links`). A field help `docsPath` (`x-help`) now holds the value of `docsPath(...)` (a same-origin `/checkstack/...` path) instead of a path below the docs root, and the field-help link no longer opens the public site. `bun run check:docs-links` fails when a docs link is written by hand or points at a page or heading that does not exist.

- fe5dedc: Jobs that share a worker can be told apart. The list of jobs shows what each schedule works on: "Sync from Git: acme/platform", "Run a health check: API uptime on Checkout (Production)", the automation a schedule starts, and the telemetry source it reads.

  A worker with one schedule per record names them with the new optional `nameSchedules` of `env.registerWorker`.

- fe5dedc: Fix slow regular expressions on user- and config-supplied input (CodeQL js/polynomial-redos). `@checkstack/common` exports `trimTrailingSlashes`, a linear replacement for `value.replace(/\/+$/, "")`, now used everywhere that pattern was. `stripUnsafeMarkdownLinks` in notification-backend parses links with a linear scanner instead of a backtracking regex, with the same results.
- fe5dedc: On shutdown, run the quiesce hooks first, send a 1001 "going away" close frame to every open WebSocket so clients reconnect to another pod at once, and stop the metrics exporter before the database closes.
- fe5dedc: A request that fails because the database is slow or away answers 503 (try again) instead of 500, on both API formats. This includes the questions every page asks first about what the caller may see.
- fe5dedc: Warnings about moving to another queue name the schedule the way people know it instead of showing its id. A schedule that could not be moved to the new queue is no longer removed from the old one, so it is not lost.
- fe5dedc: Secrets, tokens and URLs are "replaced" everywhere; "rotate" is gone from messages and API descriptions. A refusal to use a secret names the permission as it is called on the role page and says who can help. `@checkstack/secrets-common` exports `SECRET_USE_PERMISSION_NAME` and `secretUseHint` for that text.
- fe5dedc: Verification code issue limits (5 per user and 3 per subject per hour) are now exact across pods. The counters moved from the platform cache to the new `verification_rate_limits` table and are counted in one Postgres transaction with an atomic upsert per limit, so concurrent requests can no longer overshoot a limit and a refused request counts against neither. The hourly verification sweep also deletes rate windows that are over.

  State: the counters live in Postgres (`verification_rate_limits`), every pod reads and writes the same rows, and nothing else holds them.

- fe5dedc: Home's lower band no longer shifts when the queue's first answer lands: the shell holds it back until the top band reports its data settled (`useReportHomeTopSettled` / `useHomeTopSettled`, error and denial count as settled, with a 3 s timeout so a section that never reports cannot hide it forever), and the pinned-dashboards skeleton now matches its most common answer. Tip banners (the late-arriving "What an incident is" card that pushed `/incidents` and `/health-checks` down on a slow connection) reserve the height they took last time on this device, or a typical banner's height on a first visit, while their answers load. Markdown with embedded HTML leaves the raw HTML nodes out until the lazy parser is ready (never as literal text), and the incident, maintenance and status-page event pages preload the parser (`preloadMarkdownHtml`). The static-asset guard now also proves the immutable header and the hard 404 by behaviour.
- fe5dedc: `RpcContext.responseHeaders` is now populated for `/api/*` and `/rest/*` calls and merged onto the response, as its documentation always described. Each `set-cookie` is appended separately. As a result, the correlation id echo (`x-correlation-id`) now reaches clients too.
- fe5dedc: Messages, lists, exports, automation templates and assistant answers no longer show a record's id when its name cannot be read; they say "Unknown system" (user, team, stream and so on) instead.
- fe5dedc: Answers of other servers are limited in size: 32 MiB by default in every shared
  client, with a larger limit for a Backstage catalog and package metadata. New
  `boundedFetch` and `createBoundedFetch` in `@checkstack/backend-api`.
- fe5dedc: A plugin that lists a service in `registerInit({ deps })` now always starts after the plugin that provides it, also when the provider registers the service from its own `init`. Before, the order depended on chance and Checkstack could fail to start with "Service not found".
- bbd7a96: Update `ws` to 8.23.4 and `hono` to 4.13.26, which fix known vulnerabilities.
- fe5dedc: A change to the anonymous role's access rules now applies at once, also while another request is loading the old rules. An invalidation now stops running loads of every cached scope of a plugin in the same process.
- fe5dedc: Pages, static files and well-known documents send security headers and refuse to be framed by other sites.

  Public status pages, custom domains and wall links can still be embedded. A plugin can allow framing for its own public pages with `publicPathExtensionPoint.allowFraming`.

- fe5dedc: Make plugin install, upgrade and uninstall safe across instances.

  - A failed write to the plugin event history no longer fails an install or removes the stored package of an installed plugin.
  - An uninstall stops with CSP720, before deleting anything, when a server did not unload the plugin in time.
  - Each instance serves a plugin's frontend files from the version it runs.

- fe5dedc: Make queues, caches and durable hooks behave the same on every instance.

  - A recorded hook is handed to the queue by whichever instance claims it, also one without a listener for it.
  - Two cache or queue switches made on different instances can no longer get the same version, so every instance ends on the one saved last.
  - A queue or cache whose settings cannot be read at startup is tried again. An instance reports itself as not ready while its queues do not run.

- fe5dedc: Migrated to `defineHook`, branded artifact and entity ids, entity-driven triggers, and `meta.gitops`. gitops-backend provides the lock service the RPC pipeline enforces. No persisted id, trigger, tool name or migration changed.
- fe5dedc: Migrate to the one-phase init, scoped extension-point handles and `implementContract`. Registered ids are unchanged.
- fe5dedc: Register on the unified registry shape (`label`, `config: Versioned`, one `register` verb) and fix config schemas that the registration-time bounds audit caught (missing descriptions and bounds). Registered ids and stored configs are unchanged.
- fe5dedc: Fix `onHook` returning a Promise instead of the documented unsubscribe function. Plugins that unsubscribed in a cleanup or shutdown hook (for example the automation entity router) failed with "unsub is not a function"; a failed hook subscription is now logged instead of surfacing as an unhandled rejection.
- fe5dedc: Plugin migrations no longer rewrite the plugin's `drizzle/` files in place. The `"public".` schema references are stripped in a temporary copy that the migrator runs from, so starting the backend never modifies a checkout or a read-only image. The SQL the migrator runs (and hashes) is unchanged.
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

- fe5dedc: The platform imports its own names from the `/host` entries of the shared packages, and the code examples in the API documentation compile against the current API.
- fe5dedc: A plugin installed from npm typechecks the `@checkstack/*` sources it depends on. The `@types/*` packages those sources import (`pg`, `semver`, `sanitize-html`, `tdigest`, `handlebars`, `inquirer`, `ssh2`, `nodemailer`) are now dependencies instead of devDependencies, and `@checkstack/tsconfig` ships the `vite-env.d.ts` its frontend config references.
- fe5dedc: User-facing text uses American English throughout (canceled, color, behavior, labeled, catalog). Stored status values keep their spelling.
- fe5dedc: The queue and cache settings show the configuration that is in use. The form read it from the wrong place and was always empty. `QueueManager.getConfigView` and `CacheManager.getConfigView` return a backend's stored configuration without its secrets.

  The selected cache backend serves as soon as its plugin has started, before the other plugins do. What they cached while starting used to be dropped.

- fe5dedc: The Teams resource type picker lists only types that can actually be granted. Rules gated only through a parent (`parentScope`) or marked `global` no longer show up as grantable types, which removes entries such as "Home", "Published", "Wall" and "Settings". The health check status rule is labelled "Health check status", so it no longer reads like the health check resource.
- fe5dedc: A plugin installed at runtime now runs its `afterPluginsReady` callback, with the same context as at boot (`onHook`, `emitHook`, `initResult`, clients and database). Its hook subscriptions are tracked, so uninstalling removes them, and jobs and user-deleted handlers registered there start right away. Before, a runtime-installed plugin never got this phase, so anything it wired up there only worked after a restart.
- fe5dedc: Fix runtime frontend hot-load after a plugin install or uninstall. The backend used to forward `PLUGIN_INSTALLED` / `PLUGIN_DEREGISTERED` only for plugin ids ending in `-frontend`, but the install hook fires only for backend packages (never for a bundle's frontend sibling) and carries package names, so no browser ever loaded a runtime plugin without a reload, for a single-package plugin or a three-package bundle, and the uninstall signal carried a package name where the registry expects a plugin id.

  Now the decision comes from the shared `plugins` row (`checkstack.type` `frontend` or `plugin` on a runtime-installed package), not a name suffix, so every pod agrees. `pluginInstalled` is emitted by `hydrateAndLoadPlugin` for every package that is loaded or serves a frontend remote, and both hooks carry `hasFrontendRemote`. The signals carry the package name, the browser loads by package name and remembers which plugin id each remote registered so it can unload by package name.

  BREAKING CHANGES:

  - The `PLUGIN_INSTALLED` and `PLUGIN_DEREGISTERED` payload is `{ packageName }` instead of `{ pluginId }`.
  - The frontend loader's `unloadPlugin` takes `{ packageName }` instead of a plugin id.

- fe5dedc: Installing a single-package plugin at runtime (npm, GitHub release or tarball) now works when the runtime plugins directory sits below another `package.json`, as it does in the Docker image (`/app/runtime_plugins` below `/app`) and in the monorepo. The install used to run `bun install` in place, which put the package into the parent project instead, so the plugin never loaded. It now uses the same throwaway-root install as bundles.
- fe5dedc: Fix runtime-installed plugins failing to load. The plugin loader fetched the resource resolver registry as the loading plugin, which a runtime-installed plugin is not allowed to do, so every plugin installed from the Plugins page failed with "Service 'core.resourceResolverRegistry' is a host service". The platform now reads it as core.
- fe5dedc: Load the new code when a runtime plugin is reinstalled at another version, without a restart or a page reload.

  - Every runtime install unpacks into its own store directory under `runtime_plugins/.store/`, linked from `runtime_plugins/node_modules/<package>`. The backend imports a runtime plugin through the link's real path, so a reinstalled version (and its own dependencies) is a fresh module instead of the cached old one. Unreferenced store directories are pruned.
  - Frontend remotes are built and served under a versioned base, `/assets/plugins/<package>/@<version>/` (`pluginAssetBase` / `parsePluginAssetPath` in `@checkstack/common`). The unversioned path still serves remotes built before this change; a version that is no longer installed gets a 404.
  - `/api/plugins`, the inlined boot list, the `pluginInstalled` hook and the `PLUGIN_INSTALLED` signal carry the installed `version`. `remoteEntryFor` and `loadSinglePlugin` take it, and the loader replaces an already registered remote (`registerRemotes(..., { force: true })`).
  - Usage-report error fingerprints drop the version segment, so a release keeps the same fingerprint.
  - `defineFederationRemote` builds a remote with that versioned base (from the plugin's `package.json` version). The helper it uses imports no other workspace package, so a plugin's `vite.config.ts` still loads.
  - `getLazyContribution` caches a component per loader, not only per id, so a page of a reinstalled plugin renders the new version instead of the component cached for the old one.

- fe5dedc: Uninstalling a runtime plugin now removes its files from each instance's runtime plugin directory, and an install replaces a package's files instead of copying over them. Before, the old files stayed on disk and a later install of another version found them, skipped the install and loaded the old code. An install now also checks the version on disk against the installed version and reinstalls when they differ.

  The uninstall dialog now counts the database schemas and settings rows by plugin id, the same way the deletion does. A three-package plugin showed three schemas to drop, but only has one.

- fe5dedc: A query that starts with `WITH` (`db.with(...).select()`) now runs in the plugin's own database schema. Before, it looked in the wrong place and failed. The list of notification channels was affected: every channel said that its state is unknown.

  A database method that the platform cannot run in the plugin's schema now fails with a clear message instead of running without it.

- fe5dedc: A signed-in person is no longer treated as signed out when the database is slow or away. A failed session lookup was answered with 401, and a public page was answered as if to a guest. It is now a 503 with `Retry-After`, which the app and API clients try again.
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

- fe5dedc: A plugin installed on 0.x keeps its data when 1.0 brings a built-in plugin with the same id. Releases before 1.0 did not record which id an installed package has, so the built-in plugin took the tables of the installed one for its own, skipped its migrations and failed on every query. The id is now read from the package before any plugin loads.

  Uninstalling such a plugin together with its data also removes the configs that were moved aside for it.

- fe5dedc: An upgrade finishes on its own when the database stalls for a moment while the new version starts. Converting stored automations, moving secrets into the secret store, turning subscriptions into follows and similar one-time steps were given up on the first error and only tried again at the next restart. They are now repeated in the background until they succeed.

  - New `runUpgradeStep` in `@checkstack/backend-api` for plugins that upgrade data in `afterPluginsReady`.
  - Copying team access to telemetry sources no longer skips a source for good when it failed once.
  - Encrypting secrets that an older release stored in the clear (GitOps providers, telemetry sources, connection backups, channel, storage and voice settings) is one of these steps. `healStoredConfigs` now throws at the end when a config could not be read for another reason than its content.
  - Deciding which data an installed plugin continues with (after a rename, or when a built-in plugin has its id) is tried again for up to 21 seconds before the plugin's migrations run. When it keeps failing, the plugin does not start and its data is untouched.
  - An installed plugin written for 0.x that fails to start is part of the notice administrators see after the upgrade, also when it declares no supported release. `registerHttpHandler(handler, path)` from 0.x is refused with the new form instead of failing every request.
  - A plugin whose id a built-in plugin took over keeps its configs as well as its tables, and gets both back with a version that has an id of its own.
  - Errors of the config store and the old API are recognized across two copies of `@checkstack/backend-api`, as they appear when an installed plugin brings its own.

- fe5dedc: Security: bump vite to ^8.3.7 (CVE-2026-140097) and semver to ^7.8.6 (CVE-2026-137201). bullmq moves to ^6.7.14, which depends on the fixed semver, so no override is needed. New plugin scaffolds pin the fixed vite.
- fe5dedc: Serialize the core database migrations across pods with a session advisory lock (the same mechanism the plugin migration chains already use). Pods that start together against one database no longer race the same pending core migration, so none of them dies on `relation "..." already exists` while another applies it.
- fe5dedc: The live-update WebSocket (`/api/signals/ws`) accepts a browser page only from the address Checkstack is served on or from an origin the HTTP API allows (`BASE_URL`, a custom domain, the dev server). Clients without an `Origin` header are not affected.
- fe5dedc: Online index builds now cover an index on a column that the same pending migrations add. The runner adds that column first (`ADD COLUMN IF NOT EXISTS`, a quick catalog change), then builds the index with `CREATE INDEX CONCURRENTLY`, so writers are not blocked. Before, the build ran ahead of the `ADD COLUMN`, logged a misleading "duplicate rows" warning (`column "idempotency_key" does not exist` for `notifications_user_idempotency_uq`, the same for `incident_updates_source_key_uq`) and fell back to a blocking build inside the migration. An index whose dependency cannot be created early is left to the migration with an info log instead of a warning.
- fe5dedc: Update `tar` and `minimatch` to releases that fix known vulnerabilities.
- fe5dedc: Plugin and bundle tarballs are now un-gzipped with Node's zlib under a hard uncompressed-size cap before parsing. Bun's web `DecompressionStream` intermittently failed with "getWriter is not a function", which could reject a valid upload.
- fe5dedc: Scheduled platform jobs with a cron pattern now run in UTC, as documented, instead of the server's time zone. `scheduleRecurring` takes an optional `timezone` (UTC when left out). Saved schedules move over by themselves at the next start. Cron triggers of automations keep running on the server's clock. Canceling a schedule now also drops an update of it that was still waiting.
- fe5dedc: Integration-test databases now apply plugin migrations exactly as the runtime does (`"public".` references stripped by the shared `prepareRuntimeMigrationsFolder`, now exported from `@checkstack/backend-api`), so a migration that only works at startup can no longer pass or fail differently in tests.
- fe5dedc: Versioned migrations are a typed chain: `migrationChain<V1>().step(...)` passes each step the previous step's output, and `Versioned`, `defineSettings`, auth strategies and aggregated results require the chain to end in the schema's input shape, so a migration producing the wrong shape no longer compiles. A chain can declare real version-1 `examples`; a repo test migrates and validates every registered definition's examples. Stored data and migration behaviour are unchanged.

  BREAKING CHANGES:

  - `migrations` on `Versioned`, `defineSettings`, `AuthStrategy` and `VersionedAggregated` takes a `MigrationChain` built with `migrationChain<V1>().step(...)` instead of an array of `Migration`s.
  - `MigrationBuilder` is removed. Use `migrationChain`.
  - `Versioned.migrations` returns the erased `MigrationStep[]`; use `migrateRecord` to run them.

- fe5dedc: Queue workers parse every job with a required `payload` zod schema before the handler runs, and event-bus hooks parse every delivery with the hook's `payload` schema before a listener runs. A job is enqueued on one pod and handled on another (possibly a newer release), so its data is now validated instead of trusted.

  A job or hook delivery that does not match its schema is logged with the worker id, queue and job id and moved straight to failed without retries (`UnrecoverableJobError`, honoured by the BullMQ and in-memory queue backends), so a malformed job no longer crashes the handler or causes a retry storm. Every worker in the repo declares its payload schema; schemas accept the shapes older releases enqueued (the health-check job's `environmentId` defaults to `null` for jobs queued before it existed).

  BREAKING CHANGES:

  - `env.registerWorker` requires a `payload` zod schema; the handler and `enqueue` types are inferred from it. Declare `payload: z.object({...})` instead of `registerWorker<T>(...)`.
  - `@checkstack/queue-api` exports `UnrecoverableJobError` / `isUnrecoverableJobError`; a custom queue backend must move such a failure to failed without retrying.

- fe5dedc: Remove the remaining generic-erasing casts at registry boundaries: resource registration keeps a level-independent view of the resource, the settings registry stores the schema-independent part of a definition, and both plugin loaders store `init` / `afterPluginsReady` through one `eraseInit` helper instead of `as never`. The system-tab query client view documents why it is the boundary. No behaviour change.
- fe5dedc: SAML sign-in answers at its documented addresses again (`/api/auth-saml/saml/login`, `/saml/acs` and `/saml/metadata`). They were registered without a slash and could not be reached. The platform now adds a missing slash itself.

  A sign-in method nobody has set up yet answers as turned off instead of with a technical message, and the SAML metadata can be downloaded before the identity provider is entered.

- fe5dedc: Fix runtime uninstall tearing down and deleting by the npm package name instead of the plugin id the package registered under. A runtime plugin registers its routers, cleanup handlers, hook subscriptions, jobs, collectors, access rules, extension points, settings, `plugin_<id>` schema and `plugin_configs` rows under `metadata.pluginId` (`widget`), but uninstall looked everything up by the package name (`@acme/widget-backend`), so cleanup handlers never ran, routers, HTTP handlers, jobs and in-memory access rules stayed mounted, the plugin's schema was never dropped even when the user chose to delete its data, and its access rules and role mappings were never removed from the database.

  Uninstall now resolves the plugin id from the new `plugins.metadata_plugin_id` column (written by every instance when it loads the backend part, filled on the first boot after the upgrade) and tears down and deletes by it, for a single-package plugin, a three-package bundle (only the backend package has a plugin id) and a backend-only package. Hook subscriptions made through `onHook` and `env.onUserDeleted`, started jobs and workers, health-check strategies and offered extension points are now removed on uninstall too. The `plugins` row, artifacts and the browser signal keep using the package name.

  BREAKING CHANGES:

  - `coreHooks.pluginDeregistrationRequested` payload `pluginId` is renamed `packageName` (the npm package name).
  - `coreHooks.pluginDeregistering` payload `pluginId` is replaced by `packageName` and an optional `metadataPluginId`; read `metadataPluginId` for anything keyed by plugin id.
  - `coreHooks.pluginDeregistered` payload `pluginId` is replaced by `packageName` and an optional `metadataPluginId`; orphan cleanup keyed by plugin id (access rules, schema, settings) must use `metadataPluginId` and skip the hook when it is absent (a `common` or `frontend` package registers nothing).
  - `coreHooks.pluginInstallationRequested`, `pluginInstalling` and `pluginInstalled` payload `pluginId` is renamed `packageName`. `pluginInitialized` keeps `pluginId` and now always carries the plugin id.

- fe5dedc: An administrator can again save what visitors may open when that includes public dashboards, such as "Published pages only". Visitor access taken over from 0.x keeps that permission too.
- fe5dedc: The same sentence reads the same everywhere.

  - Questions: "Delete Payments?", what is lost, "This cannot be undone.", and a button that repeats the verb. Delete, Remove, Revoke and Disconnect are used for what they mean.
  - "Could not load the systems.", "Enter a name.", "Choose a system.", "Changes saved.", "Team created." and "Could not delete the team" have one form each.
  - "New" opens an editor, "Create" saves it, "Add" puts an existing thing on a list. An editor is titled with the name of the thing it edits.
  - A missing value is a dash everywhere, with "No value" for screen readers.
  - Error messages end with a full stop, and all text is American English.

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

- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/backend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/drizzle-helper@1.0.0
  - @checkstack/auth-common@1.0.0
  - @checkstack/secrets-common@1.0.0
  - @checkstack/pluginmanager-common@1.0.0
  - @checkstack/api-docs-common@1.0.0
  - @checkstack/signal-common@1.0.0
  - @checkstack/signal-backend@1.0.0
  - @checkstack/updates-backend-api@1.0.0
  - @checkstack/cache-utils@1.0.0
  - @checkstack/cache-api@1.0.0
  - @checkstack/queue-api@1.0.0

## 0.28.2

### Patch Changes

- Updated dependencies [664bcd2]
- Updated dependencies [8b8bc53]
  - @checkstack/auth-common@0.21.0
  - @checkstack/backend-api@0.38.0
  - @checkstack/signal-backend@0.3.36

## 0.28.1

### Patch Changes

- Updated dependencies [4df3788]
  - @checkstack/auth-common@0.20.0
  - @checkstack/backend-api@0.37.1
  - @checkstack/signal-backend@0.3.35

## 0.28.0

### Minor Changes

- 49cf0c7: Contract-level AI exposure foundation. `@checkstack/common` adds `AiProcedureExposure` / `AiToolEffectKind` / `AiTransport`, the optional `ai` field on `ProcedureMetadata`, and the pure helpers `resolveAiToolPlaceholders`, `extractAiToolPlaceholders`, `isAiExposureRequired`, `auditProcedureAiExposure` and `auditContractAiExposure`. `@checkstack/backend-api` adds the `coreServices.contractRegistry` service (`getContracts()` returns the live plugin contract map, `onChange(listener)` returns an unsubscribe) which `@checkstack/backend` implements over the plugin manager's contract registry and notifies on runtime plugin registration and removal. A new CI guard `bun run check:ai-exposure` requires every public, authenticated or user procedure to declare `ai`.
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

- 7182c52: Security: auto-remediated fixable vulnerabilities flagged by the daily scan.

  - `dompurify` 3.4.17 → 3.5.0 (CVE-2026-140391, CVE-2026-144292)

- 16015f0: Startup failures now log the real reason instead of only a wrapper message. When Checkstack Core init fails, the log shows the full `Caused by:` chain (including the per-address errors of an otherwise empty `AggregateError`, e.g. `localhost` refusing on both `::1` and `127.0.0.1`) plus a `Hint:` for common misconfigurations: unreachable or unresolvable database host, wrong credentials, missing database, missing privileges, too many connections, connection timeouts and SSL mismatches. The `DATABASE_URL` is shown with its password masked, and the HTTP 503 body still only carries the top-level message. A missing `DATABASE_URL` now also explains the expected format.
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
  - @checkstack/pluginmanager-common@0.4.0
  - @checkstack/api-docs-common@0.1.31
  - @checkstack/cache-api@0.3.23
  - @checkstack/queue-api@0.4.3
  - @checkstack/signal-backend@0.3.34
  - @checkstack/signal-common@0.3.4

## 0.27.3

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
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
  - @checkstack/backend-api@0.36.0
  - @checkstack/auth-common@0.18.0
  - @checkstack/common@0.24.1
  - @checkstack/signal-backend@0.3.33
  - @checkstack/api-docs-common@0.1.30
  - @checkstack/cache-api@0.3.22
  - @checkstack/pluginmanager-common@0.3.1
  - @checkstack/queue-api@0.4.2
  - @checkstack/signal-common@0.3.3

## 0.27.2

### Patch Changes

- 34f82c1: Security: remediate all fixable vulnerabilities flagged by the daily scan (#519).

  Lock-file refresh within existing curated ranges clears most findings (vite, undici, sharp, dompurify, fast-uri, brace-expansion, smol-toml, source-map-js, postcss-selector-parser, shell-quote, handlebars, @grpc/grpc-js, hono, storybook, sanitize-html). One curated range change: `nodemailer` 9 → 10 in `@checkstack/notification-smtp-backend` (all fixes for its 5 advisories live on the 10.x line; the plugin only uses `createTransport`/`Transporter`, verified against 10.1.7). Range floors re-pinned to the resolved minimums by `bun update -r`. Trivy fs scan now reports zero fixable findings.

- Updated dependencies [34f82c1]
  - @checkstack/backend-api@0.35.4
  - @checkstack/signal-backend@0.3.32

## 0.27.1

### Patch Changes

- b8a00da: Register the api-docs access rule (`api-docs.api-docs.read`) with the plugin manager. The rule was defined but never registered, so it never appeared in the Edit Role dialog, was never granted to the `users` role, and only wildcard admins could open the API docs page or `GET /api/openapi.json`. It now shows up under the "Api Docs" category, is granted to authenticated users by default, and can be granted to any role.
- b8a00da: Security: auto-remediated fixable vulnerabilities flagged by the daily scan.

  - `hono` 4.13.3 → 4.13.5 (CVE-2026-84363, CVE-2026-84364, CVE-2026-84365)
  - `js-yaml` 4.3.1 → 4.3.2 (CVE-2026-84375)
  - `nodemailer` 9.0.5 → 9.1.1 (GHSA-2x7j-588g-ccc2, GHSA-8m3c-c648-2xjj, GHSA-cc9r-2j5m-2m83, GHSA-wmmp-3585-3rmp)
  - `adm-zip` 0.6.0 → 0.6.1 (CVE-2026-77301)
  - `astro` 7.2.4 → 7.2.8 (GHSA-26w7-cxv4-gfx2)
  - `devalue` 5.9.1 → 5.9.2 (CVE-2026-81176)
  - `sharp` 0.35.3 → 0.35.4 (GHSA-rgj7-g3m4-5g8c)
  - `svgo` 4.0.2 → 4.1.0 (CVE-2026-84369, CVE-2026-84370)

- 94bba5d: Refresh `bun.lock` to the newest versions permitted by the existing semver
  ranges (Renovate lock-file maintenance). No `package.json` range changed, so
  this only affects the resolutions baked into the production image.

  Updated dependencies:

  - `@ai-sdk/gateway` 3.0.153 -> 3.0.179
  - `@ai-sdk/openai-compatible` 2.0.62 -> 2.0.70
  - `@ai-sdk/provider` 3.0.14 -> 3.0.15
  - `@ai-sdk/provider-utils` 4.0.40 -> 4.0.46
  - `@astrojs/check` 0.9.9 -> 0.9.10
  - `@astrojs/compiler-binding` 0.3.1 -> 0.3.2
  - `@astrojs/compiler-binding-darwin-arm64` 0.3.1 -> 0.3.2
  - `@astrojs/compiler-binding-darwin-x64` 0.3.1 -> 0.3.2
  - `@astrojs/compiler-binding-linux-arm64-gnu` 0.3.1 -> 0.3.2
  - `@astrojs/compiler-binding-linux-arm64-musl` 0.3.1 -> 0.3.2
  - `@astrojs/compiler-binding-linux-x64-gnu` 0.3.1 -> 0.3.2
  - `@astrojs/compiler-binding-linux-x64-musl` 0.3.1 -> 0.3.2
  - `@astrojs/compiler-binding-wasm32-wasi` 0.3.1 -> 0.3.2
  - `@astrojs/compiler-binding-win32-arm64-msvc` 0.3.1 -> 0.3.2
  - `@astrojs/compiler-binding-win32-x64-msvc` 0.3.1 -> 0.3.2
  - `@astrojs/compiler-rs` 0.3.1 -> 0.3.2
  - `@astrojs/internal-helpers` 0.10.1 -> 0.10.4
  - `@astrojs/language-server` 2.16.12 -> 2.16.14
  - `@astrojs/markdown-remark` 7.2.1 -> 7.2.4
  - `@astrojs/markdown-satteri` 0.3.4 -> 0.3.7
  - `@astrojs/mdx` 7.0.3 -> 7.0.7
  - `@astrojs/starlight` 0.41.3 -> 0.41.7
  - `@babel/generator` 7.29.7 -> 7.29.8
  - `@babel/parser` 7.29.7 -> 7.29.8
  - `@babel/traverse` 7.29.7 -> 7.29.8
  - `@babel/types` 7.29.7 -> 7.29.8
  - `@esbuild/aix-ppc64` 0.28.1 -> 0.28.2
  - `@esbuild/android-arm` 0.28.1 -> 0.28.2
  - `@esbuild/android-arm64` 0.28.1 -> 0.28.2
  - `@esbuild/android-x64` 0.28.1 -> 0.28.2
  - `@esbuild/darwin-arm64` 0.28.1 -> 0.28.2
  - `@esbuild/darwin-x64` 0.28.1 -> 0.28.2
  - `@esbuild/freebsd-arm64` 0.28.1 -> 0.28.2
  - `@esbuild/freebsd-x64` 0.28.1 -> 0.28.2
  - `@esbuild/linux-arm` 0.28.1 -> 0.28.2
  - `@esbuild/linux-arm64` 0.28.1 -> 0.28.2
  - `@esbuild/linux-ia32` 0.28.1 -> 0.28.2
  - `@esbuild/linux-loong64` 0.28.1 -> 0.28.2
  - `@esbuild/linux-mips64el` 0.28.1 -> 0.28.2
  - `@esbuild/linux-ppc64` 0.28.1 -> 0.28.2
  - `@esbuild/linux-riscv64` 0.28.1 -> 0.28.2
  - `@esbuild/linux-s390x` 0.28.1 -> 0.28.2
  - `@esbuild/linux-x64` 0.28.1 -> 0.28.2
  - `@esbuild/netbsd-arm64` 0.28.1 -> 0.28.2
  - `@esbuild/netbsd-x64` 0.28.1 -> 0.28.2
  - `@esbuild/openbsd-arm64` 0.28.1 -> 0.28.2
  - `@esbuild/openbsd-x64` 0.28.1 -> 0.28.2
  - `@esbuild/openharmony-arm64` 0.28.1 -> 0.28.2
  - `@esbuild/sunos-x64` 0.28.1 -> 0.28.2
  - `@esbuild/win32-arm64` 0.28.1 -> 0.28.2
  - `@esbuild/win32-ia32` 0.28.1 -> 0.28.2
  - `@esbuild/win32-x64` 0.28.1 -> 0.28.2
  - `@eslint-community/eslint-utils` 4.9.1 -> 4.10.1
  - `@happy-dom/global-registrator` 20.11.0 -> 20.11.6
  - `@inquirer/checkbox` 5.2.1 -> 5.2.2
  - `@inquirer/confirm` 6.1.1 -> 6.2.0
  - `@inquirer/editor` 5.2.2 -> 5.3.0
  - `@inquirer/expand` 5.1.1 -> 5.1.2
  - `@inquirer/figures` 2.0.7 -> 2.0.8
  - `@inquirer/input` 5.1.2 -> 5.1.3
  - `@inquirer/number` 4.1.1 -> 4.2.0
  - `@inquirer/password` 5.1.1 -> 5.1.2
  - `@inquirer/prompts` 8.5.2 -> 8.6.0
  - `@inquirer/rawlist` 5.3.1 -> 5.3.2
  - `@inquirer/search` 4.2.1 -> 4.3.0
  - `@inquirer/select` 5.2.1 -> 5.2.2
  - `@napi-rs/wasm-runtime` 1.1.6 -> 1.2.3
  - `@noble/ciphers` 2.2.0 -> 2.3.0
  - `@noble/hashes` 2.2.0 -> 2.3.0
  - `@opentelemetry/resources` 2.9.0 -> 2.10.0
  - `@opentelemetry/sdk-metrics` 2.9.0 -> 2.10.0
  - `@orpc/client` 1.14.8 -> 1.15.0
  - `@orpc/contract` 1.14.8 -> 1.15.0
  - `@orpc/interop` 1.14.8 -> 1.15.0
  - `@orpc/json-schema` 1.14.8 -> 1.15.0
  - `@orpc/openapi` 1.14.8 -> 1.15.0
  - `@orpc/openapi-client` 1.14.8 -> 1.15.0
  - `@orpc/server` 1.14.8 -> 1.15.0
  - `@orpc/shared` 1.14.8 -> 1.15.0
  - `@orpc/standard-server` 1.14.8 -> 1.15.0
  - `@orpc/standard-server-aws-lambda` 1.14.8 -> 1.15.0
  - `@orpc/standard-server-fastify` 1.14.8 -> 1.15.0
  - `@orpc/standard-server-fetch` 1.14.8 -> 1.15.0
  - `@orpc/standard-server-node` 1.14.8 -> 1.15.0
  - `@orpc/standard-server-peer` 1.14.8 -> 1.15.0
  - `@orpc/tanstack-query` 1.14.8 -> 1.15.0
  - `@orpc/zod` 1.14.8 -> 1.15.0
  - `@oxc-project/types` 0.139.0 -> 0.146.0
  - `@oxc-resolver/binding-android-arm-eabi` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-android-arm64` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-darwin-arm64` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-darwin-x64` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-freebsd-x64` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-linux-arm-gnueabihf` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-linux-arm-musleabihf` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-linux-arm64-gnu` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-linux-arm64-musl` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-linux-ppc64-gnu` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-linux-riscv64-gnu` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-linux-riscv64-musl` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-linux-s390x-gnu` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-linux-x64-gnu` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-linux-x64-musl` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-openharmony-arm64` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-wasm32-wasi` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-win32-arm64-msvc` 11.24.2 -> 11.21.2
  - `@oxc-resolver/binding-win32-x64-msvc` 11.24.2 -> 11.21.2
  - `@playwright/test` 1.61.1 -> 1.62.1
  - `@radix-ui/number` 1.1.2 -> 1.1.3
  - `@radix-ui/primitive` 1.1.5 -> 1.1.7
  - `@radix-ui/react-accordion` 1.2.16 -> 1.2.20
  - `@radix-ui/react-arrow` 1.1.11 -> 1.1.15
  - `@radix-ui/react-collapsible` 1.1.16 -> 1.1.20
  - `@radix-ui/react-collection` 1.1.12 -> 1.1.15
  - `@radix-ui/react-compose-refs` 1.1.3 -> 1.1.5
  - `@radix-ui/react-context` 1.2.0 -> 1.2.2
  - `@radix-ui/react-dialog` 1.1.19 -> 1.1.23
  - `@radix-ui/react-direction` 1.1.2 -> 1.1.4
  - `@radix-ui/react-dismissable-layer` 1.1.15 -> 1.1.19
  - `@radix-ui/react-focus-guards` 1.1.4 -> 1.1.6
  - `@radix-ui/react-focus-scope` 1.1.12 -> 1.1.16
  - `@radix-ui/react-id` 1.1.2 -> 1.1.4
  - `@radix-ui/react-popover` 1.1.19 -> 1.1.23
  - `@radix-ui/react-popper` 1.3.3 -> 1.3.7
  - `@radix-ui/react-portal` 1.1.13 -> 1.1.17
  - `@radix-ui/react-presence` 1.1.7 -> 1.1.10
  - `@radix-ui/react-primitive` 2.1.7 -> 2.1.10
  - `@radix-ui/react-select` 2.3.3 -> 2.3.7
  - `@radix-ui/react-slider` 1.4.3 -> 1.4.7
  - `@radix-ui/react-slot` 1.3.0 -> 1.3.3
  - `@radix-ui/react-tooltip` 1.2.12 -> 1.2.16
  - `@radix-ui/react-use-callback-ref` 1.1.2 -> 1.1.4
  - `@radix-ui/react-use-controllable-state` 1.2.3 -> 1.2.6
  - `@radix-ui/react-use-effect-event` 0.0.3 -> 0.0.5
  - `@radix-ui/react-use-layout-effect` 1.1.2 -> 1.1.4
  - `@radix-ui/react-use-previous` 1.1.2 -> 1.1.4
  - `@radix-ui/react-use-rect` 1.1.2 -> 1.1.4
  - `@radix-ui/react-use-size` 1.1.2 -> 1.1.4
  - `@radix-ui/react-visually-hidden` 1.2.7 -> 1.2.11
  - `@radix-ui/rect` 1.1.2 -> 1.1.3
  - `@rolldown/binding-android-arm64` 1.1.5 -> 1.2.5
  - `@rolldown/binding-darwin-arm64` 1.1.5 -> 1.2.5
  - `@rolldown/binding-darwin-x64` 1.1.5 -> 1.2.5
  - `@rolldown/binding-freebsd-x64` 1.1.5 -> 1.2.5
  - `@rolldown/binding-linux-arm-gnueabihf` 1.1.5 -> 1.2.5
  - `@rolldown/binding-linux-arm64-gnu` 1.1.5 -> 1.2.5
  - `@rolldown/binding-linux-arm64-musl` 1.1.5 -> 1.2.5
  - `@rolldown/binding-linux-ppc64-gnu` 1.1.5 -> 1.2.5
  - `@rolldown/binding-linux-s390x-gnu` 1.1.5 -> 1.2.5
  - `@rolldown/binding-linux-x64-gnu` 1.1.5 -> 1.2.5
  - `@rolldown/binding-linux-x64-musl` 1.1.5 -> 1.2.5
  - `@rolldown/binding-openharmony-arm64` 1.1.5 -> 1.2.5
  - `@rolldown/binding-win32-arm64-msvc` 1.1.5 -> 1.2.5
  - `@rolldown/binding-win32-x64-msvc` 1.1.5 -> 1.2.5
  - `@shikijs/core` 4.3.1 -> 4.4.3
  - `@shikijs/engine-javascript` 4.3.1 -> 4.4.3
  - `@shikijs/engine-oniguruma` 4.3.1 -> 4.4.3
  - `@shikijs/langs` 4.3.1 -> 4.4.3
  - `@shikijs/primitive` 4.3.1 -> 4.4.3
  - `@shikijs/themes` 4.3.1 -> 4.4.3
  - `@shikijs/types` 4.3.1 -> 4.4.3
  - `@storybook/addon-a11y` 10.5.9 -> 10.5.10
  - `@storybook/addon-docs` 10.5.9 -> 10.5.10
  - `@storybook/addon-themes` 10.5.9 -> 10.5.10
  - `@storybook/builder-vite` 10.5.9 -> 10.5.10
  - `@storybook/csf-plugin` 10.5.9 -> 10.5.10
  - `@storybook/react` 10.5.9 -> 10.5.10
  - `@storybook/react-dom-shim` 10.5.9 -> 10.5.10
  - `@storybook/react-vite` 10.5.9 -> 10.5.10
  - `@tanstack/query-core` 5.101.2 -> 5.102.0
  - `@tanstack/query-devtools` 5.101.2 -> 5.102.0
  - `@tanstack/react-query` 5.101.2 -> 5.102.0
  - `@tanstack/react-query-devtools` 5.101.2 -> 5.102.0
  - `@tanstack/react-virtual` 3.14.6 -> 3.14.10
  - `@tanstack/virtual-core` 3.17.4 -> 3.17.8
  - `@testcontainers/postgresql` 12.0.4 -> 12.1.0
  - `@testing-library/jest-dom` 6.9.1 -> 6.10.0
  - `@testing-library/user-event` 14.6.1 -> 14.6.6
  - `@types/d3-geo` 3.1.0 -> 3.1.1
  - `@types/d3-shape` 3.1.8 -> 3.2.0
  - `@types/node` 20.19.43 -> 26.2.0
  - `@types/pg` 8.20.0 -> 8.23.1
  - `@types/react` 19.2.17 -> 19.2.18
  - `@types/react-dom` 19.2.3 -> 19.2.4
  - `@types/semver` 7.7.1 -> 7.8.0
  - `@typescript-eslint/eslint-plugin` 8.64.0 -> 8.67.0
  - `@typescript-eslint/parser` 8.64.0 -> 8.67.0
  - `@typescript-eslint/project-service` 8.64.0 -> 8.67.0
  - `@typescript-eslint/scope-manager` 8.64.0 -> 8.67.0
  - `@typescript-eslint/tsconfig-utils` 8.64.0 -> 8.67.0
  - `@typescript-eslint/type-utils` 8.64.0 -> 8.67.0
  - `@typescript-eslint/types` 8.64.0 -> 8.67.0
  - `@typescript-eslint/typescript-estree` 8.64.0 -> 8.67.0
  - `@typescript-eslint/utils` 8.64.0 -> 8.67.0
  - `@typescript-eslint/visitor-keys` 8.64.0 -> 8.67.0
  - `@vitejs/plugin-react` 6.0.3 -> 6.1.0
  - `@xmldom/xmldom` 0.8.13 -> 0.8.15
  - `@xyflow/react` 12.11.2 -> 12.11.3
  - `@xyflow/system` 0.0.79 -> 0.0.80
  - `acorn` 8.17.0 -> 8.18.0
  - `ai` 6.0.230 -> 6.0.264
  - `ansi-regex` 6.2.2 -> 6.3.0
  - `astro` 7.1.3 -> 7.2.4
  - `axe-core` 4.12.1 -> 4.13.0
  - `bare-fs` 4.7.4 -> 4.8.0
  - `bare-url` 2.4.5 -> 2.5.2
  - `baseline-browser-mapping` 2.10.43 -> 2.11.15
  - `browserslist` 4.28.6 -> 4.28.8
  - `bullmq` 5.80.9 -> 5.81.3
  - `caniuse-lite` 1.0.30001806 -> 1.0.30001809
  - `cliui` 8.0.1 -> 9.0.1
  - `commander` 11.1.0 -> 14.0.3
  - `core-js-compat` 3.49.0 -> 3.50.0
  - `cytoscape` 3.34.0 -> 3.34.1
  - `dayjs` 1.11.21 -> 1.11.23
  - `default-browser` 5.5.0 -> 5.5.1
  - `devalue` 5.8.1 -> 5.9.1
  - `electron-to-chromium` 1.5.393 -> 1.5.412
  - `es-module-lexer` 2.3.1 -> 2.3.2
  - `es-toolkit` 1.49.0 -> 1.51.0
  - `esbuild` 0.28.1 -> 0.28.2
  - `eventsource-parser` 3.1.0 -> 3.1.1
  - `fast-uri` 3.1.5 -> 3.1.6
  - `fast-xml-builder` 1.3.0 -> 1.3.1
  - `fast-xml-parser` 5.10.1 -> 5.11.0
  - `flatted` 3.4.2 -> 3.4.4
  - `happy-dom` 20.11.0 -> 20.11.6
  - `human-id` 4.2.0 -> 4.2.1
  - `i18next` 26.3.6 -> 26.4.0
  - `immer` 11.1.15 -> 11.1.18
  - `is-plain-object` 5.0.0 -> 5.1.0
  - `is-unsafe` 2.0.0 -> 2.0.2
  - `jose` 6.2.3 -> 6.2.10
  - `lightningcss` 1.32.0 -> 1.33.0
  - `lightningcss-android-arm64` 1.32.0 -> 1.33.0
  - `lightningcss-darwin-arm64` 1.32.0 -> 1.33.0
  - `lightningcss-darwin-x64` 1.32.0 -> 1.33.0
  - `lightningcss-freebsd-x64` 1.32.0 -> 1.33.0
  - `lightningcss-linux-arm-gnueabihf` 1.32.0 -> 1.33.0
  - `lightningcss-linux-arm64-gnu` 1.32.0 -> 1.33.0
  - `lightningcss-linux-arm64-musl` 1.32.0 -> 1.33.0
  - `lightningcss-linux-x64-gnu` 1.32.0 -> 1.33.0
  - `lightningcss-linux-x64-musl` 1.32.0 -> 1.33.0
  - `lightningcss-win32-arm64-msvc` 1.32.0 -> 1.33.0
  - `lightningcss-win32-x64-msvc` 1.32.0 -> 1.33.0
  - `lucide-react` 1.25.0 -> 1.33.0
  - `magicast` 0.5.3 -> 0.5.4
  - `minimatch` 10.2.5 -> 10.2.6
  - `msgpackr` 2.0.4 -> 2.0.5
  - `mysql2` 3.23.0 -> 3.23.4
  - `nanostores` 1.4.0 -> 1.5.2
  - `node-mock-http` 1.0.4 -> 1.0.5
  - `node-releases` 2.0.51 -> 2.0.53
  - `nodemailer` 9.0.3 -> 9.0.5
  - `ohash` 2.0.11 -> 2.0.12
  - `open` 11.0.0 -> 11.0.1
  - `oxc-resolver` 11.24.2 -> 11.21.2
  - `p-limit` 7.3.0 -> 7.3.1
  - `p-queue` 9.3.1 -> 9.3.3
  - `pg` 8.22.0 -> 8.23.0
  - `pg-protocol` 1.15.0 -> 1.16.0
  - `playwright` 1.61.1 -> 1.62.1
  - `playwright-core` 1.61.1 -> 1.62.1
  - `postcss-selector-parser` 7.1.4 -> 7.1.5
  - `powershell-utils` 0.1.0 -> 0.2.0
  - `read-cache` 1.0.0 -> 1.0.2
  - `recast` 0.23.12 -> 0.23.21
  - `recharts` 3.9.2 -> 3.10.1
  - `remark-smartypants` 3.0.2 -> 3.0.3
  - `rolldown` 1.1.5 -> 1.2.5
  - `rollup-plugin-visualizer` 7.0.1 -> 7.1.1
  - `sanitize-html` 2.17.6 -> 2.17.7
  - `sax` 1.6.0 -> 1.6.1
  - `shiki` 4.3.1 -> 4.4.3
  - `smol-toml` 1.7.0 -> 1.8.0
  - `source-map` 0.7.6 -> 0.8.0
  - `storybook` 10.5.9 -> 10.5.10
  - `strnum` 2.4.1 -> 2.4.2
  - `syncpack` 15.3.2 -> 15.3.3
  - `syncpack-darwin-arm64` 15.3.2 -> 15.3.3
  - `syncpack-darwin-x64` 15.3.2 -> 15.3.3
  - `syncpack-linux-arm64` 15.3.2 -> 15.3.3
  - `syncpack-linux-arm64-musl` 15.3.2 -> 15.3.3
  - `syncpack-linux-x64` 15.3.2 -> 15.3.3
  - `syncpack-linux-x64-musl` 15.3.2 -> 15.3.3
  - `syncpack-windows-arm64` 15.3.2 -> 15.3.3
  - `syncpack-windows-x64` 15.3.2 -> 15.3.3
  - `testcontainers` 12.0.4 -> 12.1.0
  - `tinyexec` 1.2.4 -> 1.3.0
  - `tsx` 4.23.1 -> 4.23.12
  - `typescript-eslint` 8.64.0 -> 8.67.0
  - `unifont` 0.7.4 -> 0.7.5
  - `update-browserslist-db` 1.2.3 -> 1.3.1
  - `uuid` 14.0.1 -> 14.0.2
  - `vite` 8.1.5 -> 8.2.2
  - `wrap-ansi` 7.0.0 -> 9.0.2
  - `ws` 8.21.1 -> 8.21.3
  - `wsl-utils` 0.3.1 -> 1.0.0
  - `yargs` 17.7.3 -> 18.1.0

- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
  - @checkstack/backend-api@0.35.3
  - @checkstack/pluginmanager-common@0.3.0
  - @checkstack/signal-backend@0.3.31

## 0.27.0

### Minor Changes

- abec67b: Upgrade Checkstack to Bun 1.4.0, the first release of Bun's Rust-based runtime.

  Bun 1.4.0 reduces idle CPU and memory usage, starts faster, improves Node.js compatibility, and fixes the `Bun.serve` WebSocket shutdown issue tracked in [oven-sh/bun#36223](https://github.com/oven-sh/bun/issues/36223). This gives the core and satellite runtimes a faster, lighter, and more compatible foundation.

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
- c6dfbfb: Document the Bun 1.4 and Renovate lockfile-maintenance compatibility constraint.
- Updated dependencies [68ef4b2]
- Updated dependencies [c972254]
  - @checkstack/backend-api@0.35.2
  - @checkstack/auth-common@0.17.1
  - @checkstack/signal-backend@0.3.30

## 0.26.1

### Patch Changes

- @checkstack/backend-api@0.35.1
- @checkstack/signal-backend@0.3.29

## 0.26.0

### Minor Changes

- 88f4333: Show the platform release version on the About page

  The About page showed only `@checkstack/backend`'s package version, which cannot
  be matched to a GitHub release, a Docker tag or a changelog entry - those all
  carry `@checkstack/release`'s version, which advances on every release while the
  core package's does not.

  Both are now shown, explicitly labelled, with the release version leading and
  linked to its GitHub tag.

  The release version is baked in at version time by a new
  `generate:release-version` script (checked in CI, mirroring the docs index)
  rather than read at runtime: `@checkstack/release` is private and therefore
  absent from `node_modules` in an npm install, so a relative-path read would work
  in the monorepo and Docker image and silently fail everywhere else.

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

- bd60aff: Security: auto-remediated fixable vulnerabilities flagged by the daily scan.

  - `tar` 7.5.20 → 7.5.21 (GHSA-r292-9mhp-454m)
  - `brace-expansion` 5.0.7 → 5.0.8 (CVE-2026-14257)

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

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0
  - @checkstack/auth-common@0.17.0
  - @checkstack/backend-api@0.35.0
  - @checkstack/api-docs-common@0.1.29
  - @checkstack/cache-api@0.3.21
  - @checkstack/pluginmanager-common@0.2.18
  - @checkstack/queue-api@0.4.1
  - @checkstack/signal-backend@0.3.28
  - @checkstack/signal-common@0.3.2

## 0.25.7

### Patch Changes

- be74b01: Stop anonymous page loads from logging authentication errors in the backend

  Opening the app unauthenticated printed an error-level stack trace per stream
  plugin:

  ```
  error: [core] RPC /api/metricstream/listLinkedStreamStatuses failed: Authentication required
  error: [core] Stack trace: Error: Authentication required ...
  ```

  Two independent causes, both fixed:

  - The dashboard is reachable anonymously (the catalog read is public, as are
    the health-check, incident, SLO and anomaly signal sources), but the three
    stream plugins' `listLinkedStreamStatuses` is authenticated-only. Their
    dashboard signal fillers queried it regardless of the caller, so every
    anonymous page load fired three requests that could only ever come back 401.
    The fillers now gate the lookup on the caller being authenticated.
  - A contract-level 4xx (401/403/404/409/...) was logged at error level with a
    full stack trace. That is the authorization layer working as designed, not a
    server fault, and the access-log middleware already reports every 4xx
    response at warn with its method, path and status. Contract 4xx responses now
    log at debug without a stack; a 5xx stays as loud as before.

  The three fillers were byte-for-byte the same component apart from their
  client, source id and deriver, so the fetch/chunk/merge/report machinery moved
  into a shared `useLinkedStreamSignals` hook exported by
  `@checkstack/telemetry-frontend`. As a side effect the tracestream filler's
  query is now namespaced under its plugin id like the other two, so the plugin's
  signal auto-invalidator actually refreshes it.

- ca6c4c7: Refresh `bun.lock` to the newest versions permitted by the existing semver
  ranges (Renovate lock-file maintenance). No `package.json` range changed, so
  this only affects the resolutions baked into the production image.

  Updated dependencies:

  - `@ai-sdk/gateway` 3.0.148 -> 3.0.153
  - `@ai-sdk/openai-compatible` 2.0.59 -> 2.0.62
  - `@ai-sdk/provider-utils` 4.0.38 -> 4.0.40
  - `@changesets/cli` 2.31.0 -> 2.31.1
  - `@grammyjs/types` 3.28.0 -> 4.0.0
  - `@happy-dom/global-registrator` 20.10.6 -> 20.11.0
  - `@nodable/entities` 2.2.0 -> 3.0.0
  - `@storybook/addon-a11y` 10.5.0 -> 10.5.2
  - `@storybook/addon-docs` 10.5.0 -> 10.5.2
  - `@storybook/addon-themes` 10.5.0 -> 10.5.2
  - `@storybook/builder-vite` 10.5.0 -> 10.5.2
  - `@storybook/csf-plugin` 10.5.0 -> 10.5.2
  - `@storybook/react` 10.5.0 -> 10.5.2
  - `@storybook/react-dom-shim` 10.5.0 -> 10.5.2
  - `@storybook/react-vite` 10.5.0 -> 10.5.2
  - `@typescript-eslint/eslint-plugin` 8.63.0 -> 8.64.0
  - `@typescript-eslint/parser` 8.63.0 -> 8.64.0
  - `@typescript-eslint/project-service` 8.63.0 -> 8.64.0
  - `@typescript-eslint/scope-manager` 8.63.0 -> 8.64.0
  - `@typescript-eslint/tsconfig-utils` 8.63.0 -> 8.64.0
  - `@typescript-eslint/type-utils` 8.63.0 -> 8.64.0
  - `@typescript-eslint/types` 8.63.0 -> 8.64.0
  - `@typescript-eslint/typescript-estree` 8.63.0 -> 8.64.0
  - `@typescript-eslint/utils` 8.63.0 -> 8.64.0
  - `@typescript-eslint/visitor-keys` 8.63.0 -> 8.64.0
  - `ai` 6.0.224 -> 6.0.230
  - `autoprefixer` 10.5.2 -> 10.5.4
  - `bullmq` 5.80.2 -> 5.80.9
  - `caniuse-lite` 1.0.30001805 -> 1.0.30001806
  - `electron-to-chromium` 1.5.389 -> 1.5.393
  - `fast-xml-parser` 5.10.0 -> 5.10.1
  - `grammy` 1.44.0 -> 1.45.1
  - `happy-dom` 20.10.6 -> 20.11.0
  - `hono` 4.12.30 -> 4.12.31
  - `immer` 11.1.11 -> 11.1.15
  - `lucide-react` 1.24.0 -> 1.25.0
  - `mysql2` 3.22.6 -> 3.23.0
  - `obug` 2.1.3 -> 2.1.4
  - `storybook` 10.5.0 -> 10.5.2
  - `typescript-eslint` 8.63.0 -> 8.64.0
  - `vite` 8.1.4 -> 8.1.5
  - `ws` 8.21.0 -> 8.21.1

- be74b01: Render the announcement block on public status pages (serve core plugins as Module Federation remotes)

  Thanks to @stuajnht for reporting: the Announcements block never rendered on a
  public status page - the lean public bundle (used for both a custom domain and
  the same-origin `/statuspage/view/:slug` path) loads NO plugins, and the
  announcement renderer lives in a core frontend plugin that was only ever bundled
  into the admin app. Declaring the widget's `rendererRemote` was necessary but not
  sufficient: core plugins were never built or served as remotes, so the public
  bundle's `loadRemote` 404'd and the block stayed blank.

  BREAKING CHANGE (mechanism, not API): core frontend plugins can now ship a public
  Module Federation remote so the lean public bundle can load their status-page
  widget renderers on demand - the same mechanism third-party plugins use.

  - `@checkstack/announcement-frontend` gains a federation `vite.config.ts` and a
    `build` script that emit a remote (`mf-manifest.json` + `remoteEntry.js`),
    exposing a LEAN public entry (`public-plugin.tsx`) that contributes ONLY the
    status-widget renderer - not the admin routes/manage page - so the remote stays
    small and avoids the heavy `@checkstack/ui` surface. It shares only `react`,
    `@checkstack/frontend-api`, and (consume-only) `@checkstack/ui/code-editor` with
    the host; react-dom / react-query are left unshared so their dead transitive
    code bundles and tree-shakes rather than breaking the federated consume shim.
  - Opt in with `checkstack.publicRemote: true` in the plugin's package.json. The
    backend plugin discovery now syncs such core frontend plugins into the
    `plugins` table so `/assets/plugins/<name>/*` serves their `dist/` (ordinary
    core frontend plugins, bundled into the admin app, are unaffected and excluded
    from the admin remote list).
  - Build wiring: a new `bun run build:public-remotes` builds every
    `publicRemote` plugin (single source of truth: the same marker discovery uses),
    wired into the `Dockerfile` builder stage and the e2e `pretest:e2e`; the
    runtime image copies each remote's `dist/`.

  Verified end to end in a real browser: the public page fetches the remote's
  `mf-manifest.json` / `remoteEntry.js` (200), Module Federation loads it against
  the host's shared React/frontend-api, and the announcement renders (with its
  markdown) - no console errors.

- be74b01: Fix custom-domain status pages serving the admin app (or 404) instead of the status page

  Thanks to @stuajnht for reporting: a verified, published custom domain loaded the
  admin SPA rather than its status page when the deployment sat behind a reverse
  proxy or ingress that rewrites the `Host` header to an internal service name and
  forwards the original public host as `X-Forwarded-Host`.

  The public-host routing match and the `/api/config` origin read the raw `Host`
  header, so behind such a proxy they saw the internal service name, never matched
  a configured page, and fell through to the admin bundle. The request-origin
  derivation already honored `X-Forwarded-Host`, so routing and origin disagreed.

  Both now resolve the request host through a single `resolveRequestHost` helper
  that reads `X-Forwarded-Host` (first hop) and falls back to `Host`, matching the
  request-origin precedence. The routing e2e test previously mirrored the bug (it
  read the raw `Host` header too), so it passed while the real path was broken; it
  now exercises the `X-Forwarded-Host` case and locks the behaviour in.

  Second, the frontend build never emitted the `public.html` the backend serves to
  a custom-domain host - so even once routing resolved the host correctly, the SPA
  fallback 404'd (`public.html` missing => fail-safe 404). The custom-domain public
  bundle has therefore never actually served since it was introduced in #341; it
  was only ever exercised via the same-origin `/statuspage/view/:slug` path, which
  serves `index.html`. Because `main.tsx` is a single entry that branches to the
  lean `PublicApp` at runtime from the `publicHost` the backend inlines, the build
  now emits `public.html` as a copy of the built `index.html`, so the custom-domain
  navigational route serves the public bundle instead of 404ing. Verified end to
  end over real HTTP: a request with `Host: <internal>` + `X-Forwarded-Host:
<custom-domain>` returns 200 with the lean public bootstrap (`publicHost` set,
  `enabledPlugins: []`), while the primary host still serves the admin bundle.

- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
  - @checkstack/auth-common@0.16.0
  - @checkstack/backend-api@0.34.1
  - @checkstack/signal-backend@0.3.27

## 0.25.6

### Patch Changes

- d18adf2: Refresh `bun.lock` to the newest versions permitted by the existing semver
  ranges (Renovate lock-file maintenance). No `package.json` range changed, so
  this only affects the resolutions baked into the production image.

  Updated dependencies:

  - `@orpc/client` 1.14.7 -> 1.14.8
  - `@orpc/contract` 1.14.7 -> 1.14.8
  - `@orpc/interop` 1.14.7 -> 1.14.8
  - `@orpc/json-schema` 1.14.7 -> 1.14.8
  - `@orpc/openapi` 1.14.7 -> 1.14.8
  - `@orpc/openapi-client` 1.14.7 -> 1.14.8
  - `@orpc/server` 1.14.7 -> 1.14.8
  - `@orpc/shared` 1.14.7 -> 1.14.8
  - `@orpc/standard-server` 1.14.7 -> 1.14.8
  - `@orpc/standard-server-aws-lambda` 1.14.7 -> 1.14.8
  - `@orpc/standard-server-fastify` 1.14.7 -> 1.14.8
  - `@orpc/standard-server-fetch` 1.14.7 -> 1.14.8
  - `@orpc/standard-server-node` 1.14.7 -> 1.14.8
  - `@orpc/standard-server-peer` 1.14.7 -> 1.14.8
  - `@orpc/tanstack-query` 1.14.7 -> 1.14.8
  - `@orpc/zod` 1.14.7 -> 1.14.8
  - `hono` 4.12.28 -> 4.12.30
  - `postcss` 8.5.18 -> 8.5.19
  - `tsx` 4.23.0 -> 4.23.1

## 0.25.5

### Patch Changes

- 1219242: Refresh `bun.lock` to the newest versions permitted by the existing semver
  ranges (Renovate lock-file maintenance). No `package.json` range changed, so
  this only affects the resolutions baked into the production image.

  Updated dependencies:

  - `@floating-ui/core` 1.7.5 -> 1.8.0
  - `@floating-ui/dom` 1.7.6 -> 1.8.0
  - `@floating-ui/react-dom` 2.1.8 -> 2.1.9
  - `@floating-ui/utils` 0.2.11 -> 0.2.12
  - `@oxc-resolver/binding-android-arm-eabi` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-android-arm64` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-darwin-arm64` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-darwin-x64` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-freebsd-x64` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-linux-arm-gnueabihf` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-linux-arm-musleabihf` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-linux-arm64-gnu` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-linux-arm64-musl` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-linux-ppc64-gnu` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-linux-riscv64-gnu` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-linux-riscv64-musl` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-linux-s390x-gnu` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-linux-x64-gnu` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-linux-x64-musl` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-openharmony-arm64` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-wasm32-wasi` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-win32-arm64-msvc` 11.23.0 -> 11.24.2
  - `@oxc-resolver/binding-win32-x64-msvc` 11.23.0 -> 11.24.2
  - `@tanstack/react-virtual` 3.14.5 -> 3.14.6
  - `@tanstack/virtual-core` 3.17.3 -> 3.17.4
  - `baseline-browser-mapping` 2.10.42 -> 2.10.43
  - `browserslist` 4.28.5 -> 4.28.6
  - `bullmq` 5.80.1 -> 5.80.2
  - `caniuse-lite` 1.0.30001803 -> 1.0.30001805
  - `dompurify` 3.4.11 -> 3.4.12
  - `es-module-lexer` 2.3.0 -> 2.3.1
  - `fast-xml-builder` 1.2.1 -> 1.3.0
  - `fast-xml-parser` 5.9.3 -> 5.10.0
  - `is-unsafe` 1.0.1 -> 2.0.0
  - `ldapts` 8.1.8 -> 8.2.0
  - `nanoid` 3.3.15 -> 3.3.16
  - `oxc-resolver` 11.23.0 -> 11.24.2
  - `postcss` 8.5.16 -> 8.5.18
  - `sql-escaper` 1.4.0 -> 1.5.1
  - `svgo` 4.0.1 -> 4.0.2
  - `tar` 7.5.19 -> 7.5.20
  - `xml-naming` 0.1.0 -> 0.3.0

- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
  - @checkstack/auth-common@0.15.0
  - @checkstack/backend-api@0.34.0
  - @checkstack/queue-api@0.4.0
  - @checkstack/common@0.23.0
  - @checkstack/signal-backend@0.3.26
  - @checkstack/api-docs-common@0.1.28
  - @checkstack/cache-api@0.3.20
  - @checkstack/pluginmanager-common@0.2.17
  - @checkstack/signal-common@0.3.1

## 0.25.4

### Patch Changes

- 229bdad: Refresh `bun.lock` to the newest versions permitted by the existing semver
  ranges (Renovate lock-file maintenance). No `package.json` range changed, so
  this only affects the resolutions baked into the production image.

  Updated dependencies:

  - `@ai-sdk/gateway` 3.0.146 -> 3.0.148
  - `@eslint/eslintrc` 3.3.5 -> 3.3.6
  - `@eslint/js` 9.39.4 -> 9.39.5
  - `ai` 6.0.222 -> 6.0.224
  - `bullmq` 5.80.0 -> 5.80.1
  - `eslint` 9.39.4 -> 9.39.5
  - `sanitize-html` 2.17.5 -> 2.17.6
  - `shell-quote` 1.9.0 -> 1.10.0
  - @checkstack/api-docs-common@0.1.27
  - @checkstack/auth-common@0.14.0
  - @checkstack/backend-api@0.33.0
  - @checkstack/cache-api@0.3.19
  - @checkstack/common@0.22.0
  - @checkstack/pluginmanager-common@0.2.16
  - @checkstack/queue-api@0.3.19
  - @checkstack/signal-backend@0.3.25
  - @checkstack/signal-common@0.3.0

## 0.25.3

### Patch Changes

- fa873e3: Refresh `bun.lock` to the newest versions permitted by the existing semver
  ranges (Renovate lock-file maintenance). No `package.json` range changed, so
  this only affects the resolutions baked into the production image.

  Updated dependencies:

  - `@module-federation/vite` 1.16.14 -> 1.16.15
  - `@ungap/structured-clone` 1.3.2 -> 1.3.3
  - `ignore` 7.0.5 -> 7.0.6

## 0.25.2

### Patch Changes

- 6d8bf23: Refresh `bun.lock` to the newest versions permitted by the existing semver
  ranges (Renovate lock-file maintenance). No `package.json` range changed, so
  this only affects the resolutions baked into the production image.

  Updated dependencies:

  - `@adobe/css-tools` 4.4.4 -> 4.5.0
  - `@ai-sdk/gateway` 3.0.122 -> 3.0.146
  - `@ai-sdk/openai-compatible` 2.0.48 -> 2.0.59
  - `@ai-sdk/provider` 3.0.10 -> 3.0.14
  - `@ai-sdk/provider-utils` 4.0.27 -> 4.0.38
  - `@astrojs/language-server` 2.16.7 -> 2.16.11
  - `@astrojs/markdown-remark` 7.2.0 -> 7.2.1
  - `@astrojs/mdx` 5.0.4 -> 5.0.6
  - `@astrojs/sitemap` 3.7.2 -> 3.7.3
  - `@astrojs/starlight` 0.38.4 -> 0.38.5
  - `@astrojs/yaml2ts` 0.2.3 -> 0.2.4
  - `@babel/code-frame` 7.29.0 -> 7.29.7
  - `@babel/compat-data` 7.29.0 -> 7.29.7
  - `@babel/core` 7.29.0 -> 7.29.7
  - `@babel/generator` 7.29.1 -> 7.29.7
  - `@babel/helper-compilation-targets` 7.28.6 -> 7.29.7
  - `@babel/helper-globals` 7.28.0 -> 7.29.7
  - `@babel/helper-module-imports` 7.28.6 -> 7.29.7
  - `@babel/helper-module-transforms` 7.28.6 -> 7.29.7
  - `@babel/helper-string-parser` 7.27.1 -> 7.29.7
  - `@babel/helper-validator-identifier` 7.28.5 -> 7.29.7
  - `@babel/helper-validator-option` 7.27.1 -> 7.29.7
  - `@babel/helpers` 7.29.2 -> 7.29.7
  - `@babel/parser` 7.29.2 -> 7.29.7
  - `@babel/runtime` 7.29.2 -> 7.29.7
  - `@babel/template` 7.28.6 -> 7.29.7
  - `@babel/traverse` 7.29.0 -> 7.29.7
  - `@babel/types` 7.29.0 -> 7.29.7
  - `@better-auth/core` 1.6.13 -> 1.6.23
  - `@better-auth/drizzle-adapter` 1.6.13 -> 1.6.23
  - `@better-auth/kysely-adapter` 1.6.13 -> 1.6.23
  - `@better-auth/memory-adapter` 1.6.13 -> 1.6.23
  - `@better-auth/mongo-adapter` 1.6.13 -> 1.6.23
  - `@better-auth/prisma-adapter` 1.6.13 -> 1.6.23
  - `@better-auth/telemetry` 1.6.13 -> 1.6.23
  - `@better-auth/utils` 0.4.1 -> 0.4.2
  - `@better-fetch/fetch` 1.1.21 -> 1.3.1
  - `@capsizecss/unpack` 4.0.0 -> 4.0.1
  - `@clack/core` 1.3.0 -> 1.4.3
  - `@clack/prompts` 1.3.0 -> 1.7.0
  - `@date-fns/tz` 1.4.1 -> 1.5.0
  - `@emnapi/core` 1.10.0 -> 1.11.1
  - `@emnapi/runtime` 1.9.2 -> 1.11.2
  - `@emnapi/wasi-threads` 1.2.1 -> 1.2.2
  - `@expressive-code/core` 0.41.7 -> 0.42.0
  - `@expressive-code/plugin-frames` 0.41.7 -> 0.42.0
  - `@expressive-code/plugin-shiki` 0.41.7 -> 0.42.0
  - `@expressive-code/plugin-text-markers` 0.41.7 -> 0.42.0
  - `@grammyjs/types` 3.26.0 -> 3.28.0
  - `@grpc/proto-loader` 0.8.0 -> 0.8.1
  - `@happy-dom/global-registrator` 20.9.0 -> 20.10.6
  - `@humanfs/core` 0.19.1 -> 0.19.2
  - `@humanfs/node` 0.16.7 -> 0.16.8
  - `@iconify/utils` 3.1.3 -> 3.1.4
  - `@inquirer/ansi` 2.0.5 -> 2.0.7
  - `@inquirer/checkbox` 5.1.3 -> 5.2.1
  - `@inquirer/confirm` 6.0.11 -> 6.1.1
  - `@inquirer/core` 11.1.8 -> 11.2.1
  - `@inquirer/editor` 5.1.0 -> 5.2.2
  - `@inquirer/expand` 5.0.12 -> 5.1.1
  - `@inquirer/figures` 2.0.5 -> 2.0.7
  - `@inquirer/input` 5.0.11 -> 5.1.2
  - `@inquirer/number` 4.0.11 -> 4.1.1
  - `@inquirer/password` 5.0.11 -> 5.1.1
  - `@inquirer/prompts` 8.4.1 -> 8.5.2
  - `@inquirer/rawlist` 5.2.7 -> 5.3.1
  - `@inquirer/search` 4.1.7 -> 4.2.1
  - `@inquirer/select` 5.1.3 -> 5.2.1
  - `@inquirer/type` 4.0.5 -> 4.0.7
  - `@ioredis/commands` 1.5.1 -> 1.10.0
  - `@module-federation/dts-plugin` 2.5.1 -> 2.7.0
  - `@module-federation/error-codes` 2.5.1 -> 2.7.0
  - `@module-federation/managers` 2.5.1 -> 2.7.0
  - `@module-federation/runtime` 2.5.1 -> 2.7.0
  - `@module-federation/runtime-core` 2.5.1 -> 2.7.0
  - `@module-federation/sdk` 2.5.1 -> 2.7.0
  - `@module-federation/third-party-dts-extractor` 2.5.1 -> 2.7.0
  - `@module-federation/vite` 1.16.4 -> 1.16.14
  - `@msgpackr-extract/msgpackr-extract-darwin-arm64` 3.0.3 -> 3.0.4
  - `@msgpackr-extract/msgpackr-extract-darwin-x64` 3.0.3 -> 3.0.4
  - `@msgpackr-extract/msgpackr-extract-linux-arm` 3.0.3 -> 3.0.4
  - `@msgpackr-extract/msgpackr-extract-linux-arm64` 3.0.3 -> 3.0.4
  - `@msgpackr-extract/msgpackr-extract-linux-x64` 3.0.3 -> 3.0.4
  - `@msgpackr-extract/msgpackr-extract-win32-x64` 3.0.3 -> 3.0.4
  - `@napi-rs/wasm-runtime` 1.1.4 -> 1.1.6
  - `@nodable/entities` 2.1.1 -> 2.2.0
  - `@opentelemetry/semantic-conventions` 1.40.0 -> 1.43.0
  - `@orpc/client` 1.14.4 -> 1.14.7
  - `@orpc/contract` 1.14.4 -> 1.14.7
  - `@orpc/interop` 1.14.4 -> 1.14.7
  - `@orpc/json-schema` 1.14.4 -> 1.14.7
  - `@orpc/openapi` 1.14.4 -> 1.14.7
  - `@orpc/openapi-client` 1.14.4 -> 1.14.7
  - `@orpc/server` 1.14.4 -> 1.14.7
  - `@orpc/shared` 1.14.4 -> 1.14.7
  - `@orpc/standard-server` 1.14.4 -> 1.14.7
  - `@orpc/standard-server-aws-lambda` 1.14.4 -> 1.14.7
  - `@orpc/standard-server-fastify` 1.14.4 -> 1.14.7
  - `@orpc/standard-server-fetch` 1.14.4 -> 1.14.7
  - `@orpc/standard-server-node` 1.14.4 -> 1.14.7
  - `@orpc/standard-server-peer` 1.14.4 -> 1.14.7
  - `@orpc/tanstack-query` 1.14.4 -> 1.14.7
  - `@orpc/zod` 1.14.4 -> 1.14.7
  - `@oxc-project/types` 0.133.0 -> 0.139.0
  - `@oxc-resolver/binding-android-arm-eabi` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-android-arm64` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-darwin-arm64` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-darwin-x64` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-freebsd-x64` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-linux-arm-gnueabihf` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-linux-arm-musleabihf` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-linux-arm64-gnu` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-linux-arm64-musl` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-linux-ppc64-gnu` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-linux-riscv64-gnu` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-linux-riscv64-musl` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-linux-s390x-gnu` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-linux-x64-gnu` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-linux-x64-musl` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-openharmony-arm64` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-wasm32-wasi` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-win32-arm64-msvc` 11.20.0 -> 11.23.0
  - `@oxc-resolver/binding-win32-x64-msvc` 11.20.0 -> 11.23.0
  - `@playwright/test` 1.60.0 -> 1.61.1
  - `@protobufjs/utf8` 1.1.1 -> 1.1.2
  - `@radix-ui/number` 1.1.1 -> 1.1.2
  - `@radix-ui/primitive` 1.1.3 -> 1.1.5
  - `@radix-ui/react-accordion` 1.2.12 -> 1.2.16
  - `@radix-ui/react-arrow` 1.1.7 -> 1.1.11
  - `@radix-ui/react-collapsible` 1.1.12 -> 1.1.16
  - `@radix-ui/react-collection` 1.1.7 -> 1.1.12
  - `@radix-ui/react-compose-refs` 1.1.2 -> 1.1.3
  - `@radix-ui/react-context` 1.1.2 -> 1.2.0
  - `@radix-ui/react-dialog` 1.1.15 -> 1.1.19
  - `@radix-ui/react-direction` 1.1.1 -> 1.1.2
  - `@radix-ui/react-dismissable-layer` 1.1.11 -> 1.1.15
  - `@radix-ui/react-focus-guards` 1.1.3 -> 1.1.4
  - `@radix-ui/react-focus-scope` 1.1.7 -> 1.1.12
  - `@radix-ui/react-id` 1.1.1 -> 1.1.2
  - `@radix-ui/react-popover` 1.1.15 -> 1.1.19
  - `@radix-ui/react-popper` 1.2.8 -> 1.3.3
  - `@radix-ui/react-portal` 1.1.9 -> 1.1.13
  - `@radix-ui/react-presence` 1.1.5 -> 1.1.7
  - `@radix-ui/react-primitive` 2.1.3 -> 2.1.7
  - `@radix-ui/react-select` 2.2.6 -> 2.3.3
  - `@radix-ui/react-slider` 1.3.6 -> 1.4.3
  - `@radix-ui/react-tooltip` 1.2.10 -> 1.2.12
  - `@radix-ui/react-use-callback-ref` 1.1.1 -> 1.1.2
  - `@radix-ui/react-use-controllable-state` 1.2.2 -> 1.2.3
  - `@radix-ui/react-use-effect-event` 0.0.2 -> 0.0.3
  - `@radix-ui/react-use-layout-effect` 1.1.1 -> 1.1.2
  - `@radix-ui/react-use-previous` 1.1.1 -> 1.1.2
  - `@radix-ui/react-use-rect` 1.1.1 -> 1.1.2
  - `@radix-ui/react-use-size` 1.1.1 -> 1.1.2
  - `@radix-ui/react-visually-hidden` 1.2.3 -> 1.2.7
  - `@radix-ui/rect` 1.1.1 -> 1.1.2
  - `@reduxjs/toolkit` 2.11.2 -> 2.12.0
  - `@rolldown/binding-android-arm64` 1.0.3 -> 1.1.5
  - `@rolldown/binding-darwin-arm64` 1.0.3 -> 1.1.5
  - `@rolldown/binding-darwin-x64` 1.0.3 -> 1.1.5
  - `@rolldown/binding-freebsd-x64` 1.0.3 -> 1.1.5
  - `@rolldown/binding-linux-arm-gnueabihf` 1.0.3 -> 1.1.5
  - `@rolldown/binding-linux-arm64-gnu` 1.0.3 -> 1.1.5
  - `@rolldown/binding-linux-arm64-musl` 1.0.3 -> 1.1.5
  - `@rolldown/binding-linux-ppc64-gnu` 1.0.3 -> 1.1.5
  - `@rolldown/binding-linux-s390x-gnu` 1.0.3 -> 1.1.5
  - `@rolldown/binding-linux-x64-gnu` 1.0.3 -> 1.1.5
  - `@rolldown/binding-linux-x64-musl` 1.0.3 -> 1.1.5
  - `@rolldown/binding-openharmony-arm64` 1.0.3 -> 1.1.5
  - `@rolldown/binding-wasm32-wasi` 1.0.3 -> 1.1.5
  - `@rolldown/binding-win32-arm64-msvc` 1.0.3 -> 1.1.5
  - `@rolldown/binding-win32-x64-msvc` 1.0.3 -> 1.1.5
  - `@rolldown/pluginutils` 1.0.0 -> 1.0.1
  - `@rollup/pluginutils` 5.3.0 -> 5.4.0
  - `@rollup/rollup-android-arm-eabi` 4.60.2 -> 4.62.2
  - `@rollup/rollup-android-arm64` 4.60.2 -> 4.62.2
  - `@rollup/rollup-darwin-arm64` 4.60.2 -> 4.62.2
  - `@rollup/rollup-darwin-x64` 4.60.2 -> 4.62.2
  - `@rollup/rollup-freebsd-arm64` 4.60.2 -> 4.62.2
  - `@rollup/rollup-freebsd-x64` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-arm-gnueabihf` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-arm-musleabihf` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-arm64-gnu` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-arm64-musl` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-loong64-gnu` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-loong64-musl` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-ppc64-gnu` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-ppc64-musl` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-riscv64-gnu` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-riscv64-musl` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-s390x-gnu` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-x64-gnu` 4.60.2 -> 4.62.2
  - `@rollup/rollup-linux-x64-musl` 4.60.2 -> 4.62.2
  - `@rollup/rollup-openbsd-x64` 4.60.2 -> 4.62.2
  - `@rollup/rollup-openharmony-arm64` 4.60.2 -> 4.62.2
  - `@rollup/rollup-win32-arm64-msvc` 4.60.2 -> 4.62.2
  - `@rollup/rollup-win32-ia32-msvc` 4.60.2 -> 4.62.2
  - `@rollup/rollup-win32-x64-gnu` 4.60.2 -> 4.62.2
  - `@rollup/rollup-win32-x64-msvc` 4.60.2 -> 4.62.2
  - `@shikijs/core` 4.0.2 -> 4.3.1
  - `@shikijs/engine-javascript` 4.0.2 -> 4.3.1
  - `@shikijs/engine-oniguruma` 4.0.2 -> 4.3.1
  - `@shikijs/langs` 4.0.2 -> 4.3.1
  - `@shikijs/primitive` 4.0.2 -> 4.3.1
  - `@shikijs/themes` 4.0.2 -> 4.3.1
  - `@shikijs/types` 4.0.2 -> 4.3.1
  - `@storybook/addon-a11y` 10.4.1 -> 10.5.0
  - `@storybook/addon-docs` 10.4.1 -> 10.5.0
  - `@storybook/addon-themes` 10.4.1 -> 10.5.0
  - `@storybook/builder-vite` 10.4.1 -> 10.5.0
  - `@storybook/csf-plugin` 10.4.1 -> 10.5.0
  - `@storybook/icons` 2.0.2 -> 2.1.0
  - `@storybook/react` 10.4.1 -> 10.5.0
  - `@storybook/react-dom-shim` 10.4.1 -> 10.5.0
  - `@storybook/react-vite` 10.4.1 -> 10.5.0
  - `@tanstack/query-core` 5.100.14 -> 5.101.2
  - `@tanstack/query-devtools` 5.100.14 -> 5.101.2
  - `@tanstack/react-query` 5.100.14 -> 5.101.2
  - `@tanstack/react-query-devtools` 5.100.14 -> 5.101.2
  - `@testcontainers/postgresql` 12.0.3 -> 12.0.4
  - `@tybys/wasm-util` 0.10.1 -> 0.10.3
  - `@types/d3-random` 3.0.3 -> 3.0.4
  - `@types/estree` 1.0.8 -> 1.0.9
  - `@types/hast` 3.0.4 -> 3.0.5
  - `@types/inquirer` 8.2.12 -> 8.2.13
  - `@types/mdx` 2.0.13 -> 2.0.14
  - `@types/node` 20.19.39 -> 20.19.43
  - `@types/nodemailer` 8.0.0 -> 8.0.1
  - `@types/react` 19.2.16 -> 19.2.17
  - `@typescript-eslint/eslint-plugin` 8.59.3 -> 8.63.0
  - `@typescript-eslint/parser` 8.59.3 -> 8.63.0
  - `@typescript-eslint/project-service` 8.59.3 -> 8.63.0
  - `@typescript-eslint/scope-manager` 8.59.3 -> 8.63.0
  - `@typescript-eslint/tsconfig-utils` 8.59.3 -> 8.63.0
  - `@typescript-eslint/type-utils` 8.59.3 -> 8.63.0
  - `@typescript-eslint/types` 8.59.3 -> 8.63.0
  - `@typescript-eslint/typescript-estree` 8.59.3 -> 8.63.0
  - `@typescript-eslint/utils` 8.59.3 -> 8.63.0
  - `@typescript-eslint/visitor-keys` 8.59.3 -> 8.63.0
  - `@typescript/native-preview` 7.0.0-dev.20260513.1 -> 7.0.0-dev.20260707.2
  - `@typescript/native-preview-darwin-arm64` 7.0.0-dev.20260513.1 -> 7.0.0-dev.20260707.2
  - `@typescript/native-preview-darwin-x64` 7.0.0-dev.20260513.1 -> 7.0.0-dev.20260707.2
  - `@typescript/native-preview-linux-arm` 7.0.0-dev.20260513.1 -> 7.0.0-dev.20260707.2
  - `@typescript/native-preview-linux-arm64` 7.0.0-dev.20260513.1 -> 7.0.0-dev.20260707.2
  - `@typescript/native-preview-linux-x64` 7.0.0-dev.20260513.1 -> 7.0.0-dev.20260707.2
  - `@typescript/native-preview-win32-arm64` 7.0.0-dev.20260513.1 -> 7.0.0-dev.20260707.2
  - `@typescript/native-preview-win32-x64` 7.0.0-dev.20260513.1 -> 7.0.0-dev.20260707.2
  - `@ungap/structured-clone` 1.3.0 -> 1.3.2
  - `@vitejs/plugin-react` 6.0.2 -> 6.0.3
  - `@xyflow/react` 12.11.0 -> 12.11.2
  - `@xyflow/system` 0.0.77 -> 0.0.79
  - `acorn` 8.16.0 -> 8.17.0
  - `ai` 6.0.194 -> 6.0.222
  - `ajv` 8.18.0 -> 8.20.0
  - `astro-expressive-code` 0.41.7 -> 0.42.0
  - `autoprefixer` 10.5.0 -> 10.5.2
  - `axe-core` 4.11.4 -> 4.12.1
  - `bare-fs` 4.7.2 -> 4.7.4
  - `bare-path` 3.0.1 -> 3.1.1
  - `baseline-browser-mapping` 2.10.19 -> 2.10.42
  - `bcp-47` 2.1.0 -> 2.1.1
  - `better-auth` 1.6.13 -> 1.6.23
  - `better-call` 1.3.5 -> 1.3.7
  - `brace-expansion` 5.0.6 -> 5.0.7
  - `browserslist` 4.28.2 -> 4.28.5
  - `builtin-modules` 5.1.0 -> 5.3.0
  - `bullmq` 5.74.1 -> 5.80.0
  - `caniuse-lite` 1.0.30001788 -> 1.0.30001803
  - `chardet` 2.1.1 -> 2.2.0
  - `cluster-key-slot` 1.1.2 -> 1.1.1
  - `dockerode` 5.0.0 -> 5.0.1
  - `electron-to-chromium` 1.5.336 -> 1.5.389
  - `empathic` 2.0.0 -> 2.0.1
  - `es-module-lexer` 2.1.0 -> 2.3.0
  - `es-toolkit` 1.45.1 -> 1.49.0
  - `estree-walker` 3.0.3 -> 2.0.2
  - `expressive-code` 0.41.7 -> 0.42.0
  - `fast-uri` 3.1.2 -> 3.1.3
  - `fast-wrap-ansi` 0.2.0 -> 0.2.2
  - `fast-xml-builder` 1.2.0 -> 1.2.1
  - `fast-xml-parser` 5.8.0 -> 5.9.3
  - `get-port` 7.2.0 -> 5.1.1
  - `grammy` 1.42.0 -> 1.44.0
  - `happy-dom` 20.9.0 -> 20.10.6
  - `hasown` 2.0.2 -> 2.0.4
  - `hono` 4.12.26 -> 4.12.28
  - `human-id` 4.1.3 -> 4.2.0
  - `iconv-lite` 0.7.2 -> 0.7.3
  - `immer` 10.2.0 -> 11.1.11
  - `inquirer` 13.4.1 -> 13.4.3
  - `ioredis` 5.10.1 -> 5.11.1
  - `is-core-module` 2.16.1 -> 2.16.2
  - `js-yaml` 4.2.0 -> 4.3.0
  - `ldapts` 8.1.7 -> 8.1.8
  - `lru-cache` 11.3.6 -> 11.5.2
  - `lucide-react` 1.17.0 -> 1.24.0
  - `magicast` 0.5.2 -> 0.5.3
  - `micromark-extension-directive` 3.0.2 -> 4.0.0
  - `msgpackr` 1.11.5 -> 2.0.4
  - `msgpackr-extract` 3.0.3 -> 3.0.4
  - `mysql2` 3.22.0 -> 3.22.6
  - `nan` 2.26.2 -> 2.28.0
  - `nanoid` 3.3.12 -> 3.3.15
  - `nanostores` 1.2.0 -> 1.4.0
  - `node-releases` 2.0.37 -> 2.0.51
  - `nodemailer` 9.0.1 -> 9.0.3
  - `obug` 2.1.1 -> 2.1.3
  - `oxc-resolver` 11.20.0 -> 11.23.0
  - `p-queue` 9.2.0 -> 9.3.1
  - `path-expression-matcher` 1.5.0 -> 1.6.2
  - `pg` 8.21.0 -> 8.22.0
  - `pg-connection-string` 2.13.0 -> 2.14.0
  - `pg-protocol` 1.13.0 -> 1.15.0
  - `picomatch` 4.0.4 -> 4.0.5
  - `playwright` 1.60.0 -> 1.61.1
  - `playwright-core` 1.60.0 -> 1.61.1
  - `postcss` 8.5.15 -> 8.5.16
  - `property-information` 7.1.0 -> 7.2.0
  - `protobufjs` 7.6.4 -> 7.6.5
  - `react-redux` 9.2.0 -> 9.3.0
  - `react-router` 7.16.0 -> 7.18.1
  - `react-router-dom` 7.16.0 -> 7.18.1
  - `recast` 0.23.11 -> 0.23.12
  - `recharts` 3.8.1 -> 3.9.2
  - `regjsparser` 0.13.1 -> 0.13.2
  - `rehype-expressive-code` 0.41.7 -> 0.42.0
  - `remark-directive` 3.0.1 -> 4.0.0
  - `reselect` 5.1.1 -> 5.2.0
  - `rolldown` 1.0.3 -> 1.1.5
  - `rollup` 4.60.2 -> 4.62.2
  - `semver` 7.8.1 -> 7.8.5
  - `shiki` 4.0.2 -> 4.3.1
  - `smol-toml` 1.6.1 -> 1.7.0
  - `sql-escaper` 1.3.3 -> 1.4.0
  - `storybook` 10.4.1 -> 10.5.0
  - `strnum` 2.3.0 -> 2.4.1
  - `syncpack` 15.3.1 -> 15.3.2
  - `syncpack-darwin-arm64` 15.3.1 -> 15.3.2
  - `syncpack-darwin-x64` 15.3.1 -> 15.3.2
  - `syncpack-linux-arm64` 15.3.1 -> 15.3.2
  - `syncpack-linux-arm64-musl` 15.3.1 -> 15.3.2
  - `syncpack-linux-x64` 15.3.1 -> 15.3.2
  - `syncpack-linux-x64-musl` 15.3.1 -> 15.3.2
  - `syncpack-windows-arm64` 15.3.1 -> 15.3.2
  - `syncpack-windows-x64` 15.3.1 -> 15.3.2
  - `tar` 7.5.16 -> 7.5.19
  - `tar-fs` 3.1.2 -> 3.1.3
  - `testcontainers` 12.0.3 -> 12.0.4
  - `tinyclip` 0.1.12 -> 0.1.15
  - `tinyexec` 1.1.2 -> 1.2.4
  - `ts-dedent` 2.2.0 -> 2.3.0
  - `tsx` 4.21.0 -> 4.23.0
  - `type-fest` 5.5.0 -> 5.8.0
  - `typescript-eslint` 8.59.3 -> 8.63.0
  - `ultrahtml` 1.6.0 -> 1.7.0
  - `uuid` 14.0.0 -> 14.0.1
  - `vite` 8.0.16 -> 8.1.4
  - `volar-service-css` 0.0.70 -> 0.0.71
  - `volar-service-emmet` 0.0.70 -> 0.0.71
  - `volar-service-html` 0.0.70 -> 0.0.71
  - `volar-service-prettier` 0.0.70 -> 0.0.71
  - `volar-service-typescript` 0.0.70 -> 0.0.71
  - `volar-service-typescript-twoslash-queries` 0.0.70 -> 0.0.71
  - `volar-service-yaml` 0.0.70 -> 0.0.71
  - `yaml-language-server` 1.20.0 -> 1.23.0
  - `yargs` 17.7.2 -> 17.7.3

- Updated dependencies [4568dcc]
- Updated dependencies [d00e099]
  - @checkstack/signal-common@0.3.0
  - @checkstack/backend-api@0.33.0
  - @checkstack/api-docs-common@0.1.27
  - @checkstack/auth-common@0.14.0
  - @checkstack/cache-api@0.3.19
  - @checkstack/common@0.22.0
  - @checkstack/pluginmanager-common@0.2.16
  - @checkstack/queue-api@0.3.19
  - @checkstack/signal-backend@0.3.25

## 0.25.1

### Patch Changes

- @checkstack/backend-api@0.32.1
- @checkstack/signal-backend@0.3.24

## 0.25.0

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

- bd41130: perf(auth): cache JWT keys per-pod, lock rotation, and prune orphaned keys

  The keystore hit the database on every request: `getPublicJWKS()` on every token
  verification and `getSigningKey()` on every service-to-service token mint - the
  two highest-call-count queries in production (~1.6M calls each). It also grew the
  `jwt_keys` table without bound: `revoked_at` was never set, rotation expired only
  the single observed active key, and rotation held no lock - so multi-pod races
  left keys with `expires_at = NULL` that could never be pruned and were returned on
  every JWKS read (hundreds of rows per call, still climbing).

  The keystore now:

  - Caches the JWKS (60 s TTL) and the signing key (5 min TTL) per pod, with
    single-flight refresh so a TTL expiry cannot stampede the DB. `verify` forces a
    one-time JWKS refresh when a token's `kid` is absent from the cached set, so a
    key freshly rotated on another pod is never spuriously rejected.
  - Rotates under a cross-pod advisory lock, double-checked so a pod that lost the
    race adopts the winner's key instead of minting a duplicate.
  - Expires EVERY currently-active key on rotation (not just one), so keys orphaned
    by earlier races get a grace expiry and are reclaimed by cleanup - self-healing
    the accumulated `jwt_keys` growth over the next rotation cycle.

  Behavior is unchanged for callers; the effect is far fewer DB round-trips on the
  hot auth path and a `jwt_keys` table that stops growing.

### Patch Changes

- Updated dependencies [bd41130]
  - @checkstack/backend-api@0.32.0
  - @checkstack/auth-common@0.14.0
  - @checkstack/signal-backend@0.3.23

## 0.24.1

### Patch Changes

- 43e4484: Add a database query profiler to the OpenTelemetry/Prometheus metrics layer.

  Two new scoped-db duration histograms answer "how long do queries take, and how long is a connection held", labelled by BOUNDED attributes only:

  - `checkstack.db.query.duration` (`schema`, `operation`) — wall-clock of a standalone scoped query (`BEGIN` + `SET LOCAL search_path` + query + `COMMIT`), recorded at the scoped-db proxy seam for every `.then`/`.execute`/`$count` path.
  - `checkstack.db.transaction.duration` (`schema`) — connection-hold time of a `withScopedTransaction` batch, the guard against a batch pinning a pooled connection (e.g. slow non-DB work wrapped in a transaction).

  For the per-statement drill-down (which exact SQL is hot, not just which operation kind), the host optionally exports Postgres' `pg_stat_statements` view: `checkstack.db.statements.{calls,exec_time_ms,rows}` counters plus a `mean_exec_time_ms` gauge, bounded to the top-N statements by total execution time (`CHECKSTACK_DB_STATEMENTS_TOP_N`, default 25). It is self-disabling: when metrics are enabled the backend probes the connected database once and, if `pg_stat_statements` is not active (extension absent or the role cannot read the view), registers nothing and logs a single info line — a clean no-op with zero cost. The whole layer remains off unless `CHECKSTACK_METRICS_ENABLED` is set.

  The `@checkstack/ai-backend` bump is the regenerated docs search index reflecting the expanded observability page.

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

- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
  - @checkstack/backend-api@0.31.1
  - @checkstack/signal-backend@0.3.22

## 0.24.0

### Minor Changes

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

- d0eddc9: Add a queue-backlog metric and fix the in-memory queue's backlog accounting so
  the metric is trustworthy under saturation - the single most important signal
  for whether health-check (or any queue) work is keeping up at scale.

  - **New `checkstack.queue.jobs` observable gauge** (`state="pending"|"processing"`),
    registered by the host once the QueueManager exists. `pending` is the backlog;
    if it climbs without draining, work is arriving faster than the queue
    concurrency can execute it. No-op unless metrics are enabled.
  - **Fix: the in-memory queue undercounted `pending`.** `processNext` removed a
    job from the pending list and only THEN awaited a concurrency slot in
    `processJob`, so jobs blocked waiting for a slot were invisible - not in
    `pending`, not yet in `processing`. Under saturation the reported backlog read
    ~0 while hundreds of jobs were actually queued. Such slot-waiters are now
    counted in `pending`, so `getStats()` (and the gauge, and the runtime panel)
    reflect the true depth. `processing` still counts only executing jobs.

  This surfaced from a scale harness driving the real hot path: 20% unreachable
  checks (which pin a concurrency slot for the full timeout) drove the backlog from
  0 to 700+ in 35s while lock-pool waiting stayed at 0 - i.e. the first scaling
  ceiling is concurrency-slot saturation by slow checks, not the database.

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
  - @checkstack/api-docs-common@0.1.27
  - @checkstack/cache-api@0.3.19
  - @checkstack/pluginmanager-common@0.2.16
  - @checkstack/queue-api@0.3.19
  - @checkstack/signal-backend@0.3.21
  - @checkstack/signal-common@0.2.17

## 0.23.5

### Patch Changes

- Updated dependencies [390d9cf]
  - @checkstack/backend-api@0.30.0
  - @checkstack/signal-backend@0.3.20

## 0.23.4

### Patch Changes

- Updated dependencies [c55d7c6]
  - @checkstack/common@0.21.0
  - @checkstack/backend-api@0.29.1
  - @checkstack/api-docs-common@0.1.26
  - @checkstack/auth-common@0.12.2
  - @checkstack/cache-api@0.3.18
  - @checkstack/pluginmanager-common@0.2.15
  - @checkstack/queue-api@0.3.18
  - @checkstack/signal-backend@0.3.19
  - @checkstack/signal-common@0.2.16

## 0.23.3

### Patch Changes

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
  - @checkstack/signal-backend@0.3.18
  - @checkstack/api-docs-common@0.1.25
  - @checkstack/auth-common@0.12.1
  - @checkstack/cache-api@0.3.17
  - @checkstack/pluginmanager-common@0.2.14
  - @checkstack/queue-api@0.3.17
  - @checkstack/signal-common@0.2.15

## 0.23.2

### Patch Changes

- Updated dependencies [e819276]
  - @checkstack/backend-api@0.28.0
  - @checkstack/signal-backend@0.3.17

## 0.23.1

### Patch Changes

- @checkstack/backend-api@0.27.1
- @checkstack/signal-backend@0.3.16

## 0.23.0

### Minor Changes

- 935d34e: Fix team-scoped access to health-check management and remove redundant create toggles.

  - **Health Checks page no longer denies team-scoped users.** The management page gated its body on the GLOBAL `configuration.read` rule (`useAccess`), so a user with only a team grant (a create-capability grant, or a per-config team grant) saw "Access Denied" even though the route guard let them in and the "Create Check" button rendered. The page now resolves the same capability the route uses (`useCanAccessType`), so page and route agree.
  - **Health-check history pages reachable by team-scoped managers.** The run-history list and detail/run pages gated their body on the GLOBAL `configuration.manage` rule and their routes carried no `manageCapability`, so a team member who manages a health check via a team grant (no global rule) could not review its run history. The history routes now declare `manageCapability` and the pages resolve the manage capability via `useCanAccessType`.
  - **Parent-gated creates are no longer offered as "Resource creation" toggles.** `getResourceKinds` marked a type create-capable whenever any procedure declared `instanceAccess.create`, including parent-gated creates (incident/maintenance "for a system"). Those are authorized via MANAGE on the parent, so a per-type toggle was redundant and misleading. The derivation now excludes a create that carries a `parent` gate; a type with both a parent-less and a parent-gated create is still enumerated.

  No schema or migration change. Backend create authorization is unchanged - only the Teams UI enumeration and the frontend page gate.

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

- Updated dependencies [e430fbe]
- Updated dependencies [eab80e3]
- Updated dependencies [0d912a3]
  - @checkstack/common@0.19.0
  - @checkstack/backend-api@0.27.0
  - @checkstack/auth-common@0.12.0
  - @checkstack/api-docs-common@0.1.24
  - @checkstack/cache-api@0.3.16
  - @checkstack/pluginmanager-common@0.2.13
  - @checkstack/queue-api@0.3.16
  - @checkstack/signal-backend@0.3.15
  - @checkstack/signal-common@0.2.14

## 0.22.1

### Patch Changes

- Updated dependencies [defb97b]
  - @checkstack/common@0.18.0
  - @checkstack/api-docs-common@0.1.23
  - @checkstack/auth-common@0.11.2
  - @checkstack/backend-api@0.26.1
  - @checkstack/cache-api@0.3.15
  - @checkstack/pluginmanager-common@0.2.12
  - @checkstack/queue-api@0.3.15
  - @checkstack/signal-backend@0.3.14
  - @checkstack/signal-common@0.2.13

## 0.22.0

### Minor Changes

- 2e20792: Speed up app loading: inline boot config, load plugins non-blocking, stream the shell

  The SPA used to hold a full-page spinner through a serial boot waterfall before
  first paint: it fetched `/api/config` (twice) and `/api/plugins`, then awaited
  every plugin's registration before rendering anything.

  - **Inlined bootstrap (backend).** The backend now injects a small
    non-user-specific blob (`config` + `enabledPlugins`) into the served HTML, and
    the frontend reads it synchronously via `readBootstrap()`. This removes the
    boot-time `/api/config` and `/api/plugins` round-trips entirely. The per-user
    session is not inlined (it stays a better-auth fetch); the HTML is served
    `no-cache`. The Vite dev server has no blob, so it falls back to the original
    fetches.
  - **Non-blocking plugin load (frontend).** Local (bundled) plugins register
    synchronously and the shell renders immediately; remote (installed) plugins
    load in the background and register reactively, so first paint no longer waits
    on the plugin network phase.
  - **Skeleton-streamed first paint (frontend).** Route pages and the
    pre-providers window now show content/shell skeletons instead of full-page
    spinners, so the chrome stays put and only content streams in.

  `RuntimeConfigProvider` seeds from the inlined config and skips the reachability
  probe for a same-origin `baseUrl`; a misconfigured cross-origin `BASE_URL` still
  surfaces the same loud error.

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
- Updated dependencies [2e20792]
  - @checkstack/backend-api@0.26.0
  - @checkstack/api-docs-common@0.1.22
  - @checkstack/auth-common@0.11.1
  - @checkstack/pluginmanager-common@0.2.11
  - @checkstack/signal-common@0.2.12
  - @checkstack/cache-api@0.3.14
  - @checkstack/common@0.17.0
  - @checkstack/queue-api@0.3.14
  - @checkstack/signal-backend@0.3.13

## 0.21.0

### Minor Changes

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

- 8cad340: Fail-closed plugin supply-chain integrity pinning.

  Plugin installers now verify downloaded artifacts and pin them so later reloads
  can detect tampering. This closes a gap where tarballs were installed with no
  integrity verification at all.

  - **npm**: the downloaded tarball is verified against the registry's
    `dist.integrity` (SHA-512 SRI) and refused on mismatch. When only the legacy
    `dist.shasum` (SHA-1) is available it is used with a logged warning; when no
    integrity material is present at all the install is refused (fail-closed). The
    registry metadata is now parsed with a zod schema rather than trusted blindly.
  - **GitHub release**: when the asset exposes a `digest` (`sha256:<hex>`) the
    bytes are verified against it (fail-closed on mismatch); the computed SHA-256
    is always recorded. Release metadata is parsed with zod.
  - **All sources**: the canonical SHA-256 of the installed tarball is persisted
    to a new nullable `plugins.installed_digest` column and re-verified whenever a
    pod re-hydrates the plugin from `plugin_artifacts`. A mismatch refuses to load
    that plugin without crashing boot; a missing digest (legacy install) is
    backfilled and the plugin loads.

  This is non-breaking: the `installed_digest` column is nullable, so existing
  installed plugins without a recorded digest keep working and get pinned on their
  next reload. The digest lives in shared Postgres, so it reads the same on every
  pod.

  Note: this is integrity pinning, not author trust. Cryptographic signature
  verification against a trust store is deliberately deferred to a future layer.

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

- 8cad340: refactor: type Drizzle JSON columns at the schema to remove boundary casts

  The catalog `metadata` (systems/groups/environments) and `configuration`
  (views) JSON columns now carry their concrete shape via `.$type<>()`
  (`Record<string, unknown>` and `string[]` respectively), so the column type
  flows naturally into the RPC contract output and the ~14 `as unknown as
Array<... & { metadata: ... }>` and `as Record<string, unknown> | null` reader
  casts in the catalog router are gone. The plugin-system `source` column in
  `@checkstack/backend` is typed as `PluginSource`, removing its read-site cast.

  This is a type-only change: `.$type<>()` does not alter SQL, so no new
  migration is generated and existing migrations are untouched.

- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
  - @checkstack/backend-api@0.25.0
  - @checkstack/common@0.17.0
  - @checkstack/drizzle-helper@0.0.6
  - @checkstack/auth-common@0.11.0
  - @checkstack/signal-backend@0.3.12
  - @checkstack/api-docs-common@0.1.21
  - @checkstack/cache-api@0.3.14
  - @checkstack/pluginmanager-common@0.2.10
  - @checkstack/queue-api@0.3.14
  - @checkstack/signal-common@0.2.11

## 0.20.1

### Patch Changes

- 2ec8f64: Security: auto-remediated fixable vulnerabilities flagged by the daily scan.

  - `hono` 4.12.23 → 4.12.25 (CVE-2026-54286, CVE-2026-54287, CVE-2026-54288, CVE-2026-54289, CVE-2026-54290)
  - `nodemailer` 9.0.0 → 9.0.1 (GHSA-p6gq-j5cr-w38f)
  - `dompurify` 3.4.3 → 3.4.11 (CVE-2026-49458, CVE-2026-49459, CVE-2026-49978, GHSA-76mc-f452-cxcm, GHSA-cmwh-pvxp-8882)
  - `protobufjs` 7.5.8 → 7.6.3 (CVE-2026-48712, CVE-2026-54269)
  - `undici` 7.24.7 → 7.28.0 (CVE-2026-9678, CVE-2026-9697)

- Updated dependencies [2ec8f64]
  - @checkstack/backend-api@0.24.1
  - @checkstack/signal-backend@0.3.11

## 0.20.0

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

- Updated dependencies [b1a5f3c]
  - @checkstack/backend-api@0.24.0
  - @checkstack/signal-backend@0.3.10

## 0.19.0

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
  - @checkstack/signal-backend@0.3.9
  - @checkstack/api-docs-common@0.1.20
  - @checkstack/cache-api@0.3.13
  - @checkstack/pluginmanager-common@0.2.9
  - @checkstack/queue-api@0.3.13
  - @checkstack/signal-common@0.2.10

## 0.18.4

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

## 0.18.3

### Patch Changes

- Updated dependencies [6005271]
- Updated dependencies [4134ed9]
  - @checkstack/backend-api@0.22.0
  - @checkstack/auth-common@0.9.1
  - @checkstack/signal-backend@0.3.8

## 0.18.2

### Patch Changes

- Updated dependencies [ebef442]
  - @checkstack/auth-common@0.9.0
  - @checkstack/backend-api@0.21.7
  - @checkstack/signal-backend@0.3.7

## 0.18.1

### Patch Changes

- @checkstack/backend-api@0.21.6
- @checkstack/signal-backend@0.3.6

## 0.18.0

### Minor Changes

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
  - @checkstack/auth-common@0.8.3
  - @checkstack/common@0.15.0
  - @checkstack/api-docs-common@0.1.19
  - @checkstack/pluginmanager-common@0.2.8
  - @checkstack/signal-backend@0.3.5
  - @checkstack/cache-api@0.3.12
  - @checkstack/queue-api@0.3.12
  - @checkstack/signal-common@0.2.9

## 0.17.2

### Patch Changes

- Updated dependencies [b50916d]
  - @checkstack/backend-api@0.21.4
  - @checkstack/signal-backend@0.3.4

## 0.17.1

### Patch Changes

- @checkstack/api-docs-common@0.1.18
- @checkstack/auth-common@0.8.2
- @checkstack/backend-api@0.21.3
- @checkstack/cache-api@0.3.11
- @checkstack/common@0.14.1
- @checkstack/pluginmanager-common@0.2.7
- @checkstack/queue-api@0.3.11
- @checkstack/signal-backend@0.3.3
- @checkstack/signal-common@0.2.8

## 0.17.0

### Minor Changes

- 968c12f: Make installed (runtime) frontend plugins actually load, via Module Federation 2.0. Previously a packed external plugin's frontend could not run: the host only shared React/router with runtime plugins, and there was no working way to share the framework/UI singletons (hand-rolled import-map externalisation hit an unsolvable rolldown CJS-interop wall).

  - **Host (`@checkstack/frontend`)** now uses `@module-federation/vite` as an MF host and loads runtime plugins through the MF runtime (`registerRemotes` + `loadRemote`) instead of a raw `import()`. The shared set (react, react-dom, react-router-dom, @tanstack/react-query, @checkstack/frontend-api) is owned by the host; plugins reuse those exact instances via the share scope. The old hand-rolled vendor build + import map are removed.
  - **`@checkstack/ui`** is bundled per consumer (tree-shaken); its Theme / Toast / Performance React contexts are unified across the host and bundled-in-plugin copies via a registered (globalThis-keyed) context, so a plugin's `useTheme`/`useToast`/`usePerformance` resolve to the host's providers. The ONE exception is the Monaco / VS Code **CodeEditor**, now exposed as the `@checkstack/ui/code-editor` subpath and shared as an MF singleton: the host owns the single editor instance (and builds its `?worker&url` workers), and plugins reuse it. A plugin can now render `<CodeEditor>` (directly or via `ScriptTestPanel` / template/JSON fields) without bundling Monaco.
  - **Scaffold + pack (`@checkstack/scripts`)** build frontend plugins as MF remotes (`vite build` with the federation plugin, exposing `./plugin`, manifest enabled, DTS disabled). The CodeEditor is shared with `import: false` so the plugin is a consume-only participant - it never bundles a local fallback of the editor, keeping the heavy `@codingame/*` / `monaco-languageclient` / `vscode` subtree out of the plugin entirely (so no `vscode` alias or ES-worker config is needed in the plugin build). `plugin-pack` builds frontend packages with `NODE_ENV=production` (the MF plugin skips the remote under `NODE_ENV=test`) and ships only `dist/`. The scaffolded route now declares a `nav` entry so it appears in the sidebar.
  - **Backend (`@checkstack/backend`)** serves a plugin's MF assets under its (possibly scoped) package name (`/assets/plugins/@scope/name/*`), with correct content types, and the SPA catch-all defers those paths so the federation manifest/remoteEntry are not shadowed by `index.html`.

  Verified end-to-end by the external-plugin install E2E (scaffold → pack → install via the Plugin Manager UI → frontend + backend + co-loaded core plugins all work).

### Patch Changes

- e434d62: Fix the runtime (installed) plugin path so an external plugin uploaded via the Plugin Manager actually installs and its backend loads. Five distinct defects, surfaced by a new full install E2E:

  - **Plugin Manager access denied for admins.** The Plugin Manager's core access rules were registered _after_ `loadPlugins`, so the auth full-sync never wrote them to the DB; and the hand-rolled `upload-tarball` route checked `accessRules.includes(rule)` without honoring the admin `"*"` wildcard. Rules now register before `loadPlugins`, and the route honors `"*"` (matching `openapi-router.ts`).
  - **Bundle installs 404'd on intra-bundle deps.** A bundle's siblings were installed one tarball at a time, so a sibling that depends on another sibling failed to resolve against the registry. `installBundleFromArtifacts` now installs the whole bundle via a throwaway manifest using `file:` deps + `overrides`, resolving siblings locally and merging the result into the shared runtime dir.
  - **Primary artifact was the outer bundle archive.** The tarball/github installers stored the outer `bundle.json` archive as the primary's artifact instead of the primary's own package tarball; they now store the inner package tarball.
  - **Non-backend siblings loaded as backend plugins.** The install broadcast tried to load `common`/`frontend` siblings as backend plugins ("does not export a valid BackendPlugin"). Only `type: "backend"` packages now register as backend plugins (mirroring fresh-instance bootstrap).
  - **Runtime backend never migrated or got a scoped DB.** `loadSinglePlugin` now runs the plugin's Drizzle migrations into its isolated schema and injects the plugin-scoped `database` into `init`, matching the full-system loader.

  Note: the installed _frontend_ half of a runtime plugin remains a known gap (the host only shares React/router with runtime plugins, and `plugin-pack` does not build frontends); tracked separately for a follow-up.

  - @checkstack/api-docs-common@0.1.18
  - @checkstack/auth-common@0.8.2
  - @checkstack/backend-api@0.21.2
  - @checkstack/cache-api@0.3.11
  - @checkstack/common@0.14.1
  - @checkstack/pluginmanager-common@0.2.7
  - @checkstack/queue-api@0.3.11
  - @checkstack/signal-backend@0.3.2
  - @checkstack/signal-common@0.2.8

## 0.16.2

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1
  - @checkstack/api-docs-common@0.1.18
  - @checkstack/auth-common@0.8.2
  - @checkstack/backend-api@0.21.2
  - @checkstack/cache-api@0.3.11
  - @checkstack/pluginmanager-common@0.2.7
  - @checkstack/queue-api@0.3.11
  - @checkstack/signal-backend@0.3.2
  - @checkstack/signal-common@0.2.8

## 0.16.1

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0
  - @checkstack/backend-api@0.21.1
  - @checkstack/cache-api@0.3.10
  - @checkstack/queue-api@0.3.10
  - @checkstack/api-docs-common@0.1.17
  - @checkstack/auth-common@0.8.1
  - @checkstack/pluginmanager-common@0.2.6
  - @checkstack/signal-backend@0.3.1
  - @checkstack/signal-common@0.2.7

## 0.16.0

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

- 9dcc848: Move primary navigation into a left sidebar, and serve the user guide in-app.

  Feature navigation (a ~20-item user-menu dropdown) now lives in a persistent left sidebar (a slide-over drawer on mobile), grouped by section with the active route highlighted; the user menu keeps only account actions. A route opts into the sidebar with new `nav` metadata (`{ group, icon, label?, order?, accessRule? }`) on its registration, co-located with path + access + title. The sidebar filters entries with the same access check as page guards. `@checkstack/common` gains `isAccessRuleSatisfied` and a centralized set of in-app doc slugs (`APP_DOC_SLUGS` + `docsPath`, with a test asserting each resolves to a real docs page); `@checkstack/auth-frontend` exports `useAccessRules`.

  The backend now serves the Astro Starlight docs build same-origin at `/checkstack/*` (the same artifact deployed to GitHub Pages), so the user guide is available inside the app including for self-hosted / air-gapped installs (served verbatim, no rebuild, no link rewriting; from `CHECKSTACK_DOCS_DIST`, before the SPA catch-all, degrading gracefully when absent; the Docker image builds and ships `docs/dist`; Vite proxies `/checkstack` in dev). The "Docs" link is a shell-owned external sidebar entry under the Documentation group (book icon), opening `/checkstack/user-guide/` in a new tab; the group renders even when no plugin route contributes to it.

  BREAKING (plugin authors): `UserMenuItemsSlot` is no longer the way to add navigation - registering a top user-menu item no longer surfaces it anywhere. Add `nav` to the page's route instead. `UserMenuItemsBottomSlot` (account items) is unchanged. All bundled plugins have been migrated.

  This is a beta minor.

- 9dcc848: Stop the spurious "Plugin unknown is not using new API. Skipping." startup warning.

  `@checkstack/signal-backend` is a host-consumed library (the backend imports `SignalServiceImpl` and `createWebSocketHandler` directly), but its `package.json` declared `checkstack.type: "backend"`, so plugin discovery inserted it as a runtime backend plugin and the loader tried to read a default `register()` export it does not have - logging the offending package as the literal `unknown`.

  - Reclassify `@checkstack/signal-backend` to `checkstack.type: "tooling"` (like `@checkstack/backend-api`), so it is no longer discovered or registered as a backend plugin. No runtime behavior change - the SignalService and WebSocket handler are still instantiated and registered directly by the host backend.
  - Harden the loader's skip diagnostic so it can never render `unknown`: it resolves the offending plugin by its database-row package name (falling back to the on-disk path) and tells operators to set `checkstack.type` to `"tooling"` for host-consumed libraries.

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

- 9dcc848: Fix the external/published-install dev loop and scaffolded-plugin first-boot (the #251 published-tarball integration lane).

  Backend:

  - `CHECKSTACK_DEV_AUTH=true` now actually takes effect for plugin APIs: dev auth is registered as a FACTORY (not a plain instance) so `ServiceRegistry.get()` reaches it instead of resolving the real auth factory first - previously every plugin API request under dev auth 401ed.
  - `CHECKSTACK_DEV_AUTH=true` no longer fatally crashes boot: dev-auth passes through real S2S tokens in `authenticate()` and mints a real plugin-scoped service token in `getCredentials()`, registered per plugin so each carries its own id - so boot-time backend-to-backend calls (e.g. `notification.registerSubscriptionSpec`) are accepted. A `PORT` env override is added to the backend entry point.
  - A dev-loaded plugin's Drizzle migrations now run on boot: `loadPlugins` accepts an optional `manualPluginPaths` map and the dev path supplies `CHECKSTACK_DEV_PLUGIN_PATH` so the plugin's `drizzle/` migrations run (previously manual plugins booted with no tables).

  dev-server:

  - The Vite frontend dev server now starts from a published install: `@checkstack/frontend` is resolved from a candidate list (the plugin first, then dev-server's own install), a `checkstack.bundle`-referenced `-frontend` sibling is picked up by scanning sibling dirs, and resolution failures yield a clean `undefined`/`Error` instead of Bun's non-`Error` throw (which had surfaced as "An error occurred").
  - The dev shell is now styled from a published install: `@checkstack/frontend` moves `tailwindcss`, `autoprefixer`, and `tailwindcss-animate` to dependencies and exports a `./tailwind-preset` subpath; the dev server assembles the PostCSS chain from that preset + autoprefixer and injects the plugin-under-dev's source globs into Tailwind's `content` (so a plugin author's custom utility classes compile), degrading gracefully if the toolchain can't be loaded. (`@checkstack/frontend` now declares an `exports` field, a BREAKING change for any consumer importing an undeclared subpath; nothing in the platform imports it as a module, and a `./*` passthrough preserves filesystem-style subpath access. The `@checkstack/frontend` minor bump for this lands in the version-alignment / frontend-bundle-perf changesets.)
  - `--help` output corrected from the stale `checkstack-scripts dev` to `checkstack-dev`, with a note that the binary ships in `@checkstack/dev-server`.

  scripts (scaffold):

  - The standalone backend template now ships a generated `drizzle/0000_init` migration creating the example `items` table, and `drizzle.config.ts` `out` points at `./drizzle` (the folder the loader reads), so a scaffolded plugin serves its API on first `bun install && bun run dev` instead of 500ing with "relation \"items\" does not exist".
  - The `common` template's `definePluginMetadata({ pluginId })` now renders the bare base name (not `<base>-common`), matching the backend's `checkstack.pluginId` and `/api/<pluginId>/*` route, fixing "Plugin metadata not found in registry".

  This is a beta patch.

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
- Updated dependencies [9dcc848]
  - @checkstack/auth-common@0.8.0
  - @checkstack/backend-api@0.21.0
  - @checkstack/signal-backend@0.3.0
  - @checkstack/common@0.13.0
  - @checkstack/cache-api@0.3.9
  - @checkstack/queue-api@0.3.9
  - @checkstack/api-docs-common@0.1.16
  - @checkstack/pluginmanager-common@0.2.5
  - @checkstack/signal-common@0.2.6

## 0.15.0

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

- Updated dependencies [a57f7db]
  - @checkstack/backend-api@0.20.0
  - @checkstack/cache-api@0.3.8
  - @checkstack/queue-api@0.3.8
  - @checkstack/signal-backend@0.2.12

## 0.14.0

### Minor Changes

- 79b3487: Relocate plugin objects stranded in `public` into their plugin schema, and run
  migrations under a strict plugin-only `search_path`.

  Some databases predate per-plugin schema isolation and have a plugin's tables
  and enums sitting in `public` while the `__drizzle_migrations` ledger lives in
  the plugin schema. Runtime kept working because the scoped-db `search_path`
  falls back to `public`, but migrations did not: a new migration referencing a
  pre-existing object (e.g. the `health_check_status` enum) failed at startup with
  `type "health_check_status" does not exist`, crash-looping the pod. The previous
  pinned-connection fix made this deterministic by reliably targeting the
  (empty-of-that-object) plugin schema.

  The loader now, before running a plugin's migrations, MOVES any of that plugin's
  objects still in `public` into `plugin_<id>` with fully-qualified
  `ALTER ... SET SCHEMA` statements (by-OID, so columns, foreign keys, enum
  references, and owned sequences keep working). The relocation is idempotent
  (only moves objects that are in `public` and not already in the plugin schema)
  and is driven by the union of every Drizzle snapshot the plugin ships, so a
  table an early migration created and a later one drops is moved first and its
  unqualified `DROP TABLE` still resolves.

  With the stragglers relocated, migrations run under a strict
  `search_path = "plugin_<id>"` (no `public` fallback). Combined with creating the
  schema before the `SET`, unqualified `CREATE TABLE` / `CREATE TYPE` can only ever
  land in the plugin schema, never silently in `public`.

## 0.13.0

### Minor Changes

- af6bda7: Fix plugin migrations failing on upgrade with `type "..." does not exist`.

  Plugin migrations are schema-agnostic and rely on `search_path` to resolve
  unqualified names into the plugin's schema (e.g. `plugin_healthcheck`). The
  loader set `search_path` at the session level on the shared admin pool and
  then called Drizzle's `migrate()`. Because `migrate()` runs all pending
  migrations inside its own transaction, a `pg.Pool` could service that
  transaction on a different physical connection than the one the `SET` ran on,
  so the migration SQL executed against `public` instead.

  This was invisible on a fresh database (every object is created within that
  one transaction, so unqualified references still resolve), but broke upgrades:
  the healthcheck plugin's new `health_check_state_transitions` migration
  references the pre-existing `health_check_status` enum, which an earlier
  migration created in the plugin schema. On a different pooled connection that
  enum is not on the `public` `search_path`, so startup failed with
  `type "health_check_status" does not exist` and the pod crash-looped.

  Migrations now run on a single pinned pool connection: the loader checks out
  one dedicated client, sets `search_path` on it, and binds the migrator to that
  same client, mirroring the connection-affinity pattern already used by the
  advisory-lock service. Every migration statement now runs under the intended
  schema.

  Boot was also restructured into two passes over the topologically-sorted
  plugins: pass 1 runs every plugin's migrations, pass 2 runs every plugin's
  `init()`. Previously the two were interleaved per plugin, so an
  already-initialized plugin's background work (queue consumers, sweepers,
  reactive-entity/event wiring) could compete for pool connections while a later
  plugin was still migrating. Running all migrations first keeps the pool quiet
  during migrations and removes that race entirely. The pinned connection and the
  two-pass ordering are each independently sufficient for the fix above; together
  they make boot robust regardless of what else touches the pool.

## 0.12.0

### Minor Changes

- 270ef29: Fix automation provider actions and `secretEnv` script actions throwing in production.

  The automation dispatch engine resolved provider-action dependencies (the integration connection store, the secret resolver) through a `getService` that was a throwing stub, so Jira / Teams / Webex actions and `secretEnv` script actions threw at execute time in production. The whole dispatch test suite stubbed `getService`, so the break was invisible.

  Root cause: the plugin `env` exposed `registerService` but no resolver, so the dispatch path (the only context that resolves arbitrary cross-plugin refs outside an RPC handler) had nothing real to call.

  Changes:

  - `@checkstack/backend-api`: add `getService<S>(ref: ServiceRef<S>): Promise<S>` to the plugin `env` (`BackendPluginRegistry`). It resolves a service registered by any plugin through the real `ServiceRegistry` using the calling plugin's identity, and throws a clear error if the ref is not registered (never silently `undefined`). **NEW PLUGIN-AUTHOR CONTRACT**: `env.getService` is now available to resolve arbitrary cross-plugin service refs at init / afterPluginsReady time.
  - `@checkstack/backend`: implement `env.getService` in both the plugin loader and the runtime single-plugin registration path, backed by `ServiceRegistry.get(ref, { pluginId })`.
  - `@checkstack/automation-backend`: wire the dispatch `getService` to `env.getService` (was a throwing stub). This also activates run-wide provider-credential masking, because resolving the connection store / secret resolver now flows through the run's masking interceptor.

  Also fixes a test-only seam where the `core/backend` test preload registered a no-op `registerRouter`, silently disabling oRPC router registration across the suite.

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
  - @checkstack/cache-api@0.3.7
  - @checkstack/queue-api@0.3.7
  - @checkstack/signal-backend@0.2.11

## 0.11.0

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

### Patch Changes

- Updated dependencies [6d52276]
- Updated dependencies [35bc682]
  - @checkstack/common@0.12.0
  - @checkstack/backend-api@0.18.0
  - @checkstack/api-docs-common@0.1.15
  - @checkstack/auth-common@0.7.2
  - @checkstack/pluginmanager-common@0.2.4
  - @checkstack/signal-backend@0.2.10
  - @checkstack/signal-common@0.2.5
  - @checkstack/cache-api@0.3.6
  - @checkstack/queue-api@0.3.6

## 0.10.4

### Patch Changes

- @checkstack/backend-api@0.17.1
- @checkstack/cache-api@0.3.5
- @checkstack/queue-api@0.3.5
- @checkstack/signal-backend@0.2.9

## 0.10.3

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
  - @checkstack/common@0.11.0
  - @checkstack/backend-api@0.17.0
  - @checkstack/api-docs-common@0.1.14
  - @checkstack/auth-common@0.7.1
  - @checkstack/pluginmanager-common@0.2.3
  - @checkstack/signal-backend@0.2.8
  - @checkstack/signal-common@0.2.4
  - @checkstack/cache-api@0.3.4
  - @checkstack/queue-api@0.3.4

## 0.10.2

### Patch Changes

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

- Updated dependencies [a06b899]
- Updated dependencies [a06b899]
  - @checkstack/backend-api@0.16.0
  - @checkstack/cache-api@0.3.3
  - @checkstack/queue-api@0.3.3
  - @checkstack/signal-backend@0.2.7

## 0.10.1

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

- Updated dependencies [1909a61]
- Updated dependencies [b33fb4d]
  - @checkstack/backend-api@0.15.3
  - @checkstack/cache-api@0.3.2
  - @checkstack/queue-api@0.3.2
  - @checkstack/signal-backend@0.2.6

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

### Patch Changes

- Updated dependencies [9016526]
  - @checkstack/common@0.10.0
  - @checkstack/auth-common@0.7.0
  - @checkstack/api-docs-common@0.1.13
  - @checkstack/backend-api@0.15.2
  - @checkstack/pluginmanager-common@0.2.2
  - @checkstack/signal-backend@0.2.5
  - @checkstack/signal-common@0.2.3
  - @checkstack/cache-api@0.3.1
  - @checkstack/queue-api@0.3.1

## 0.9.1

### Patch Changes

- aa89bc5: Replace the bespoke `registerInfrastructureTab()` registry with a standard
  slot-extension contract (`InfrastructureTabsSlot` from
  `@checkstack/infrastructure-common`). Plugins now contribute infrastructure
  tabs via `createSlotExtension`, depending only on the slot owner.

  The slot system in `@checkstack/frontend-api` gains a second type parameter
  on `createSlot<TContext, TMetadata>` so extensions can declare typed static
  metadata at registration time (label, icon, access rules, ordering for the
  infrastructure tab bar). A new `useSlotExtensions(slot)` hook returns typed
  extensions and subscribes to plugin lifecycle changes.

  Each tab body now stacks a **Runtime** sub-section (live state, read-only)
  on top of a **Configuration** sub-section (settings, gated by `canUpdate`).

  **Queue runtime panel.** Surfaces aggregated counts (pending / processing /
  completed / failed) plus three sub-tabs of recent jobs: **Active**, **Recent
  failed** (with the failure message), and **Recent completed** (with
  duration). Job payloads are deliberately not surfaced — they may carry
  secrets and need a separate manage-access gate to be shown.

  To support this, `Queue<T>` gains a required `listJobs(opts)` method
  returning `JobSummary[]` (no payloads), and `QueueStats` gains a
  `scope: "instance" | "cluster"` field. The in-memory queue keeps rolling
  ring buffers (200 entries) for completed/failed history and tracks active
  jobs by id; BullMQ uses native `getJobs`. `QueueManager.listJobs` aggregates
  across queues and sorts (most-recent-first for terminal states, FIFO for
  active/waiting/delayed).

  **Cache runtime panel.** Lists the top N entries by size (or by recency) so
  operators can debug a cache filling up. Values are deliberately omitted —
  PII / secret risk. Backends opt in via an optional `listEntries?` method on
  `CacheProvider`; non-supporting backends return `{ supported: false }` and
  the UI renders a "not supported by this backend" hint. The in-memory cache
  implements it using its existing per-entry byte tracking.

  `CacheStats` also gains `scope: "instance" | "cluster"`.

  **Multi-instance scope warning.** A new `<InstanceScopeBanner>` component in
  `@checkstack/ui` renders a yellow banner above any runtime panel whose
  backend reports `scope: "instance"` — i.e. in-memory queue or cache running
  in a horizontally scaled deployment. The banner explains the metrics are
  local to the responding replica and recommends switching to a clustered
  backend (Redis-backed queue / cache) for cluster-wide visibility.

  **Bug fix — stable cache provider proxy.** `CacheManagerImpl.getProvider()`
  now returns a single stable proxy that delegates to whatever provider is
  currently active. Previously, consumers of `createCachedScope` (and any
  direct `cacheManager.getProvider()` caller) captured the active provider
  reference at plugin-init time. After any `setActiveBackend` call — including
  saving the same memory config in the new Cache tab, which reconstructs the
  in-memory cache — those scopes wrote to an orphaned old provider while the
  runtime panel read stats from the new (empty) one, making the runtime panel
  appear to report 0 keys. With the proxy, all consumers share a single stable
  identity and writes always land in the active provider.

  **Bytes tracking on the in-memory cache.** `InMemoryCache.getStats().sizeBytes`
  now returns a running approximation (UTF-8 bytes of the key plus
  `v8.serialize(value).byteLength`, with a JSON fallback) that's kept in sync
  across all eviction paths. Treat the number as a sanity gauge; it doesn't
  include `Map` per-entry overhead.

  **Pagination.** Both `Queue<T>.listJobs` and `CacheProvider.listEntries?`
  are offset-paginated. Inputs gain an `offset: number`; outputs change to
  `{ items, total: number | null, hasMore: boolean }`. `total` is nullable
  so backends that can't compute it cheaply still paginate via `hasMore`.
  The UI uses the existing `<Pagination>` component with a 25-row default
  page size. `QueueManager.listJobs` aggregates by over-fetching
  `[0, offset+limit)` per queue, merge-sorting, then slicing the window —
  optimal for the single-queue case, acceptable for the multi-queue case
  within the UI's reasonable page-depth bounds. BullMQ uses native offset
  ranges via `getJobs(types, start, end)` plus `getJobCounts` for `total`.

  **Pending tab.** The Queue runtime panel exposes a virtual `"pending"`
  state (waiting ∪ delayed, FIFO). It's now the default sub-tab, since
  "what's queued up?" is the most common question. Per-row state is shown
  when viewing the combined list.

  **Recurring schedules visible under Pending.** Cron- and interval-based
  recurring jobs (e.g. healthchecks) are surfaced under Pending/Delayed
  between fires, with a `nextRunAt` countdown column and a "(recurring)"
  label. `JobSummary` gains optional `nextRunAt: Date` and `recurring:
boolean` fields. The in-memory queue synthesises these rows from its
  `recurringJobs` registry; BullMQ already materialises the next fire of
  each scheduler as a delayed job and we now surface its trigger time and
  the `repeatJobKey`-derived `recurring` flag.

  **Bug fix — drop hook emits with no listeners.** `EventBus.emit` no
  longer enqueues a job when zero listeners (distributed or instance-local)
  are registered for the hook. Previously, hooks like
  `core.plugin.initialized` — emitted on every plugin init but subscribed
  to by nothing in the core repo — accumulated one waiting job per emit
  forever. The in-memory queue's `processNext` short-circuits when there
  are zero consumer groups, so its post-loop cleanup never ran for these
  orphaned jobs. The fix drops the emit at the source and logs a debug
  line. Note: in distributed deployments using a Redis-backed queue, this
  means a subscriber on another replica won't receive an event if no
  replica that emits it has a local listener. Plugins needing cross-process
  delivery must register their listener on every replica that should
  receive the hook.

  **Breaking notes (treated as minor under beta semantics)**:

  - `@checkstack/infrastructure-common` removes `registerInfrastructureTab`
    and `getInfrastructureTabs`; former callers must register an extension
    into `InfrastructureTabsSlot`.
  - `@checkstack/queue-api`'s `Queue<T>` interface requires the new
    `listJobs(opts)` method returning `ListJobsResult` (paginated). Both
    bundled queue backends (memory, BullMQ) are updated; out-of-tree
    implementations will need to add it.
  - `QueueStats` and `CacheStats` add a required `scope` field.
  - `CacheProvider.listEntries?` (when implemented) now returns
    `ListEntriesResult` instead of `CacheEntrySummary[]`.
  - `JobState` adds a `"pending"` variant.

- Updated dependencies [42abfff]
- Updated dependencies [aa89bc5]
  - @checkstack/common@0.9.0
  - @checkstack/queue-api@0.3.0
  - @checkstack/cache-api@0.3.0
  - @checkstack/api-docs-common@0.1.12
  - @checkstack/auth-common@0.6.6
  - @checkstack/backend-api@0.15.1
  - @checkstack/pluginmanager-common@0.2.1
  - @checkstack/signal-backend@0.2.4
  - @checkstack/signal-common@0.2.2

## 0.9.0

### Minor Changes

- 50e5f5f: Add `bunx @checkstack/scripts dev` — a local Checkstack dev server for
  plugin authors that runs from the plugin's own repo without a monorepo
  checkout.

  Mechanics:

  - The dev command spawns `core/backend`'s production entry as a child
    process with three env vars wired in:
    - `CHECKSTACK_DEV_PLUGIN_PATH=<cwd>` — backend skips filesystem
      discovery and imports the plugin at this path as a manual plugin.
    - `CHECKSTACK_DEV_EXTRA_PLUGIN_PATHS=<JSON array>` — additional
      backend plugins co-loaded as manual plugins. The dev command walks
      the plugin under dev's `package.json#dependencies` recursively to
      discover every `@checkstack/*-backend` package and pass their
      module paths through. Auto-includes
      `@checkstack/queue-memory-backend` +
      `@checkstack/cache-memory-backend` when no other queue/cache
      provider is in the dep graph, so `coreServices.queueManager` /
      `coreServices.cacheManager` always have a registered strategy on
      boot. Without this co-loading, plugins that depend on
      `healthcheck-backend`, `notification-backend`, etc. would hit
      unregistered services and the boot would deadlock.
    - `CHECKSTACK_DEV_AUTH=true` — backend registers a synthetic
      `AuthService` that auto-grants every registered access rule.
      Refused when `NODE_ENV=production` so accidental misuse is loud.
  - A file watcher under the plugin's `./src` triggers a full backend
    restart (debounced) on save. Bun's startup is sub-second for a single
    plugin, so the loop stays tight.
  - For frontend plugins (or bundle primaries with a `-frontend`
    sibling), the dev command additionally spawns a Vite dev server on
    port 5173 (configurable via `--frontend-port`). Vite serves
    `core/frontend`'s new `dev-main.tsx` shell — the same App.tsx,
    loadPlugins(), ThemeProvider, etc. that ship in production. The
    plugin module is mounted via a `virtual:checkstack-dev-plugin` alias
    Vite resolves at config time. React Fast Refresh works for component
    edits.
  - On boot, the dev command validates the plugin's `package.json`
    against the same `installPackageMetadataSchema` the runtime install
    pipeline uses, so missing required fields fail fast.

  Reuses 100% of the production boot code path — no parallel dev backend
  to drift from. New code surfaces:

  - `core/backend/src/services/dev-auth.ts` — the synthetic auth service.
    Inert unless `CHECKSTACK_DEV_AUTH=true`.
  - `core/scripts/src/commands/dev-server.ts` — the CLI command.
  - `core/scripts/src/commands/dev-deps-resolver.ts` — pure function that
    walks the plugin's deps and resolves the co-load set; covered by 8
    unit tests.
  - `core/scripts/src/commands/dev-frontend.ts` — Vite spawn helper.
  - `core/frontend/src/dev-main.tsx` — frontend dev-shell entry.

  `@checkstack/scripts` now depends on `@checkstack/backend`,
  `@checkstack/frontend`, `@checkstack/frontend-api`, `@checkstack/ui`,
  `vite`, and `@vitejs/plugin-react` so a `bunx` invocation pulls in
  everything needed for the dev server in one shot.

  Replaces the previous "three patterns" plugin-development guide with a
  single `bun run dev` workflow.

  A new ESLint rule branch in `no-extraneous-runtime-deps` ignores
  `virtual:` module specifiers (resolved by bundler aliases at runtime,
  not installed from npm).

  Scaffold templates updated for one-click compatibility — `bun run create`
  now produces plugin packages that pass the dev-server's
  `installPackageMetadataSchema` gate and ship `dev` / `pack` scripts plus
  `@checkstack/scripts` in devDependencies, so a freshly scaffolded plugin
  runs `bun run dev` without any further file edits. Required metadata
  (`description`, `author`, `license: "Elastic-2.0"`, `checkstack.pluginId`)
  is filled in by the scaffold; `@checkstack/scripts plugin-pack
--validate-only` accepts the rendered package.json directly. Templates
  also reformatted from one-line JSON-in-handlebars to readable
  multi-line.

  New scaffold tests in `core/scripts/src/templates.test.ts` render each
  template type and assert: dev-server validation passes, `dev` script
  present (backend/frontend), `pack` script present, `@checkstack/scripts`
  in devDependencies.

  In addition, the new `dev-internals.ts`, `dev-lifecycle.ts`,
  `dev-deps-resolver.ts`, and refactored `dev-frontend.ts` ship 58
  unit tests covering arg parsing, package.json validation, backend
  entry resolution, frontend-spawn decision, child env construction,
  the debounce watcher, the spawn → restart → shutdown lifecycle (with
  hard-kill SIGKILL fallback), the dev-auth service, and the bundle
  sibling resolver — all driven through injectable seams so no real
  process / Postgres / Vite is needed at test time.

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
  - @checkstack/auth-common@0.6.5
  - @checkstack/backend-api@0.15.0
  - @checkstack/common@0.8.0
  - @checkstack/drizzle-helper@0.0.5
  - @checkstack/pluginmanager-common@0.2.0
  - @checkstack/queue-api@0.2.18
  - @checkstack/signal-backend@0.2.3
  - @checkstack/api-docs-common@0.1.11
  - @checkstack/cache-api@0.2.4
  - @checkstack/signal-common@0.2.1

## 0.8.2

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

- Updated dependencies [302cd3f]
  - @checkstack/backend-api@0.14.1
  - @checkstack/cache-api@0.2.3
  - @checkstack/queue-api@0.2.17
  - @checkstack/signal-backend@0.2.2
  - @checkstack/api-docs-common@0.1.10
  - @checkstack/auth-common@0.6.4
  - @checkstack/common@0.7.0
  - @checkstack/drizzle-helper@0.0.4
  - @checkstack/signal-common@0.2.0

## 0.8.1

### Patch Changes

- 2a749d3: fix: run afterPluginsReady in topological order; merge daily rollups on conflict

  Two resilience fixes for the dependency chain:

  1. **Plugin loader**: Phase 3 (`afterPluginsReady`) now iterates plugins
     in the same topologically-sorted order as Phase 2 (`init`). Previously
     it iterated `pendingInits` in registration order, which raced
     subscription-spec dependencies — catalog's afterPluginsReady registers
     `catalog.system` and `catalog.group` notification targets, and emitting
     plugins (incident, maintenance, …) call `registerSubscriptionSpec`
     against those targets in their own afterPluginsReady. With registration
     order, an emitter could run before catalog and hit
     `Target type catalog.group is not registered`. Sorted order encodes
     the dependency via `spec.target.ownerPlugin`, so the emitter now
     always runs after the target owner.

  2. **Healthcheck retention job**: the daily rollup now upserts
     `health_check_aggregates` with `ON CONFLICT DO UPDATE` instead of a
     plain insert. Previously, late-arriving hourly aggregates (e.g. from
     a satellite that was offline when the prior rollup ran) would crash
     the rollup with a unique-constraint violation on
     `(configuration_id, system_id, bucket_start, bucket_size, source_id)`.
     The merge sums counts and folds min/max/p95 into the existing daily
     row.

## 0.8.0

### Minor Changes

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

- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
  - @checkstack/backend-api@0.14.0
  - @checkstack/auth-common@0.6.4
  - @checkstack/cache-api@0.2.2
  - @checkstack/queue-api@0.2.16
  - @checkstack/signal-backend@0.2.1

## 0.7.1

### Patch Changes

- Updated dependencies [208ad71]
  - @checkstack/signal-common@0.2.0
  - @checkstack/signal-backend@0.2.0
  - @checkstack/backend-api@0.13.1
  - @checkstack/cache-api@0.2.1
  - @checkstack/queue-api@0.2.15

## 0.7.0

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

- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
  - @checkstack/common@0.7.0
  - @checkstack/cache-api@0.2.0
  - @checkstack/backend-api@0.13.0
  - @checkstack/api-docs-common@0.1.10
  - @checkstack/auth-common@0.6.3
  - @checkstack/signal-backend@0.1.20
  - @checkstack/signal-common@0.1.10
  - @checkstack/queue-api@0.2.14

## 0.6.6

### Patch Changes

- Updated dependencies [889dd8c]
  - @checkstack/auth-common@0.6.2

## 0.6.5

### Patch Changes

- 35a91e5: Fix truncated static file responses in production container

  Hono's `c.body()` wasn't fully consuming Bun's `ReadableStream` from `file.stream()`, causing truncated responses (e.g. 129B instead of 1098B for the favicon). Switched to reading the file as `ArrayBuffer` before passing to `c.body()`, ensuring the full content is delivered.

## 0.6.4

### Patch Changes

- a713e0f: Fix static file Content-Length header stripped by Hono middleware

  Hono's CORS middleware wraps raw `Response` objects and strips Bun's auto-generated headers. Switched to using `c.body()` + `c.header()` so Content-Type and Content-Length survive the middleware pipeline. Extracted a shared `serveFile` helper for all static file routes.

## 0.6.3

### Patch Changes

- 3da7582: Fix favicon not loading in production container and add NotFound page

  - **Backend**: Fix static file serving so root-level files like `/favicon.svg` are served from the dist directory before the SPA fallback catches them
  - **UI**: Add `NotFound` component with stacked-checkmark logo, physics-inspired falling "4" animation, and low-power device fallback
  - **Frontend**: Add catch-all `*` route to display the NotFound page for unmatched routes, and add the Checkstack logo to the navbar
  - **Favicon**: Redesign with stacked checkmarks in the brand purple/indigo palette

## 0.6.2

### Patch Changes

- 53a64c1: Fix Docker build by whitelisting LICENSE.md in .dockerignore
- 53a64c1: Update license to Elastic License with revised terms (copyright 2026). The license is now bundled inside both the main and satellite container images.

## 0.6.1

### Patch Changes

- e111f4a: Update license to Elastic License with revised terms (copyright 2026). The license is now bundled inside both the main and satellite container images.

## 0.6.0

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
  - @checkstack/backend-api@0.12.0
  - @checkstack/queue-api@0.2.13
  - @checkstack/signal-backend@0.1.19

## 0.5.3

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
  - @checkstack/api-docs-common@0.1.9
  - @checkstack/auth-common@0.6.1
  - @checkstack/signal-backend@0.1.18
  - @checkstack/signal-common@0.1.9
  - @checkstack/queue-api@0.2.12

## 0.5.2

### Patch Changes

- Updated dependencies [54a5f80]
  - @checkstack/backend-api@0.11.0
  - @checkstack/queue-api@0.2.11
  - @checkstack/signal-backend@0.1.17

## 0.5.1

### Patch Changes

- @checkstack/backend-api@0.10.1
- @checkstack/queue-api@0.2.10
- @checkstack/signal-backend@0.1.16

## 0.5.0

### Minor Changes

- 3589199: Add About page with platform information, license, contact details, and version information

  - New `about-common` package with plugin metadata
  - New `about-frontend` package with the About page and user menu item
  - New `/api/about` backend endpoint exposing core version and loaded plugin versions
  - Accessible via "About Checkstack" in the user menu dropdown

## 0.4.17

### Patch Changes

- Updated dependencies [23c80bc]
  - @checkstack/backend-api@0.10.0
  - @checkstack/queue-api@0.2.9
  - @checkstack/signal-backend@0.1.15

## 0.4.16

### Patch Changes

- c0c0ed2: Introduce generic "Login Flows" to allow authentication strategies to define their own interaction patterns (form, redirect, or oauth) during registration. This fixes an issue where LDAP login attempts were incorrectly routed through the standard social login flow by instead providing a dedicated credential collection form for LDAP.
- Updated dependencies [c0c0ed2]
- Updated dependencies [c0c0ed2]
  - @checkstack/backend-api@0.9.0
  - @checkstack/auth-common@0.6.0
  - @checkstack/queue-api@0.2.8
  - @checkstack/signal-backend@0.1.14

## 0.4.15

### Patch Changes

- 4d59cc7: Prune devDependencies and development-only source folders (like `core/scripts` and `test-utils-*`) from the production Docker image to reduce size and improve security.
- b839ccb: Security: Hardened production Docker image by upgrading Alpine system libraries, migrating to Drizzle beta (v1.0.0-beta.21), and implementing aggressive binary pruning to eliminate vulnerable build-time tools (esbuild/drizzle-kit).
- Updated dependencies [67158e2]
  - @checkstack/api-docs-common@0.1.8
  - @checkstack/auth-common@0.5.7
  - @checkstack/backend-api@0.8.2
  - @checkstack/common@0.6.4
  - @checkstack/drizzle-helper@0.0.4
  - @checkstack/queue-api@0.2.7
  - @checkstack/signal-backend@0.1.13
  - @checkstack/signal-common@0.1.8

## 0.4.14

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
  - @checkstack/queue-api@0.2.6
  - @checkstack/signal-backend@0.1.12
  - @checkstack/api-docs-common@0.1.7
  - @checkstack/signal-common@0.1.7

## 0.4.13

### Patch Changes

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

- Updated dependencies [869b4ab]
  - @checkstack/backend-api@0.8.0
  - @checkstack/queue-api@0.2.5
  - @checkstack/signal-backend@0.1.11

## 0.4.12

### Patch Changes

- Updated dependencies [3dd1914]
  - @checkstack/backend-api@0.7.0
  - @checkstack/queue-api@0.2.4
  - @checkstack/signal-backend@0.1.10

## 0.4.11

### Patch Changes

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

- Updated dependencies [f676e11]
- Updated dependencies [48c2080]
  - @checkstack/common@0.6.2
  - @checkstack/backend-api@0.6.0
  - @checkstack/api-docs-common@0.1.6
  - @checkstack/auth-common@0.5.5
  - @checkstack/signal-backend@0.1.9
  - @checkstack/signal-common@0.1.6
  - @checkstack/queue-api@0.2.3

## 0.4.10

### Patch Changes

- f8ce585: Improved RPC error logging to include full stack traces for procedure errors. Previously, errors inside RPC handlers (such as database table not found errors) resulted in silent 500 responses. Now these errors are logged with detailed information to the backend console for easier debugging.

## 0.4.9

### Patch Changes

- 0b9fc58: Fix workspace:\* protocol resolution in published packages

  Published packages now correctly have resolved dependency versions instead of `workspace:*` references. This is achieved by using `bun publish` which properly resolves workspace protocol references.

- Updated dependencies [0b9fc58]
  - @checkstack/api-docs-common@0.1.5
  - @checkstack/auth-common@0.5.4
  - @checkstack/backend-api@0.5.2
  - @checkstack/common@0.6.1
  - @checkstack/drizzle-helper@0.0.3
  - @checkstack/queue-api@0.2.2
  - @checkstack/signal-backend@0.1.8
  - @checkstack/signal-common@0.1.5

## 0.4.8

### Patch Changes

- dd16be7: Fix plugin schema isolation: create schema before migrations run

  Previously, schemas were only created when `coreServices.database` was resolved (after migrations), causing tables to be created in the `public` schema instead of plugin-specific schemas. Now schemas are created immediately before migrations run.

  Also removed the `public` fallback from migration search_path to make errors more visible if schema creation fails.

## 0.4.7

### Patch Changes

- Updated dependencies [db1f56f]
  - @checkstack/common@0.6.0
  - @checkstack/api-docs-common@0.1.4
  - @checkstack/auth-common@0.5.3
  - @checkstack/backend-api@0.5.1
  - @checkstack/signal-backend@0.1.7
  - @checkstack/signal-common@0.1.4
  - @checkstack/queue-api@0.2.1

## 0.4.6

### Patch Changes

- 66a3963: Update plugin loader to use SafeDatabase type

  - Updated `PluginLoaderDeps.db` type from `NodePgDatabase` to `SafeDatabase`
  - Added type cast for drizzle `migrate()` function which still requires `NodePgDatabase`

- Updated dependencies [2c0822d]
- Updated dependencies [66a3963]
  - @checkstack/queue-api@0.2.0
  - @checkstack/backend-api@0.5.0
  - @checkstack/signal-backend@0.1.6

## 0.4.5

### Patch Changes

- 8a87cd4: Added startup validation for unregistered access rules

  The backend now throws an error at startup if a procedure contract references an access rule that isn't registered with the plugin system. This prevents silent runtime failures.

- Updated dependencies [8a87cd4]
- Updated dependencies [8a87cd4]
- Updated dependencies [8a87cd4]
  - @checkstack/auth-common@0.5.2
  - @checkstack/backend-api@0.4.1
  - @checkstack/common@0.5.0
  - @checkstack/queue-api@0.1.3
  - @checkstack/signal-backend@0.1.5
  - @checkstack/api-docs-common@0.1.3
  - @checkstack/signal-common@0.1.3

## 0.4.4

### Patch Changes

- 18fa8e3: Add notification suppression toggle for maintenance windows

  **New Feature:** When creating or editing a maintenance window, you can now enable "Suppress health notifications" to prevent health status change notifications from being sent for affected systems while the maintenance is active (in_progress status). This is useful for planned downtime where health alerts are expected and would otherwise create noise.

  **Changes:**

  - Added `suppressNotifications` field to maintenance schema
  - Added new service-to-service API `hasActiveMaintenanceWithSuppression`
  - Healthcheck queue executor now checks for suppression before sending notifications
  - MaintenanceEditor UI includes new toggle checkbox

  **Bug Fix:** Fixed migration system to correctly set PostgreSQL search_path when running plugin migrations. Previously, migrations could fail with "relation does not exist" errors because the schema context wasn't properly set.

- db9b37c: Fixed 500 errors on healthcheck `getHistory` and `getDetailedHistory` endpoints caused by the scoped database proxy not handling Drizzle's `$count()` utility method.

  **Root Cause:** The `$count()` method returns a Promise directly (not a query builder), bypassing the chain-replay mechanism used for schema isolation. This caused queries to run without the proper `search_path`, resulting in database errors.

  **Changes:**

  - Added explicit `$count` method handling in `scoped-db.ts` to wrap count operations in transactions with proper schema isolation
  - Wrapped `$count` return values with `Number()` in healthcheck service to handle BigInt serialization

## 0.4.3

### Patch Changes

- Updated dependencies [83557c7]
- Updated dependencies [83557c7]
  - @checkstack/backend-api@0.4.0
  - @checkstack/common@0.4.0
  - @checkstack/queue-api@0.1.2
  - @checkstack/signal-backend@0.1.4
  - @checkstack/api-docs-common@0.1.2
  - @checkstack/auth-common@0.5.1
  - @checkstack/signal-common@0.1.2

## 0.4.2

### Patch Changes

- Updated dependencies [d94121b]
  - @checkstack/backend-api@0.3.3
  - @checkstack/auth-common@0.5.0
  - @checkstack/queue-api@0.1.1
  - @checkstack/signal-backend@0.1.3

## 0.4.1

### Patch Changes

- Updated dependencies [df6ac7b]
  - @checkstack/auth-common@0.4.0

## 0.4.0

### Minor Changes

- 180be38: # Queue Lag Warning

  Added a queue lag warning system that displays alerts when pending jobs exceed configurable thresholds.

  ## Features

  - **Backend Stats API**: New `getStats`, `getLagStatus`, and `updateLagThresholds` RPC endpoints
  - **Signal-based Updates**: `QUEUE_LAG_CHANGED` signal for real-time frontend updates
  - **Aggregated Stats**: `QueueManager.getAggregatedStats()` sums stats across all queues
  - **Configurable Thresholds**: Warning (default 100) and Critical (default 500) thresholds stored in config
  - **Dashboard Integration**: Queue lag alert displayed on main Dashboard (access-gated)
  - **Queue Settings Page**: Lag alert and Performance Tuning guidance card with concurrency tips

  ## UI Changes

  - Queue lag alert banner appears on Dashboard and Queue Settings when pending jobs exceed thresholds
  - New "Performance Tuning" card with concurrency settings guidance and bottleneck indicators

- 747206a: ### Schema-Scoped Database: Improved Builder Detection and Security

  **Features:**

  - Implemented `entityKind`-based detection of Drizzle query builders, replacing the hardcoded method name list. This automatically handles new Drizzle methods that use existing builder types.
  - Added `ScopedDatabase<TSchema>` type that excludes the relational query API (`db.query.*`) at compile-time, providing better developer experience for plugin authors.

  **Security:**

  - Blocked access to `db.query.*` (relational query API) in schema-scoped databases because it bypasses schema isolation. Plugins must use the standard query builder API (`db.select().from(table)`) instead.
  - Runtime error with helpful message is thrown if `db.query` is accessed, guiding developers to the correct API.

  **Documentation:**

  - Added comprehensive internal documentation explaining the chain-recording approach, why transactions are required for `SET LOCAL`, and how the proxy works.

### Patch Changes

- Updated dependencies [180be38]
- Updated dependencies [7a23261]
  - @checkstack/queue-api@0.1.0
  - @checkstack/common@0.3.0
  - @checkstack/backend-api@0.3.2
  - @checkstack/auth-common@0.3.0
  - @checkstack/api-docs-common@0.1.1
  - @checkstack/signal-backend@0.1.2
  - @checkstack/signal-common@0.1.1

## 0.3.1

### Patch Changes

- Updated dependencies [9a27800]
  - @checkstack/queue-api@0.0.6
  - @checkstack/backend-api@0.3.1
  - @checkstack/signal-backend@0.1.1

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

### Patch Changes

- Updated dependencies [9faec1f]
- Updated dependencies [827b286]
- Updated dependencies [f533141]
- Updated dependencies [aa4a8ab]
  - @checkstack/api-docs-common@0.1.0
  - @checkstack/auth-common@0.2.0
  - @checkstack/backend-api@0.3.0
  - @checkstack/common@0.2.0
  - @checkstack/signal-backend@0.1.0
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

- Updated dependencies [97c5a6b]
- Updated dependencies [8e43507]
  - @checkstack/backend-api@0.2.0
  - @checkstack/auth-common@0.1.0
  - @checkstack/common@0.1.0
  - @checkstack/queue-api@0.0.4
  - @checkstack/signal-backend@0.0.4
  - @checkstack/api-docs-common@0.0.4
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
- Updated dependencies [f5b1f49]
- Updated dependencies [f5b1f49]
  - @checkstack/backend-api@0.1.0
  - @checkstack/common@0.0.3
  - @checkstack/queue-api@0.0.3
  - @checkstack/signal-backend@0.0.3
  - @checkstack/api-docs-common@0.0.3
  - @checkstack/auth-common@0.0.3
  - @checkstack/signal-common@0.0.3

## 0.0.2

### Patch Changes

- d20d274: Initial release of all @checkstack packages. Rebranded from Checkmate to Checkstack with new npm organization @checkstack and domain checkstack.dev.
- Updated dependencies [d20d274]
  - @checkstack/api-docs-common@0.0.2
  - @checkstack/auth-common@0.0.2
  - @checkstack/backend-api@0.0.2
  - @checkstack/common@0.0.2
  - @checkstack/drizzle-helper@0.0.2
  - @checkstack/queue-api@0.0.2
  - @checkstack/signal-backend@0.0.2
  - @checkstack/signal-common@0.0.2

## 0.1.4

### Patch Changes

- Updated dependencies [b4eb432]
- Updated dependencies [a65e002]
  - @checkstack/backend-api@1.1.0
  - @checkstack/common@0.2.0
  - @checkstack/auth-common@0.2.1
  - @checkstack/queue-api@1.0.1
  - @checkstack/signal-backend@0.1.1
  - @checkstack/api-docs-common@0.0.3
  - @checkstack/signal-common@0.1.1

## 0.1.3

### Patch Changes

- Updated dependencies [e26c08e]
  - @checkstack/auth-common@0.2.0

## 0.1.2

### Patch Changes

- 0f8cc7d: Add runtime configuration API for Docker deployments

  - Backend: Add `/api/config` endpoint serving `BASE_URL` at runtime
  - Backend: Update CORS to use `BASE_URL` and auto-allow Vite dev server
  - Backend: `INTERNAL_URL` now defaults to `localhost:3000` (no BASE_URL fallback)
  - Frontend API: Add `RuntimeConfigProvider` context for runtime config
  - Frontend: Use `RuntimeConfigProvider` from `frontend-api`
  - Auth Frontend: Add `useAuthClient()` hook using runtime config

## 0.1.1

### Patch Changes

- f0bdec2: Fixed CI test failures by implementing proper module mocking infrastructure:
  - Added test-preload.ts with comprehensive mocks for db, logger, and core-services
  - Added skipDiscovery option to loadPlugins() for test isolation
  - Configured bunfig.toml preload for workspace-wide test setup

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

- 71275dd: fix: Anonymous and non-admin user authorization

  - Fixed permission metadata preservation in `plugin-manager.ts` - changed from outdated `isDefault` field to `isAuthenticatedDefault` and `isPublicDefault`
  - Added `pluginId` to `RpcContext` to enable proper permission ID matching
  - Updated `autoAuthMiddleware` to prefix contract permission IDs with the pluginId from context, ensuring that contract permissions (e.g., `catalog.read`) correctly match database permissions (e.g., `catalog-backend.catalog.read`)
  - Route now uses `/api/:pluginId/*` pattern with Hono path parameters for clean pluginId extraction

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

### Patch Changes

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
  - @checkstack/auth-common@0.1.0
  - @checkstack/queue-api@1.0.0
  - @checkstack/signal-common@0.1.0
  - @checkstack/signal-backend@0.1.0
  - @checkstack/api-docs-common@0.0.2
