import { getPluginSchemaName } from "@checkstack/drizzle-helper";
import type { PluginIdentity, Logger } from "@checkstack/common";
import type { Pool, PoolClient } from "pg";
import {
  advisoryMigrationLock,
  runPluginMigrations,
} from "./run-plugin-migrations";

/**
 * Keeping the data of a RENAMED plugin (`previousPluginIds`).
 *
 * The plugin id names the plugin's Postgres schema and its rows in
 * `plugin_configs`. Both move to the new id here, BEFORE the plugin's migrations
 * run: once they have run, a new and empty schema exists and the old data is
 * out of reach. Postgres renames a schema in place, so tables, rows, sequences
 * and the migration history (`__drizzle_migrations` lives in the schema) stay
 * exactly as they are, and the migrator applies only what is new.
 *
 * Nothing is ever dropped or overwritten. A schema that has to make room is
 * renamed (`replaced_...`), and when both ids hold data, both stay untouched and
 * an admin chooses in the app (`plugin_data_conflicts`).
 */

/** What one plugin id holds in the database. */
export interface PluginDataState {
  schemaExists: boolean;
  /** Any table of the schema has a row (the migration history does not count). */
  hasRows: boolean;
}

export interface AdoptionPlan {
  /** The previous id whose schema becomes the plugin's. */
  adopt: string | undefined;
  /** The plugin's own schema is empty and in the way: rename it first. */
  setAsideCurrent: boolean;
  /** Previous ids that hold data the plugin does not use. An admin decides. */
  conflicts: string[];
}

/**
 * PURE: which schema the plugin continues with. `previous` is ordered as the
 * plugin declares it, oldest first, so the LAST one with data is the most
 * recent.
 */
export function planAdoption({
  current,
  previous,
}: {
  current: PluginDataState;
  previous: ReadonlyArray<PluginDataState & { pluginId: string }>;
}): AdoptionPlan {
  const holdingData = previous.filter((entry) => entry.hasRows);
  if (current.hasRows) {
    return {
      adopt: undefined,
      setAsideCurrent: false,
      conflicts: holdingData.map((entry) => entry.pluginId),
    };
  }
  // An empty old schema is still worth taking when the plugin has none: it
  // carries the migration history.
  const adopt =
    holdingData.at(-1)?.pluginId ??
    (current.schemaExists
      ? undefined
      : previous.findLast((entry) => entry.schemaExists)?.pluginId);
  return {
    adopt,
    setAsideCurrent: adopt !== undefined && current.schemaExists,
    conflicts: holdingData
      .map((entry) => entry.pluginId)
      .filter((pluginId) => pluginId !== adopt),
  };
}

const quote = (identifier: string): string =>
  `"${identifier.replaceAll('"', '""')}"`;

async function tablesOf({
  client,
  schema,
}: {
  client: PoolClient;
  schema: string;
}): Promise<string[]> {
  const { rows } = await client.query<{ name: string }>(
    `SELECT c.relname AS name
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1 AND c.relkind IN ('r', 'p')
        AND c.relname <> '__drizzle_migrations'
      ORDER BY c.relname`,
    [schema],
  );
  return rows.map((row) => row.name);
}

