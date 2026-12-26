---
"@checkstack/test-utils-backend": patch
---

The queue contract suite no longer requires `dueAt` and `timestamp` of an immediate job to match to the millisecond, so a queue that reads the clock twice passes.
