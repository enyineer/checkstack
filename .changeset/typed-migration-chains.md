---
"@checkstack/common": major
"@checkstack/backend-api": major
"@checkstack/backend": patch
"@checkstack/auth-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/auth-github-backend": patch
"@checkstack/auth-ldap-backend": patch
"@checkstack/auth-saml-backend": patch
"@checkstack/healthcheck-dns-backend": patch
"@checkstack/healthcheck-grpc-backend": patch
"@checkstack/healthcheck-http-backend": patch
"@checkstack/healthcheck-mysql-backend": patch
"@checkstack/healthcheck-ping-backend": patch
"@checkstack/healthcheck-postgres-backend": patch
"@checkstack/healthcheck-redis-backend": patch
"@checkstack/healthcheck-script-backend": patch
"@checkstack/healthcheck-tcp-backend": patch
"@checkstack/healthcheck-tls-backend": patch
"@checkstack/integration-jira-backend": patch
"@checkstack/integration-script-backend": patch
---

Versioned migrations are a typed chain: `migrationChain<V1>().step(...)` passes each step the previous step's output, and `Versioned`, `defineSettings`, auth strategies and aggregated results require the chain to end in the schema's input shape, so a migration producing the wrong shape no longer compiles. A chain can declare real version-1 `examples`; a repo test migrates and validates every registered definition's examples. Stored data and migration behaviour are unchanged.

BREAKING CHANGES:
- `migrations` on `Versioned`, `defineSettings`, `AuthStrategy` and `VersionedAggregated` takes a `MigrationChain` built with `migrationChain<V1>().step(...)` instead of an array of `Migration`s.
- `MigrationBuilder` is removed. Use `migrationChain`.
- `Versioned.migrations` returns the erased `MigrationStep[]`; use `migrateRecord` to run them.
