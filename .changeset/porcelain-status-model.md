---
"@checkstack/common": minor
"@checkstack/catalog-common": minor
"@checkstack/healthcheck-common": minor
"@checkstack/status-page-common": minor
"@checkstack/incident-common": minor
"@checkstack/maintenance-common": minor
"@checkstack/anomaly-common": minor
"@checkstack/dependency-common": minor
"@checkstack/slo-common": minor
"@checkstack/logstream-common": minor
"@checkstack/metricstream-common": minor
"@checkstack/tracestream-common": minor
"@checkstack/telemetry-common": minor
"@checkstack/automation-common": minor
"@checkstack/gitops-common": minor
"@checkstack/satellite-common": minor
"@checkstack/queue-common": minor
"@checkstack/integration-common": minor
"@checkstack/notification-common": minor
"@checkstack/script-packages-common": minor
"@checkstack/pluginmanager-common": minor
"@checkstack/announcement-common": minor
"@checkstack/dashboards-common": minor
"@checkstack/ai-backend": minor
"@checkstack/slo-frontend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/tracestream-frontend": patch
---

Add the Porcelain status model: one shared `StatusKind` vocabulary
(`up`, `degraded`, `down`, `maintenance`, `nodata`, `paused`) with
`worstStatus` (rank down > degraded > nodata > maintenance > paused > up),
`STATUS_WORD` and `isProblemStatus` in `@checkstack/common`.

Every domain `*-common` package now exports pure, exhaustive mappers from its
own vocabulary onto the shared model (for example `healthStatusToKind`,
`incidentSeverityToKind`, `logEventToKind`, `metricEventToKind`,
`sloTierToKind`, `dashboardStatusToKind`). A minor incident maps to the
neutral (no glyph) state, a log error spike maps to `degraded` and a failing
metric scrape maps to `down`.

`SystemSignal` gains an optional `status` field, set by every built-in
contributor and surfaced by the `system.issues` AI tool. `classifySloStatus`
and `SloStatusTier` moved to `@checkstack/slo-common` (still re-exported from
the SLO frontend).

Upgrade notes (not a breaking change to any package API):
- log and trace error-spike system signals now use the `warn` tone (status `degraded`) instead of `error`, so they no longer render as an outage.
