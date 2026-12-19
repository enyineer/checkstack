---
"@checkstack/healthcheck-tls-backend": minor
"@checkstack/healthcheck-postgres-backend": minor
"@checkstack/healthcheck-mysql-backend": minor
---

The TLS, PostgreSQL and MySQL collectors declare their result contract (assertable fields, default rules) and a result viewer. TLS captures the certificate chain (ephemeral `chain` field) for the chain viewer and defaults to `valid isTrue` plus `daysRemaining greaterThan 14` at degraded severity. The SQL collectors capture the first 50 returned rows (ephemeral `rows` field) for the result grid.
