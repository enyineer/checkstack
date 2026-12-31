---
"@checkstack/frontend-api": minor
"@checkstack/ui": minor
"@checkstack/ai-frontend": patch
"@checkstack/anomaly-frontend": patch
"@checkstack/auth-frontend": patch
"@checkstack/automation-frontend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/dependency-frontend": patch
"@checkstack/embed-frontend": patch
"@checkstack/gitops-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/incident-frontend": patch
"@checkstack/integration-frontend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/navigation-frontend": patch
"@checkstack/notification-frontend": patch
"@checkstack/oncall-frontend": patch
"@checkstack/outbound-proxy-frontend": patch
"@checkstack/problems-frontend": patch
"@checkstack/queue-frontend": patch
"@checkstack/script-packages-frontend": patch
"@checkstack/secrets-frontend": patch
"@checkstack/status-page-frontend": patch
"@checkstack/storage-frontend": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/tracestream-frontend": patch
"@checkstack/voice-frontend": patch
---

An open editor stays on the page when a background refresh fails, for example while the server restarts. It was replaced by an error before, and what you had typed was lost. The same holds for the settings of a system and of a log, metric or trace stream, for a half-written update of an incident or maintenance, for a secret you are replacing, and for a dependency you are editing. The page says that what it shows could not be refreshed and offers to try again.

What you type in the settings of a system or in your profile while a save is running stays an unsaved edit. It was thrown away or shown as saved before.

Plugins: set `keepOnError: true` next to `gcTime: 0` on a read that seeds a form. `useEditorForm` does it for you. The failure of the last refresh stands in `refreshError` of the ready read. `QueryBoundary` shows it; elsewhere use the new `RefreshFailedNotice` of `@checkstack/ui`.
