import type { PluginIdentity } from "@checkstack/common";
import type { PoolClient } from "pg";
import { rootLogger } from "../logger";
import { isBuiltinPluginId } from "../plugin-manager/plugin-identity";
import { adoptPreviousPluginData } from "./adopt-previous-plugin-data";
import {
  displaceForeignData,
  reclaimDisplacedData,
  type DisplacedPlugin,
  type ReadPackageMigrations,
} from "./displaced-plugin-data";

/** Who a plugin's data belongs to. Absent for a plugin of the dev server or a test. */
export type PluginDataOwner =
  | { kind: "installed" }
  | {
      kind: "built-in";
      readPackageMigrations: ReadPackageMigrations;
      onDisplaced: (displaced: DisplacedPlugin[]) => void;
    };

/**
 * Decide which data a plugin continues with, before its migrations create
 * anything. Runs on the connection that holds the plugin's migration lock, for
 * every plugin at boot and at every runtime install, in this order:
 *
 * 1. Ownership. A built-in plugin moves the data of an installed one out of its
 *    schema; an installed one takes back data that was moved that way.
 * 2. A rename. The data of the plugin's previous ids moves to its current one.
 *    Only then: before step 1 the schema may still hold somebody else's data.
 *
 * The data of another plugin is never adopted. A built-in plugin owns its id
 * whether it runs here or not, and so does every package in the shared table,
 * even one this instance could not load.
 */
export async function settlePluginData({
  client,
  schema,
  migrationsFolder,
  metadata,
  packageName,
  loadedPluginIds,
  owner,
}: {
  client: PoolClient;
  schema: string;
  /** Absent for a plugin without migrations. */
  migrationsFolder: string | undefined;
  metadata: PluginIdentity;
  packageName: string;
  loadedPluginIds: ReadonlySet<string>;
  owner: PluginDataOwner | undefined;
}): Promise<void> {
  const { pluginId, previousPluginIds = [] } = metadata;
  if (owner?.kind === "installed") {
    await reclaimDisplacedData({ client, schema, packageName, pluginId });
  } else if (owner && migrationsFolder) {
    owner.onDisplaced(
      await displaceForeignData({
        client,
        schema,
        migrationsFolder,
        pluginId,
        readPackageMigrations: owner.readPackageMigrations,
      }),
    );
  }

  const adoptable = previousPluginIds.filter(
    (id) => !isBuiltinPluginId({ pluginId: id }),
  );
  if (adoptable.length === 0) return;
  const { rows } = await client.query<{ id: string }>(
    `SELECT metadata_plugin_id AS id FROM public.plugins
      WHERE metadata_plugin_id IS NOT NULL AND name <> $1`,
    [packageName],
  );
  await adoptPreviousPluginData({
    client,
    metadata: { ...metadata, previousPluginIds: adoptable },
    installedPluginIds: new Set([
      ...loadedPluginIds,
      ...rows.map((row) => row.id),
    ]),
    logger: rootLogger,
  });
}
