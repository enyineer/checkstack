---
"@checkstack/notification-backend": patch
---

A failed external-audience sink send now gets retried. `notifyFollowers` runs the sink fan-out after the in-app/user deliveries and, with an `idempotencyKey`, throws an error naming the failed sinks so the outbox retry runs with the same key: the failed sinks are attempted again while the sinks that already succeeded stay claimed and the user deliveries are not duplicated.
