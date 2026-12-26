---
"@checkstack/backend": minor
---

Plugin migrations now build indexes on existing tables online and automatically. Before a plugin's pending migrations run, the runner finds plain `CREATE [UNIQUE] INDEX` statements whose table already exists and builds them with `CREATE INDEX CONCURRENTLY IF NOT EXISTS` outside the migration transaction, so writes are never blocked. The statements are rewritten to `IF NOT EXISTS` in the runtime copy of the migrations folder (committed files stay untouched), which makes the transactional migration a no-op for them. An `INVALID` index left by an interrupted build is dropped and rebuilt; a failed build (for example a UNIQUE index over duplicate rows) falls back to the normal transactional migration with a warning. Each plugin's migration pass now also runs under a per-schema session advisory lock, so only one pod builds when several start at once. Users no longer need a manual pre-upgrade step for large tables such as the health-check run history.
