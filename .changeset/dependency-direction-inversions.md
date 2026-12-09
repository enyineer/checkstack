---
"@checkstack/satellite-backend": minor
"@checkstack/satellite-common": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/automation-backend": minor
"@checkstack/automation-frontend": minor
"@checkstack/ai-backend": minor
"@checkstack/triage-common": minor
"@checkstack/catalog-common": minor
"@checkstack/catalog-backend": minor
"@checkstack/catalog-frontend": minor
"@checkstack/notification-frontend": minor
"@checkstack/healthcheck-common": minor
---

Remove every platform -> domain package dependency and add `bun run check:dependency-direction` (wired into PR checks) so it cannot regress.

- satellite-backend no longer imports healthcheck-backend / healthcheck-common: it owns `satelliteCheckBridgeExtensionPoint` (assignments, result ingest, config secrets) which healthcheck-backend fills. satellite-common now owns its result wire schema (`SatelliteRunResultSchema`); a parity test in healthcheck-backend keeps it identical to the canonical run result.
- automation-backend no longer imports healthcheck-common: it owns `automationHealthStateExtensionPoint`, filled by healthcheck-backend.
- ai-backend no longer imports catalog-common: `aiSystemScopeExtensionPoint` (filled by catalog-backend) supplies the system access rules, and the `SystemSignal` shapes now live in triage-common (catalog-common re-exports them).
- notification-frontend and automation-frontend no longer import catalog-common: catalog-frontend fills its own browse boundary and system tab slots; `BulkSubscriptionStatusProvider` takes a generic `resources` prop.

BREAKING CHANGES:
- The unused service procedures `getAssignmentsForSatellite` and `ingestSatelliteResult` are removed from the healthcheck contract (the satellite bridge replaces them).
- `HealthCheckStatusSchema`, `RunTimingsSchema` and `HealthCheckRunResultSchema` are now the satellite-common schemas (same shape).
- `BulkSubscriptionStatusProvider` props changed from `systemIds` / `groupIds` to `resources`.
- The automation dispatch dependency `healthCheckClient` is now `healthStateProvider`.
- `@checkstack/automation-frontend` no longer contributes the system hub Automations tab (catalog-frontend does).
