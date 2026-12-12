---
"@checkstack/anomaly-backend": minor
"@checkstack/anomaly-common": minor
"@checkstack/anomaly-frontend": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-credential-backend": minor
"@checkstack/auth-saml-backend": minor
"@checkstack/automation-backend": minor
"@checkstack/automation-common": minor
"@checkstack/automation-frontend": minor
"@checkstack/backend-api": minor
"@checkstack/cache-common": minor
"@checkstack/cache-redis-backend": minor
"@checkstack/catalog-backend": minor
"@checkstack/collector-hardware-backend": minor
"@checkstack/command-common": minor
"@checkstack/dependency-backend": minor
"@checkstack/dependency-common": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-container-backend": minor
"@checkstack/healthcheck-dns-backend": minor
"@checkstack/healthcheck-frontend": minor
"@checkstack/healthcheck-grpc-backend": minor
"@checkstack/healthcheck-http-backend": minor
"@checkstack/healthcheck-jenkins-backend": minor
"@checkstack/healthcheck-mysql-backend": minor
"@checkstack/healthcheck-ping-backend": minor
"@checkstack/healthcheck-postgres-backend": minor
"@checkstack/healthcheck-rcon-backend": minor
"@checkstack/healthcheck-redis-backend": minor
"@checkstack/healthcheck-script-backend": minor
"@checkstack/healthcheck-snmp-backend": minor
"@checkstack/healthcheck-ssh-backend": minor
"@checkstack/healthcheck-tcp-backend": minor
"@checkstack/healthcheck-tls-backend": minor
"@checkstack/incident-backend": minor
"@checkstack/integration-jira-backend": minor
"@checkstack/integration-script-backend": minor
"@checkstack/integration-teams-backend": minor
"@checkstack/integration-webex-backend": minor
"@checkstack/integration-webhook-backend": minor
"@checkstack/logstream-backend": minor
"@checkstack/maintenance-backend": minor
"@checkstack/metricstream-backend": minor
"@checkstack/notification-backend": minor
"@checkstack/notification-discord-backend": minor
"@checkstack/notification-slack-backend": minor
"@checkstack/notification-teams-backend": minor
"@checkstack/notification-webex-backend": minor
"@checkstack/queue-common": minor
"@checkstack/satellite-backend": minor
"@checkstack/slo-backend": minor
"@checkstack/status-page-frontend": minor
"@checkstack/tracestream-backend": minor
"@checkstack/ui": minor
"@checkstack/ai-backend": patch
---

Sentence-case the backend-registered display names that users see: automation trigger, action and event names ("Create incident", "System created"), health-check strategy, collector and chart metric names ("Avg response time"), access-rule descriptions, notification group titles and email action labels. The fallback label for an unannotated collector field is sentence case too. The public status page hero and status rows show the status as glyph plus word instead of a coloured stripe or tinted fill. A new unit test (`scripts/check-display-name-case.test.ts`) fails when a backend registers a Title Case display name.

Upgrade notes (not a breaking change to any package API):
- display text only; ids, keys and stored values are unchanged. Anything that matches on the old display text (for example automation action names such as "Create Incident", collector names or chart labels) must use the sentence-case text.
