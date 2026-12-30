---
"@checkstack/queue-api": minor
"@checkstack/queue-memory-backend": patch
"@checkstack/queue-bullmq-backend": patch
"@checkstack/backend": patch
"@checkstack/automation-backend": patch
"@checkstack/test-utils-backend": patch
---

Scheduled platform jobs with a cron pattern now run in UTC, as documented, instead of the server's time zone. `scheduleRecurring` takes an optional `timezone` (UTC when left out). Saved schedules move over by themselves at the next start. Cron triggers of automations keep running on the server's clock. Canceling a schedule now also drops an update of it that was still waiting.
