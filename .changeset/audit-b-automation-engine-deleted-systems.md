---
"@checkstack/catalog-backend-api": minor
"@checkstack/anomaly-backend": patch
"@checkstack/backstage-backend": patch
"@checkstack/dashboards-backend": patch
"@checkstack/dependency-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-push-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/oncall-backend": patch
"@checkstack/slo-backend": patch
"@checkstack/tracestream-backend": patch
---

Always clean up after a deleted system: its checks, SLOs, dependencies, dashboards, on-call attachments and stream links are removed even when the instance stops right after the delete. Plugins subscribe with the new `onCatalogResourceDeleted`.
