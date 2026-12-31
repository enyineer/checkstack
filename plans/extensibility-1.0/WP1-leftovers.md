# WP1 leftovers (must be closed by later work packages, nothing stays open)

- Storage namespace registry (`registerNamespace`) is not an owned registry: needs a per-plugin storage service factory (voice-backend and voice-speech-prefetch register the same namespace). -> storage follow-up.
- Subscriptions without unsubscribe survive plugin uninstall: status-page deletion callbacks, triage subscribe/onSystemDeleted, automation healthState provider snapshot. Give every subscription API an unsubscribe and call it on uninstall. -> WP5 (with the `catalog.system.deleted` hook).
- Queue/cache managers may keep an instantiated active backend after its plugin is uninstalled. -> cache/queue follow-up.
- No single test boots every real registry; extend `scripts/registry-owned.test.ts` with a boot test via the captureRegistrations harness. -> WP8.
- Queue `testConnection(): Promise<void>` and voice-backend-api `test?` still use their own shapes; migrate to `ConnectionTestOutcome`. -> cache/queue and speech follow-ups.
- `icon` stays `LucideIconName`; brand-capable `IconName` (H12) still open. -> WP7.
- Gitops/auth configs not Versioned yet for `versionedConfigOf`. -> WP2 (auth), WP5 (gitops).
- `registerExtensionPoint(ref, create)` still positional. -> WP6.
- Every registry marked `// WP5: qualify` must switch to "prefix"/"verify" with a qualifyIdsSql data migration. -> WP5 and the speech/oncall/secrets/cache/queue/storage follow-up.
- api-snapshots were written with `--accept-breaking` (integration testConnection outputs changed inside released v1). Acceptable in RC phase; recorded in changesets.

# WP6 leftovers
- CLOSED: `registerExtensionPoint(ref, create)` positional (now object args).
- CLOSED (WP6b): plugin-facing positional methods `EventBus.emit/emitLocal/subscribe`, `SettingsService.set(def, value)` (`ConfigService.set` was already an object), `withScopedTransaction(db, fn)`, `notFound`, `orThrow`, `rpcClientAs/rpcClientAsUser`, plus the ones the scan found: `emitHook`/`onHook` (incl. `context.emitHook`), `signalService.broadcast/sendToUser/sendToUsers/sendToAuthorizedUsers`, `BroadcastSignalFn`, worker `enqueue` and `handler`, `findBlockingCidr`, `SsrfBlockedError`, `withConfigMeta`, `createForPlugin`. `coreServices.eventBus` is now plugin-bound (no `pluginId`) and tracked for uninstall; the unbound bus is `hostServices.eventBus` (`HostEventBus`). Guard: `scripts/plugin-facing-object-args.test.ts` (allow-list = the open items below).
- CLOSED (WP6b): `ReadinessCheck`/`env.registerReadinessCheck` keep `name` as the stable id and gain `label?: Text`; `PluginResourceKind.label/labelPlural`, `VerificationIssueResult.message`, `ProviderDocumentation.setupGuide` are `Text`.
- CLOSED (WP6b): F33 `ConfigRegistryValidator` already carried the additive `configOf` and sits in an owned registry keyed by registry id (a duplicate validator throws); nothing more to change. `IntegrationProvider.config` is required (no `Omit` hack); `hasConnectionSchema` removed from `listProviders`.
- Still positional on purpose, owned elsewhere (all on the allow-list of the guard): health-check/collector `createClient`/`mergeResult`/`mergeStates`/`mergeAggregatedStates` and the `incremental-aggregation` `merge*` helpers -> WP4; `NotificationStrategyRegistry.register(strategy, pluginMetadata)` -> WP3; queue/cache `setActiveBackend(pluginId, config)` and `Queue.enqueue/consume/scheduleRecurring` -> queue/cache follow-up. Kept as is by design: logger methods, `fetch`, `HookListener(payload, meta?)`, `toJsonSchema(schema, { io })`, `worseVerdict(a, b)`.
- Still plain strings (X2), each belongs to a later package: AuthStrategy and `AuthStrategySetupUrl`/`AuthClientFlow` labels -> WP2; `NotificationAcknowledgeAction.label`, notification instructions -> WP3; `HealthCheckStrategy.setupInstructions/category` -> WP4; `StorageAdapter`/`SecretBackend`/`SecretReferenceContributor` labels -> storage and secrets follow-ups; `PinnedArtifact.title` (outbound-proxy-common) -> outbound-proxy follow-up.
- Plugin-owned subscriptions not on `onHook` or `coreServices.eventBus` (status-page deletion callbacks, triage `onSystemDeleted`, automation healthState provider snapshot) still lack an unsubscribe -> WP5 (unchanged).
- oncall uses host `rpcClientAsUser` to acknowledge on triage home: replace with a triage-owned acknowledge extension point. -> WP5.
- `createOAuthHandler` unused but exported. -> WP3.
- Health-check contracts still exported from backend-api root; backend-api depends on healthcheck-common. -> WP4.
- Template zod pins `^3.23.0`. -> WP8. Export snapshot is names-only. -> WP8. `check:migrations` writes in place; add dry-run. -> WP8.
