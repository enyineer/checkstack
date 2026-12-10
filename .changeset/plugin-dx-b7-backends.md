---
"@checkstack/anomaly-backend": patch
"@checkstack/auth-backend": patch
"@checkstack/backend": patch
"@checkstack/catalog-backend": patch
"@checkstack/dashboards-backend": patch
"@checkstack/dependency-backend": patch
"@checkstack/gitops-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/incident-common": patch
"@checkstack/integration-jira-backend": patch
"@checkstack/integration-script-backend": patch
"@checkstack/integration-teams-backend": patch
"@checkstack/integration-webex-backend": patch
"@checkstack/integration-webhook-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/satellite-backend": patch
"@checkstack/script-packages-backend": patch
"@checkstack/script-packages-common": patch
"@checkstack/secrets-backend": patch
"@checkstack/secrets-common": patch
"@checkstack/signal-backend": patch
"@checkstack/slo-backend": patch
"@checkstack/status-page-backend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/tracestream-backend": patch
---

Migrated to `defineHook`, branded artifact and entity ids, entity-driven triggers, `meta.gitops` and GitOps kinds registered in `register()`. gitops-backend provides the lock service the RPC pipeline enforces. No persisted id, trigger, tool name or migration changed.
