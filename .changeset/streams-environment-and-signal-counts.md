---
"@checkstack/telemetry-common": minor
"@checkstack/telemetry-frontend": minor
"@checkstack/logstream-common": minor
"@checkstack/logstream-backend": minor
"@checkstack/logstream-frontend": minor
"@checkstack/metricstream-common": minor
"@checkstack/metricstream-backend": minor
"@checkstack/metricstream-frontend": minor
"@checkstack/tracestream-common": minor
"@checkstack/tracestream-backend": minor
"@checkstack/tracestream-frontend": minor
"@checkstack/catalog-frontend": minor
---

Log, metric and trace streams can belong to one catalog environment, and the Signals explorer shows real counts for the selected time range.

- Each stream has an optional `environmentId` (new nullable `environment_id` column, one migration per stream backend). It is set on `createStream` / `updateStream` (`null` clears it), shown in the stream editor through the shared `StreamEnvironmentField` (exported from `@checkstack/catalog-frontend`), and part of the stream schemas and AI tool descriptions. A stream without an environment is shown under every environment.
- `StreamScopeInputSchema` takes `environmentId`: every multi-stream read keeps the streams of that environment plus the streams with no environment, so the top-bar environment now filters the Signals tabs, the stream picker and the Explore landing counts.
- New count reads, one set-based query each over every readable stream in scope (up to 500): `logstream.countLogsAcrossStreams` (log lines, error and fatal as problems), `metricstream.countSeriesAcrossStreams` (series seen in the range) and `tracestream.countTracesAcrossStreams` (traces started, traces with an error as problems). They carry `meta.ai`, handler-enforced RLAC (`MULTI_STREAM_COUNT_ACCESS_NOTE`) and tests.
- The Signals tab counts show those numbers instead of the number of streams; they follow the time range, environment and the system and stream chips, load lazily per tab and count only the active tab on low-power devices.
- Not breaking relative to 0.x: `SignalsExplorerTabMetadata.useTabCount` (the Signals explorer is new in 1.0).

BREAKING CHANGES:

- `LogStream`, `MetricStream` and `TraceStream` (in `@checkstack/logstream-common`, `@checkstack/metricstream-common`, `@checkstack/tracestream-common`) gain a required `environmentId` (`string | null`); fixtures and mocks that build stream objects by hand must set it.
- `TracestreamService`, `LogstreamService` and `MetricstreamService` gain count methods, and the trace `StreamStore` port gains `listForScope`; custom implementations or test doubles must add them.
