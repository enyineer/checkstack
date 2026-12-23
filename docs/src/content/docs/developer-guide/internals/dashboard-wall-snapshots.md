---
title: "Dashboard wall internals"
description: "How an anonymous dashboard wall is laid out, resolved, cached and authorized."
---

This page is for people who change dashboard walls. To show a dashboard widget of your plugin on a wall, read [Dashboard wall snapshots](/checkstack/developer-guide/backend/dashboard-wall-snapshots/).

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
