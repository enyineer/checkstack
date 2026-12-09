---
"@checkstack/triage-common": patch
"@checkstack/catalog-frontend": patch
"@checkstack/dependency-frontend": patch
"@checkstack/healthcheck-common": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/healthcheck-backend": patch
---

Show the one resolved system status (the triage verdict combined with check health) on the system page rail sections "Depends on" and "Affected downstream" and on the dashboards "Health status" panel's "System" row, in the app and on the dashboard wall. A system that is down because of an open major incident no longer reads "No data" or "Up" there. Adds `verdictsFromGroups` and `overlayStatusVerdicts` to `@checkstack/triage-common`.
