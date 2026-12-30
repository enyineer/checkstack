---
"@checkstack/ai-backend": patch
"@checkstack/ai-common": minor
"@checkstack/announcement-common": patch
"@checkstack/anomaly-common": patch
"@checkstack/auth-common": patch
"@checkstack/automation-common": patch
"@checkstack/backstage-common": patch
"@checkstack/catalog-common": patch
"@checkstack/common": minor
"@checkstack/dependency-common": patch
"@checkstack/gitops-common": patch
"@checkstack/healthcheck-common": patch
"@checkstack/incident-backend": patch
"@checkstack/incident-common": patch
"@checkstack/integration-common": patch
"@checkstack/logstream-common": patch
"@checkstack/maintenance-common": patch
"@checkstack/navigation-common": patch
"@checkstack/notification-common": patch
"@checkstack/oncall-common": patch
"@checkstack/outbound-proxy-common": patch
"@checkstack/problems-common": patch
"@checkstack/satellite-common": patch
"@checkstack/status-page-common": patch
"@checkstack/telemetry-common": patch
"@checkstack/triage-common": patch
"@checkstack/voice-common": patch
---

The assistant's confirm cards name records instead of showing their ids. This covers every write tool: a missing record, or one you may not read, reads "Unknown <thing>". Incidents are named by reference and title, also in pickers and team grants.

A plugin can declare `ai.names` on a write procedure for id fields the platform cannot name by itself.
