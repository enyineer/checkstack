---
"@checkstack/backend-api": major
"@checkstack/common": minor
---

Health-check strategies and collectors are now checked against each other by the compiler.

- `HealthCheckStrategyBase` is the base class every strategy extends. Its `createClient` validates the stored config against `config` and only then calls the strategy's protected `connect(config, options)` with the parsed, typed config, so a strategy can no longer skip config validation. An invalid config rejects the returned promise.
- `defineTransportPlugin<TClient>({ pluginMetadata })` (in `@checkstack/common`, re-exported from `@checkstack/backend-api`) declares a strategy plugin's transport ref, which carries the client type. `TransportPluginRef` and `TransportClientType` are exported too.
- `CollectorStrategy`'s fourth generic is now the aggregated FIELDS (`typeof myAggregatedFields`): `aggregatedResult` is a `VersionedAggregated` of those fields and `mergeResult` takes and returns `InferAggregatedResult` of them, so a merge that returns an undeclared field does not compile.

BREAKING CHANGES:
- `CollectorStrategy.supportedPlugins` is `ReadonlyArray<TransportPluginRef<TClient>>`. List each strategy's transport ref (`[sshTransportPlugin]`) instead of its `PluginMetadata`.
- `CollectorStrategy`'s fourth generic is the aggregated fields shape (`typeof fields`), not the inferred aggregate type.
- Write a strategy as `class X extends HealthCheckStrategyBase<...>` with `transport` and `protected connect(config)`. Do not implement `HealthCheckStrategy` by hand or override `createClient`; `scripts/healthcheck-strategy-base.test.ts` fails the build when a strategy does.
