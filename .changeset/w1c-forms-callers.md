---
"@checkstack/ai-frontend": patch
"@checkstack/anomaly-frontend": patch
"@checkstack/auth-frontend": patch
"@checkstack/auth-ldap-backend": patch
"@checkstack/auth-saml-backend": patch
"@checkstack/automation-frontend": patch
"@checkstack/cache-frontend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/dependency-backend": patch
"@checkstack/frontend": patch
"@checkstack/gitops-frontend": patch
"@checkstack/healthcheck-browser-frontend": patch
"@checkstack/healthcheck-dns-backend": patch
"@checkstack/healthcheck-domain-backend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/healthcheck-http-frontend": patch
"@checkstack/healthcheck-mysql-backend": patch
"@checkstack/healthcheck-postgres-backend": patch
"@checkstack/healthcheck-ssh-backend": patch
"@checkstack/incident-frontend": patch
"@checkstack/integration-frontend": patch
"@checkstack/integration-jira-backend": patch
"@checkstack/integration-teams-backend": patch
"@checkstack/k8s-events-common": patch
"@checkstack/logstream-frontend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/notification-backstage-backend": patch
"@checkstack/notification-discord-backend": patch
"@checkstack/notification-frontend": patch
"@checkstack/notification-slack-backend": patch
"@checkstack/notification-telegram-backend": patch
"@checkstack/notification-webhook-backend": patch
"@checkstack/oncall-frontend": patch
"@checkstack/outbound-proxy-frontend": patch
"@checkstack/pluginmanager-frontend": patch
"@checkstack/queue-bullmq-backend": patch
"@checkstack/queue-frontend": patch
"@checkstack/secrets-frontend": patch
"@checkstack/settings-frontend": patch
"@checkstack/slo-frontend": patch
"@checkstack/status-page-frontend": patch
"@checkstack/storage-frontend": patch
"@checkstack/storage-s3-backend": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/tracestream-backend": patch
"@checkstack/tracestream-frontend": patch
"@checkstack/triage-frontend": patch
"@checkstack/voice-frontend": patch
"@checkstack/voice-twilio-backend": patch
---

Forms and editors say what they need and leave your data alone.

- After a failed save every empty field says what to enter or choose, and the save bar names the first one and goes there. Before that nothing is red.
- Opening a record no longer shows it as changed, and nothing is written until you save. This also covers records that were saved before a setting existed.
- A field that may stay empty shows "Optional" after its label, once, in the same way everywhere.
- Sign-in, registration, password and profile forms report a missing or wrong value in red text under the field, not in the browser's own message.
