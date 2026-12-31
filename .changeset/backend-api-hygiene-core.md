---
"@checkstack/backend-api": major
"@checkstack/backend": major
"@checkstack/test-utils-backend": major
"@checkstack/outbound-proxy-backend-api": major
"@checkstack/notification-backend": major
"@checkstack/scripts": major
"@checkstack/outbound-proxy-common": minor
"@checkstack/notification-smtp-backend": minor
---

Backend API hygiene for the 1.0 plugin contract: the plugin-facing surface is curated, privileged services move behind a host entry point, and the registration API takes typed objects.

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
