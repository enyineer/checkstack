---
"@checkstack/telemetry-common": minor
"@checkstack/telemetry-frontend": minor
"@checkstack/telemetry-backend": minor
"@checkstack/logstream-common": minor
"@checkstack/logstream-frontend": minor
"@checkstack/logstream-backend": patch
"@checkstack/metricstream-common": minor
"@checkstack/metricstream-frontend": minor
"@checkstack/metricstream-backend": patch
"@checkstack/tracestream-common": minor
"@checkstack/tracestream-frontend": minor
"@checkstack/tracestream-backend": patch
"@checkstack/k8s-events-common": patch
---

Stream settings and telemetry sources render from their schemas.

- Each stream kind declares its settings and create forms once in its `*-common` (`logStreamSettingsForm`, `metricStreamSettingsForm`, `traceStreamSettingsForm` and the matching create forms). The config schemas carry field hints: retention as durations in the stored unit, sample rates as percentages (`telemetry.sample-rate` field kind), caps with units, labelled enums, sections and advanced fields. The three hand-built settings forms and create dialogs are replaced by the shared `StreamSettingsSchemaForm` and `CreateStreamForm` from `@checkstack/telemetry-frontend`, with inline errors and a caller-scoped environment picker. The stored config shape is unchanged.
- The trace sampling policy is the `tracestream.sampling-policy` field kind with its own renderer (rule toggles, the slow-trace threshold as a duration, a plain-language summary).
- The log-to-metric and log-to-trace derive configs carry field hints, including a caller-scoped `field.resource` picker of the input log stream, so the generic source dialog renders them. The source dialogs show every problem at its field, and the poll interval is a duration input.
- Health-check collector windows (`windowSeconds`), the k8s events `lookbackSeconds` and the Prometheus scrape `timeoutMs` are durations in their stored unit; the metric-window ratio operands have labels.
- Trace search min/max duration filters, the logs and traces query editor limits and the pattern alert threshold and window use the shared duration and number inputs.

BREAKING CHANGES:
- `SourceConfigSlot` is removed from `@checkstack/telemetry-common`. Put field hints on the source type's config schema; for a field that needs its own control, define a field kind and contribute a renderer through `FieldRendererSlot`.
