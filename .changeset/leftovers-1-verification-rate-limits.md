---
"@checkstack/backend": patch
---

Verification code issue limits (5 per user and 3 per subject per hour) are now exact across pods. The counters moved from the platform cache to the new `verification_rate_limits` table and are counted in one Postgres transaction with an atomic upsert per limit, so concurrent requests can no longer overshoot a limit and a refused request counts against neither. The hourly verification sweep also deletes rate windows that are over.

State: the counters live in Postgres (`verification_rate_limits`), every pod reads and writes the same rows, and nothing else holds them.
