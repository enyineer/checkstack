---
"@checkstack/embed-backend-api": minor
"@checkstack/anomaly-backend": patch
"@checkstack/catalog-backend": patch
"@checkstack/dashboards-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/problems-backend": patch
"@checkstack/slo-backend": patch
---

Embedded widgets still load when a system description, a problem title, a check name or the tags of a dashboard are long. The text is shortened. For plugin authors: `clipLabel` does this for any widget text.
