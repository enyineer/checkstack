---
"@checkstack/healthcheck-backend": minor
"@checkstack/automation-backend": minor
"@checkstack/telemetry-backend": minor
---

Secret usage reads no longer scan whole tables: each owning table gets a generated `references_secrets` column with a partial index (new migrations), and the secret-usage contributors filter on it. The generated columns are computed by Postgres, so no data migration is needed.
