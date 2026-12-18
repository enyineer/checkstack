# WP4 status (health check, collectors, satellite)

Work in progress; see the bottom for what is open.

## Done so far
- H8: the health-check contracts (`HealthCheckStrategy`, `HealthCheckStrategyBase`, collector contract and registry types, aggregation helpers, `baseStrategyConfigSchema`, both extension points, registry service refs) moved from `@checkstack/backend-api` to `@checkstack/healthcheck-backend-api`. `backend-api` no longer depends on `healthcheck-common`; `RpcContext` and `coreServices` lost `healthCheckRegistry` / `collectorRegistry`. No re-exports.
- F14: the health-check plugin owns the strategy and collector registries (`healthcheckServices`, extension points registered by `healthcheck-backend`). The plugin manager special case (`removeCollectors`, `unregisterByOwner` of two named registries) is deleted; uninstall goes through `unregisterAllRegistriesByOwner`.
- F12/F17: object-arg reshape of `createClient` / `connect` / `mergeResult` / `mergeStates` / `mergeAggregatedStates` / `mergeCounter|Average|Rate|MinMax` and the `merge*States` helpers; `close()` is async and awaited in a bounded teardown window; `CollectorResult.error` is `string | CollectorFailure`.
- F10/F11/F18: open category (`category` + `categoryLabel`, DTO has `category`, `categoryLabel`, `categoryOrder`, no closed enum), `setupInstructions` is `Text`, registry metadata (docsUrl, order, deprecated, stability, since, keywords, capabilities) travels on the strategy and collector DTOs, `capabilities` typed (`satellite`, `egress`), collectors declare `requiresCapabilities`.
- F13: satellite discovers plugins by `checkstack.satellite: true` in `package.json`, the loader reuses the shared registry classes (`healthcheck-execution`), the image prune uses the same predicate.
- Foundation layer in the dependency-direction guard (`FOUNDATION_PACKAGES`, `findFoundationViolations`), plus `scripts/foundation-domain-free.test.ts`.
- SA1/X3/X5 (satellite): capability kinds qualified (`logstream.forward`, `metricstream.forward`, `tracestream.forward`, `telemetry.pull`), registry in `verify` mode; handlers declare `payloadVersion` + optional `payloadSchema`; inbound payloads versioned, newer-than-known refused terminally; `SATELLITE_PROTOCOL_VERSION` announced both ways. Agent stamps versions (`capability-payload-version.ts`).
- SA3/X8(7)/X9: check bridge is a single-owner extension point; `SatelliteCheckBridgeHost` is separate from the contributor handle; no-bridge behaviour is consistent (empty, drop, empty secrets). Capability registry handle (`forOwner`) separate from `SatelliteCapabilityRegistryImpl`.
- K3: internal satellite hooks moved to `internal-hooks.ts`, guarded by `internal-hooks.test.ts`. K4: healthcheck check hooks and automation payload `timestamp` are `z.iso.datetime()`.
- F15/F16: both health extension points have description/since and `register()` returns `{ dispose() }`; ids qualified by owned registries (`prefix`), satellite kinds `verify`.
- Docs updated (healthchecks pages, registries, services, satellite architecture/telemetry, rules); changesets `wp4-*.md`; export snapshots regenerated; `plugin-facing-object-args` allow-list WP4 entries removed and the guard now walks `healthcheck-backend-api` too.

## Guards added
`scripts/foundation-domain-free.test.ts`; foundation tests in `dependency-direction.logic.test.ts` (fails on a deliberate `backend-api -> healthcheck-common`; also demonstrated by running `check:dependency-direction` with that dep added); `core/satellite/src/plugin-discovery.test.ts`; `satellite-prune.logic.test.ts` (metadata, not names); `internal-hooks.test.ts`; `capability-registry.test.ts`.

## Considered and accepted
- Satellite wire protocol stays check-shaped (assignments/results in `satellite-common`): re-expressing checks as a generic capability would break independently deployed agents with no second consumer. The platform imports no health package; the bridge is single-owner.
- No persisted capability kind exists (checked schemas): kinds are wire-only, the persisted `satellites.capabilities` holds the separate advertised vocabulary (`telemetry-pull`), left unchanged, so no data migration was needed. Stored strategy/collector ids and configs are untouched.
- `satellite-backend-api` contract package (X7) not created; not assigned to WP4.

## Not done / blocked by other agents
- `bun run generate:extension-catalog` fails on other packages' missing JSDoc (command-backend-api, dashboards-common); the generated `extension-catalog/backend-api.md` still shows the old import path.
- `bun run generate:docs-index` left to the lead (rules).
- Full-suite failures that are not mine: queue-executor tests (queue `consume` object-arg refactor by the queue agent), cache API changes, automation/triage/notification in-progress changes.
- `docs/.../architecture/dependency-direction.md` row for healthcheck-backend-api not updated.
