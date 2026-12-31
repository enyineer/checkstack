---
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-backend": minor
---

Bulk heartbeat strips (`healthcheck.getBulkSystemHeartbeat`).

- New read procedure: a per-system status strip (worst run status per bucket, `no_data` for empty buckets) for up to 200 systems, 12 to 96 buckets, over a window of at most 31 days. One set-based `GROUP BY` query for every system; buckets of an hour or longer read the hourly aggregates tier. Exposed to AI as a read tool; post-filtered to readable systems.
- Migration: new index `health_check_runs_system_time_idx` on `health_check_runs (system_id, timestamp)`. It is created with a plain `CREATE INDEX`, which locks writes to `health_check_runs` while it builds on a large table.
- `createHealthCheckCache` takes an optional `onStatusChanged` hook, called after a reconcile that changed a system's status and after every invalidation.
- Health checks contribute the heartbeat strip to triage's wall screen through `triageTimelineExtensionPoint`.

State and scale: (1) strips derive on read from `health_check_runs` / `health_check_aggregates` in Postgres; (2) they are cached on the SHARED platform cache (`heartbeat:<systemId>:...`, 30 s) and evicted together with the status cache, so every pod returns the same answer; (3) not duplicated - no materialized copy.
