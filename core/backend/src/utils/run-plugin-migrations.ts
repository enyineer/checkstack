import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate as defaultMigrate } from "drizzle-orm/node-postgres/migrator";
import type { Pool, PoolClient } from "pg";
import { rootLogger } from "../logger";
import { buildPendingIndexesOnline } from "./online-index-builds";
import { inspectMigrations, type MigrationDrift } from "./migration-drift";
import {
  readPluginOwnedObjects,
  relocateLegacyPublicObjects,
} from "./relocate-legacy-public-objects";

type MigrationDb = NodePgDatabase<Record<string, unknown>>;

export interface RunPluginMigrationsArgs {
  /** Shared admin pool; the helper checks out ONE dedicated client from it. */
  pool: Pick<Pool, "connect">;
  /** Absolute path to the plugin's Drizzle migrations folder. */
  migrationsFolder: string;
  /**
   * Postgres schema the plugin's objects live in (e.g. `plugin_healthcheck`).
   * Also used by Drizzle for the per-plugin `__drizzle_migrations` table.
   */
  migrationsSchema: string;
  /**
   * Schemas of ids the plugin was known by. When one exists and the current
   * one does not, it is renamed BEFORE migrating, so a renamed plugin keeps its
   * data instead of starting with an empty schema.
   */
  previousSchemas?: readonly string[];
  /**
   * Runs first, under the migration lock: settle who owns the schema before
   * anything is created in it (see `displaced-plugin-data.ts`).
   */
  settleOwnership?: (args: {
    client: PoolClient;
    schema: string;
    migrationsFolder: string;
  }) => Promise<void>;
  /**
   * Compares the shipped files with what this database applied and records the
   * new ones. Injectable for tests.
   */
  inspect?: (args: {
    client: PoolClient;
    schema: string;
    migrationsFolder: string;
  }) => Promise<{ drift: MigrationDrift; record: () => Promise<void> }>;
  /**
   * Builds the Drizzle instance the migrator runs against. Defaults to one
   * bound to the pinned `client`. Injectable so tests can run without a real
   * connection.
   */
  createMigrationDb?: (client: PoolClient) => MigrationDb;
  /** Drizzle's migrator. Injectable for tests. */
  migrate?: (
    db: MigrationDb,
    config: { migrationsFolder: string; migrationsSchema: string },
  ) => Promise<void>;
  /**
   * Moves the plugin's objects that earlier deploys left in `public` into the
   * plugin schema, before migrations run. Injectable for tests.
   */
  relocateLegacyObjects?: (args: {
    client: PoolClient;
    schema: string;
    migrationsFolder: string;
  }) => Promise<void>;
  /**
   * Builds the pending plain `CREATE INDEX` statements of already-existing
   * tables online (`CONCURRENTLY`, outside a transaction) and rewrites them to
   * `IF NOT EXISTS` in `migrationsFolder` (which must be a disposable runtime
   * copy). Injectable for tests.
   */
  buildIndexesOnline?: (args: {
    client: PoolClient;
    schema: string;
    migrationsFolder: string;
  }) => Promise<unknown>;
  /**
   * Serializes the whole migration pass of one plugin across pods. Injectable
   * for tests.
   */
  migrationLock?: MigrationLock;
}

export interface MigrationLock {
  acquire: (args: { client: PoolClient; schema: string }) => Promise<void>;
  release: (args: { client: PoolClient; schema: string }) => Promise<void>;
}

const LOCK_NAMESPACE = "checkstack:plugin-migrations:";

/**
 * A SESSION advisory lock on the pinned migration connection, one key per
 * plugin schema. N pods starting at once queue here; the pod that gets in
 * after another has finished sees the migrations as applied and does nothing.
 * Session scope is required: the online index builds run outside a
 * transaction, so a transaction-scoped lock would not cover them.
 *
 * Waiters POLL `pg_try_advisory_lock` instead of blocking in
 * `pg_advisory_lock`. A blocked lock request is a running statement with a
 * snapshot, and `CREATE INDEX CONCURRENTLY` waits for every such transaction
 * to finish - so the holder's index build would wait for the waiter while the
 * waiter waits for the holder (a real deadlock, reproduced in the IT test).
 * Between polls a waiter is idle and invisible to the build.
 */
const LOCK_POLL_INTERVAL_MS = 250;

export const advisoryMigrationLock: MigrationLock = {
  acquire: async ({ client, schema }) => {
    let announced = false;
    while (true) {
      const result = await client.query<{ locked: boolean }>(
        "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked",
        [`${LOCK_NAMESPACE}${schema}`],
      );
      if (result.rows[0]?.locked) return;
      if (!announced) {
        announced = true;
        rootLogger.info(
          `Waiting for another instance to finish migrating ${schema}...`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, LOCK_POLL_INTERVAL_MS));
    }
  },
  release: async ({ client, schema }) => {
    await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [
      `${LOCK_NAMESPACE}${schema}`,
    ]);
  },
};

const defaultBuildIndexesOnline = async ({
  client,
  schema,
  migrationsFolder,
}: {
  client: PoolClient;
  schema: string;
  migrationsFolder: string;
}): Promise<unknown> =>
  buildPendingIndexesOnline({
    client,
    schema,
    migrationsFolder,
    logger: {
      info: (message) => rootLogger.info(message),
      warn: (message, ...rest) => rootLogger.warn(message, ...rest),
    },
  });

const defaultRelocateLegacyObjects = async ({
  client,
  schema,
  migrationsFolder,
}: {
  client: PoolClient;
  schema: string;
  migrationsFolder: string;
}): Promise<void> => {
  const owned = readPluginOwnedObjects(migrationsFolder);
  await relocateLegacyPublicObjects({ client, schema, owned });
};

