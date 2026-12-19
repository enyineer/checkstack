---
"@checkstack/about-common": patch
"@checkstack/about-frontend": patch
"@checkstack/ai-frontend": patch
"@checkstack/announcement-frontend": patch
"@checkstack/anomaly-frontend": patch
"@checkstack/auth-frontend": patch
"@checkstack/automation-common": patch
"@checkstack/automation-frontend": patch
"@checkstack/catalog-common": patch
"@checkstack/catalog-frontend": patch
"@checkstack/command-frontend": patch
"@checkstack/dashboard-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/dependency-frontend": patch
"@checkstack/frontend": patch
"@checkstack/gitops-frontend": patch
"@checkstack/healthcheck-common": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/logstream-common": patch
"@checkstack/logstream-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/navigation-frontend": patch
"@checkstack/satellite-frontend": patch
"@checkstack/settings-frontend": patch
"@checkstack/slo-frontend": patch
"@checkstack/status-page-common": patch
"@checkstack/status-page-frontend": patch
"@checkstack/telemetry-common": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/theme-frontend": patch
"@checkstack/tips-frontend": patch
"@checkstack/tracestream-common": patch
"@checkstack/tracestream-frontend": patch
"@checkstack/triage-frontend": patch
"@checkstack/usage-reporting-frontend": patch
---

Migrate frontend plugins to scoped, branded extensions, the `tour` and `mentions` fields and slot-based registration; per-row slots declare a `contextKey`. Extension ids are unchanged except the status page tour contribution (`statuspage.tour`, non-persisted).
