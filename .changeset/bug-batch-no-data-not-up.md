---
"@checkstack/triage-backend": patch
"@checkstack/triage-backend-api": patch
"@checkstack/triage-common": patch
"@checkstack/triage-frontend": patch
"@checkstack/healthcheck-backend": patch
---

Home no longer counts systems without health checks as Up: they are reported as No data (new healthy.noData, a coverage gap can declare itself unmeasured).
