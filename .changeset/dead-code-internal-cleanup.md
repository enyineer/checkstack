---
"@checkstack/announcement-backend": patch
"@checkstack/anomaly-backend": patch
"@checkstack/api-docs-backend": patch
"@checkstack/auth-ldap-backend": patch
"@checkstack/auth-saml-backend": patch
"@checkstack/cache-backend": patch
"@checkstack/cache-redis-backend": patch
"@checkstack/dependency-backend": patch
"@checkstack/gitops-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-grpc-backend": patch
"@checkstack/healthcheck-http-backend": patch
"@checkstack/healthcheck-mysql-backend": patch
"@checkstack/healthcheck-postgres-backend": patch
"@checkstack/healthcheck-rcon-backend": patch
"@checkstack/healthcheck-redis-backend": patch
"@checkstack/healthcheck-script-backend": patch
"@checkstack/healthcheck-snmp-backend": patch
"@checkstack/healthcheck-ssh-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/integration-jira-backend": patch
"@checkstack/k8s-events-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/navigation-backend": patch
"@checkstack/queue-backend": patch
"@checkstack/satellite-backend": patch
"@checkstack/secrets-backend": patch
"@checkstack/slo-backend": patch
"@checkstack/status-page-backend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/theme-backend": patch
"@checkstack/tips-backend": patch
"@checkstack/tips-frontend": patch
"@checkstack/tracestream-backend": patch
"@checkstack/triage-backend": patch
"@checkstack/usage-reporting-backend": patch
---

Dead-code cleanup with no public API change: drop package dependencies the package never imports (for example unused `zod`, `hono`, `@orpc/*`, `@checkstack/queue-api` and cross-plugin backend entries), remove internal helpers and type aliases with no caller, and wire previously duplicated literals to their named constants.
