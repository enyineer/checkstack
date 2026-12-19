---
"@checkstack/announcement-backend": patch
"@checkstack/announcement-common": patch
"@checkstack/anomaly-backend": patch
"@checkstack/catalog-backend": patch
"@checkstack/command-backend": patch
"@checkstack/dashboards-backend": patch
"@checkstack/dependency-backend": patch
"@checkstack/gitops-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/integration-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/navigation-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/satellite-backend": patch
"@checkstack/satellite-common": patch
"@checkstack/script-packages-backend": patch
"@checkstack/slo-backend": patch
"@checkstack/status-page-backend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/theme-backend": patch
"@checkstack/tips-backend": patch
"@checkstack/tracestream-backend": patch
"@checkstack/triage-backend": patch
"@checkstack/usage-reporting-backend": patch
"@checkstack/auth-ldap-backend": patch
"@checkstack/auth-saml-backend": patch
"@checkstack/integration-jira-backend": patch
"@checkstack/integration-teams-backend": patch
"@checkstack/integration-webex-backend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/tracestream-frontend": patch
"@checkstack/scripts": patch
---

Migrate scheduled jobs, queue workers, user cleanup, cross-plugin clients, not-found errors and signal scope to the new plugin helpers. Persisted queue, group, job and signal ids are unchanged.
