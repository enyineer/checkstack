---
title: Alert on an error rate from Prometheus counters
description: Build a Metric window ratio check that alerts on 5xx / all requests, saturation, or mean latency instead of absolute thresholds.
---

Absolute thresholds on counters need retuning whenever traffic changes: 3 errors out of 50 requests and 3 out of 50,000 look the same. A **ratio** check divides one metric selection by another over the same window, so you alert on the error rate itself. This guide builds a 5xx error-rate check from Traefik's `traefik_service_requests_total` counter, then shows the same pattern for saturation and mean latency. It assumes Traefik's metrics already flow into a [metric stream](/checkstack/user-guide/concepts/metric-streams/) (see [Ship metrics to a stream](/checkstack/user-guide/guides/ship-metrics/)).

## Create the check

1. Open the system the check belongs to, open the menu in its header and choose **New health check** (or open **Monitors > Health checks** and click **New health check**), then pick the **Metric stream** type under **What to check** (**More types** lists every type). Pick your stream in the type's settings.
2. Under **What to check**, select **Add check item** and choose **Metric window**.
3. Set the **numerator**, the requests you count as failures:
   - **Metric name**: `traefik_service_requests_total`
   - **Label filters**: `code` = `502` (add more check items for `500` and `504`, or filter on another label your exporter sets for the status class)
4. Set the **denominator**, all requests:
   - **Denominator metric name**: `traefik_service_requests_total` (the same metric, without the label filter)
   - **Numerator field** and **Denominator field**: `increase`
   - **Min denominator**: `20`
5. Set **Window seconds** to `300` so each run looks at the last five whole minutes.
6. In the **Rules** section, add the rule `ratio` **less than** `0.02` (2%) and save.

The same check as configuration, for GitOps or the `healthcheck_propose` tool:

```json
{
  "id": "edge-502-rate",
  "collectorId": "metricstream.metric-window",
  "config": {
    "metricName": "traefik_service_requests_total",
    "labelFilters": [{ "key": "code", "value": "502" }],
    "windowSeconds": 300,
    "denominatorMetricName": "traefik_service_requests_total",
    "denominatorLabelFilters": [],
    "numeratorField": "increase",
    "denominatorField": "increase",
    "minDenominator": 20
  },
  "assertions": [{ "field": "ratio", "operator": "lessThan", "value": 0.02 }]
}
```

## How the ratio is computed

- Both selections are read over the **identical** whole-minute window, so the two counter increases line up.
- `increase` and `ratePerSecond` are **reset-aware** on both sides: a pod restart that resets its counters is counted as new requests, never as a negative jump.
- Each side sums every matching series, so `ratio` is a single global rate: all 502s divided by all requests.
- The plain fields (`increase`, `lastValue`, `sampleCount`, ...) keep describing the numerator. The check also reports `denominatorValue` and `denominatorSampleCount` so you can see in the run history what the ratio divided by.

## Low traffic and missing data

At night a service may see only a handful of requests, and 1 failure out of 1 request is a 100% error rate. **Min denominator** stops that from paging: while the denominator is below it (or 0, or has no samples), the ratio is **skipped**. A skipped run reports `ratio` = `0` and `ratioEvaluated` = `false`.

> [!IMPORTANT]
> A skipped ratio reads as `0`, so a `ratio less than X` assertion passes while traffic is too low. That is the point for error rates. For a ratio where **higher is better** (for example free memory / total memory **greater than** `0.1`), add `ratioEvaluated` **is true** as a second assertion so missing data fails instead of reading as 0.

A numerator selection with no data is not a skip: zero errors out of 500 requests is a real ratio of `0`.

A selection that matches no data reports `0` for every value field, which passes every `less than` assertion. Pair a ratio check with a freshness assertion such as `secondsSinceLastSample` **less than** `600`, so a metric that stopped arriving is caught.

## Other ratios

| Alert | Numerator | Denominator | Fields |
|---|---|---|---|
| Mean latency | `traefik_service_request_duration_seconds_sum` | `traefik_service_request_duration_seconds_count` | `increase` / `increase` (seconds per request) |
| Postgres saturation | `postgresql.backends` | `postgresql.connection.max` | `lastValue` / `lastValue` |
| Memory headroom | `node_memory_MemAvailable_bytes` | `node_memory_MemTotal_bytes` | `lastValue` / `lastValue`, filtered to one `instance` |
| Per-procedure error rate | `trpc_calls{status=error}` | `trpc_calls` | `increase` / `increase`, with **Group by** `procedure` (see below) |

Use `increase` or `ratePerSecond` for **counters** and `lastValue`, `avgValue`, `maxValue` or `minValue` for **gauges**. On a gauge, `increase` is always 0, so validation rejects that pairing with a message naming the field to use instead.

> [!NOTE]
> `lastValue` is the newest sample across the matching series, not a sum. For a gauge ratio across several hosts, filter each side to one `instance` (one check item per host) or use `avgValue`.

## Alert on the worst group

One error-rate check per tRPC procedure or HTTP route does not scale, and a single global ratio hides one failing procedure among many healthy ones. Set **Group by** to a label key, for example `procedure`, and the check also computes the ratio separately for every value of that label:

- `worstGroupRatio` is the highest per-group ratio and `worstGroup` names the label value it belongs to.
- `groupsEvaluated` counts the groups that had enough traffic to be evaluated.
- `ratio` stays the overall rate across all series.

**Min denominator** applies to each group on its own, so a procedure called twice overnight cannot page you while busy procedures are still checked. A group that only appears in the denominator (calls but never an error) counts as `0`. A group that only appears in the numerator has nothing to divide by and is skipped. Series without the label belong to no group, but still count in the overall `ratio`.

This check fails when any procedure with at least 20 calls in the window is above 5% errors:

```json
{
  "id": "trpc-procedure-error-rate",
  "collectorId": "metricstream.metric-window",
  "config": {
    "metricName": "trpc_calls",
    "labelFilters": [{ "key": "status", "value": "error" }],
    "windowSeconds": 300,
    "denominatorMetricName": "trpc_calls",
    "denominatorLabelFilters": [],
    "numeratorField": "increase",
    "denominatorField": "increase",
    "minDenominator": 20,
    "groupBy": "procedure"
  },
  "assertions": [{ "field": "worstGroupRatio", "operator": "lessThan", "value": 0.05 }]
}
```

When no group reaches **Min denominator**, `worstGroup` is empty and `worstGroupRatio` is `0`, so the assertion passes, as it does for a skipped overall ratio. Add `groupsEvaluated` **greater than** `0` if quiet periods should fail instead.

## Anomaly detection on the ratio

`ratio` is anomaly-enabled with "lower is better", so a sudden rise in an error rate is flagged even before it crosses your threshold. Skipped ratios are left out of the hourly and daily averages.
