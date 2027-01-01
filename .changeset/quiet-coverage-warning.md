---
"@checkstack/catalog-common": minor
"@checkstack/catalog-backend": minor
"@checkstack/catalog-frontend": minor
"@checkstack/healthcheck-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/dependency-backend": patch
"@checkstack/slo-backend": patch
"@checkstack/anomaly-backend": patch
---

The system page and the system preview now say when a source such as health
checks could not be read, instead of looking as if nothing were wrong. Every
source names itself: the situation and activity `coverage` carry
`sourceLabels`, and `reach.failedSources` names the failed sources behind the
"Used by" list. The AI tool `catalog.getSystemSituation` tells the assistant to
say the same.
