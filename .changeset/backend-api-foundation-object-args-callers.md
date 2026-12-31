---
"@checkstack/announcement-backend": patch
"@checkstack/anomaly-backend": patch
"@checkstack/api-docs-backend": patch
"@checkstack/auth-backend": patch
"@checkstack/auth-common": patch
"@checkstack/automation-backend": patch
"@checkstack/backstage-backend": patch
"@checkstack/catalog-backend": patch
"@checkstack/catalog-backend-api": patch
"@checkstack/command-backend": patch
"@checkstack/dashboards-backend": patch
"@checkstack/dependency-backend": patch
"@checkstack/gitops-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-script-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/integration-frontend": patch
"@checkstack/integration-jira-backend": patch
"@checkstack/integration-webhook-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/navigation-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/oncall-backend": patch
"@checkstack/outbound-proxy-common": patch
"@checkstack/problems-backend": patch
"@checkstack/queue-backend": patch
"@checkstack/satellite-backend": patch
"@checkstack/script-packages-backend": patch
"@checkstack/secrets-backend": patch
"@checkstack/secrets-backend-vault": patch
"@checkstack/slo-backend": patch
"@checkstack/status-page-backend": patch
"@checkstack/storage-backend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/tips-backend": patch
"@checkstack/tracestream-backend": patch
"@checkstack/tracestream-common": patch
"@checkstack/triage-backend": patch
"@checkstack/updates-backend": patch
"@checkstack/voice-backend": patch
---

Migrate to the typed-object foundation helpers (`emitHook`, `onHook`, `eventBus`, `signalService`, `notFound`, `withScopedTransaction`, `rpcClientAs`, `withConfigMeta`, worker `enqueue`/`handler`) and the bound `coreServices.eventBus`; integration frontends no longer read `hasConnectionSchema`.
