---
"@checkstack/incident-common": minor
"@checkstack/incident-backend": patch
"@checkstack/integration-jira-backend": patch
"@checkstack/integration-webhook-backend": patch
---

Label the fixed-choice fields of incident, Jira and webhook automation configs.

The incident severity and status pickers (create, add update, update status), the Jira label match, changed field, status category and connection auth mode, and the webhook method, content type and authentication now show readable labels in the automation editor and in the JSON Schema agents read (`x-enum-labels`). Stored values do not change. `@checkstack/incident-common` exports `INCIDENT_SEVERITIES`, `INCIDENT_STATUSES`, `INCIDENT_SEVERITY_OPTION_LABELS` and `INCIDENT_STATUS_LABELS`.
