---
"@checkstack/backend-api": patch
---

Script error messages are cleaned of the server's scratch path with a linear scan instead of a regex, so text that repeats `checkstack-script-` can no longer make the cleanup slow (CodeQL polynomial ReDoS).
