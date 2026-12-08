---
title: Wall links for TVs and dashboards
description: Create a read-only wall link that shows Home or one dashboard on a TV without signing in, and learn what a dashboard wall shows and what it hides.
---

A wall link is a read-only address that opens a wall screen **without signing in**. Use it for a lobby or team TV. A link shows either Home's wall (the status of chosen systems) or one of your dashboards. Manage links under **Settings > Organization > Wall links**. You need the "Create and revoke wall links" permission.

## Create a link

1. Open **Settings > Organization > Wall links** and click **Create link**.
2. Give the link a name, for example the screen it runs on. The name and expiry are kept when you switch between **Home** and **Dashboard**.
3. Under **Wall screen**, choose **Home** or **Dashboard**. The choice only appears when dashboards are available on your instance.
4. For **Home**, choose the systems you can see, or the systems owned by your teams. Optionally pick an **Environment** so the wall shows each system's status in that environment only. Leave it on **All environments** to show every environment.
5. For **Dashboard**, pick one of the dashboards you can open. If you can see none, the picker shows a link to create one and **Create link** stays disabled.
6. Optionally set an expiry (7 to 365 days). Without one, the link works until it is revoked.
7. Copy the link. It is shown only once.

A link looks like this. The part after `#` is the secret and never reaches server logs:

```text
https://checkstack.example.com/triage/wall#ckwall_2f6c...
```

Every link follows the same rules, whatever it shows. A link refreshes about every 30 seconds and may refresh at most 30 times a minute. A client that keeps trying addresses that do not work is slowed down (20 failed lookups a minute per client address). Revoke a link as soon as its screen is retired.

> [!WARNING]
> Anyone who has the link sees the wall. Treat it like a password: do not post it in public channels, and revoke it if it leaks.

## What a dashboard wall shows

The wall opens in kiosk mode: dark, no sidebar or top bar, a clock and a "last updated" line. It draws the dashboard's layout and every panel's data as it was when the page last refreshed.

The data is read on the server **as you, the person who created the link**, and checked again on every refresh:

- A panel shows only what you can still read. If you lose access to a system or a stream, that panel changes to **No longer available to this link**. If you lose access to the whole dashboard, the link is revoked.
- Panel queries never leave the server. The page receives the layout, the chart options and the data to draw, not the stream, system or check ids behind them.
- Data is bounded: at most 20 series per chart, 300 points per series, 50 table rows and 50 log lines. Panels that did not fit in the size budget show **Left out to keep the wall light**.

### Not available on wall screens

A panel shows **Not available on wall screens** when it cannot run without a signed-in browser:

- Panels of a data source that has no wall reader yet. Health status, health metrics, SLO objectives and metric streams have one. Logs and traces panels do not.
- Home-style widgets, which load their data in the browser.

The rest of the dashboard keeps working. A panel with several queries shows the data it has and a small warning icon when one query is not available.

## Revoke and expiry

**Revoke** a link from the list. The screen shows "Wall link unavailable" on its next refresh. Links also stop working when they expire, when the person who created them is deleted, or when the dashboard is deleted.

## For agents

The AI assistant and MCP clients can list and revoke wall links (`triage.listWallLinks`, `triage.revokeWallLink`), including dashboard links, with the same permissions as you. They never create one, because a link is an anonymous credential. Create links yourself in the settings page.

Home's wall screen and its signed-in kiosk mode are described in [Home](/checkstack/user-guide/concepts/home/).
