---
"@checkstack/backend-api": major
"@checkstack/backend": major
"@checkstack/signal-common": major
"@checkstack/signal-backend": major
"@checkstack/common": major
"@checkstack/test-utils-backend": major
"@checkstack/integration-backend": major
"@checkstack/integration-common": major
"@checkstack/scripts": major
---

Typed object arguments for every remaining plugin-facing helper, `Text` for user-visible foundation labels, a bound event bus and a required integration-provider `config`, finishing the 1.0 foundation surface.

BREAKING CHANGES:
- One typed object per call. `emitHook({ hook, payload })` (also `context.emitHook`), `onHook({ hook, listener, options? })`, `eventBus.emit({ hook, payload, meta? })`, `eventBus.emitLocal({ hook, payload, meta? })`, `eventBus.subscribe({ hook, listener, options? })`, `settings.set({ def, value })`, `withScopedTransaction({ db, run })`, `notFound({ what, id?, message? })`, `orThrow({ value, what, id?, message? })`, `rpcClientAs({ applicationId })`, `rpcClientAsUser({ userId })`, `signalService.broadcast({ signal, payload })`, `sendToUser({ signal, userId, payload })`, `sendToUsers({ signal, userIds, payload })`, `sendToAuthorizedUsers({ signal, userIds, payload, pluginMetadata, accessRule })`, worker `enqueue({ data, priority?, startDelay?, jobId? })` and `handler: ({ data, job }) => ...`, `findBlockingCidr({ ip, denyCidrs })`, `new SsrfBlockedError({ host, blockedIp, cidr })`, `withConfigMeta({ schema, meta })` and `createForPlugin({ data, pluginId })`. Every in-repo caller is migrated; `scripts/plugin-facing-object-args.test.ts` fails when a plugin-facing export grows a second positional parameter (the health-check, notification, queue and cache shapes stay on its allow-list until their own reshapes).
- `coreServices.eventBus` is bound to the plugin that requested it: `subscribe` no longer takes a `pluginId`, and every subscription made through it is tracked and removed when the plugin is uninstalled (like `onHook`). The unbound bus is `hostServices.eventBus` (`HostEventBus`, `subscribe({ pluginId, ... })`) from `@checkstack/backend-api/host`, for the platform plugins that ship with the host. `createMockEventBus()` implements the bound shape.
- User-visible foundation strings are `Text`: `PluginResourceKind.label` and `labelPlural`, `VerificationIssueResult.message` (resolve with `resolveText`), and the integration provider `documentation.setupGuide`. `ReadinessCheck` and `env.registerReadinessCheck` keep `name` as the stable probe id and gain an optional `label: Text`; the `/ready` snapshot reports the resolved `label` per probe.
- `IntegrationProvider` extends `RegistryDefinition` directly: `config` is required (no `Omit` hack, default `TConnection` is `unknown`), and the `listProviders` output drops `hasConnectionSchema` (every provider has connections).
- `ConfigRegistryValidator` is unchanged: it already has the additive `configOf` and is registered through an owned registry keyed by registry id, so a duplicate registry validator throws.
