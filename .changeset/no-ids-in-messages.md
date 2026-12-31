---
"@checkstack/ai-backend": patch
"@checkstack/anomaly-backend": patch
"@checkstack/auth-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/automation-backend-api": patch
"@checkstack/backend-api": patch
"@checkstack/catalog-backend": patch
"@checkstack/common": minor
"@checkstack/dashboards-backend": patch
"@checkstack/dependency-backend": patch
"@checkstack/dependency-common": minor
"@checkstack/dependency-frontend": patch
"@checkstack/gitops-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/integration-backend": patch
"@checkstack/integration-jira-backend": patch
"@checkstack/integration-teams-backend": patch
"@checkstack/integration-webex-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/oncall-backend": patch
"@checkstack/oncall-goalert-backend": patch
"@checkstack/problems-backend": patch
"@checkstack/satellite": patch
"@checkstack/satellite-backend": patch
"@checkstack/slo-backend": patch
"@checkstack/status-page-backend": patch
"@checkstack/telemetry-backend-api": patch
"@checkstack/tracestream-backend": patch
"@checkstack/voice-backend": patch
"@checkstack/voice-twilio-backend": patch
---

Messages no longer show a record's id. Errors, dry-run summaries and confirm cards say the record's name where it is at hand, and else say it without the id ("This system no longer exists."). The id stays in the error's `data` or `cause` and in log lines.

- `notFound({ what, id })` now reads "This <what> no longer exists." and carries `data: { id }`.
- A dependency that would close a circle reports the systems as `data.systemIds` (`DependencyCycleErrorDataSchema`) instead of inside the message.
- A maintenance window that an automation creates without a title is named after its system.
- New: `noLongerExistsText({ thing })` in `@checkstack/common`.
