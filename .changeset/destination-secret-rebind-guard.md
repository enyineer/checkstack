---
"@checkstack/backend-api": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-common": patch
"@checkstack/healthcheck-http-backend": patch
"@checkstack/healthcheck-jenkins-backend": patch
"@checkstack/healthcheck-mysql-backend": patch
"@checkstack/healthcheck-postgres-backend": patch
"@checkstack/healthcheck-rcon-backend": patch
"@checkstack/healthcheck-redis-backend": patch
"@checkstack/healthcheck-snmp-backend": patch
"@checkstack/healthcheck-ssh-backend": patch
---

Re-enter stored secrets when a health check's destination changes.

Config fields that define where a probe connects or sends credentials can now carry `x-destination` metadata (`isDestinationSchema` in `@checkstack/backend-api`). The HTTP (`proxyUrl`, request collector `url`), Jenkins (`baseUrl`), MySQL, PostgreSQL, Redis, SNMP, RCON, and SSH (`host`, `port`) strategies mark theirs.

`updateConfiguration` now rejects, with `FORBIDDEN` and a "Re-enter <secret> when changing <destination>" message, an edit that changes a destination field while keeping a stored secret (blank = keep existing, or an unchanged secret reference), unless the caller holds the global `healthcheck.healthcheck.manage` rule, holds `secrets.secret.use.manage`, or is a service. Previously a team-scoped manager could point a check at a new host and the platform would send the stored credential there. Re-entering or clearing the secret passes, and edits that change no destination are unaffected. The rule is documented on the procedure's `accessNote`.
