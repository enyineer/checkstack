---
"@checkstack/triage-common": minor
"@checkstack/triage-backend": minor
"@checkstack/catalog-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/dependency-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/tracestream-backend": patch
---

Triage issues, counts and tasks are intersected with the systems the caller can read, names come only from readable systems, and the healthy count is honest (null when a source failed or a hidden problem cannot be attributed). Sources can declare a human `title`; `getIssues` and `getMyTasks` return `sourceLabels`.
