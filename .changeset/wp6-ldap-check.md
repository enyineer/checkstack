---
"@checkstack/healthcheck-ldap-backend": minor
---

New LDAP health check (`ldapts`): StartTLS or LDAPS, simple bind from secrets (result code, bind time) and searches with base, filter and scope reporting `resultCount`, `searchTimeMs` and selected attributes. A rejected bind, a missing base DN and zero results are metrics.
