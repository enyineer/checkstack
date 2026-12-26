---
"@checkstack/slo-backend": patch
"@checkstack/anomaly-backend": patch
"@checkstack/dependency-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/announcement-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/tracestream-backend": patch
---

Import the catalog, health check and dashboards contracts (`systemHubExtensionPoint`, `healthCheckHooks`, `dashboardBlockExtensionPoint`, the snapshot reader types, the entity kind ids) from the `*-backend-api` contract packages and drop the dependency on the catalog, health check and dashboards backends. Domain backends are now leaves, enforced by `bun run check:dependency-direction` and the `checkstack/no-cross-domain-backend-imports` ESLint rule.
