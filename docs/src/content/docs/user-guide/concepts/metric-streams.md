---
title: Metric streams
description: Ingest metrics via OTLP, Prometheus scraping, or JSON, and assert on gauges, counter rates, and label-filtered series as health checks.
---

A metric stream receives numeric metrics from your applications and infrastructure and turns them into something you can monitor. Checkstack adds up every value per minute and per series and exposes the stream as a health-check type, so you can assert on a gauge's current value, a counter's rate, or the average across a set of labeled series with the same assertions, incidents, and status pages you already use. If you are shipping logs instead, see [Log streams](/checkstack/user-guide/concepts/log-streams/) - the two share the same design.

To browse and chart metrics across several streams, use [Logs, metrics and traces](/checkstack/user-guide/concepts/signals-explorer/) under **Explore > Logs, metrics and traces**. A stream can belong to one environment (the **Environment** field in its settings); that page then shows it under that environment and under no environment filter, see [Log streams](/checkstack/user-guide/concepts/log-streams/#environment).

## Where metrics come from

A stream accepts metrics from several source types at once, and more can be added by plugins:

- **OTLP push**: applications and collectors send OpenTelemetry metrics to the stream's endpoint, authenticated by a source token minted when you add a push source.
- **Prometheus scraping**: add a Prometheus scrape source (URL, interval, optional bearer token) and Checkstack pulls the exporter on the interval and routes the series into the stream. A scrape that keeps failing is surfaced on the source. This is one of the platform's pluggable telemetry sources, managed on the stream's Sources tab and on the global Sources page.
- **JSON push**: a minimal endpoint for scripts and custom apps without an SDK.

Push sources authenticate with a **source token** (`ckms_` prefix) minted when you add a **Send metrics (OpenTelemetry or JSON)** source on the stream's Sources tab. The token is shown once, when you create the source. Choose **Replace token** in the source's "..." menu for a new one, and turn the source off or delete it to stop it - the same model as log streams.

## Series, gauges, and counters

Every value belongs to a **series**: a metric name plus its labels (for example `http_requests_total{method="GET", status="500"}`). Checkstack keeps a registry of the names and series it has seen - that registry is what powers autocomplete when you build a check.

Metric types matter for what you assert:

- A **gauge** is a moving value (queue depth, temperature, memory). You assert on its latest value or its windowed average, minimum, or maximum.
- A **counter** only goes up (requests served, errors). Its raw value is rarely useful; Checkstack computes its **rate** and **increase** over the window at read time, detecting counter resets (a restarted process) so they don't produce nonsense spikes.
- **Histograms** are ingested as their sum and count, so the average (for example, mean request duration) is assertable. Percentile assertions are not supported yet.

## Who can see and change a stream

A metric stream follows the systems it is linked to. A team with any role on a linked system sees the stream, and changing the stream or its links needs the Editor role on **every** linked system (or a role that lets you manage all metric streams). The system picker only offers systems you can change. A stream linked only to **Private** systems is hidden from everyone without a team role on one of them, and a stream with no linked system uses only the grants given on it directly. Trace streams work the same way. See [Teams and access](/checkstack/user-guide/concepts/teams-and-access/#attached-things-follow-the-system).

## Bounded by design

Metric label combinations can explode (a `user_id` label mints one series per user). Each stream therefore has a **series cap**: existing series always keep updating, but new series beyond the cap are dropped, counted, and surfaced as an important event and in the stream's overview, so you can fix the offending labels. Aggregates roll from minute grain to hourly grain as they age, and each tier has its own retention - growth stays bounded no matter the volume.

## Metric health checks

Attach a **Metric stream** health check to a system and add a **Metric window** check item. The editor guides every choice:

- The **metric** field is a searchable dropdown of the names the stream has actually seen.
- **Label filters** narrow to specific series - keys and values are autocompleted from real data, and each filter row's values follow its own key.
- Assertions then run against the windowed aggregates across all matching series: latest value, average, minimum, maximum, sample count, series count, and (for counters) rate per second and total increase.

Set an optional **denominator** selection to turn the item into a **ratio** check: `ratio` divides one aggregate of the numerator by one of the denominator over the same window, for error rates (5xx / all requests), saturation (connections in use / max connections) and mean latency (histogram `_sum` / `_count`). A **min denominator** skips the ratio while traffic is too low to be meaningful. See [Alert on an error rate from Prometheus counters](/checkstack/user-guide/guides/alert-on-an-error-rate/).

> [!WARNING]
> A selection with no data reports `0` for every value field, so it passes every `less than` assertion. Pair value and ratio assertions with a freshness assertion on `secondsSinceLastSample`.

A staleness field reports the seconds since the selection last received a sample, so "this metric stopped arriving" is an ordinary assertion - meaningful from the moment the stream is created. Windows cover complete minutes plus the current one, and reads automatically span the minute and hourly storage tiers, so long windows stay accurate.

Metric names your checks reference, including a ratio's denominator metric, are protected: they never vanish from the registry while a check points at them, even if the metric goes quiet.

The number on the **Metrics** tab of **Explore > Logs, metrics and traces** counts the metrics that reported in the selected time range, see [Tabs](/checkstack/user-guide/concepts/signals-explorer/#tabs). A stream's **Overview** shows its **Values per minute** and says when it left out series over its cap.
