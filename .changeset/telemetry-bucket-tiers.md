---
"@checkstack/backend-api": minor
"@checkstack/logstream-backend": patch
"@checkstack/metricstream-backend": patch
---

Charts, overviews and health checks no longer show a gap where older data was
rolled up into hourly buckets. A window that reaches past the minute retention
is answered in hours. A log pattern created by hand counts as new only once a
line matched it. `backend-api` adds `withReadSnapshot`.
