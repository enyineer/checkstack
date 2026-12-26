---
"@checkstack/telemetry-common": minor
"@checkstack/telemetry-frontend": minor
"@checkstack/logstream-frontend": minor
"@checkstack/metricstream-frontend": minor
"@checkstack/tracestream-common": minor
"@checkstack/tracestream-frontend": minor
---

Add the Signals explorer at Explore > Signals (`/signals`, `/signals/:kind`): logs, metrics and traces across every stream you can read, with filter chips (system, stream, level, text, pattern, trace, service, status, metric) kept in the URL and an "Open as query" button that opens the view as a dashboard query.

- telemetry-common: `SignalsExplorerTabSlot` (the tab contract), the URL codec `readSignalsFilters` / `writeSignalsFilters` / `buildSignalsHref`, and the `telemetry.signals` / `telemetry.signalsKind` routes.
- telemetry-frontend: the explorer page and the shared `SignalsScopeNotice`.
- logstream, metricstream and tracestream frontends: the Logs, Metrics and Traces tabs, and stream counts on the Explore landing card.
- tracestream-common: `buildSignalsTraceHref`.

Upgrade notes (not a breaking change to any package API):
- "View trace" links (log lines, health-check runs, metric exemplars) now open the trace in Explore > Signals over a window around the trace instead of the trace stream's page, and the trace view's correlated-logs link ("Open in Signals") opens the Signals Logs tab instead of the log stream's Explore tab. `buildViewTraceHref` still targets the stream page.
