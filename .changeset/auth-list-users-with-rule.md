---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
---

Add the service procedure `listUsersWithAccessRule({ accessRule, limit })`, which returns the ids of users whose roles grant an access rule. The problems platform uses it to notify admins about platform problems without a follow.
