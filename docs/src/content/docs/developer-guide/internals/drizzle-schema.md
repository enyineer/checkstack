---
title: "Migration runner internals"
description: "How the platform runs plugin migrations: moving old tables out of public and building indexes online."
---

This page is for people who change the migration runner. To write a schema and its migrations, read [Drizzle schema isolation](/checkstack/developer-guide/backend/drizzle-schema/).

## Relocating legacy `public` objects

Some databases predate per-plugin schema isolation and have a plugin's tables
and enums sitting in `public` (runtime kept working because the scoped-db
search_path falls back to `public`). A strict migration search_path would not
find them, so before migrating, the loader **moves** any of the plugin's
objects still in `public` into `plugin_{id}` with fully-qualified
`ALTER ... SET SCHEMA` statements. The move is by-OID (columns, foreign keys,
enum references, and owned sequences keep working) and idempotent (an object is
moved only if it is in `public` and not already in the plugin schema), so fresh
and already-migrated installs are no-ops.

The set of objects to relocate is the **union of every Drizzle snapshot** under
the plugin's `drizzle/meta/`, not just the latest - so a table an early
migration created and a later one drops is moved into the plugin schema first,
letting its unqualified `DROP TABLE` resolve under the strict search_path.

Objects are matched by name, so two things are never moved: the tables the
platform itself keeps in `public`, and anything on behalf of a plugin an
administrator installed. Such a plugin may call its tables `plugins` or
`hook_outbox`; they are created in its own schema.

> [!WARNING]
> Do not reintroduce a `public` fallback in the migration `search_path` to
> "fix" an object that lives in `public`. That lets a future `CREATE TABLE`
> silently land in `public` whenever the plugin schema is missing or empty.
> Relocate the stray object into the plugin schema instead.

## Online index builds

Each migration runs in a transaction of its own (or in that of its [declared range](/checkstack/developer-guide/backend/drizzle-schema/#commit-several-migrations-together)), so a plain `CREATE INDEX` on an existing table would block writes for the whole build. Write the migration as normal drizzle-generated SQL; the runner builds the index online for you. Before the migrator starts, `runPluginMigrations` (see `core/backend/src/utils/online-index-builds.ts`):

1. Reads the plugin's `__drizzle_migrations` table and lists the **pending** migrations with drizzle's own rule (journal `when` newer than the latest applied `created_at`).
2. Selects each plain `CREATE [UNIQUE] INDEX` whose table already exists. An index on a table created in the same pending batch is skipped, because that table is new and empty.
3. When the index covers a column that a pending `ALTER TABLE ... ADD COLUMN` adds to that existing table (in the same migration or an earlier pending one), runs that statement first as `ADD COLUMN IF NOT EXISTS`. Adding a column is a quick catalog change, so the column exists before the index is built.
4. Runs `CREATE [UNIQUE] INDEX CONCURRENTLY IF NOT EXISTS ...` outside any transaction, logging the index, table and duration. An `INVALID` leftover from an interrupted attempt (`pg_index.indisvalid = false`) is dropped with `DROP INDEX CONCURRENTLY` and rebuilt.
5. Rewrites the index statement to its `IF NOT EXISTS` form in the runtime copy of the migrations folder, and takes out a column it added early, so the transactional migration has nothing to do for them. (`ADD COLUMN IF NOT EXISTS` would still lock the whole table until the migration commits.)

```sql
-- committed migration (never edited)
CREATE INDEX "health_check_runs_system_time_idx" ON "health_check_runs" USING btree ("system_id","timestamp");

-- what the migrator runs after the online build
CREATE INDEX IF NOT EXISTS "health_check_runs_system_time_idx" ON "health_check_runs" USING btree ("system_id","timestamp");
```

An index on a column the batch adds is built online too:

```sql
-- committed migration (never edited)
ALTER TABLE "notifications" ADD COLUMN "idempotency_key" text;
CREATE UNIQUE INDEX "notifications_user_idempotency_uq" ON "notifications" USING btree ("user_id","idempotency_key") WHERE idempotency_key IS NOT NULL;

-- run before the migrator, outside a transaction
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "idempotency_key" text;
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "notifications_user_idempotency_uq" ON "notifications" USING btree ("user_id","idempotency_key") WHERE idempotency_key IS NOT NULL;

-- what the migrator runs afterwards
SELECT 1; -- the column is there already
CREATE UNIQUE INDEX IF NOT EXISTS "notifications_user_idempotency_uq" ON "notifications" USING btree ("user_id","idempotency_key") WHERE idempotency_key IS NOT NULL;
```

Statements between the `ADD COLUMN` and the index (a backfill `UPDATE`, an `ALTER COLUMN ... SET NOT NULL`) still run inside the migration, in order. Only a single-action `ADD COLUMN` is run early. The index is left to the migration, with an info log and no warning, when:

- the `ADD COLUMN` cannot run yet, for example because its type or a referenced table is created by the same batch,
- an earlier pending `ALTER TABLE` of that table drops or renames the column, or adds it twice,
- the online build reports that an object it needs does not exist yet (a column added by a multi-action `ALTER TABLE`, a type, a function).

A `UNIQUE` index is never built early when a pending statement writes the rows of its table before the index is created, for example a renumbering or a de-duplication. Postgres checks a unique index row by row, so such a write would fail with the index in place. The migration creates it after the write. When an earlier, interrupted upgrade left that index or its column behind, the runner drops the index and makes the `ADD COLUMN` idempotent, so the upgrade continues on the next start.

An index that an earlier pending statement drops or renames, to create it anew under the same name, is left alone as well. The index in the database is then the released one, and the migration replaces it.

If an online build fails for another reason (most often a `UNIQUE` index over duplicate rows), the runner removes any invalid index, logs a warning and leaves that statement untouched, so the migration builds it in its transaction as before and fails the same way. No data is lost. A column added early stays in place, and the next start runs the same steps again.

The rewrite only touches the temporary copy, never the committed files. Drizzle decides what is pending by comparing the journal's `when` with the latest applied `created_at`; it stores a content hash but never compares it, so a rewritten statement does not affect already-applied databases or later runs.

The whole pass for a plugin runs under a session advisory lock (one key per plugin schema), so when several pods start at once only one builds and the others find nothing pending. Waiters poll `pg_try_advisory_lock` rather than block: a blocked lock request holds a snapshot, and `CREATE INDEX CONCURRENTLY` waits for all older snapshots, which would deadlock with the builder.
