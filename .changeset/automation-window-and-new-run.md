---
"@checkstack/automation-backend": patch
---

A windowed trigger now fires when the events that reach its threshold arrive at the same time. A new run records its first heartbeat with the server's clock, so it is not taken for a stalled one whatever time zone the database session uses.
