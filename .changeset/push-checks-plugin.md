---
"@checkstack/healthcheck-push-common": minor
"@checkstack/healthcheck-push-backend": minor
"@checkstack/healthcheck-push-frontend": minor
---

New Push health check (cron and job monitor): a job calls Checkstack, and a missed expected call makes the check unhealthy.

- Expected schedule: every N minutes, or a cron expression in a time zone (daylight saving time is followed), plus a grace period. An optional start ping measures the run time and catches a hung run.
- The ping at `/api/push/<token>` (GET or POST; `/start`, `/fail`, `/<exit code>`; also `Authorization: Bearer`) carries a status, exit code, duration, message and a small JSON payload that become assertable values. A reported failure is a value with a default rule, never a transport error.
- One 128-bit token per assignment and environment; only its SHA-256 hash is stored, it is shown once and can be rotated. Pings are rate limited per IP and per URL, repeated pings coalesce, and every unusable URL answers an identical 404.
- Missed calls are found by one repeatable job that claims an overdue slice with a single atomic statement on the database clock, so any number of pods record exactly one missed run per deadline. Paused checks and maintenance windows record none.
- The check editor shows the URL (once) with copyable curl, crontab, systemd and PowerShell snippets, the last call and the next expected deadline.

State and scale: all endpoint state (token hash, last call, deadline, missed marker) lives in the plugin's Postgres table `push_endpoints`, so every pod reads the same answer; nothing is cached per pod and the rate limits use the shared platform limiter. The last call is stored on the endpoint only so "Test now" and the editor can show it; the run itself is the health-check run recorded through the platform.

A new endpoint waits for its first ping (no missed run before it; opt in to "Alert if no call arrives in the first window"). Missed windows and pings are recorded under idempotency keys, and a sweeper claim whose pod died is reclaimed after a two minute lease (migration 0001 adds `claimed_at`). Checks with no rules still treat a failed ping as unhealthy.
