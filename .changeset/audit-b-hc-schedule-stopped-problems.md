---
"@checkstack/healthcheck-backend": patch
---

The open problem of a health check is closed when the check is paused, turned off, removed from the system or no longer runs for that environment. Before, it stayed open forever because no later run could close it. The message says that the check is no longer checked instead of claiming a recovery.
