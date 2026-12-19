---
"@checkstack/backend-api": minor
"@checkstack/catalog-backend": patch
"@checkstack/status-page-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/auth-backend": patch
"@checkstack/tracestream-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/dashboards-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/slo-backend": patch
---

Searches match `_` and `%` literally. Name searches in the command palette,
pickers and lists treated them as wildcards (a search for `a_b` also found
`aXb`). `@checkstack/backend-api` now exports `escapeLikePattern`,
`containsPattern` and `prefixPattern`, and every LIKE search uses them.
