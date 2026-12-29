---
"@checkstack/backend": patch
"@checkstack/queue-api": minor
"@checkstack/queue-bullmq-backend": patch
---

When Redis comes back without its data while Checkstack keeps running, the recurring schedules (health checks, on-call and notification sweeps, telemetry pulls) are created again within about a minute. Before, they stopped until an instance was restarted. The jobs that waited in Redis are still lost, so give Redis a persistent volume.

When the schedules cannot be checked twice in a row, the log says so once with a warning.

A queue backend can implement the new optional method `Queue.storageId` to get the same protection.
