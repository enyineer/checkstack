---
"@checkstack/auth-backend-api": minor
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
"@checkstack/automation-backend": patch
---

Deleting an application lists what runs as it first (`auth.getApplicationUsage`,
and `applicationUsageExtensionPoint` for plugins). An automation with an outcome
trigger whose service account was deleted records a failed run instead of doing
nothing.
