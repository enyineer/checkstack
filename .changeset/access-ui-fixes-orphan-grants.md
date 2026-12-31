---
"@checkstack/common": minor
"@checkstack/backend-api": minor
"@checkstack/backend": minor
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
"@checkstack/telemetry-backend": minor
"@checkstack/automation-common": patch
"@checkstack/catalog-common": patch
"@checkstack/dashboards-common": patch
"@checkstack/dependency-common": patch
"@checkstack/healthcheck-common": patch
"@checkstack/incident-common": patch
"@checkstack/logstream-common": patch
"@checkstack/maintenance-common": patch
"@checkstack/metricstream-common": patch
"@checkstack/secrets-common": patch
"@checkstack/slo-common": patch
"@checkstack/status-page-common": patch
"@checkstack/telemetry-common": patch
"@checkstack/tracestream-common": patch
---

Deleting an object no longer leaves team grants behind. A procedure declares `deletes: { resourceType, idParam | resultsKey }` in its contract metadata and `autoAuthMiddleware` releases the grants after the handler succeeds, for every caller (users, applications, other plugins) and for bulk deletes (only ids reported `deleted` or `notFound`). It is declared on the delete procedures of every team-scoped type (systems, groups, environments, incidents, maintenances, health checks, SLOs, dependencies, dashboards, status pages, automations, telemetry sources, trace/log/metric streams, secrets); a conformance test fails when one is forgotten. `AuthService.deleteObjectRelations` is added to the S2S auth interface (mocked in test utils, a no-op in the dev auth fake).

The auth plugin also sweeps orphan grants at boot and every six hours under an advisory lock: only object types with a registered resolver are examined, only ids the owning plugin did not return are deleted, a resolver that is missing or throws never deletes anything, type-level grants and tuples younger than ten minutes are kept, and a second run finds nothing. Telemetry sources now register a resource resolver. `auth.resolveResourceNames` returns the unknown ids in an additive optional `missing` list, and the team page and the user access sheet show such a grant as "Deleted incident" (type-aware) with a remove button instead of a raw id.
