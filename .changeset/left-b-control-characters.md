---
"@checkstack/common": patch
"@checkstack/frontend": patch
"@checkstack/healthcheck-common": patch
"@checkstack/metricstream-backend": patch
"@checkstack/script-packages-backend": patch
"@checkstack/tracestream-backend": patch
"@checkstack/notification-discord-backend": patch
---

Control characters in the source are written as escapes, so text search and the text checks no longer skip these files. No change in behavior.
