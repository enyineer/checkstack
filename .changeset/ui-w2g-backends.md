---
"@checkstack/telemetry-backend": patch
"@checkstack/telemetry-backend-api": minor
"@checkstack/satellite": patch
"@checkstack/logstream-backend": patch
"@checkstack/metricstream-common": minor
"@checkstack/metricstream-backend": minor
"@checkstack/tracestream-backend": patch
---

New procedure and assistant tool `metricstream.countMetricsAcrossStreams`: how many metrics reported in a time range, by name. `countSeriesAcrossStreams` stays and counts series.

Events and problems about logs, metrics and traces are described in plain words: "recorded 320 failed steps in one minute, far more than its usual 12 a minute".

The lines, values and steps per minute of a stream are now what arrived in about the last minute. Before, one delivery was multiplied by the number of flushes in a minute, so 60 lines received at once showed as 7,200 per minute. Three automatic migrations let the stored rate hold fractions.

"Turn logs into a metric" (before: "Logs to metric") explains its fields in plain words, and the error shown for a source that does not work no longer starts with "Error:".
