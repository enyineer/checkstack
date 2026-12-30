---
"@checkstack/tracestream-backend": patch
---

Trace health checks and top services count operation numbers that were already
rolled up into hourly buckets, so a window longer than the minute retention is no
longer under-counted.
