---
"@checkstack/ingest-utils": minor
"@checkstack/logstream-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/tracestream-backend": patch
---

Data that arrives while a flush is running is no longer lost on shutdown, and a
source that is enabled again accepts data at once. `createFlushLoop` now takes
`hasPending` and offers `drain()`.
