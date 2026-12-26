import { definePluginMetadata, qualifyId } from "@checkstack/common";

/** Plugin metadata of the Postgres storage adapter. */
export const pluginMetadata = definePluginMetadata({
  pluginId: "storage-postgres",
  title: "Postgres storage",
});

/**
 * The adapter id recorded on every object it stores, qualified with this
 * plugin (`storage-postgres.postgres`). PERSISTED, never rename.
 */
export const POSTGRES_ADAPTER_ID = qualifyId({
  pluginId: pluginMetadata.pluginId,
  localId: "postgres",
});
