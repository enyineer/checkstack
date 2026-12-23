import type { SafeDatabase } from "@checkstack/backend-api";
import { BACKEND_PLUGIN_TYPES } from "@checkstack/common/host";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { plugins } from "../schema";

/** The id a package's code declares, for one whose `package.json` names none. */
export async function recordPluginId({
  db,
  packageName,
  pluginId,
}: {
  db: SafeDatabase<Record<string, unknown>>;
  packageName: string;
  pluginId: string;
}): Promise<void> {
  await db
    .update(plugins)
    .set({ metadataPluginId: pluginId })
    .where(and(eq(plugins.name, packageName), isNull(plugins.metadataPluginId)));
}

/**
 * Fill in the plugin id of every installed package that has none on record,
 * from the `package.json` it was installed with.
 *
 * Releases before 1.0 did not record it. Who owns the data in `plugin_<id>` is
 * decided by this column before any plugin loads, so without it a built-in
 * plugin would take the tables of an installed one with the same id for its
 * own. Runs at every start: during a rolling update an old instance can still
 * install a plugin.
 */
export async function recordDeclaredPluginIds({
  db,
}: {
  db: SafeDatabase<Record<string, unknown>>;
}): Promise<void> {
  const declared = sql`${plugins.metadata} -> 'checkstack' ->> 'pluginId'`;
  await db
    .update(plugins)
    .set({ metadataPluginId: declared })
    .where(
      and(
        eq(plugins.isUninstallable, true),
        inArray(plugins.type, [...BACKEND_PLUGIN_TYPES]),
        isNull(plugins.metadataPluginId),
        sql`${declared} IS NOT NULL`,
      ),
    );
}
