import { drizzle } from "drizzle-orm/node-postgres";
import { migrate as defaultMigrate } from "drizzle-orm/node-postgres/migrator";
import type { Pool } from "pg";
import {
  advisoryMigrationLock,
  type MigrationLock,
} from "./run-plugin-migrations";
import { readPendingMigrations } from "./online-index-builds";

/**
 * Lock key of the core chain. Plugin chains key on their `plugin_*` schema, so
 * this can never collide with one.
 */
const CORE_MIGRATION_LOCK_KEY = "core";

/**
 * Apply the backend's own (core) Drizzle migrations, serialized across pods.
 *
 * The platform boots N pods against ONE database, and a rollout starts them
 * together. Drizzle's migrator only wraps a pass in a transaction: it does not
 * lock. Two pods that both read "migration X is pending" both run it, and the
 * loser dies on `relation "..." already exists` (or a duplicate-key insert into
 * the journal) and exits. Plugin chains were already serialized with a session
 * advisory lock; the core chain was not.
 *
 * The lock is a session lock held on ONE pinned connection for the whole pass,
 * and the migrator runs on that same connection. A pod that waits polls
 * (`advisoryMigrationLock`), then finds the chain applied and does nothing.
 *
 * Connections run in UTC (see `database-client.ts`), but earlier releases wrote
 * `now()` in the zone of the server. A pending migration that reads
 * `current_setting('TimeZone')` converts such values, so it runs in the
 * server's own zone.
 */
export async function runCoreMigrations({
  pool,
  migrationsFolder,
  migrate = defaultMigrate,
  migrationLock = advisoryMigrationLock,
}: {
  pool: Pick<Pool, "connect">;
  migrationsFolder: string;
  migrate?: typeof defaultMigrate;
  migrationLock?: MigrationLock;
}): Promise<void> {
  const client = await pool.connect();
  let lockHeld = false;
  let discardClient = false;
  let needsServerZone = false;
  try {
    await migrationLock.acquire({ client, schema: CORE_MIGRATION_LOCK_KEY });
    lockHeld = true;
    const pending = await readPendingMigrations({
      client,
      schema: "drizzle",
      migrationsFolder,
    });
    needsServerZone = pending.some(({ statements }) =>
      statements.some((sql) => sql.includes("current_setting('TimeZone')")),
    );
    if (needsServerZone) await client.query("RESET TIME ZONE");
    await migrate(drizzle(client), { migrationsFolder });
  } finally {
    if (needsServerZone) {
      try {
        await client.query("SET TIME ZONE 'UTC'");
      } catch {
        discardClient = true;
      }
    }
    if (lockHeld) {
      try {
        await migrationLock.release({ client, schema: CORE_MIGRATION_LOCK_KEY });
      } catch (unlockError) {
        // A session lock that cannot be released must not return to the pool
        // still held: destroy the connection (which frees the lock).
        void unlockError;
        discardClient = true;
      }
    }
    client.release(discardClient ? true : undefined);
  }
}
