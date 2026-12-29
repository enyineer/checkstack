---
"@checkstack/backend-api": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/tracestream-backend": patch
---

p95 latency is correct when many runs take the same time. One slow run in an hour of 1 ms runs used to raise p95 almost to the slow run's time, on charts and in automation conditions. Hours that are already stored keep their old value until they leave the time window.
