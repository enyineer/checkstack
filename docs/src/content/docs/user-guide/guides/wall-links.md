---
title: Wall links for TVs and dashboards
description: Create a read-only wall link that shows Home or one dashboard on a TV without signing in, and learn what a dashboard wall shows and what it hides.
---

A wall link is a read-only address that opens a wall screen **without signing in**. Use it for a lobby or team TV. A link shows either Home's wall (the status of chosen systems) or one of your dashboards. Manage links under **Settings > Organization > Wall links**. You need the "Create and revoke wall links" permission.

## Create a link

1. Open **Settings > Organization > Wall links** and click **New wall link**.
2. Give the link a name, for example the screen it runs on. The name and expiry are kept when you switch between **Home** and **Dashboard**.
3. Under **Wall screen**, choose **Home** or **Dashboard**. The choice only appears when dashboards are installed.
4. For **Home**, choose the systems you can see, or the systems owned by your teams. Optionally pick an **Environment** so the wall shows each system's status in that environment only. Leave it on **All environments** to show every environment. If the environment is deleted later, the wall says **Environment deleted**. Create a new link.
5. For **Dashboard**, pick one of the dashboards you can open. If you can see none, the picker shows a link to create one, and **Create wall link** asks you to pick a dashboard first.
6. Optionally set an expiry (7 to 365 days). Without one, the link works until it is revoked.
7. Click **Create wall link** (or press Enter in the name field) and copy the link. It is shown only once.

A link looks like this. The part after `#` is the secret and never reaches server logs:

```text
https://checkstack.example.com/triage/wall#ckwall_2f6c...
```

Every link follows the same rules, whatever it shows. A link refreshes about every 30 seconds and may refresh at most 30 times a minute. A client that keeps trying addresses that do not work is slowed down (20 failed lookups a minute per client address). Revoke a link as soon as its screen is retired.

> [!WARNING]
> Anyone who has the link sees the wall. Treat it like a password: do not post it in public channels, and revoke it if it leaks.

A signage tool or an intranet page can show a wall link in a frame. The settings pages and the rest of the app cannot be framed by another site.

## What a dashboard wall shows

The wall opens in kiosk mode: dark, no sidebar or top bar, a clock and a "last updated" line. It draws the dashboard's layout and every panel's data as it was when the page last refreshed.

The data is read on the server **as you, the person who created the link**, and checked again on every refresh:

- A panel shows only what you can still read. If you lose access to a system or a stream, that panel changes to **No longer available to this link**. If you lose access to the whole dashboard, the link is revoked.
- Panel queries never leave the server. The page receives the layout, the chart options and the data to draw, not the stream, system or check ids behind them.
- Data is bounded: at most 20 series per chart, 300 points per series, 50 table rows and 50 log lines. A panel that leaves something out says so in a line below its content, for example "This screen shows 20 of 26 series." Points of a longer series are merged, and totals, averages and maximums still count every original point. Panels that did not fit in the size budget show **Too much data for this screen**.

### Layout on a TV

The wall draws your dashboard's own layout (24 columns, the same panel sizes you set). Nobody can scroll a TV, so a dashboard taller than the screen is scaled down as a whole to fit, and anything that still overflows a panel is clipped with no scrollbars. Widgets that size to their content, such as System health, take the height their content needs, and an empty one (no announcements) takes no space, exactly as in the app.

### Logs and traces show a summary

An anonymous screen never receives a log line, an attribute, a trace id or the text of a log pattern. Logs and traces panels therefore show **counts, not content**, and say so in a line under the chart:

| Panel | On the wall |
| --- | --- |
| Logs, volume by severity | The same chart as in the app. |
| Logs, log lines | Volume by severity over the window. The log lines and the text filter are not shown. |
| Logs, volume by pattern | The busiest patterns ranked as Pattern 1, Pattern 2, and so on, without their text. |
| Traces, throughput, errors, error rate and latency | The same chart as in the app. |
| Traces, trace list | The recent traces grouped by service and operation, with trace count, error count and durations. Trace ids are not shown. |

The creator must be able to read the stream. If they lose access, the panel changes to **No longer available to this link**.

### Widgets

Home-style widgets that show data have a wall form:

- **System health** lists the systems that need attention (status and issue count) among the systems you can read, counting only the issue sources you can read.
- **Upcoming maintenance** lists the next scheduled windows you can read, with the systems you can read.
- **Announcements** lists the active dashboard announcements you would see yourself (title, severity and message).

### Not available on wall screens

A panel shows **Not available on wall screens** when it cannot be drawn from data on the server:

- Panels of a data source that has no wall reader. Health status, health metrics, SLO objectives, metric streams, logs and traces have one.
- The **Welcome** widget, which holds personal tips for a signed-in user (the first-run guidance is the [welcome tour](/checkstack/user-guide/concepts/welcome-tour/)).
- The **Recent activity** widget, a live feed of check runs that a browser receives while it is open and that has no history to read.
- Widgets contributed by other plugins that do not offer a wall form.

The rest of the dashboard keeps working. A panel with several queries shows the data it has and a line such as "Shows 1 of 2 queries." when one is not available.

## Revoke and expiry

**Revoke** a link from the list. The screen shows "Wall link unavailable" on its next refresh. Links also stop working when they expire, when the person who created them is deleted, or when the dashboard is deleted.

## For agents

The AI assistant and MCP clients can list and revoke wall links (`triage.listWallLinks`, `triage.revokeWallLink`), including dashboard links, with the same permissions as you. They never create one, because a link is an anonymous credential. Create links yourself in the settings page.

Home's wall screen and its signed-in kiosk mode are described in [Home](/checkstack/user-guide/concepts/home/).
