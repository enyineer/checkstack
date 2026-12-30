---
"@checkstack/backend": patch
---

Make queues, caches and durable hooks behave the same on every instance.

- A recorded hook is handed to the queue by whichever instance claims it, also one without a listener for it.
- Two cache or queue switches made on different instances can no longer get the same version, so every instance ends on the one saved last.
- A queue or cache whose settings cannot be read at startup is tried again. An instance reports itself as not ready while its queues do not run.
