---
"@checkstack/automation-backend": patch
---

Stop the stalled-run sweeper, the trigger subscriptions and the queue consumers on a graceful backend shutdown, and wait for a sweep that is running so no query is left open when the database closes.