/** A schema's state. `lock` keeps its tables from changing until the transaction ends. */
async function readState({
  client,
  pluginId,
  lock = false,
}: {
  client: PoolClient;
  pluginId: string;
  lock?: boolean;
}): Promise<PluginDataState> {
  const schema = getPluginSchemaName(pluginId);
  const { rows } = await client.query(
    "SELECT 1 FROM pg_namespace WHERE nspname = $1",
    [schema],
  );
  if (rows.length === 0) return { schemaExists: false, hasRows: false };
  let hasRows = false;
  for (const table of await tablesOf({ client, schema })) {
    const name = `${quote(schema)}.${quote(table)}`;
    if (lock) await client.query(`LOCK TABLE ${name} IN SHARE MODE`);
    const found = await client.query<{ found: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM ${name}) AS found`,
    );
    hasRows ||= found.rows[0]?.found === true;
  }
  return { schemaExists: true, hasRows };
}

/** A free name for data that has to make room. Postgres allows 63 bytes. */
function asideName({ schema, at }: { schema: string; at: Date }): string {
  const stamp = at.toISOString().replaceAll(/\D/g, "").slice(0, 17);
  return `replaced_${stamp}_${schema}`.slice(0, 63);
}

async function renameSchema({
  client,
  from,
  to,
}: {
  client: PoolClient;
  from: string;
  to: string;
}): Promise<void> {
  await client.query(`ALTER SCHEMA ${quote(from)} RENAME TO ${quote(to)}`);
}

async function inTransaction<T>({
  client,
  run,
}: {
  client: PoolClient;
  run: () => Promise<T>;
}): Promise<T> {
  await client.query("BEGIN");
  try {
    const result = await run();
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

/** Run `fn` on one connection that holds the plugin's migration lock. */
export async function withPluginLock<T>({
  pool,
  pluginId,
  fn,
}: {
  pool: Pick<Pool, "connect">;
  pluginId: string;
  fn: (client: PoolClient) => Promise<T>;
}): Promise<T> {
  const client = await pool.connect();
  const schema = getPluginSchemaName(pluginId);
  let discard = false;
  try {
    await advisoryMigrationLock.acquire({ client, schema });
    try {
      return await fn(client);
    } finally {
      try {
        await advisoryMigrationLock.release({ client, schema });
      } catch {
        // A lock that cannot be released must not go back to the pool.
        discard = true;
      }
    }
  } finally {
    client.release(discard ? true : undefined);
  }
}

/**
 * Move the stored settings of a previous id to the plugin, except those the
 * plugin already has. Returns how many it left because both ids have a
 * different value.
 */
async function adoptConfigs({
  client,
  pluginId,
  previousPluginId,
}: {
  client: PoolClient;
  pluginId: string;
  previousPluginId: string;
}): Promise<{ moved: number; differing: number }> {
  const moved = await client.query(
    `UPDATE public.plugin_configs AS old
        SET plugin_id = $1,
            data = CASE WHEN old.data ? 'pluginId'
                        THEN jsonb_set(old.data, '{pluginId}', to_jsonb($1::text))
                        ELSE old.data END
      WHERE old.plugin_id = $2
        AND NOT EXISTS (
          SELECT 1 FROM public.plugin_configs AS own
           WHERE own.plugin_id = $1 AND own.config_id = old.config_id)`,
    [pluginId, previousPluginId],
  );
  const left = await client.query<{ differing: number }>(
    `SELECT count(*)::int AS differing
       FROM public.plugin_configs AS old
       JOIN public.plugin_configs AS own
         ON own.plugin_id = $1 AND own.config_id = old.config_id
      WHERE old.plugin_id = $2 AND old.data -> 'data' <> own.data -> 'data'`,
    [pluginId, previousPluginId],
  );
  return { moved: moved.rowCount ?? 0, differing: left.rows[0]?.differing ?? 0 };
}

/**
 * Adopt the data of the ids a plugin was known by. Runs at every start and at
 * every runtime install, for every plugin, before its migrations; a plugin that
 * was never renamed returns at once. Idempotent, safe on every pod at once and
 * safe to interrupt (one transaction).
 *
 * `client` holds the plugin's migration lock ({@link withPluginLock}, or the
 * `settleOwnership` step of `runPluginMigrations`).
 */
export async function adoptPreviousPluginData({
  client,
  metadata,
  installedPluginIds,
  logger,
  now = () => new Date(),
}: {
  client: PoolClient;
  metadata: PluginIdentity;
  /** Ids of the other plugins on this installation: their data is never taken. */
  installedPluginIds: ReadonlySet<string>;
  logger: Pick<Logger, "info" | "warn" | "error">;
  now?: () => Date;
}): Promise<void> {
  const { pluginId } = metadata;
  const previousIds = [...new Set(metadata.previousPluginIds)].filter(
    (previous) => {
      if (previous === pluginId) return false;
      if (!installedPluginIds.has(previous)) return true;
      logger.error(
        `Plugin '${pluginId}' lists '${previous}' in previousPluginIds, but a plugin with that id is installed. Its data was left alone. Uninstall one of them, or remove the id from previousPluginIds.`,
      );
      return false;
    },
  );
  if (previousIds.length === 0) return;

  await inTransaction({
    client,
    run: async () => {
      const previous = [];
      for (const id of previousIds) {
        previous.push({
          pluginId: id,
          ...(await readState({ client, pluginId: id })),
        });
      }
      const plan = planAdoption({
        // Locked: an old pod must not write into a schema that is judged
        // empty and set aside.
        current: await readState({ client, pluginId, lock: true }),
        previous,
      });
      const ownSchema = getPluginSchemaName(pluginId);
      if (plan.setAsideCurrent) {
        const aside = asideName({ schema: ownSchema, at: now() });
        await renameSchema({ client, from: ownSchema, to: aside });
        logger.info(
          `Plugin '${pluginId}': its empty schema ${ownSchema} was renamed to ${aside} to make room for the data of '${plan.adopt}'.`,
        );
      }
      if (plan.adopt !== undefined) {
        const oldSchema = getPluginSchemaName(plan.adopt);
        await renameSchema({ client, from: oldSchema, to: ownSchema });
        logger.info(
          `Plugin '${pluginId}' was '${plan.adopt}' before: renamed the schema ${oldSchema} to ${ownSchema}. All data was kept.`,
        );
      }

      const conflicts = new Set(plan.conflicts);
      // Newest first, so the most recent value of a setting wins.
      for (const previousPluginId of previousIds.toReversed()) {
        if (conflicts.has(previousPluginId)) continue;
        const { moved, differing } = await adoptConfigs({
          client,
          pluginId,
          previousPluginId,
        });
        if (moved > 0) {
          logger.info(
            `Plugin '${pluginId}': took over ${moved} stored setting(s) of '${previousPluginId}'.`,
          );
        }
        if (differing > 0) conflicts.add(previousPluginId);
      }

      await client.query(
        `DELETE FROM public.plugin_data_conflicts
          WHERE plugin_id = $1 AND choice IS NULL
            AND NOT (previous_plugin_id = ANY($2::text[]))`,
        [pluginId, [...conflicts]],
      );
      for (const previousPluginId of conflicts) {
        const inserted = await client.query(
          `INSERT INTO public.plugin_data_conflicts (plugin_id, previous_plugin_id)
           VALUES ($1, $2)
           ON CONFLICT (plugin_id, previous_plugin_id) DO UPDATE
             SET choice = NULL, resolved_at = NULL, detected_at = now()
             -- The old data was taken over, and there is data again.
             WHERE plugin_data_conflicts.choice = 'previous'`,
          [pluginId, previousPluginId],
        );
        if ((inserted.rowCount ?? 0) > 0) {
          logger.warn(
            `Plugin '${pluginId}' was '${previousPluginId}' before, and both ids hold data. Nothing was changed and the plugin runs with its current data. An administrator chooses in the app which data to keep using.`,
          );
        }
      }
    },
  });
}

export interface PluginDataConflict {
  pluginId: string;
  previousPluginId: string;
  detectedAt: Date;
}

/** Somebody else may have installed a plugin with the old id: its data is theirs. */
const PREVIOUS_ID_IS_FREE = `NOT EXISTS (
  SELECT 1 FROM public.plugins AS other
   WHERE other.metadata_plugin_id = previous_plugin_id)`;

/** The conflicts nobody has decided yet. */
export async function listPluginDataConflicts({
  pool,
}: {
  pool: Pick<Pool, "query">;
}): Promise<PluginDataConflict[]> {
  const { rows } = await pool.query<{
    plugin_id: string;
    previous_plugin_id: string;
    detected_at: Date;
  }>(
    `SELECT plugin_id, previous_plugin_id, detected_at
       FROM public.plugin_data_conflicts
      WHERE choice IS NULL AND ${PREVIOUS_ID_IS_FREE}
      ORDER BY detected_at, plugin_id`,
  );
  return rows.map((row) => ({
    pluginId: row.plugin_id,
    previousPluginId: row.previous_plugin_id,
    detectedAt: row.detected_at,
  }));
}

/**
 * Carry out what an admin chose. `current` records the decision and leaves the
 * old data where it is. `previous` makes the old data the plugin's: the plugin's
 * migrations run on it first, then the two swap places in one transaction, so
 * running pods go from one complete schema to the other. The data that made room
 * stays in the database under a `replaced_...` name.
 *
 * Returns `false` when there is nothing to decide (another admin was faster).
 */
export async function resolvePluginDataConflict({
  pool,
  pluginId,
  previousPluginId,
  choice,
  migrationsFolder,
  logger,
  now = () => new Date(),
}: {
  pool: Pick<Pool, "connect">;
  pluginId: string;
  previousPluginId: string;
  choice: "current" | "previous";
  /** The plugin's migrations (a disposable copy), when it has any. */
  migrationsFolder: string | undefined;
  logger: Pick<Logger, "info">;
  now?: () => Date;
}): Promise<boolean> {
  return withPluginLock({
    pool,
    pluginId,
    fn: async (client) => {
      const pending = await client.query(
        `SELECT 1 FROM public.plugin_data_conflicts
          WHERE plugin_id = $1 AND previous_plugin_id = $2 AND choice IS NULL
            AND ${PREVIOUS_ID_IS_FREE}`,
        [pluginId, previousPluginId],
      );
      if (pending.rows.length === 0) return false;

      const old = await readState({ client, pluginId: previousPluginId });
      const oldSchema = getPluginSchemaName(previousPluginId);
      const ownSchema = getPluginSchemaName(pluginId);
      if (choice === "previous" && old.hasRows && migrationsFolder) {
        await runPluginMigrations({
          pool,
          migrationsFolder,
          migrationsSchema: oldSchema,
          // This data is in the old id's schema already. A table in `public`
          // with the same name belongs to somebody else.
          runtimeInstalled: true,
        });
      }
      await inTransaction({
        client,
        run: async () => {
          if (choice === "previous") {
            const aside = asideName({ schema: ownSchema, at: now() });
            if (old.hasRows) {
              const own = await readState({ client, pluginId });
              if (own.schemaExists) {
                await renameSchema({ client, from: ownSchema, to: aside });
              }
              await renameSchema({ client, from: oldSchema, to: ownSchema });
            }
            // Settings both ids have: the plugin's own make room, too.
            await client.query(
              `UPDATE public.plugin_configs AS own SET plugin_id = $3
                WHERE own.plugin_id = $1 AND EXISTS (
                  SELECT 1 FROM public.plugin_configs AS old
                   WHERE old.plugin_id = $2 AND old.config_id = own.config_id)`,
              [pluginId, previousPluginId, aside],
            );
            await adoptConfigs({ client, pluginId, previousPluginId });
            logger.info(
              `Plugin '${pluginId}' now uses the data of '${previousPluginId}'. The data it used before is kept as ${aside}.`,
            );
          }
          await client.query(
            `UPDATE public.plugin_data_conflicts
                SET choice = $3, resolved_at = now()
              WHERE plugin_id = $1 AND previous_plugin_id = $2`,
            [pluginId, previousPluginId, choice],
          );
        },
      });
      return true;
    },
  });
}
