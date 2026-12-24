---
"@checkstack/automation-backend-api": patch
"@checkstack/catalog-backend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/dependency-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/incident-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/integration-jira-backend": patch
"@checkstack/integration-teams-backend": patch
"@checkstack/integration-webex-backend": patch
"@checkstack/integration-webhook-backend": patch
---

Triggers and steps of automations are described in plain words, and their events and results name the systems, incidents and health checks they are about, so runs show names instead of ids. A system counts an automation as failing when its last run finished with errors.
