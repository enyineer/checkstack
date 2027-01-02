# @checkstack/outbound-proxy-common

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: Turn the outbound proxy settings into "Outbound network": next to the proxy and bypass list the settings now hold extra trusted certificates (`trustedCertificates`, public PEM only), ordered mirror rules (`mirrorRules`: URL prefix, mirror prefix, optional secret NAME for credentials sent as Basic or Bearer, enabled) and `allowDirectFallback`. The stored settings move to version 2; a stored version 1 value (proxy and bypass list) migrates unchanged with empty certificates, no rules and fallback on, so existing installs keep working.

  The contract gains `planDownload`, `testDownload`, `testMirrorRule`, `testTlsHost`, `inspectCertificates`, `describeTrustedCertificates`, `listOfflineArtifacts` and `exportOfflineBundle` (all platform-admin only). New pure helpers: PEM splitting and validation that refuses private keys, certificate expiry classification, mirror rule matching and download planning, download error kinds with hints, the pinned-artifact schema and the offline bundle manifest and script builders.

  BREAKING CHANGES:

  - `OutboundProxySettings` and `outboundProxySettings.default` have the three new fields (the defaults are an empty list, an empty list and `true`).
  - The settings page is labelled "Outbound network" (the page id and route `/settings/outbound-proxy` are unchanged); the plugin title and access rule description changed accordingly.

- fe5dedc: @checkstack/outbound-proxy-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

  BREAKING CHANGES:

  - No longer exported, because no plugin used them: `shellQuote`.

  Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.

- fe5dedc: Settings > Outbound network is easier to read. The offline bundle groups the files by what they belong to ("Kokoro", with the number of files, the size and the license), and every file says what it is, for example "Voice Heart (female), American English". Certificates say until when they are valid, with subject and issuer behind "Details". The switch for a failing mirror reads "Use the original address when a mirror fails".

  BREAKING CHANGES:

  - A file listed through `pinnedArtifactExtensionPoint` needs a `title` that says in words what the file is. It may have a `group` ("Kokoro"); without one the `label` of the provider is used.
  - `OfflineArtifact.ownerLabel` is always set, and a file that is the same on every platform is listed once, without a `platform`.

### Minor Changes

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

- fe5dedc: Add the `outbound-proxy` platform plugin: it owns the egress proxy settings (proxy URL plus a no-proxy list) for calls to the public internet and serves them at **Settings > Platform > Outbound proxy**. The proxy URL is a write-only secret. The `HTTPS_PROXY` / `NO_PROXY` environment variables are the fallback.

  The proxy belongs to neither the update check nor usage reporting, so it has its own plugin and page; both features read `outboundProxySettings` from it and link to the page.

- fe5dedc: Adopts the required plugin titles, access rule labels, automation categories, collector instance nouns and required problem stories (see the BREAKING CHANGES changeset `problem-story-required-names`): every plugin declares a title, a resource label and (where it contributes problems) a story on each bad report, and health-check stories name their entries in the collector's own noun. Stream health checks link to their stream from the problem story.
- fe5dedc: Admin screens say what things are, not how they are stored.

  - The Plugins and About pages list features by their readable title, with package names and versions behind a disclosure. A new test fails if a package name or "monorepo" shows outside it.
  - Secret detail validates the name before any request and shows "not found" for an invalid one. Secrets, backend setup and the phone layout use plain words.
  - The offline bundle dedupes artifacts, shows the owning feature, a readable size and a title for every row.
  - MCP settings, sessions, users, roles, teams, applications and sign-in copy are plain language. The sessions list is capped, people cannot be given the Applications role, and AI agent setup explains itself when MCP is off.
  - GitOps provenance shows entity titles and kinds (new nullable `entityTitle` column, backfilled on the next sync) and plain deletion-policy labels.
  - The command palette uses each page's own icon, hides repeated context and hides keyboard hints on touch screens.
  - Password fields get a show/hide toggle. Appearance motion and settings section links behave consistently.

