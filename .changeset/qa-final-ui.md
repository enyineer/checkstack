---
"@checkstack/ai-frontend": minor
"@checkstack/anomaly-common": minor
"@checkstack/auth-frontend": minor
"@checkstack/automation-frontend": minor
"@checkstack/catalog-frontend": minor
"@checkstack/common": minor
"@checkstack/dashboards-common": minor
"@checkstack/dashboards-frontend": minor
"@checkstack/frontend": minor
"@checkstack/frontend-api": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-frontend": minor
"@checkstack/incident-frontend": minor
"@checkstack/logstream-frontend": minor
"@checkstack/metricstream-frontend": minor
"@checkstack/notification-frontend": minor
"@checkstack/oncall-frontend": minor
"@checkstack/satellite-frontend": minor
"@checkstack/script-packages-frontend": minor
"@checkstack/secrets-frontend": minor
"@checkstack/slo-common": minor
"@checkstack/status-page-backend-api": minor
"@checkstack/storage-frontend": minor
"@checkstack/telemetry-common": minor
"@checkstack/telemetry-frontend": minor
"@checkstack/tips-frontend": minor
"@checkstack/triage-frontend": minor
"@checkstack/ui": minor
"@checkstack/voice-frontend": minor
"@checkstack/healthcheck-browser-frontend": minor
"Checkstackcontributors": minor
"@checkstack/healthcheck-http-frontend": minor
"Checkstackcontributors": minor
---

Final pre-1.0 UI QA sweep. Dialog footers use the shared `DialogCancel`; the health check and satellite lists keep one visible action and move the rest into a row menu; percentage charts are capped at 100; detail pages that cannot find their record name what is missing; the system health status-page widget now publishes its public system labels (`defineWidgetType` accepts and forwards `publicSystemLabels`).

Shared components: one clock convention everywhere (a 12-hour clock has no leading zero and a screen never mixes 12h and 24h; new `formatClockTime` and `formatWeekdayDateTime`), a date-only mode for `DateTimePicker`, `AccessDenied` with a clearer title and a way back to Home, a single-item breadcrumb trail is hidden, the save bar of a settings page built on the create kit reads "No changes" until something changes, the connector enable switch sits on the right, key-value rows stack on phones, sheet close buttons show a focus ring only on keyboard focus, and the Explore and Monitors hubs describe each card. `SettingsForm` no longer claims a never-saved secret is stored (new optional `storedSecretFields`).

BREAKING CHANGES: `SettingsForm` shows a secret as stored only when it is listed in the new `storedSecretFields` prop; callers that relied on every secret reading as stored must pass the stored keys.
