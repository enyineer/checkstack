---
title: Dashboard wall snapshots
description: The server-side snapshot contract behind dashboard wall links - the triage wall-view extension point, the dashboards provider and how a data source contributes a snapshot reader.
---

A dashboard wall link shows one dashboard on an anonymous TV. Dashboard panels normally fetch their data in the browser through each data source's own RPCs, which an anonymous page cannot call. The snapshot contract moves that read to the server: the data source plugin contributes a **snapshot reader**, and the dashboards plugin resolves every panel with it **as the link's creator**.

## Architecture

Three extension points keep dependencies pointing from the specific plugin to the general one (see [dependencies](/checkstack/developer-guide/architecture/packages-vs-plugins/)):

| Layer | Package | Owns |
| --- | --- | --- |
| Platform | `@checkstack/triage-backend` | `triageWallViewExtensionPoint`: a provider per wall-link view (`dashboard`). Triage owns the token, expiry, rate limits and the anonymous endpoint, and imports no domain plugin. |
| Platform | `@checkstack/dashboards-backend` | `dashboardSnapshotExtensionPoint`: a reader per data source. Registers the `dashboard` view provider with triage. |
| Domain | `healthcheck-backend`, `slo-backend`, `metricstream-backend` | One reader per data source, registered next to the data source spec. |

The frame mapping (query plus API response to a `DataFrame`) lives in the data source's `*-common` package, so a signed-in panel and a wall panel draw the same thing.

## Contribute a snapshot reader

```ts
import {
  dashboardSnapshotExtensionPoint,
  type DashboardSnapshotReader,
} from "@checkstack/dashboards-backend";
import {
  MyApi,
  myAccess,
  myDataSourceSpec,
  buildMyFrame,
  type MyQuery,
} from "@checkstack/my-common";

export const mySnapshotReader: DashboardSnapshotReader<MyQuery> = {
  dataSourceId: myDataSourceSpec.dataSourceId,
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

// In the plugin's register():
env
  .getExtensionPoint(dashboardSnapshotExtensionPoint)
  .registerSnapshotReader(mySnapshotReader, pluginMetadata);
```

The read arguments:

| Argument | Meaning |
| --- | --- |
| `query` | The panel query, already parsed with the data source's `querySchema`. |
| `systemId` | The catalog system the query reads (its own, else the dashboard's). The dashboards plugin has already checked that the creator can read it. |
| `timeRange` | The dashboard's range resolved at a quantized `now`, so every pod asks for the same window. |
| `maxDataPoints` | The points a wall panel can use (300). |
| `gate` | Narrows ids by the creator's global rule or team grants. **Call it for every id the query names that a system check does not cover** (a stream, a check configuration, an objective). |
| `readIssues` | Triage's issue groups for the given systems, read **as the link's creator**: every source is gated by the creator's own rules and team grants (the same gate as a signed-in `getIssues`). **Use it, never `rpcClient`, for a system's issue verdict**: a trusted read sees every source, so an issue the creator may not read would shape a status shown on an anonymous screen. The `healthcheck.status` reader resolves its "System" row this way, and names only the kind of the top issue ("Open incident") in the row's detail, never its title. |
| `rpcClient` | The trusted service client. Its reads are not filtered by the creator, so gate first. |

A data source without a reader renders as a "Not available on wall screens" tile. Nothing is exposed implicitly.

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
| `WALL_MAX_LOG_ENTRIES` | 50 (attributes are never served) |
| `WALL_MAX_TEXT_CHARS` | 300 |
| `WALL_MAX_SNAPSHOT_BYTES` | 1,000,000 |
| `WALL_READER_TIMEOUT_MS` | 8000 |

## Authorization and tests

The decision is handler-enforced, so it is pinned by behavioural tests in `core/dashboards-backend/src/wall-view.test.ts` for each principal: a creator who can view, a creator who lost access (with the probe alive and down), a deleted dashboard, an unreadable system, no reader and a widget panel. Add a test like `dashboard-snapshot-readers.test.ts` for your reader: denied ids give `restricted` and no read.

## Frontend

`@checkstack/triage-common` exports two slots the wall-link pages fill:

- `WallLinkViewSlot`: a view's label, its target picker for the create dialog, and the component that renders the view on the anonymous page. The dashboards plugin fills it for `dashboard` (`DashboardWallView`: dark, no chrome, the layout on a CSS grid and the snapshot frames drawn by the registered visualizations).
- `WallLinkEnvironmentPickerSlot`: the Home link's environment picker. The catalog fills it, because triage cannot import environments.
