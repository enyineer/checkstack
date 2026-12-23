---
title: Dashboard wall snapshots
description: The server-side snapshot contract behind dashboard wall links - the triage wall-view extension point, the dashboards provider and how a data source contributes a snapshot reader.
---

A dashboard wall link shows one dashboard on an anonymous TV. Dashboard panels normally fetch their data in the browser through each data source's own RPCs, which an anonymous page cannot call. The snapshot contract moves that read to the server: the data source plugin contributes a **snapshot reader**, and the dashboards plugin resolves every panel with it **as the link's creator**.

## Architecture

Extension points keep dependencies pointing from the specific plugin to the general one (see [dependencies](/checkstack/developer-guide/architecture/packages-vs-plugins/)):

| Layer | Package | Owns |
| --- | --- | --- |
| Platform | `@checkstack/triage-backend-api` | `triageWallViewExtensionPoint`: a provider per wall-link view (`dashboards.dashboard`). Triage owns the token, expiry, rate limits and the anonymous endpoint, and imports no domain plugin. |
| Domain | `@checkstack/dashboards-backend` (the contract lives in `@checkstack/dashboards-backend-api`) | `dashboardBlockExtensionPoint`: one `register` call per data source or widget (`kind: "dataSource"` or `"widget"`), with its optional `snapshot` reader. Registers the `dashboard` view provider with triage. |
| Domain | `healthcheck-backend`, `slo-backend`, `metricstream-backend`, `logstream-backend`, `tracestream-backend` | One reader per data source, registered next to the data source spec. |
| Domain | `maintenance-backend`, `announcement-backend` | One reader per widget they own (`maintenance.dashboard.upcoming`, `announcement.dashboard.cards`). |

The frame mapping (query plus API response to a `DataFrame`) lives in the data source's `*-common` package, so a signed-in panel and a wall panel draw the same thing.

## Contribute a snapshot reader

```ts
import {
  dashboardBlockExtensionPoint,
  type DashboardSnapshotReader,
} from "@checkstack/dashboards-backend-api";
import {
  MyApi,
  myAccess,
  myDataSourceSpec,
  buildMyFrame,
  type MyQuery,
} from "@checkstack/my-common";

export const mySnapshotReader: DashboardSnapshotReader<MyQuery> = {
  async read({ query, timeRange, gate, rpcClient }) {
    // Narrow the ids the query names to what the creator may read.
    const allowed = await gate({
      accessRule: myAccess.widget.read,
      resourceType: "my.widget",
      ids: [query.widgetId],
    });
    if (!allowed.includes(query.widgetId)) return { status: "restricted" };

    // Then read with trusted access.
    const data = await rpcClient.forPlugin(MyApi).getSeries({
      widgetId: query.widgetId,
      from: timeRange.from,
      to: timeRange.to,
    });
    return { status: "ok", frames: [buildMyFrame({ data })] };
  },
};

// In the plugin's init: the reader is the data source's `snapshot`, so the
// data source and its wall-screen reader register once.
env
  .getExtensionPoint(dashboardBlockExtensionPoint)
  .register({ kind: "dataSource", ...myDataSourceSpec, snapshot: mySnapshotReader });
```

The read arguments:

| Argument | Meaning |
| --- | --- |
| `query` | The panel query, migrated to the current version of the data source's `query` and parsed with its schema. |
| `systemId` | The catalog system the query reads (its own, else the dashboard's). The dashboards plugin has already checked that the creator can read it. |
| `timeRange` | The dashboard's range resolved at a quantized `now`, so every pod asks for the same window. |
| `maxDataPoints` | The points a wall panel can use (300). |
| `gate` | Narrows ids by the creator's global rule or team grants. **Call it for every id the query names that a system check does not cover** (a stream, a check configuration, an objective). |
| `readIssues` | Triage's issue groups for the given systems, read **as the link's creator**: every source is gated by the creator's own rules and team grants (the same gate as a signed-in `getIssues`). **Use it, never `rpcClient`, for a system's issue verdict**: a trusted read sees every source, so an issue the creator may not read would shape a status shown on an anonymous screen. The `healthcheck.status` reader resolves its "System" row this way, and names only the kind of the top issue ("Open incident") in the row's detail, never its title. |
| `rpcClient` | The trusted service client. Its reads are not filtered by the creator, so gate first. |

A data source without a reader renders as a "Not available on wall screens" tile. Nothing is exposed implicitly.

## Summary readers: logs and traces

A wall screen is anonymous, so a stream reader returns **summary data only**: counts, severity mix, rates, error ratios, ranked names with counts and time-bucketed series. It never returns a raw log line, an attribute, a span attribute, a trace id or the text of a log pattern. The reader may set `summary` on its `ok` result; the wall prints it under the tile as a visible label.

```ts
const summary = buildLogsWallSummary({ query, severityPoints, patternPoints });
return {
  status: "ok",
  frames: summary.frames,
  ...(summary.summary ? { summary: summary.summary } : {}),
};
```

| Data source and mode | Wall form | Read |
| --- | --- | --- |
| `logstream.logs` `volume` | Severity volume series (as signed in). | `getSeverityBuckets` |
| `logstream.logs` `events` (a table of lines) | Severity volume series, labeled as a summary. The text filter cannot narrow a count and is not applied. | `getSeverityBuckets` |
| `logstream.logs` `patterns` | Ranked series `Pattern 1..N` (the template is a masked log line, so it is never served). | `getPatternBuckets` |
| `tracestream.traces` `throughput`, `errors`, `errorRate`, `latency` | Aggregate series (as signed in). | `getOpBuckets` |
| `tracestream.traces` `traces` (a table of trace ids) | Table grouped by service and operation: traces, errors, average and maximum duration, status. No ids or times. | `searchTraces`, aggregated in the reader |

Readers never call `searchEvents`, `listPatterns`, `getTrace` or any other endpoint that returns content. The pure mapping lives in `logstream-common` (`dashboard-frames.ts`) and `tracestream-common` (`dashboard-frames.ts`) so the signed-in panel and the wall share it. A reader gates the stream with the creator's `logstream.stream.read` or `tracestream.stream.read` rule (global or a team grant on that stream) before it reads anything.

The wall draws a summary with the built-in visualization that matches the frames: a log-lines panel (`dashboards.logs`) becomes a time series, a trace-id table stays a table.

## Widget readers

A widget panel (a `DashboardSlot` section) fetches in the browser as the viewing user, so a widget that can be expressed as data contributes a **widget snapshot reader**. It answers frames and the built-in visualization that draws them:

```ts
import {
  dashboardBlockExtensionPoint,
  type DashboardWidgetSnapshotReader,
} from "@checkstack/dashboards-backend-api";

export const myWidgetReader: DashboardWidgetSnapshotReader = {
  async read({ gate, readableSystemIds, readIssues, rpcClient }) {
    // Narrow what the creator may read, then read with trusted access.
    const systemIds = await readableSystemIds(candidateSystemIds);
    return {
      status: "ok",
      visualization: "dashboards.table",
      title: "My widget",
      frames: [buildTableFrame({ systemIds })],
    };
  },
};

env.getExtensionPoint(dashboardBlockExtensionPoint).register({
  kind: "widget",
  ...defineDashboardWidgetSpec({
    plugin: pluginMetadata,
    id: "dashboard.widget", // stored as "my.dashboard.widget"
    title: "My widget",
    description: "What the widget shows.",
    defaultSize: { w: 24, h: 6 },
  }),
  snapshot: myWidgetReader,
});
```

The widget runs under the same rules as a query: resolved as the creator, 8 second timeout, shared cache (30 s), bounded frames, and `restricted` is never cached. Narrow every system with `readableSystemIds` and every other resource with `gate` before reading with the trusted client; a trusted read can return things the creator may not see. For issue verdicts use `readIssues` (the creator-bound triage read), never `rpcClient`.

| Widget | Reader | Wall form |
| --- | --- | --- |
| `dashboard.system-health` | `dashboards-backend` | Status list of the readable systems that need attention (status and issue count, no issue text) with the counts in the tile title. Issues are read with `readIssues`, so a source the creator cannot read never shapes a status. |
| `maintenance.dashboard.upcoming` | `maintenance-backend` | Table of the next scheduled windows the creator may read and the systems they may read. |
| `announcement.dashboard.cards` | `announcement-backend` | Table of the active dashboard announcements the creator sees (visible to everyone or to signed-in users): title, severity and message, as the in-app card. Resolved by listing all announcements and applying active, schedule and display mode, because the trusted client is anonymous. |
| `dashboard.welcome` | none | Personal tips, queue alert and checklist of a signed-in user. |
| `dashboard.recent-activity` | none | A live in-browser feed of check runs with no stored history. |

A widget without a reader shows the reason in `CORE_WIDGET_WALL_NOTES` (core widgets) or the default "loads its data in the browser" message.

## Wall layout

The wall frontend draws the stored layout on the same grid as the app (24 columns, 30 px rows, 8 px gaps), so `h` rows are `h * 30 + (h - 1) * 8` px in both. An `auto`-height widget takes the rows its served table needs (an estimate, because no browser measures it) through the same row-band fitter the app uses; a widget with an empty table takes no space. A layout taller than the screen is scaled down uniformly (never above 1, never below 0.4), every tile clips its overflow and scrollbars are hidden. The pure math is in `core/dashboards-frontend/src/lib/wall-layout.ts`.

## How a read is resolved

`createDashboardWallView` implements the triage provider:

1. **Create.** The principal must be able to view the dashboard (the same decision as the dashboard's own page). A missing dashboard and a hidden one give the same answer.
2. **Read.** The dashboard must still exist and be viewable by the creator. Deleted dashboards revoke the link. A creator who lost access also revokes it, but only while an access-check liveness probe answers, so an outage never revokes links.
3. **Systems.** Every system a query names is narrowed to what the creator can still read. An unreadable system marks that query `restricted` without calling the reader.
4. **Readers.** Panels run six at a time. Each query runs under an 8 second timeout, goes through the shared cache, and its frames are bounded.
5. **Budget.** The result is fitted to 1 MB: panels past the budget in reading order become `omitted` tiles.

The payload (`DashboardWallPayload` in `@checkstack/dashboards-common`) holds the layout with every panel's `queries` stripped, so no stream, system or check ids reach the anonymous page, plus one snapshot per panel:

```ts
type WallQueryState =
  | { status: "ok"; frames: DataFrame[]; truncated: boolean }
  | { status: "unsupported" | "restricted" | "error" | "omitted"; message: string };
```

## Caching and scale

State lives in Postgres (links) and on the shared platform cache (snapshots and the creator verdict). Nothing is pod-local, so every pod answers the same.

- The cache key is `wall-snapshot:<creatorId>:<fingerprint>:<dataSource>:<system>:<queryHash>:<from>:<to>`. The fingerprint is a hash of the creator's access rules, teams and roles, so two links never share data across principals and a creator whose access changed misses the cache.
- The TTL is 30 seconds. A reader failure, a timeout and a `restricted` answer are returned but **never stored**.
- A cache hit skips the reader's own `gate` for up to the TTL. A change to a team grant that does not change the creator's rules, teams or roles is therefore seen within 30 seconds, not instantly.

## Limits

| Constant | Value |
| --- | --- |
| `WALL_MAX_SERIES_PER_FRAME` | 20 |
| `WALL_MAX_POINTS_PER_SERIES` | 300 |
| `WALL_MAX_TABLE_ROWS` | 50 |
| `WALL_MAX_LOG_ENTRIES` | 50 (a safety cap: the built-in readers serve no log entries, and attributes are never served) |
| `WALL_MAX_TEXT_CHARS` | 300 |
| `WALL_MAX_SNAPSHOT_BYTES` | 1,000,000 |
| `WALL_READER_TIMEOUT_MS` | 8000 |

## Authorization and tests

The decision is handler-enforced, so it is pinned by behavioural tests in `core/dashboards-backend/src/wall-view.test.ts` for each principal: a creator who can view, a creator who lost access (with the probe alive and down), a deleted dashboard, an unreadable system, no reader and a widget panel. Add a test like `dashboard-snapshot-readers.test.ts` for your reader: denied ids give `restricted` and no read.

## Frontend

`@checkstack/triage-common` exports two slots the wall-link pages fill:

- `WallLinkViewSlot`: a view's label, its target picker for the create dialog, and the component that renders the view on the anonymous page. The dashboards plugin fills it for `dashboard` (`DashboardWallView`: dark, no chrome, the layout on a CSS grid and the snapshot frames drawn by the registered visualizations).
- `WallLinkEnvironmentPickerSlot`: the Home link's environment picker. The catalog fills it, because triage cannot import environments.
