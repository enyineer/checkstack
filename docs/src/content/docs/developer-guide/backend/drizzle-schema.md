---
title: "Drizzle Schema Isolation"
description: "Per-plugin Postgres schema isolation, how the loader sets search_path, and how to define tables in your plugin."
---

## Overview

Each plugin in Checkstack has its own isolated database schema (e.g., `plugin_catalog`, `plugin_auth`). This ensures plugins don't conflict with each other and allows for clean separation of concerns.

## How It Works

Plugins define tables using Drizzle's `pgTable()` function. At runtime, the plugin loader sets `search_path` on each plugin's database connection to route queries to the correct schema.

```typescript
// plugins/my-feature-backend/src/schema.ts
import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

// Define tables using pgTable (no schema prefix needed)
export const items = pgTable("items", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  description: text("description"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});
```

## Generated Migrations

When you run `bun run generate` (which runs `checkstack-migrate-generate`, one shared drizzle config for every backend, so a package has no `drizzle.config.ts` of its own), Drizzle produces **schema-agnostic** migrations:

```sql
CREATE TABLE "items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "description" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
```

At runtime, the plugin's `search_path` ensures tables are created in the correct schema (e.g., `plugin_my-feature`).

The loader runs each plugin's migrations on a **single pinned connection**
checked out from the shared admin pool, with a **strict** `search_path =
"plugin_{id}"` (no `public` fallback). The plugin schema is created first, so
unqualified `CREATE TABLE` / `CREATE TYPE` statements can only ever land in the
plugin schema - never `public`.

