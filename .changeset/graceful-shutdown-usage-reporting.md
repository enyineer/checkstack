---
"@checkstack/usage-reporting-backend": patch
---

Flush the buffered usage counters on a graceful backend shutdown (via the new shutdown hook), not only when the plugin is removed.
