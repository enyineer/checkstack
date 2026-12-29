---
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-common": patch
---

The open problem of a health check is closed when the check is paused, turned off, removed from the system or no longer runs for that environment, also when only its satellites were limited to other environments. Before, it stayed open forever because no later run could close it. The message says that the check is no longer checked instead of claiming a recovery.

The status of a check in one environment no longer counts old results of a satellite that does not run the check there anymore.
