---
"@checkstack/updates-backend-api": minor
"@checkstack/updates-backend": patch
---

An upgrade notice's `applies` check now receives `upgradedAt`, the time the instance first started the release it was upgraded to, so it can leave data made after the upgrade out. The argument is optional to use.
