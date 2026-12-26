---
title: System dashboards
description: Build Grafana-style dashboards from health checks, SLOs, metric, log and trace streams, share them, and make one your home page.
---

A system dashboard is a grid of panels that charts everything Checkstack knows about one system: health-check latency and success rate, SLO budgets, metric streams, log volume, trace throughput, and anything a plugin contributes. Where the home [overview](/checkstack/user-guide/concepts/catalog-and-dashboards/) shows only what needs attention, a system dashboard is the deep view you build yourself for the services you care about.

## Dashboards, panels and queries

- A **dashboard** belongs to one system, or is **global** and spans systems. Open **Explore > Dashboards** (`/dashboards`) to see every dashboard you can view, grouped by system with global dashboards first, or use the **Dashboards** tab on a system's page (`/systems/<id>/dashboards`).
- A **panel** is one tile on the 24-column grid. It has a title, an optional description, a **visualization** (how it draws) and one or more **queries** (what it draws).
- A **query** asks one **data source** for data. Each query has a letter (`A`, `B`, ...), an optional **legend** override (`{{name}}` inserts the original series name), and can be hidden without deleting it.

Data sources return one of three kinds of data, and each visualization prefers a kind:

| Data kind | Built-in visualizations |
|-----------|-------------------------|
| Time series | Time series, Stat, Gauge, Bar gauge, Table |
| Table | Table, Status |
| Logs | Logs |

The **Text** visualization needs no query and renders markdown, which is handy for runbook links and section headers. A panel with an empty title drops its header row.

**Ready-made panels** need no query: welcome, system health, announcements, upcoming maintenance, recent activity, and any a plugin adds. In edit mode, open **Add** and pick **Ready-made panel** to place one on any dashboard. It grows or shrinks with its content.

A panel says when it cannot show everything. **No data** means that nothing was recorded in the time range, **No access** means that you may not read the data, and a failed panel offers **Try again**. When only one of several queries fails, the panel draws the others and names the missing query in a line below.

## Built-in data sources

| Data source | What it returns |
|-------------|-----------------|
| Health check metrics | Latency (avg, p95, min, max), success rate, run count or failures per check over time. |
| Health check status | One row per check with its current status, last run and failing slices. |
| SLOs | Status of each SLO, availability over time, or downtime left. |
| Metric streams | A metric series with label filters, an aggregation (avg, sum, min, max, last, count, rate) and an optional group-by label. |
| Log streams | Recent log events, log volume by severity, or pattern counts. |
| Trace streams | Throughput, errors, error rate, latency (avg, p95, max) or recent traces. |

Each data source only offers streams and checks linked to the query's system. On a system dashboard that is the dashboard's system; on a global dashboard you pick a system per query, next to the data source. Plugins can add more; see [Dashboard data sources and visualizations](/checkstack/developer-guide/frontend/dashboards/).

## Time range and refresh

Every panel shares the dashboard's time range. Pick a quick range (last 5 minutes up to last 30 days), type a custom one such as `now-12h` to `now` or an ISO timestamp, or **zoom out** to double the range. Drag across a time-series chart to zoom into that window.

The time range and auto-refresh interval live in the URL (`?from=now-6h&to=now&refresh=30`), so a copied link shows exactly what you see. Opening a panel with **View** adds `?viewPanel=<id>`, which you can share too. Auto-refresh only runs for ranges that end at `now`.

Each dashboard stores a default time range and refresh interval in its settings, used when the URL has none.

## Building a dashboard

1. Click **New dashboard**, choose the system and a title, and start from **Blank**, the **Service overview** template, or **Import JSON**.
2. The dashboard opens in edit mode. Open **Add** and pick **Panel** (a chart, stat, table or logs), **Ready-made panel** (such as System health), **Section header** or **Divider**. To change an existing panel, choose **Edit** in its menu.
3. In the panel editor, add queries, pick a visualization on the right and tune its options: unit, decimals, thresholds, legend, stacking and more. The preview updates live.
4. Click **Apply**, drag panels by their header and resize them from the corner, then **Save changes** in the bar at the bottom. Checkstack asks before you leave the page with unsaved changes.

> [!NOTE]
> On a phone, panels stand below each other. You can add, edit and remove them there, but moving and resizing needs a wider screen. Charts keep their height, every other panel is as tall as its content.

### Layout and sizing

The grid has 24 columns, so a panel can span the full width, half (12), a third (8), a quarter (6) or a sixth (4), or anything in between. Ready-made panels adapt their content to the width you give them.

- **Height of ready-made panels**: by default they grow and shrink with their content (**Fit**), and panels side by side share one row height. Drag the bottom edge to set a fixed height instead; the panel then scrolls inside. Click **Fixed** in its edit header to go back to **Fit**.
- **Section headers** label the row below them with the panel title and an optional subtitle. Pick small, medium or large text, left or centered, with or without a line.
- **Dividers** draw a solid, dashed or dotted line between groups. Give one a title to show a label in the middle.

Thresholds color values by status (**Up**, **Degraded**, **Down**, or a neutral **Neutral**, **Ink** or **Muted**) from a base color upward through your steps; time-series panels can draw them as lines or bands. Bar gauges draw **Segmented** bars (one flat segment per threshold band the value crosses) or **Solid** bars.

> [!TIP]
> **Settings** > **Copy JSON** or **Download** exports a dashboard without its system, so you can import it into another system to reuse a layout.