/** Rename the schema of a former plugin id, when the current one is not there yet. */
async function adoptPreviousSchema({
  client,
  migrationsSchema,
  previousSchemas,
}: {
  client: PoolClient;
  migrationsSchema: string;
  previousSchemas: readonly string[];
}): Promise<void> {
  if (previousSchemas.length === 0) return;
  const { rows } = await client.query<{ schema_name: string }>(
    "SELECT schema_name FROM information_schema.schemata WHERE schema_name = ANY($1)",
    [[migrationsSchema, ...previousSchemas]],
  );
  const present = new Set(rows.map((row) => row.schema_name));
  if (present.has(migrationsSchema)) return;
  const previous = previousSchemas.find((schema) => present.has(schema));
  if (!previous) return;
  rootLogger.info(`🔄 Renaming schema ${previous} -> ${migrationsSchema}`);
  await client.query(`ALTER SCHEMA "${previous}" RENAME TO "${migrationsSchema}"`);
}

/**
 * Run a plugin's Drizzle migrations on a SINGLE pinned pool connection.
 *
 * ## Strict, isolated search_path
 *
 * Plugin migrations are schema-agnostic: they reference the plugin's tables,
 * types, and enums *unqualified* and rely on `search_path` to resolve them. We
 * run them with a STRICT `search_path = "<plugin_schema>"` (no `public`
 * fallback) so new objects can only ever land in the plugin schema, and a
 * migration that references something not in that schema fails loudly instead
 * of silently reading or writing `public`.
 *
 * The schema is created BEFORE the `SET`. That ordering matters: if the schema
 * did not exist, an unqualified `CREATE TABLE` would have nowhere to go and
 * Postgres would error - which is the safe outcome we want, not a silent
 * fallthrough.
 *
 * ## Relocating legacy `public` objects first
 *
 * Some installs created the plugin's objects in `public` (pre-isolation
 * deploys), which is exactly what a strict search_path would choke on. Before
 * migrating, {@link relocateLegacyPublicObjects} moves any of the plugin's
 * objects that are still in `public` into the plugin schema using
 * fully-qualified `ALTER ... SET SCHEMA` (so it needs no search_path of its
 * own). After it runs, everything the plugin owns lives in the plugin schema
 * and the strict search_path resolves cleanly. It is idempotent, so fresh and
 * already-migrated installs are no-ops.
 *
 * ## Online index builds and the migration lock
 *
 * Plain `CREATE INDEX` statements on tables that already exist would block
 * writes for the whole (single-transaction) migration. Before the migrator
 * runs, {@link buildPendingIndexesOnline} builds them `CONCURRENTLY` outside a
 * transaction and rewrites them to `IF NOT EXISTS` in `migrationsFolder` (the
 * disposable runtime copy). The whole pass runs under a per-schema session
 * advisory lock so only one pod builds; late pods find nothing pending.
 *
 * ## Why a pinned connection
 *
 * The `search_path` must be set on the exact connection the migration
 * statements run on. Setting it at the *session* level on the shared pool does
 * NOT guarantee that, for the same reason session-level advisory locks don't
 * (see `advisory-lock.ts`): Drizzle's `migrate()` wraps all pending migrations
 * in one transaction, and with a `pg.Pool` that transaction can check out a
 * *different* physical connection than the one the `SET` ran on. Binding the
 * migrator (and the relocation) to ONE pinned client guarantees every statement
 * runs on the connection we prepared.
 */
export async function runPluginMigrations({
  pool,
  migrationsFolder,
  migrationsSchema,
  createMigrationDb = (client) => drizzle(client),
  migrate = defaultMigrate,
  relocateLegacyObjects = defaultRelocateLegacyObjects,
  buildIndexesOnline = defaultBuildIndexesOnline,
  migrationLock = advisoryMigrationLock,
  previousSchemas = [],
  settleOwnership,
  inspect = inspectMigrations,
}: RunPluginMigrationsArgs): Promise<MigrationDrift> {
  const client = await pool.connect();
  let lockHeld = false;
  let discardClient = false;
  try {
    await migrationLock.acquire({ client, schema: migrationsSchema });
    lockHeld = true;

    await settleOwnership?.({
      client,
      schema: migrationsSchema,
      migrationsFolder,
    });
    await adoptPreviousSchema({ client, migrationsSchema, previousSchemas });

    // Create the schema BEFORE anything points at it, so relocated and newly
    // created objects have a home and never fall through to `public`.
    await client.query(`CREATE SCHEMA IF NOT EXISTS "${migrationsSchema}"`);

    // Move any of this plugin's objects that earlier deploys left in `public`
    // into the plugin schema, so the strict search_path below resolves them.
    await relocateLegacyObjects({
      client,
      schema: migrationsSchema,
      migrationsFolder,
    });

    // Strict search_path: plugin schema only, no `public` fallback.
    await client.query(`SET search_path = "${migrationsSchema}"`);

    // Before the index step rewrites the files of this disposable copy.
    const { drift, record } = await inspect({
      client,
      schema: migrationsSchema,
      migrationsFolder,
    });

    // Online index builds for existing tables, before the transactional run.
    await buildIndexesOnline({
      client,
      schema: migrationsSchema,
      migrationsFolder,
    });

    await migrate(createMigrationDb(client), {
      migrationsFolder,
      migrationsSchema,
    });
    await record();
    return drift;
  } finally {
    // Reset before the client returns to the pool so the setting never leaks
    // onto an unrelated query that later reuses this physical connection.
    try {
      await client.query("SET search_path = public");
    } catch (resetError) {
      // Best-effort: the release below still returns the connection. Reference
      // the binding so lint doesn't flag an empty catch.
      void resetError;
    }
    if (lockHeld) {
      try {
        await migrationLock.release({ client, schema: migrationsSchema });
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
