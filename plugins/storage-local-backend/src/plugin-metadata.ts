import { definePluginMetadata, qualifyId } from "@checkstack/common";

/** Plugin metadata of the local-folder storage adapter. */
export const pluginMetadata = definePluginMetadata({
  pluginId: "storage-local",
  title: "Local disk storage",
});

/**
 * The adapter id recorded on every object it stores, qualified with this
 * plugin (`storage-local.local`). PERSISTED, never rename.
 */
export const LOCAL_ADAPTER_ID = qualifyId({
  pluginId: pluginMetadata.pluginId,
  localId: "local",
});
