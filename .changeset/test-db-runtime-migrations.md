---
"@checkstack/backend-api": minor
"@checkstack/backend": patch
"@checkstack/test-utils-backend": patch
---

Integration-test databases now apply plugin migrations exactly as the runtime does (`"public".` references stripped by the shared `prepareRuntimeMigrationsFolder`, now exported from `@checkstack/backend-api`), so a migration that only works at startup can no longer pass or fail differently in tests.
