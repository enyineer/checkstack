---
"@checkstack/telemetry-common": minor
"@checkstack/logstream-common": minor
"@checkstack/logstream-backend": minor
"@checkstack/metricstream-common": minor
"@checkstack/metricstream-backend": minor
"@checkstack/tracestream-common": minor
"@checkstack/tracestream-backend": minor
---

Add multi-stream reads for the Signals explorer. Each read takes a stream scope (`streamIds`, `systemIds`, or neither for every readable stream) instead of one stream id and returns the scope it covered (`streams`, `deniedStreamIds`, `truncated`):

- logstream: `searchEventsAcrossStreams`, `getSeverityBucketsAcrossStreams`, `listPatternsAcrossStreams`
- metricstream: `listMetricNamesAcrossStreams`
- tracestream: `searchTracesAcrossStreams`, `listServicesAcrossStreams`

Authorization is handler-enforced: `authorizeStreamScope` / `decideStreamReadScope` in `@checkstack/telemetry-common` keep only the caller's readable streams (global rule or team grant, via the `listKey` hook) before any data is read, cap the scope at 20 streams, and report denied explicit ids. Behavioral tests cover a global rule holder, a team grant holder, neither, and a service. Every procedure declares `meta.ai` and `accessNote`.

State and scale: the reads are stateless queries over the plugins' existing Postgres tables; nothing is cached or held per pod, so every pod returns the same answer. Log search uses the existing `log_events_stream_ts_idx` index (no migration).

Upgrade notes (not a breaking change to any package API):
- `LogstreamService`, `MetricstreamService` and `TracestreamService` gain the multi-stream methods, and the tracestream storage port gains `searchSummariesInStreams`; custom implementations or test doubles of these interfaces must add them.
