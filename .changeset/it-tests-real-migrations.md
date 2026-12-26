---
"@checkstack/test-utils-backend": minor
---

`withTestDb` now exposes the raw `pool` bound to the test schema and `openPool({ max? })`, which opens another independent pool on the same schema (closed by `dispose()`), so cross-pod conformance tests can simulate several pods on one migrated schema. The new `TestDbPool` type is exported. Every integration test that hand-wrote `CREATE TABLE` for its own package's tables now builds them from the package's real migrations through `withTestDb`, and a guard test fails when an `*.it.test.ts` hand-writes a table its package's `schema.ts` declares.
