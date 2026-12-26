---
"@checkstack/notification-common": patch
---

Document that `notifyFollowers` throws after the in-app deliveries when an external-audience sink fails, so a retry with the same `idempotencyKey` reaches only the sinks that did not deliver.
