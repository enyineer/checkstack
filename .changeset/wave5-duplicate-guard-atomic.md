---
"@checkstack/backend-api": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/logstream-backend": minor
---

The collector duplicate guard now also covers `updateConfiguration` (excluding the check being edited) and is atomic: collectors may implement `duplicateKey`, and create/update hold a transaction-scoped Postgres advisory lock per key around "check, then write", so two concurrent creates yield one `CONFLICT`. The `pattern-occurrence` collector keys on stream + pattern. No schema change.
