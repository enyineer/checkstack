---
"@checkstack/ai-backend": patch
"@checkstack/ai-backend-api": minor
"@checkstack/auth-backend": patch
"@checkstack/auth-common": minor
"@checkstack/automation-backend": patch
"@checkstack/common": minor
"@checkstack/dashboards-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/logstream-common": minor
"@checkstack/notification-backend": minor
"@checkstack/notification-common": minor
---

Confirm cards of hand-written assistant tools no longer show ids either. "Unknown <thing>" now only means that a record does not exist or you may not see it: records on later pages of a list are found, and a lookup that failed says that the name could not be loaded.

Additive: `getTeamChannel` reads one team channel, `listPatterns` and `listAccountLinkRequests` accept `ids`, and `ai.names` supports `paging`, `partial` and `$ids`.
