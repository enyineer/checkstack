---
"@checkstack/healthcheck-backend": patch
---

Document the health-check migration `0023_neat_paper_doll`, which builds `health_check_runs_system_time_idx` without `CONCURRENTLY` (migrations run in one transaction and an applied migration cannot be edited). On a large `health_check_runs` table the deploy briefly blocks writes while the index builds. Operators of large installs can build the index beforehand with `CREATE INDEX CONCURRENTLY` and record the migration as applied; the exact procedure is in the Upgrading guide. The migration is not `IF NOT EXISTS`, so building the index alone would make it fail.