- fe5dedc: Every AI tool now has a REQUIRED, plugin-written human title, and the platform no longer guesses a tool's name from its id.

  `ai.title` is required on every contract `ai` exposure (`AiReadTool` and `AiWriteTool`), `AiTool.title` and `AiToolDescriptor.title` are required, and every shipped tool (638 projected from contracts, 33 hand-authored) now names itself ("List systems", "Search documentation", "Propose a health check"). The chat status line, the confirm and applied cards and the MCP `title` show it. The chat resolves titles through the new `getToolTitles` read, and a tool the registry no longer knows (an old stored conversation) shows as "Unknown tool", never its id. Stored conversations still render.

  `bun run check:ai-surface` and `scripts/display-name-required.test.ts` now fail on a tool with an empty title, a title that is just the id (or the id read as words), an identifier-looking title, or a title another tool already uses.

  BREAKING CHANGES:

  - `title` is required on `ai: { effect, ... }` (read, mutate and destructive tools) in every contract, on `AiTool` / `RegisteredAiTool`, and on `AiToolDescriptor`.
  - `defineSettings({ ai })` takes `{ get: { title, description }, update: { title, description } }` instead of two description strings.
  - ai-backend: `humanizeToolName` is removed; `describeMcpTool` uses the tool's own title.
  - ai-frontend: the id-to-label tables (`toolActivityLabel`, `KNOWN_LABELS`, `ACTION_VERBS`) are removed; `ConfirmCardView` and `AppliedCardView` take a required `toolTitle`.
  - ai-common: new `getToolTitles` RPC (`ai.chat.use`).

- fe5dedc: Open the plugin install sources and make pinned-artifact titles translatable.

  BREAKING CHANGES:

  - `PluginSource` is an open envelope `{ type: string, ...fields }` (was a closed discriminated union). The dead `catalog` source and `CatalogPluginSource` are removed. The built-in `npm`, `tarball` and `github` schemas stay exported for the installers.
  - `PluginInstaller` now describes itself (`id`, `label: Text`, `description?`, `input: "form" | "upload"`, `fields`), and `PluginInstallerRegistry` gains `register({ installer, owner })` and `list()`. Plugins contribute install sources through the new `pluginInstallerExtensionPoint` (ids are qualified `<pluginId>.<id>`).
  - New `pluginmanager.listInstallSources` procedure; the install page builds its tabs from it instead of a hard-coded list (api-snapshot regenerated with `--accept-breaking`).
  - `PinnedArtifact` providers return `PinnedArtifactInput`, whose `title` is `Text`; the offline listing and export carry the resolved string.

  Persisted data is unchanged: `plugins.source` rows keep the same JSON (`type` plus fields), so installed plugins and reinstall keep working; no migration.

### Patch Changes

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: The assistant asks before it tests something or takes something away.

  - Tools that contact an address you did not configure, or that run code the assistant wrote, are no longer "reads" that run without a question: trying a health check draft, testing a connection, a sign-in method, a phone provider or a telemetry source, probing a URL and testing a script now show a card in approve mode. The assistant reads the outcome after you approve and continues with your question.
  - A health check test that uses a stored secret, runs a script or tries a change to a saved check always needs your yes, also in auto mode.
  - Changes that delete data, take access away or install code always need your yes, for example replacing a user's roles, shortening how long data is kept, installing a plugin or a script package, and replacing a secret's value. They are not available to unattended AI actions or to MCP connections limited to "Create and change".
  - Plugin authors can mark single inputs of a tool this way with `destructiveWhen` on the `ai` metadata, built with `whenInput` from `@checkstack/common`; `aiCallEffect` gives the effect of one call. `defineSettings` accepts an `effect` for its update tool.
  - An AI action in an automation no longer has the "Probe a URL" tool.

- fe5dedc: Migrate to the typed-object foundation helpers (`emitHook`, `onHook`, `eventBus`, `signalService`, `notFound`, `withScopedTransaction`, `rpcClientAs`, `withConfigMeta`, worker `enqueue`/`handler`) and the bound `coreServices.eventBus`; integration frontends no longer read `hasConnectionSchema`.
- fe5dedc: The assistant's confirm cards name records instead of showing their ids. This covers every write tool: a missing record, or one you may not read, reads "Unknown <thing>". Incidents are named by reference and title, also in pickers and team grants.

  A plugin can declare `ai.names` on a write procedure for id fields the platform cannot name by itself.

- fe5dedc: The package has a README and a description on npm, and says whether plugin authors compile against it. CI reports a changed signature of every such package.
- fe5dedc: User-facing text uses American English throughout (canceled, color, behavior, labeled, catalog). Stored status values keep their spelling.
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
