---
"@checkstack/catalog-common": minor
"@checkstack/incident-common": minor
"@checkstack/maintenance-common": minor
"@checkstack/slo-common": minor
"@checkstack/anomaly-common": minor
"@checkstack/dependency-common": minor
"@checkstack/healthcheck-common": minor
"@checkstack/logstream-common": minor
"@checkstack/metricstream-common": minor
"@checkstack/tracestream-common": minor
"@checkstack/catalog-backend": minor
"@checkstack/incident-backend": minor
"@checkstack/maintenance-backend": minor
"@checkstack/slo-backend": minor
"@checkstack/anomaly-backend": minor
"@checkstack/dependency-backend": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/logstream-backend": minor
"@checkstack/metricstream-backend": minor
"@checkstack/tracestream-backend": minor
---

The 24 existing AI read-tool projections move into their contracts' `ai` metadata (same tool names, calmer descriptions with `{{tool:...}}` placeholders, no "Read-only." suffix). `catalog.listSystems`, `incident.list`, `healthcheck.status`, `slo.listObjectives`, `anomaly.list` and `maintenance.list` are marked `core`. The lean result projections (`projectRunHistoryForModel`, `projectLogEventsForModel`, `projectStreamListForModel`, `projectSearchTracesForModel`, `projectGetTraceForModel`) move from the backend packages into the matching `*-common` packages and are exported from there.

BREAKING CHANGES: the backends no longer call `aiToolProjectionExtensionPoint.expose(...)`; `@checkstack/tracestream-backend` no longer exports `registerTracestreamAiProjections`, and the logstream, metricstream and tracestream backends drop their `@checkstack/ai-backend` dependency.
