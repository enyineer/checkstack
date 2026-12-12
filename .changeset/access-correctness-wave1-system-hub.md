---
"@checkstack/catalog-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/slo-backend": patch
"@checkstack/anomaly-backend": patch
---

System hub sources now require the feature's own read rule (or a team grant on the system) in addition to system read. A source the caller may not read is reported in `coverage.inaccessibleSources`. Platform change contributors are marked `delegated`.
