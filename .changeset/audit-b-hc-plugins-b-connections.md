---
"@checkstack/healthcheck-postgres-backend": patch
"@checkstack/healthcheck-mysql-backend": patch
"@checkstack/healthcheck-redis-backend": patch
"@checkstack/healthcheck-rcon-backend": patch
"@checkstack/healthcheck-smtp-backend": patch
"@checkstack/healthcheck-snmp-backend": patch
"@checkstack/net-probe-utils": minor
---

Health checks survive a monitored server that fails, hangs or sends something unexpected.

- PostgreSQL: a server that restarts or drops the connection during a check fails that check only. A malformed message ends the connection.
- PostgreSQL: checks work through a connection pooler such as PgBouncer, which refuses the `statement_timeout` setting.
- MySQL: a query that times out, or a run that is cut off, closes its connection, so the server no longer keeps the statement and the session.
- Redis: a failed check closes its connection and no longer keeps reconnecting in the background.
- RCON: a server that never answers the login, or answers with something that is not RCON, fails the check. Answers that arrive in several packets are read completely, and several commands in one check no longer mix up their answers.
- SMTP: several recipient and sign-in items in one check take turns on the shared connection, so each gets its own answers.
- SNMP: a malformed reply ends in a timeout.

`@checkstack/net-probe-utils` exports `createSerialQueue`, which runs tasks one after the other.
