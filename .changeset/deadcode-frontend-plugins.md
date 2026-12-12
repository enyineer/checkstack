---
"@checkstack/about-frontend": patch
"@checkstack/ai-frontend": patch
"@checkstack/announcement-frontend": patch
"@checkstack/anomaly-frontend": patch
"@checkstack/api-docs-frontend": patch
"@checkstack/auth-frontend": patch
"@checkstack/automation-frontend": patch
"@checkstack/cache-frontend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/dashboard-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/dependency-frontend": patch
"@checkstack/frontend": patch
"@checkstack/gitops-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/incident-frontend": patch
"@checkstack/integration-frontend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/navigation-frontend": patch
"@checkstack/notification-frontend": patch
"@checkstack/problems-frontend": patch
"@checkstack/queue-frontend": patch
"@checkstack/satellite-frontend": patch
"@checkstack/script-packages-frontend": patch
"@checkstack/secrets-frontend": patch
"@checkstack/slo-frontend": patch
"@checkstack/status-page-frontend": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/test-utils-frontend": patch
"@checkstack/theme-frontend": patch
"@checkstack/tips-frontend": patch
"@checkstack/tracestream-frontend": patch
"@checkstack/triage-frontend": patch
---

Remove dead frontend code and unused dependencies, and move the hand-rolled system pickers to `ResourcePicker`.

- Helpers and components only tests or stories used are deleted, along with about 90 unused package dependencies.
- `variant="outline"` buttons use `variant="secondary"`.
- Stream system links, the status page environment filter, the wall-link system and team pickers and the automation state-entity picker are searchable `ResourcePicker`s. Stream links offer only the systems you may link, searched on the server.
- Every global-only or type-scoped read goes through `useGatedQuery`, so a team-scoped user no longer triggers a request that always returns 403 (automation editor registries and templates, status page widget types, secrets, platform notification defaults, trace stream picker, dashboards, telemetry source types and bindable streams).
