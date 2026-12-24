---
"@checkstack/telemetry-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/metricstream-common": minor
"@checkstack/metricstream-backend": minor
"@checkstack/tracestream-backend": patch
---

New procedure and assistant tool `metricstream.countMetricsAcrossStreams`: how many metrics reported in a time range, by name. `countSeriesAcrossStreams` stays and counts series.

Events and problems about logs, metrics and traces are described in plain words: "recorded 320 failed steps in one minute, far more than its usual 12 a minute".
