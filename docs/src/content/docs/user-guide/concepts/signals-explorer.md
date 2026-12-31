---
title: Logs, metrics and traces
description: Search logs, metrics and traces across every stream you can read from one page under Explore, and turn a view into a dashboard query.
---

The page at **Explore > Logs, metrics and traces** (`/signals`) is where you investigate. It reads logs, metrics and traces across every stream you can read instead of one stream at a time, so you can follow a problem from an error log line to its trace without knowing which stream holds what. Stream setup (creating streams, tokens, severity rules, retention) stays under **Settings > Organization**; this page only reads.

## Tabs

The page has one tab for logs, one for metrics and one for traces. A tab only appears when you can read at least one stream of its kind, either through a role or through a team grant on a single stream.

- **Logs** (`/signals/logs`) shows the line volume over time stacked by severity, the noisiest patterns, and the matching lines, newest first. Click a pattern to filter to it; a **Linked to the selected pattern** panel then shows a trace of one of its lines, the systems its stream is linked to and a link to their metrics, the alerts that already watch the pattern, and **Alert when this pattern appears** to create one. The **Top patterns** table has the same action on each row (see [Alert when a log pattern appears](/checkstack/user-guide/guides/alert-on-a-log-pattern/)). Expand a line to see its attributes, its trace id and a **View trace** link.
- **Metrics** (`/signals/metrics`) lists every metric name in scope. A metric carried by several streams appears once with the number of streams. Pick a metric to chart its average and peak per stream. Click an exemplar marker on a chart to open its trace.
- **Traces** (`/signals/traces`) lists traces newest first with their root service and operation, status, duration and stream. Click a trace to open its waterfall in place; **Back** returns to the list.

Click **Load older** below a list of lines or traces to go further back. The list then stands still while the page keeps refreshing. When something new arrives, **Show new lines** (or **Show new traces**) takes you back to the newest entries.

The number next to a tab name is what that tab found in the selected time range. When something failed it counts only that, in red, for example "54 errors":

| Tab | Without problems | With problems, in red |
| --- | --- | --- |
| Logs | Log lines received | Error and fatal lines, for example "54 errors" |
| Metrics | Metrics that reported (one metric name in one stream counts once, whatever its labels) | None |
| Traces | Traces that started | Traces that contain an error, for example "3 failed" |

Counts follow the time range and environment in the top bar and the **System** and **Stream** chips; they ignore text, level and the other chips. They cover every stream you can read in that selection, not only the first 20 the tab body reads. The active tab is counted first and the other tabs follow, so a count can appear a moment after the tab does. With **Reduce motion** on (see **Settings > Personal > Appearance**), or when your system asks for reduced motion, only the active tab is counted. Log counts come from the severity aggregates, so on a long range the first partial hour counts whole.

Each tab shows which streams it covered, for example "Across 4 streams". If a selection covers more than 20 streams, the page reads the first 20 and tells you to narrow the selection with a system or stream filter. If you picked a stream you cannot read, it is left out and the page says so.

## Filters

Filters sit in a row of chips under the tabs. Click **Add filter**, pick a filter, then pick a value from the list or type one. Remove a chip with its **x** button. A tab only offers the filters it understands:

| Filter | Logs | Metrics | Traces |
| --- | --- | --- | --- |
| System (streams linked to the system; with a stream filter too, a stream must match both) | Yes | Yes | Yes |
| Stream | Yes | Yes | Yes |
| Level (`fatal`, `error`, `warn`, `info`, `debug`, `trace`) | Yes | | |
| Text (a substring of the log body or metric name) | Yes | Yes | |
| Pattern | Yes | | |
| Trace id | Yes | | Yes |
| Service | | | Yes |
| Status (`ok`, `error`) | | | Yes |
| Metric | | Yes | |

The time range and environment come from the top bar, like every other page that shows data over time. Selecting an environment shows the streams that belong to it plus the streams that have no environment; streams of other environments are left out of the tabs, the counts and the stream picker. With no environment selected every stream is shown. Set a stream's environment in its settings (see [Log streams](/checkstack/user-guide/concepts/log-streams/#environment)).

Every filter is part of the URL. A link such as the one below opens the same view for anyone who can read those streams:

```text
/signals/logs?system=3f2c...&level=error&q=timeout&from=now-6h&to=now
```

## Jumping between logs, metrics and traces

Links elsewhere in the app open this page:

- **View trace** on a log line, a health-check run or a metric exemplar opens the trace on the **Traces** tab, pinned to its stream and to a window around the trace, so an old trace still opens.
- **Open in logs, metrics and traces** next to the log lines of a trace opens the **Logs** tab filtered to that trace id.

## Open as query

**Open as query** turns the current view into a dashboard query at **Explore > Dashboards > Query** (`/dashboards/explore`). The query page shows a live preview, lets you change the visualization and the query, and **New dashboard** creates a new dashboard holding the panel.

A dashboard query reads one stream, so **Open as query** is only available when the view covers exactly one stream: add a stream filter, or a system filter whose system links a single stream of that kind. On the Metrics tab, pick a metric that lives on one stream. With a single system filter the query is already bound to that system; otherwise pick the system on the query page before saving.

## Access

The page shows only what you can read. A role that grants read access to log, metric or trace streams shows every stream of that kind; a team grant on a stream shows that stream. Reads across streams are filtered to your readable streams before any data is loaded, the same way a single stream's page is protected. See [Teams and access](/checkstack/user-guide/concepts/teams-and-access/).

The AI assistant reads across streams with the same rules, using the `logstream.searchLogsAcrossStreams`, `metricstream.listMetricNamesAcrossStreams` and `tracestream.searchTracesAcrossStreams` tools.
