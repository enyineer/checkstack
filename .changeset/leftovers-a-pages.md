---
"@checkstack/about-frontend": patch
"@checkstack/ai-frontend": patch
"@checkstack/announcement-frontend": patch
"@checkstack/anomaly-frontend": patch
"@checkstack/api-docs-frontend": patch
"@checkstack/auth-frontend": patch
"@checkstack/automation-frontend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/common": patch
"@checkstack/dashboard-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/dependency-frontend": patch
"@checkstack/frontend": patch
"@checkstack/gitops-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/integration-frontend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/navigation-backend": patch
"@checkstack/navigation-common": patch
"@checkstack/navigation-frontend": patch
"@checkstack/notification-frontend": patch
"@checkstack/oncall-frontend": patch
"@checkstack/problems-frontend": patch
"@checkstack/queue-frontend": patch
"@checkstack/secrets-frontend": patch
"@checkstack/slo-frontend": patch
"@checkstack/storage-frontend": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/triage-frontend": patch
"@checkstack/updates-frontend": patch
"@checkstack/usage-reporting-frontend": patch
"@checkstack/voice-frontend": patch
---

The last pages follow the shared patterns.

- All settings pages use one card style and two widths.
- Lists that scrolled sideways on a phone become cards: systems in the catalog, systems of a health check, results of an automation, wall links, search statistics and error codes. The details of a result open in a dialog.
- Everything that could not be loaded says so in the same words and offers "Try again".
- The settings page "Search and navigation statistics" is now called "Search statistics", so its name fits the sidebar.
- A page opened by its address starts at the top.
