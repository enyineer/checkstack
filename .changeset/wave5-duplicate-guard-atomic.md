---
"@checkstack/backend-api": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/logstream-backend": minor
---

The collector duplicate guard now also covers `updateConfiguration` (excluding the check being edited) and is atomic: collectors may implement `duplicateKey`, and create/update hold a transaction-scoped Postgres advisory lock per key around "check, then write", so two concurrent creates yield one `CONFLICT`. The `pattern-occurrence` collector keys on stream + pattern. No schema change.

BREAKING CHANGES:

- `healthcheck.updateConfiguration` now runs the same duplicate guard as create (excluding the check being edited): an update that would make a check duplicate another (log pattern alerts: same stream and pattern) fails with `CONFLICT`. Create and update are serialized per key, so two concurrent creates yield exactly one `CONFLICT`.
