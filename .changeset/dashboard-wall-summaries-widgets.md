---
"@checkstack/dashboards-common": minor
"@checkstack/dashboards-backend": minor
"@checkstack/dashboards-frontend": minor
"@checkstack/logstream-common": minor
"@checkstack/logstream-backend": minor
"@checkstack/logstream-frontend": patch
"@checkstack/tracestream-common": minor
"@checkstack/tracestream-backend": minor
"@checkstack/tracestream-frontend": patch
"@checkstack/maintenance-backend": minor
"@checkstack/announcement-backend": minor
---

Dashboard wall links now show log panels, trace panels and the data widgets.

- Logs and traces: `logstream.logs` and `tracestream.traces` contribute snapshot readers that serve SUMMARY data only (severity volume, ranked pattern volume without pattern text, throughput, errors, error rate, latency, and a trace list grouped by service and operation). A wall never receives a log line, an attribute, a span attribute, a trace id or pattern text. A summary tile carries a visible label, and a log-lines panel is drawn as a time series. The reader gates the stream with the link creator's `read` rule or team grant first.
- Widgets: `dashboardWidgetSnapshotExtensionPoint` lets a plugin serve a widget panel as frames drawn by a built-in visualization. `dashboard.system-health` (dashboards), `maintenance.dashboard.upcoming` and `announcement.dashboard.cards` have readers; `dashboard.welcome` and `dashboard.recent-activity` stay "Not available on wall screens" with a specific reason.
- Layout: the wall follows the stored grid (30 px rows), sizes auto-height widgets to the rows they were served, scales a tall dashboard to fit the screen and hides scrollbars.
- The pure frame mapping of both data sources moved into `logstream-common` / `tracestream-common` (`dashboard-frames.ts`) so the signed-in panel and the wall share it.
- Not breaking relative to 0.x (new in 1.0): `WallPanelSnapshot.widget` is now a union (`ok`, `unsupported`, `restricted`, `error`) instead of `{ status: "unsupported" }`, and an `ok` query state may carry `summary`. `DashboardWallViewDeps` gains `widgetSnapshotReader` and `widgetUnsupportedMessage`.