## Ad-hoc queries

**Explore > Dashboards > Query** (`/dashboards/explore`) runs one data-source query without a dashboard: pick the data source, the system and the query, choose how to show it, and watch the preview. **New dashboard** opens the new-dashboard dialog with that panel as the dashboard's content. [Logs, metrics and traces](/checkstack/user-guide/concepts/signals-explorer/) opens this page pre-filled through **Open as query**, and the link carries the query, so you can share it:

```text
/dashboards/explore?ds=logstream.logs&q=<encoded query>&system=<system id>
```

## Wall mode

Add `?kiosk` to a dashboard's URL (`/dashboards/<id>?kiosk`) to show it on a wall display: no sidebar or top bar, a dark theme, and a read-only view with only the dashboard title above the panels. The time range and refresh come from the URL, for example `/dashboards/<id>?kiosk&from=now-6h&to=now&refresh=30`. Press Esc to leave wall mode.

## Build dashboards with the AI assistant

You can ask the built-in assistant, or any AI client connected over MCP, to build or change a dashboard, for example "build a dashboard for the checkout service with latency, errors and its logs". The assistant looks up what the system actually has (health checks, metric, log and trace streams, SLOs), drafts the panels, and shows you a summary with a picture of the layout. Nothing is saved until you approve it. To change a dashboard, name it and say what to add, remove or rearrange; the confirm card lists the panels that change.

If the assistant or your AI client also has a browser and can read images, it can look at what it built: it opens the dashboard's link and checks a screenshot. When that browser is not signed in, the assistant gives you a sign-in link. Sign in there yourself and you land straight on the dashboard; the assistant never needs your password.

## Global dashboards

Choose **No system (global dashboard)** when you create a dashboard to build one view across systems, for example a team overview or a wall display. Creating a global dashboard needs a role that lets you manage all dashboards (or a team create grant for dashboards).

## Pin dashboards to Home

[Home](/checkstack/user-guide/concepts/home/) shows what needs attention first. Below it, under **Your dashboards**, it shows the dashboards you pinned, in your order. Out of the box nothing is pinned, so Home shows no dashboard until you add one.

To pin a dashboard:

- On Home, click **Add dashboard** (or **Add another dashboard**) and pick one or more dashboards you can view.
- On a dashboard's page, open **Pin to home** and choose who sees it: **Only for me** or **For everyone** (with the permission below).
- In **Explore > Dashboards**, click the pin on a dashboard's tile.

Each pinned dashboard shows its title, **Open** (its own page), arrows to move it up or down, and **Unpin**. A pinned dashboard on Home is read only and shows the time range saved with it; open it to edit it or change the range. You can pin up to 20 dashboards.

### Pins for everyone

Admins with the **Pin dashboards for everyone** permission (`dashboards.home.manage`) set the default pins: what users who have not pinned their own dashboards see. Use **Pin for everyone...** on Home to add, order and remove them, or **For everyone** in a dashboard's **Pin to home** menu.

When your Home shows these default pins, it says "Pinned for everyone by your admins". As soon as you add, move or unpin one, Home saves the result as your own list, and later changes to the default pins no longer apply to you. Click **Reset to the default** to drop your own list and follow the default pins again. Unpinning everything keeps an empty list of your own, so Home then shows no dashboard.

If you lose access to a pinned dashboard, Home leaves it out. Deleting a dashboard removes it from every Home.

> [!NOTE]
> Before 1.0, Home had a **Dashboard** view with one home dashboard. On upgrade, your own home dashboard becomes your first pin, and the organization-wide home dashboard becomes the first pin for everyone. The built-in default layout is gone; its panels (Welcome, System health, Recent activity, ...) stay available for any dashboard.

## Who can view a dashboard

Open **Settings** while editing to choose who can view it. The teams with access to the dashboard can always view and, depending on their grant, edit it:

| Who can view | Meaning |
|--------------|---------|
| Only its teams | Private to the teams with a grant. |
| Everyone signed in | Any signed-in user with the **View dashboards** permission (the default). |
| Specific roles | Signed-in users holding one of the roles you pick. |
| Public | Anyone with the link, without signing in. **Copy link** gives you the public address. |

Add teams under **Team access** in the same section. Admins can switch off public dashboards for the whole platform under **Settings > Organization > Teams and access > Visitors**: choose **Nothing**, or **Choose yourself** without **View public dashboards**.

> [!IMPORTANT]
> Panels always load with the viewer's own permissions. On a public dashboard, visitors only see the panel data they may read. By default they may read none, so add the ones the panels need (for example health check status) under **Settings > Organization > Teams and access > Visitors**, then check the dashboard while signed out before you share it.

## Access

- Viewing a dashboard follows its **Who can view** setting. A system dashboard follows its system: a team with any role on the system sees it, and a dashboard of a **Private** system is hidden from everyone without a team role on that system, whatever their global permissions. Holding the global system read permission is no longer required on top of the dashboard permissions.
- Creating a dashboard needs manage access to the system, either through a role that lets you manage all dashboards or a team that manages the system. Choosing an owning team is optional for a system dashboard, because the system's teams already have access.
- Editing or deleting a dashboard needs manage access to that dashboard.

Panels fetch their data with your own permissions, so two people looking at the same dashboard may see different data if their access differs.

Deleting a system deletes its dashboards.
