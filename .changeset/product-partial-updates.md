---
"@checkstack/common": major
"@checkstack/backend-api": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-common": minor
"@checkstack/status-page-backend": minor
"@checkstack/status-page-common": minor
"@checkstack/script-packages-backend": minor
"@checkstack/script-packages-common": minor
"@checkstack/notification-backend": minor
"@checkstack/notification-common": minor
"@checkstack/backend": patch
"@checkstack/ai-backend": patch
"@checkstack/ai-common": patch
"@checkstack/anomaly-backend": patch
"@checkstack/anomaly-common": patch
"@checkstack/automation-common": patch
"@checkstack/dashboards-backend": patch
"@checkstack/dashboards-common": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/logstream-backend": patch
"@checkstack/logstream-common": patch
"@checkstack/metricstream-backend": patch
"@checkstack/metricstream-common": patch
"@checkstack/tracestream-backend": patch
"@checkstack/tracestream-common": patch
"@checkstack/oncall-backend": patch
"@checkstack/oncall-common": patch
"@checkstack/queue-backend": patch
"@checkstack/queue-common": patch
"@checkstack/slo-backend": patch
"@checkstack/slo-common": patch
"@checkstack/status-page-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/voice-backend": patch
"@checkstack/voice-common": patch
---

An update changes only the fields it receives.

Changing one setting of a log, metric or trace stream, an SLO, an anomaly rule, a health-check assignment, a status page theme, the script sandbox policy and several other settings through the API, the assistant or a form could reset fields the caller had not sent to their defaults. Every update now leaves an omitted field as it is, at every depth. Stored data is unchanged.

For plugin authors: `partialUpdate(schema)`, `mergePartialUpdate({ schema, current, update })` and `wholeValue(schema)` in `@checkstack/common` build and apply an update input.

BREAKING CHANGES:
- `defineSettings` has no `update` mode any more: the update procedure always merges the fields it receives. Remove `update: "merge"` or `update: "replace"`.
