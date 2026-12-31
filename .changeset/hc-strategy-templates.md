---
"@checkstack/backend-api": minor
"@checkstack/healthcheck-container-backend": minor
"@checkstack/healthcheck-dns-backend": minor
"@checkstack/healthcheck-grpc-backend": minor
"@checkstack/healthcheck-http-backend": minor
"@checkstack/healthcheck-jenkins-backend": minor
"@checkstack/healthcheck-mysql-backend": minor
"@checkstack/healthcheck-ping-backend": minor
"@checkstack/healthcheck-postgres-backend": minor
"@checkstack/healthcheck-rcon-backend": minor
"@checkstack/healthcheck-redis-backend": minor
"@checkstack/healthcheck-script-backend": minor
"@checkstack/healthcheck-snmp-backend": minor
"@checkstack/healthcheck-ssh-backend": minor
"@checkstack/healthcheck-tcp-backend": minor
"@checkstack/healthcheck-tls-backend": minor
---

Add strategy templates: ready-made starting points for a new health check.

A strategy declares `templates` (`StrategyTemplate`: label, description, icon, optional config and the collectors to start with, and an optional `featured` position). Every built-in strategy ships one; the featured ones are Website or API (HTTP), Port (TCP), Database (PostgreSQL), TLS certificate, TypeScript script and Shell script.