It sets `search_path` on the pinned connection (rather than at the session level
on the shared pool) for the same connection-affinity reason that applies to
[session advisory locks](#advisory-locks): `migrate()` runs its statements
inside a transaction that the pool may service on a different physical
connection than a session-level `SET` ran on.

### Relocating legacy `public` objects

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

> [!WARNING]
> Do not reintroduce a `public` fallback in the migration `search_path` to
> "fix" an object that lives in `public`. That lets a future `CREATE TABLE`
> silently land in `public` whenever the plugin schema is missing or empty.
> Relocate the stray object into the plugin schema instead.

### Online index builds

Drizzle runs a plugin's pending migrations in one transaction, so a plain `CREATE INDEX` on an existing table would block writes for the whole build. Write the migration as normal drizzle-generated SQL; the runner builds the index online for you. Before the migrator starts, `runPluginMigrations` (see `core/backend/src/utils/online-index-builds.ts`):

1. Reads the plugin's `__drizzle_migrations` table and lists the **pending** migrations with drizzle's own rule (journal `when` newer than the latest applied `created_at`).
2. Selects each plain `CREATE [UNIQUE] INDEX` whose table already exists. An index on a table created in the same pending batch is skipped, because that table is new and empty.
3. When the index covers a column that a pending `ALTER TABLE ... ADD COLUMN` adds to that existing table (in the same migration or an earlier pending one), runs that statement first as `ADD COLUMN IF NOT EXISTS`. Adding a column is a quick catalog change, so the column exists before the index is built.
4. Runs `CREATE [UNIQUE] INDEX CONCURRENTLY IF NOT EXISTS ...` outside any transaction, logging the index, table and duration. An `INVALID` leftover from an interrupted attempt (`pg_index.indisvalid = false`) is dropped with `DROP INDEX CONCURRENTLY` and rebuilt.
5. Rewrites every statement it ran (the index and any column added early) to its `IF NOT EXISTS` form in the runtime copy of the migrations folder, so the transactional migration is a no-op for them.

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
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "idempotency_key" text;
CREATE UNIQUE INDEX IF NOT EXISTS "notifications_user_idempotency_uq" ON "notifications" USING btree ("user_id","idempotency_key") WHERE idempotency_key IS NOT NULL;
```

Statements between the `ADD COLUMN` and the index (a backfill `UPDATE`, an `ALTER COLUMN ... SET NOT NULL`) still run inside the migration, in order. Only a single-action `ADD COLUMN` is run early. The index is left to the migration, with an info log and no warning, when:

- the `ADD COLUMN` cannot run yet, for example because its type or a referenced table is created by the same batch,
- an earlier pending `ALTER TABLE` of that table drops or renames the column, or adds it twice,
- the online build reports that an object it needs does not exist yet (a column added by a multi-action `ALTER TABLE`, a type, a function).

If an online build fails for another reason (most often a `UNIQUE` index over duplicate rows), the runner removes any invalid index, logs a warning and leaves that statement untouched, so the migration builds it in its transaction as before and fails the same way. No data is lost. A column added early stays in place; its statement is idempotent in the migration, so the next start runs the same steps again.

The rewrite only touches the temporary copy, never the committed files. Drizzle decides what is pending by comparing the journal's `when` with the latest applied `created_at`; it stores a content hash but never compares it, so a rewritten statement does not affect already-applied databases or later runs.

The whole pass for a plugin runs under a session advisory lock (one key per plugin schema), so when several pods start at once only one builds and the others find nothing pending. Waiters poll `pg_try_advisory_lock` rather than block: a blocked lock request holds a snapshot, and `CREATE INDEX CONCURRENTLY` waits for all older snapshots, which would deadlock with the builder.

## Change a schema after its first migration

> [!CAUTION]
> Never edit, rename, reorder or delete an existing migration, not even one you added a minute ago. A database that already ran it skips your change or fails with `relation ... already exists`. Typecheck and tests do not catch this.

1. Change `schema.ts` to the state you want.
2. Run `bun run generate`. It writes the next `.sql` file, the snapshot and the journal entry. Never write those by hand.
3. If rows must change first (remove duplicates before a unique index, fill a column before `NOT NULL`), add the SQL to the NEW file, before the constraint, separated by `--> statement-breakpoint`:

   ```sql
   UPDATE "items" SET "priority" = 'normal' WHERE "priority" IS NULL;
   --> statement-breakpoint
   ALTER TABLE "items" ALTER COLUMN "priority" SET NOT NULL;
   ```

4. Try it against a database at the previous version, not only an empty one. `bun run dev` keeps its database between runs, so it is one.

## Migration Tracking

> [!IMPORTANT]
> Each plugin's migrations are tracked in its own `plugin_{id}.__drizzle_migrations` table. This is configured automatically by the plugin loader using the `migrationsSchema` option.

This per-plugin tracking ensures:
- Migrations for plugin A don't affect plugin B
- Each plugin's migration history is isolated
- Baseline regeneration for one plugin doesn't impact others

## Changed migrations

Drizzle decides what to run by the time stamp of each migration, so it never notices that a file it already ran was edited. The platform keeps a digest of every shipped file next to the migrations table and warns when one changed ([CSP115](/checkstack/developer-guide/reference/boot-rules/#csp115)). `bun run doctor` finds the more common mistake before you pack: a `schema.ts` that is ahead of the migrations.

## Rename a plugin

The plugin id is part of the schema name, of stored settings, of access rule and capability ids in roles, and of the resource types in team grants. Avoid renaming a released plugin. If you must, list the ids it had before, oldest first:

```ts
export const pluginMetadata = definePluginMetadata({
  pluginId: "new-name",
  title: "Widgets",
  previousPluginIds: ["first-name", "old-name"],
});
```

The people who run your plugin do nothing. On the next start the host carries over, before your migrations run:

- the schema `plugin_old-name` with all tables, rows and the migration history (Postgres renames it in place),
- your rows in `ConfigService` and `coreServices.settings`,
- what roles and teams were granted on your access rules, capabilities and resource types.

If an earlier version of your plugin already ran under the new id and created a schema there, the host uses the old data when that schema is empty, and renames the empty one to `replaced_...`. When both hold data, it changes nothing: your plugin runs with the data it has now, and an administrator sees a banner with two buttons that decide which data to use. Nothing is ever dropped.

You have to migrate the ids that OTHER plugins store about yours, because only they know where those are: strategy, action, source type or widget ids (`old-name.my-strategy`) in health checks, automations, notification settings, telemetry sources and dashboards. Keep such an id stable instead of renaming it. While instances of the old and the new version run side by side, the old ones cannot reach your plugin's tables any more. When an upgrade that renames the plugin fails on the instance where it was installed, everything moves back and the old version runs again.

> [!CAUTION]
> Never list the id of another plugin. An id that belongs to an installed plugin is refused ([CSP106](/checkstack/developer-guide/reference/boot-rules/#csp106)), and the data of a built-in plugin is never adopted.

## Dependencies

Backend plugins with database schemas need:

```json
{
  "dependencies": {
    "@checkstack/backend-api": "^0.38.0",
    "@checkstack/common": "^0.25.0",
    "drizzle-orm": "^0.45.0"
  },
  "devDependencies": {
    "@checkstack/drizzle-helper": "^0.0.6",
    "drizzle-kit": "^0.31.10"
  },
  "scripts": {
    "generate": "checkstack-migrate-generate"
  }
}
```

A scaffolded plugin has them. `checkstack-migrate-generate` comes from `@checkstack/drizzle-helper` and brings the drizzle configuration.

## Schema Naming Convention

Schema names follow the pattern `plugin_{pluginId}`:

- `pluginId: "catalog"` → schema `plugin_catalog`
- `pluginId: "auth"` → schema `plugin_auth`
- `pluginId: "my-feature"` → schema `plugin_my-feature`

> **Note**: A dash stays a dash, so quote the name in SQL you type yourself: `SELECT * FROM "plugin_my-feature"."items"`.

## SafeDatabase Type

Plugin database interactions should use `SafeDatabase<S>` instead of `NodePgDatabase<S>`:

```typescript
import type { SafeDatabase } from "@checkstack/backend-api";
import type * as schema from "./schema";

type Db = SafeDatabase<typeof schema>;
```

**Why SafeDatabase?**

Drizzle's `NodePgDatabase` includes a `query` property for the [Relational Query API](https://orm.drizzle.team/docs/rqb). However, this API bypasses PostgreSQL's `search_path` mechanism and can access tables in other schemas, which breaks plugin isolation.

The platform's scoped database proxy **blocks relational queries at runtime** and throws an error. `SafeDatabase` prevents this at **compile-time** by omitting the `query` property:

```typescript
// SafeDatabase is just NodePgDatabase without 'query'
type SafeDatabase<S> = Omit<NodePgDatabase<S>, "query">;
```

**Blocked API:**

```typescript
// ❌ This will fail at runtime (blocked by scoped database proxy)
const config = await db.query.items.findFirst({
  where: eq(items.id, id),
});
```

**Recommended Pattern:**

```typescript
// ✅ Use standard select queries
const [config] = await db
  .select()
  .from(items)
  .where(eq(items.id, id))
  .limit(1);
```

## Batching queries with `withScopedTransaction`

Because the scoped proxy wraps every standalone statement in its own
transaction (it has to, so `SET LOCAL search_path` applies to that statement),
a hot path that issues several queries in sequence pays the `BEGIN` /
`SET LOCAL` / `COMMIT` round-trips once per query and checks a connection out
that many times. On a `1 + N` read (a parent row then one row per child) or a
write group (an `insert` then an `upsert`) that overhead multiplies.

`withScopedTransaction` from `@checkstack/backend-api` runs several scoped
queries under a SINGLE `SET LOCAL search_path` (one transaction), so the proxy
pays those round-trips once for the whole batch:

```typescript
import { withScopedTransaction } from "@checkstack/backend-api";

const status = await withScopedTransaction({
  db,
  run: async (tx) => {
    const [parent] = await tx.select().from(parents).where(eq(parents.id, id));
    const children = await tx
      .select()
      .from(kids)
      .where(eq(kids.parentId, id));
    return derive(parent, children); // one SET LOCAL, not two
  },
});
```

Queries inside the callback run on `tx`, NOT the outer `db`. When you pass `tx`
to a helper that runs its own queries, type that helper's db parameter as
`SafeDatabase<S> | ScopedTransaction<S>` (or the alias `ScopedQueryRunner<S>`)
so it accepts either the scoped db (called standalone) or a transaction handle
(composed inside a batch). Reach for this on measured hot paths; a single
query does not need it.

> [!NOTE]
> The health-check executor uses this for `getSystemHealthStatus` (a `1 + N`
> read run several times per check tick) and for its run-plus-aggregate write,
> collapsing many per-tick proxy transactions into one each.

## Advisory locks

Each plugin query runs through the scoped database proxy, which wraps every
statement in its own short transaction on a connection borrowed from the
shared pool and returned immediately. That breaks Postgres **session-level**
advisory locks (`pg_try_advisory_lock` / `pg_advisory_unlock`): the acquire
and the release run on different pooled connections, so the unlock no-ops and
the lock leaks. Do NOT call the session-lock functions through the scoped
`db`.

Use the `coreServices.advisoryLock` service instead. It checks out one
dedicated client from a **separate lock pool** (NOT the shared admin pool),
acquires the session lock on it, and returns a handle whose `release()` runs
the unlock on the SAME client before returning it to the pool. Use it for
locks held for a long time (e.g. an election held across a slow background
job), where a long-open transaction would be unacceptable:

```typescript
import { coreServices } from "@checkstack/backend-api";

env.registerInit({
  deps: { advisoryLock: coreServices.advisoryLock },
  init: async ({ advisoryLock }) => {
    const lock = await advisoryLock.tryAcquire("my-plugin.some-election");
    if (!lock) return; // another instance holds it
    try {
      await doTheLongRunningWork();
    } finally {
      await lock.release();
    }
  },
});
```

Keys are arbitrary strings hashed into Postgres' global 64-bit lock space, so
namespace them per plugin (e.g. `"my-plugin.<purpose>"`).

For a SHORT critical section, prefer `advisoryLock.withXactLock`, which wraps
acquire + work + release using `pg_advisory_xact_lock` (it auto-releases at
COMMIT, so a leak is impossible). The lock transaction runs on the **dedicated
lock pool**, while `fn` does its work on the admin pool as usual:

```typescript
await advisoryLock.withXactLock({
  key: `my-plugin.dedupe:${someId}`,
  fn: async () => {
    // find-then-create, serialized per key (runs on the admin-pool `db`)
  },
});
```

> [!CAUTION]
> Why two pools? A held advisory lock keeps its connection checked out for the
> lock's whole lifetime while the gated work runs on a *different* connection.
> If both came from one pool, then at concurrency >= pool size every slot
> becomes a lock-holder waiting for a work connection that can never free up -
> a self-inflicted deadlock that surfaces as connections stuck `idle in
> transaction` on `pg_advisory_xact_lock` and every request hanging into a 502.
> Drawing lock connections from a separate pool makes the acquire graph acyclic
> (`lockPool -> adminPool`, never back), so that class of deadlock is
> impossible. Always go through `coreServices.advisoryLock`; never run an
> advisory lock through a plugin's scoped `db`.

### What if a critical section stalls?

Advisory locks lock **no rows or tables** - other queries against the same
tables run untouched. Only other callers of the **same key** block. But a
critical section whose `fn` hangs (an unbounded await) would otherwise hold its
key, and its lock-pool connection, open forever. Two server-enforced backstops
on the lock pool bound that (they can't be skipped by a stuck process):

- `idle_in_transaction_session_timeout` (`DATABASE_LOCK_IDLE_TX_TIMEOUT_MS`,
  default 30s): the lock transaction sits idle-in-transaction for the whole
  time `fn` runs, so a hang past this aborts the session - auto-releasing the
  lock and freeing the connection. The stall self-heals.
- `lock_timeout` (`DATABASE_LOCK_TIMEOUT_MS`, default 30s): a caller blocked
  waiting on a contended or stalled key aborts with a retryable error instead
  of blocking (and tying up a connection) indefinitely.

A crash or pod restart also ends the holding transaction, which auto-releases
the lock - so a stalled lock can never survive the process that held it. Keep
critical sections SHORT (a read-then-write); never do unbounded external work
(HTTP, etc.) inside one.

### Connection budget

The platform runs as N pods sharing one Postgres, so size both pools off
`max_connections`, NOT the plugin count (connections are never pinned
per-plugin - the scoped proxy borrows and returns one per transaction):

```text
N_pods * (DATABASE_POOL_MAX + DATABASE_LOCK_POOL_MAX) <= max_connections - headroom
```

Both pools also set `connectionTimeoutMillis` (`DATABASE_POOL_CONNECTION_TIMEOUT_MS`,
default 10s) so an exhausted pool fails fast and self-heals instead of hanging
forever. Tunable env vars: `DATABASE_POOL_MAX` (default 20),
`DATABASE_LOCK_POOL_MAX` (default 10), `DATABASE_POOL_IDLE_TIMEOUT_MS`
(default 30s).

## See Also

- [Backend Plugins](/checkstack/developer-guide/backend/plugins/)
- [Plugin Templates](/checkstack/developer-guide/examples/plugin-templates/)
