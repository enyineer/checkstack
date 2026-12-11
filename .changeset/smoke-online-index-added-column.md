---
"@checkstack/backend": patch
---

Online index builds now cover an index on a column that the same pending migrations add. The runner adds that column first (`ADD COLUMN IF NOT EXISTS`, a quick catalog change), then builds the index with `CREATE INDEX CONCURRENTLY`, so writers are not blocked. Before, the build ran ahead of the `ADD COLUMN`, logged a misleading "duplicate rows" warning (`column "idempotency_key" does not exist` for `notifications_user_idempotency_uq`, the same for `incident_updates_source_key_uq`) and fell back to a blocking build inside the migration. An index whose dependency cannot be created early is left to the migration with an info log instead of a warning.
