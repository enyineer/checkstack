---
"@checkstack/ai-backend": patch
"@checkstack/announcement-backend": patch
"@checkstack/anomaly-backend": patch
"@checkstack/api-docs-backend": patch
"@checkstack/auth-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/cache-backend": patch
"@checkstack/catalog-backend": patch
"@checkstack/dashboards-backend": patch
"@checkstack/dependency-backend": patch
"@checkstack/gitops-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/integration-backend": patch
"@checkstack/integration-jira-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/navigation-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/queue-backend": patch
"@checkstack/satellite-backend": patch
"@checkstack/script-packages-backend": patch
"@checkstack/secrets-backend": patch
"@checkstack/slo-backend": patch
"@checkstack/status-page-backend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/tracestream-backend": patch
"@checkstack/triage-backend": patch
"@checkstack/usage-reporting-backend": patch
"@checkstack/integration-teams-backend": patch
"@checkstack/integration-webex-backend": patch
"@checkstack/backend": patch
"@checkstack/scripts": patch
---

Register resources with `env.registerResource`: the access rules, the resource resolver and the inheritance edge are declared together, and the read rule id of a resolver is derived instead of repeated. No behaviour change; persisted rule ids, resource types and grants are identical. Catalog group and environment resolvers now also carry a read rule id.
