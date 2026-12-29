---
title: Metric streams backend
description: Metric ingestion, push endpoints and telemetry sources, series storage and counter math, cardinality bounds and the health integration.
---

This page is for people who change the metricstream plugin. To send metrics into a stream from a plugin, read [Telemetry sources](/checkstack/developer-guide/backend/telemetry-sources/).

The metric-stream plugin ingests metrics from pluggable sources, folds them into per-minute series aggregates, and exposes each stream as a health-check strategy. It lives in `metricstream-{common,backend,frontend}` and is built like the [log streams backend](/checkstack/developer-guide/internals/logstream/): the same package shape, access model, token scheme, flush design and retention tiers. Shared ingest primitives (source-token kit, authenticator with negative caching, pre-auth rate limiting, capped body reading, the bounded buffer and flush loop, and the telemetry batch-item helpers) come from `@checkstack/ingest-utils`. The OTLP wire codec lives in the browser-safe leaf `@checkstack/otlp-wire`; import it from there, not from `ingest-utils`.

## Where metrics enter

Metrics reach a stream two ways, both feeding the one shared `MetricIngestSink` so clamping, buffering, cardinality caps and folding apply uniformly no matter the entry path:

- **Push endpoints.** `metricstream-backend` wires its two push handlers directly against the shared sink and the `ckms_` authenticator: OTLP/HTTP (`/api/metricstream/v1/metrics`, protobuf + JSON + gzip, `partialSuccess` accounting) and native JSON (`/api/metricstream/ingest`). The authenticator's token lookup is the platform's push-token verifier scoped to the `metricstream.push` [push source type](/checkstack/developer-guide/backend/telemetry-sources/#push-sources) and the `metrics` signal, so metricstream owns no token storage; tokens are minted, rotated, and revoked on the push source, and the ingest cache converges on the `telemetry.push-token.invalidated` hook (filtered to `metricstream.push`). A single pod-local soft rate limiter is shared by both handlers so a stream's per-minute budget is counted across them.
- **Telemetry-platform sources.** Configured ingestion (a Prometheus scrape) is a [telemetry source type](/checkstack/developer-guide/backend/telemetry-sources/), not a metricstream-owned mechanism. metricstream contributes the `metricstream.prometheus-scrape` pull source type, the `metricstream.push` push source type, and a `metrics` sink to the telemetry platform; the platform owns scheduling (its core reconciler) and satellite dispatch (the generic `telemetry-pull` capability), and routes the parsed series into the bound stream through the sink.

> [!NOTE]
> metricstream owns no scrape scheduling, queue or scrape-target storage.

The Prometheus scrape's URL passes the foundation SSRF egress guard (scheme allowlist plus the metadata/link-local deny ranges), whether it runs on core or a satellite; private RFC1918 space is deliberately allowed because internal exporters are the primary use case - the same trust model as the HTTP health check.

## Datapoints, series, and counter math

Every source normalizes to one shape: name, type (gauge or counter - histograms and summaries are decomposed at the parser into `_sum`/`_count` counters), labels (with a small allowlist of OTLP resource attributes folded in), a value, and a clamped timestamp. Series identity is a deterministic hash of stream, name, and canonical labels, so any pod computes the same id.

Minute buckets per series carry `count/sum/min/max/last/lastTs/deltaSum`. Counters store their cumulative value in `last`; **rates and increases are computed at read time** by differencing each series' successive buckets' cumulative values with reset detection (a decrease means the process restarted; the new value is the delta), then summing across series. Never difference a value aggregated across series: its `last` is whichever series reported last. The `getMetricBuckets` chart read returns this per-series sum as each bucket's `increase` (computed in SQL with `lag()` partitioned by series), and the rate of it as `increasePerSecond`. The rate divides by the bucket width, or by the time since the previous sample when that is longer: a counter sampled every 5 minutes puts the increase of 5 minutes into one minute bucket. The `metric-window` collector works the same way without buckets: per series it measures from the newest sample back to the newest one that is a whole window older, which may lie before the window. Delta-temporality OTLP sums fold into `deltaSum` instead, and the series' counter flavor picks the read branch. This keeps ingestion stateless and multi-pod safe: no per-series memory anywhere. Reads that span the minute-to-hourly rollup boundary stitch both tiers (with the distinct-series union for series counts), so long windows never silently underreport.

A value that is not a finite number (NaN, infinity), an OTLP point flagged as "no recorded value", and a metric name over 1,024 bytes are never stored. Characters PostgreSQL cannot store are replaced. If the database still refuses a value, `writeBatch` (`@checkstack/ingest-utils`) halves the batch until only that datapoint is dropped; an error that may pass is retried. Every dropped datapoint is counted on the stream's activity row.

The `grain` of a bucket read is a wish. A window that reaches back past the minute retention is answered at hour grain, because its minutes are rolled up; draw the `grain` the answer names.

### Splitting a metric by a label

`getMetricBucketsByLabel` reads one metric split by the values of a label. It returns at most 10 series. With 10 values or fewer, each gets its own series; with more, the 9 largest do and `other` holds the rest merged, with its `valueCount`. So the series always add up to the metric. Series without the label form their own group with `value: null`.

```ts
const { groups, other, seriesLimit } = await client.getMetricBucketsByLabel({
  streamId,
  metricName: "http_requests_total",
  groupBy: "region",
  aggregation: "sum",
  from,
  to,
});
```

Both bucket reads select at most 20,000 series. `seriesLimit` is set when a selection is larger, and charts then say that they do not cover everything.

## Bounds

- **Cardinality**: new series past the stream's `seriesCap` are dropped at flush (best-effort per pod-flush; bounded, self-correcting cross-pod overshoot), counted on the activity row, and surfaced as a deduplicated `series_cap` important event.
- **Requests**: per-request datapoint caps, body-size and gzip-inflation caps, per-stream soft rate limits, and the per-IP limit on requests with a wrong token mirror logstream exactly.
- **Storage**: minute buckets roll into hourly atomically and age out per the stream's retention config; series and name registry rows are removed once their data is gone - unless a health check references the metric name, which protects the registry entries.
- A responsiveness load guard (`load-guard.it.test.ts`) locks in event-loop and same-pool probe latency bounds at 20k+ datapoints per second offered, with exact accepted-versus-persisted accounting.

## Multi-stream reads

`listMetricNamesAcrossStreams` lists metric names across a stream scope (explicit streams, streams linked to systems, or every readable stream) for the Metrics tab of **Explore > Logs, metrics and traces**. It is authorized in the handler with `authorizeStreamScope` from `@checkstack/telemetry-common` and documented with `accessNote: MULTI_STREAM_ACCESS_NOTE`; see [Logs, metrics and traces tabs](/checkstack/developer-guide/frontend/signals-explorer/). `countMetricsAcrossStreams` backs the tab count (one grouped count of distinct names over `metric_series`); `countSeriesAcrossStreams` counts the series in the same window. A metric stream has a nullable `environmentId` (`metric_streams.environment_id`, a bare catalog environment id with no foreign key, set on `createStream` and `updateStream`, where `null` clears it). The environment must exist in the catalog: `createStream` and `updateStream` reject an unknown id with a BAD_REQUEST (`createEnvironmentValidator` from `@checkstack/telemetry-backend-api`, backed by the catalog `getEnvironment` read). The catalog emits the `core.resource.deleted` hook (`coreHooks.resourceDeleted`, resource type `catalog.environment`) when an environment is deleted, from the admin API and from GitOps; the plugin subscribes in work-queue mode and sets `environment_id` to null on affected streams (`clearDeletedEnvironment`, idempotent). The scope's `environmentId` keeps the streams of that environment plus the streams with none.

## Lifecycle events

Every committed write to a metric stream announces the generic `core.resource.created`, `core.resource.updated` or `core.resource.deleted` hook with `resourceType: metricstreamResourceTypes.stream` and the affected ids (ids only; a listener re-reads the record through the API). The service calls `emitResourceLifecycle` from `@checkstack/backend-api` with the transaction of the write (`tx`), so the event commits or rolls back with it.

```ts
await emitResourceLifecycle({
  tx,
  emitHook,
  event: "updated",
  resourceType: metricstreamResourceTypes.stream,
  ids: [stream.id],
  changedFields: ["name"],
});
```

- `createStream` emits `created`; `updateStream` emits `updated` with the supplied body fields as `changedFields`; `deleteStream` emits `deleted` only when a stream was actually removed.
- `setSystemLinks` emits `updated` with `changedFields: ["systemLinks"]` only when the linked set changed.
- A deleted catalog environment clears `environmentId` on the streams that pointed at it and announces them as `updated` (`changedFields: ["environmentId"]`). A deleted catalog system drops its stream links and announces the affected streams as `updated` (`changedFields: ["systemLinks"]`).

## Health integration

The `metricstream` strategy (Observability) probes nothing; `createClient` verifies the stream exists and hands the collector a windowed reader. The `metric-window` collector selects series by metric name plus exact label filters, aggregates across them (sum-weighted average, min-of-mins, max-of-maxs, latest-by-timestamp last), and exposes `lastValue/avgValue/minValue/maxValue/sampleCount/seriesCount/ratePerSecond/increase/secondsSinceLastSample` - all numeric and assertable, all anomaly-disabled (arbitrary domains), with zero-sample windows reporting zeros plus `sampleCount: 0` so users pair value assertions with a sample-count guard. Collector rule: only a database failure throws.

Ratio mode: an optional `denominatorMetricName` (+ `denominatorLabelFilters`, `numeratorField`, `denominatorField`, `minDenominator`) evaluates a second selection over the identical window and adds `ratio`, `ratioEvaluated`, `denominatorValue` and `denominatorSampleCount` (the plain fields keep describing the numerator). The ratio is skipped (`ratio: 0`, `ratioEvaluated: false`) when the denominator has no samples, is not positive, or is below `minDenominator`; a numerator without data is a real 0. `ratio` is the one anomaly-enabled field (`lower-is-better`, min absolute delta 0.01), and `avgRatio` averages only evaluated runs. The structural rules (both operand fields required with a denominator) live in `metricstream-common` (`collectRatioConfigIssues`); the type rule (`increase`/`ratePerSecond` on a gauge is always 0) needs the name registry and runs in the collector's `validateConfig` hook, so `healthcheck.validateConfiguration` and `healthcheck.propose` reject it with a fix. At run time the same mismatch surfaces as a config error. The editor's denominator label pickers use the `metricstreamDenominatorLabelKey` / `metricstreamDenominatorLabelValue` resolvers, keyed on `denominatorMetricName`.

Grouped ratios: an optional `groupBy` label key (requires a denominator) additionally computes the ratio per value of that label and reports `worstGroup`, `worstGroupRatio` and `groupsEvaluated`. Both sides are read with ONE `GROUP BY series_id` query per tier (`readPerSeriesWindowAggregates`, tier-stitched like `readWindowAggregate`) plus the usual cumulative points, then bucketed by label in memory (`computeGroupedRatio` in `health/window.ts`), so the query count does not grow with the number of groups. Series labels are only loaded when `groupBy` is set (`resolveSelection({ withLabels: true })`). Groups are the union of both sides' label values: a numerator-only group is skipped (no denominator), a denominator-only group is a real 0, series without the label belong to no group but still count in the overall `ratio`, `minDenominator` applies per group, and ties go to the alphabetically first value. With no evaluated group, `worstGroup` is `""` and `worstGroupRatio` is 0. The editor's `groupBy` picker reuses the denominator label-key resolver.

The editor's dropdowns are contributed through healthcheck's options-resolver slot: stream picker, searchable metric-name picker, and per-row label key/value pickers. The label-filter rows use DynamicForm's row-scoped resolver values (`scopeArrayItemFormValues` in `@checkstack/ui`), so each row's value options follow that row's key - the mechanism is guarded by a rendering test with a mutation-detection proof.
