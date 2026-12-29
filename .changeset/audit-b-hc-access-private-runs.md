---
"@checkstack/healthcheck-common": patch
"@checkstack/healthcheck-backend": patch
---

A global permission no longer opens the detailed runs of a health check or system that is private to teams you are not on: the run history, a single run, its captured response and the detailed charts follow the same rule as the check itself. **Test now** no longer accepts such a check or system either. Services and team members see what they saw before.
