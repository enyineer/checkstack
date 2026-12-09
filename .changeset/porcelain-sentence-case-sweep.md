---
"@checkstack/about-frontend": minor
"@checkstack/announcement-backend": minor
"@checkstack/anomaly-frontend": minor
"@checkstack/api-docs-frontend": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
"@checkstack/automation-backend": minor
"@checkstack/automation-frontend": minor
"@checkstack/catalog-backend": minor
"@checkstack/catalog-frontend": minor
"@checkstack/command-backend": minor
"@checkstack/command-frontend": minor
"@checkstack/dashboard-frontend": minor
"@checkstack/dependency-backend": minor
"@checkstack/dependency-frontend": minor
"@checkstack/gitops-frontend": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-frontend": minor
"@checkstack/incident-backend": minor
"@checkstack/incident-frontend": minor
"@checkstack/integration-backend": minor
"@checkstack/logstream-backend": minor
"@checkstack/logstream-frontend": minor
"@checkstack/maintenance-backend": minor
"@checkstack/maintenance-frontend": minor
"@checkstack/metricstream-backend": minor
"@checkstack/metricstream-frontend": minor
"@checkstack/navigation-frontend": minor
"@checkstack/notification-backend": minor
"@checkstack/notification-frontend": minor
"@checkstack/queue-frontend": minor
"@checkstack/satellite-frontend": minor
"@checkstack/script-packages-backend": minor
"@checkstack/slo-frontend": minor
"@checkstack/status-page-frontend": minor
"@checkstack/theme-frontend": minor
"@checkstack/tracestream-backend": minor
"@checkstack/tracestream-frontend": minor
"@checkstack/ui": minor
"@checkstack/ai-backend": patch
---

Sentence-case the remaining Title Case UI labels (dialog titles, buttons, form labels, card titles, assertion operators, command palette titles, notification action labels, health-check strategy names for log, metric and trace streams) and update the docs, e2e specs and unit tests that match on them. The Satellites settings section is titled "Satellites" instead of "Fleet". Check-location wording is consistent ("location", not "vantage point"). The status-model docs list the values that stay neutral (plugin runtime and core, queue pending, audit moderate and low, announcement scheduled and expired, info and monitoring). The leftover grey-stripe comments are removed.

BREAKING CHANGES:
- `@checkstack/ui` no longer exports `neutralToneStyle` (it was unused and carried the grey `bg-border` accent stripe class). The health-check strategy display names are now "Log stream", "Metric stream" and "Trace stream".
