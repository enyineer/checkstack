---
"@checkstack/telemetry-common": minor
"@checkstack/telemetry-backend": minor
"@checkstack/logstream-common": minor
"@checkstack/metricstream-common": minor
"@checkstack/metricstream-backend": minor
"@checkstack/tracestream-common": minor
"@checkstack/tracestream-backend": minor
"@checkstack/ingest-utils": minor
"@checkstack/otlp-wire": minor
"@checkstack/k8s-events-common": minor
"@checkstack/satellite": patch
"@checkstack/ai-backend": patch
---

1.0 API sweep of the telemetry platform and the log, metric and trace stream plugins.

Hardening (no procedure was renamed or removed):

- Every request id (`id`, `streamId`, `patternId`, `sourceId`, `systemId`, `systemIds`, `satelliteId`, binding `streamId`, `teamId`, trace ids) is now a bounded string: 1 to 255 characters (`ResourceIdSchema` from `@checkstack/telemetry-common`; trace ids up to 128). Stream plugins export `LogStreamIdSchema`, `LogPatternIdSchema`, `MetricStreamIdSchema`, `TraceStreamIdSchema`, `TraceIdSchema`, `ServiceNameSchema` and `SpanNameSchema`.
- `intervalSeconds` on telemetry sources is limited to 1..86400; the log search `text` to 1024 characters; `severityBands` / `bands` filters to the six bands; trace `serviceName` / `spanName` filters to 256 / 1024 characters; the Kubernetes events `namespace` to 253, selectors to 2048 and `apiServerUrl` to 2048 characters.
- Docs index regenerated (telemetry sources input-limits section, OTLP wire codec import note).
- Every field an API or AI caller sets on telemetry source create/update/test and on the stream id inputs now carries a description. The stream contracts' `environmentId` descriptions and AI tool text state that the id must be an environment that exists in the catalog (find it with `catalog.listEnvironments`) and that omitted or null (on update) means all environments; the multi-stream scope filter says the same.

BREAKING CHANGES:

- `@checkstack/ingest-utils`: removed the `export * from "@checkstack/otlp-wire"` re-export (import the OTLP wire codec, e.g. `encodeExportServiceResponse`, from `@checkstack/otlp-wire`).
- `@checkstack/telemetry-backend`: `TelemetrySinkContribution.streamResourceType` is now required (was optional "during rollout"); a sink must declare the qualified ReBAC type of its streams.
- `@checkstack/telemetry-common`: removed unused exports `WIRE_RECORD_SCHEMAS` and `WireRecordMap`.
- `@checkstack/metricstream-common`: removed unused exports `MAX_SCRAPE_INTERVAL_SECONDS` and `METRICSTREAM_TOKEN_DISPLAY_PREFIX_LENGTH`.
- RPC inputs of `telemetry`, `logstream`, `metricstream` and `tracestream` now reject ids longer than 255 characters and the other new bounds listed above (a request that used to pass with an oversized value now fails validation with BAD_REQUEST).
