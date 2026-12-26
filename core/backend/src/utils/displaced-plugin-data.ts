import type { PoolClient } from "pg";
import { rootLogger } from "../logger";
import { readAppliedMigrations, readMigrationFiles } from "./migration-drift";

/**
 * What happens to the data of an installed plugin whose id a built-in plugin
 * has.
 *
 * Ids are checked when a plugin is installed, but two cases get past that: a
 * platform release may bring a built-in plugin with an id somebody already
 * uses, and releases before the check accepted any id. Both plugins keep their
 * tables in `plugin_<id>` then, and Drizzle decides what to run by the newest
 * migration it finds there, so the built-in plugin would skip its own
 * migrations and not start.
 *
 * Runs right before the built-in plugin migrates, on the same connection and
 * under the same lock, so one instance does it once. Nothing is ever deleted
 * but the installed plugin's entries in the migration journal.
 */
export interface DisplacedPlugin {
  packageName: string;
  /** Where its tables are now; `undefined` when they stay next to the built-in's. */
  schema: string | undefined;
}

/** Reads the journal times (`when`) of a package's migrations, from its artifact. */
export type ReadPackageMigrations = (args: {
  packageName: string;
  version: string;
}) => Promise<number[]>;

/** A free schema name for one package's data, within Postgres' 63 characters. */
export function asideSchemaName({
  schema,
  packageName,
}: {
  schema: string;
  packageName: string;
}): string {
  const suffix = packageName.toLowerCase().replaceAll(/[^a-z0-9]+/g, "_").replace(/^_/, "");
  return `${schema.slice(0, 30)}__${suffix}`.slice(0, 63);
}

export async function displaceForeignData({
  client,
  pluginId,
  schema,
  migrationsFolder,
  readPackageMigrations,
}: {
  client: PoolClient;
  /** The built-in plugin about to migrate. */
  pluginId: string;
  schema: string;
  migrationsFolder: string;
  readPackageMigrations: ReadPackageMigrations;
}): Promise<DisplacedPlugin[]> {
  const { rows: squatters } = await client.query<{ name: string; version: string }>(
    `SELECT name, version FROM public.plugins
      WHERE is_uninstallable AND metadata_plugin_id = $1 AND data_schema IS NULL
      ORDER BY id`,
    [pluginId],
  );
  if (squatters.length === 0) return [];

  const applied = await readAppliedMigrations({ client, schema });
  if (applied.size === 0) return [];
  const own = new Set(
    readMigrationFiles({ migrationsFolder }).map((file) => file.when),
  );

  if ([...applied].some((when) => own.has(when))) {
    // Both lived here already. Their tables cannot be told apart safely, so
    // they stay; only the foreign journal entries go, because they would keep
    // the built-in plugin's next migrations from running.
    for (const { name, version } of squatters) {
      const shipped = await readPackageMigrations({ packageName: name, version });
      const foreign = shipped.filter((when) => !own.has(when) && applied.has(when));
      if (foreign.length === 0) continue;
      await client.query(
        `DELETE FROM "${schema}"."__drizzle_migrations" WHERE created_at = ANY($1::bigint[])`,
        [foreign],
      );
      rootLogger.warn(
        `⚠️  '${name}' was installed with the plugin id '${pluginId}' of a built-in plugin. Its tables stay in ${schema}; its ${foreign.length} migration record(s) were removed so the built-in plugin can migrate.`,
      );
    }
    return squatters.map(({ name }) => ({ packageName: name, schema: undefined }));
  }

  const aside = asideSchemaName({ schema, packageName: squatters[0]!.name });
  await client.query("BEGIN");
  try {
    await client.query(`ALTER SCHEMA "${schema}" RENAME TO "${aside}"`);
    await client.query(
      "UPDATE public.plugins SET data_schema = $1 WHERE name = ANY($2)",
      [aside, squatters.map(({ name }) => name)],
    );
    // Its configs too. The built-in plugin never ran here, so none is its own.
    await client.query(
      "UPDATE public.plugin_configs SET plugin_id = $1 WHERE plugin_id = $2",
      [aside, pluginId],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
  rootLogger.warn(
    `⚠️  The built-in plugin '${pluginId}' takes over its id from '${squatters[0]!.name}'. The installed plugin's data was moved to the schema ${aside}; nothing was deleted.`,
  );
  return squatters.map(({ name }) => ({ packageName: name, schema: aside }));
}

/**
 * The schema an installed package's data was moved to, for the version that
 * comes back under an id of its own. It is remembered under the new name, so a
 * version that fails to start leaves a database the old one can be removed from.
 */
export async function reclaimDisplacedData({
  client,
  packageName,
  schema,
  pluginId,
}: {
  client: PoolClient;
  packageName: string;
  schema: string;
  /** The id the package has now. */
  pluginId: string;
}): Promise<void> {
  const { rows } = await client.query<{ data_schema: string }>(
    "SELECT data_schema FROM public.plugins WHERE name = $1 AND data_schema IS NOT NULL AND data_schema <> $2",
    [packageName, schema],
  );
  const from = rows[0]?.data_schema;
  if (from === undefined) return;
  const present = await client.query<{ present: boolean }>(
    "SELECT to_regnamespace($1) IS NOT NULL AS present",
    [`"${schema}"`],
  );
  if (present.rows[0]?.present) return;
  await client.query("BEGIN");
  try {
    await client.query(`ALTER SCHEMA "${from}" RENAME TO "${schema}"`);
    await client.query("UPDATE public.plugins SET data_schema = $1 WHERE data_schema = $2", [
      schema,
      from,
    ]);
    await client.query(
      `UPDATE public.plugin_configs AS c SET plugin_id = $1
        WHERE plugin_id = $2 AND NOT EXISTS (
          SELECT 1 FROM public.plugin_configs AS own
           WHERE own.plugin_id = $1 AND own.config_id = c.config_id)`,
      [pluginId, from],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
  rootLogger.info(`🔄 '${packageName}' takes its data back: ${from} -> ${schema}`);
}
