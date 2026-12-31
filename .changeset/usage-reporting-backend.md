---
"@checkstack/catalog-backend": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/incident-backend": minor
"@checkstack/automation-backend": minor
"@checkstack/ai-backend": minor
"@checkstack/dashboards-backend": minor
"@checkstack/status-page-backend": minor
"@checkstack/auth-backend": minor
"@checkstack/backend-api": minor
"@checkstack/backend": minor
"@checkstack/common": patch
"@checkstack/usage-reporting-backend": minor
"@checkstack/usage-reporting-common": minor
---

Contribute opt-in usage reporting metrics (bucketed sizes, health checks by strategy, incidents opened, automation runs, AI tool calls by tool name) through `usageMetricsExtensionPoint`. `backend-api` gains `coreServices.platformInfo` and an unhandled-error listener the backend notifies on genuine 500s; the backend registers the platform info service. Everything is inert unless a platform admin opts in.

State and scale: counters live in Postgres (usage-reporting-backend), written write-behind in batches; one report per cluster per day from a scheduled queue job.

Only first-party identifiers leave the installation: counter keys, gauge labels, page ids and error fingerprints that name a third-party plugin are dropped or folded into `other` / `third_party` / `unknown`, error classes are reduced to an allowlist, and `platformInfo.listLoadedPlugins` now returns both backend and frontend plugin rows (`type`). The report schema is versioned (`usageReportSchemas`) so the ingest Worker keeps accepting older versions, `basic.version`, runtime and infrastructure fields are strictly validated, and the unmeasured `nodes` field is removed. The consent level can no longer be changed by an AI agent.
