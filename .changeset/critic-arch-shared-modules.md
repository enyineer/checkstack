---
"@checkstack/ui": minor
"@checkstack/backend-api": minor
"@checkstack/catalog-common": minor
"@checkstack/ingest-utils": minor
"@checkstack/healthcheck-backend": patch
"@checkstack/slo-backend": patch
"@checkstack/incident-frontend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/logstream-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/tracestream-backend": patch
---

One copy of every shared module: `VisibilityBadge` moves to `@checkstack/ui`, the ingest response builders (`jsonResponse`, `badRequest`, `unauthorized`, ...) to `@checkstack/ingest-utils`, the stream environment check to `catalogEnvironmentExists` in `@checkstack/catalog-common`, and the late-bound hook pattern to `createLateBoundHook` in `@checkstack/backend-api`.
