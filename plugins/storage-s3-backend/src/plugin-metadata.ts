import { definePluginMetadata, qualifyId } from "@checkstack/common";

/** Plugin metadata of the S3-compatible storage adapter. */
export const pluginMetadata = definePluginMetadata({
  pluginId: "storage-s3",
  title: "S3 storage",
});

/**
 * The adapter id recorded on every object it stores, qualified with this
 * plugin (`storage-s3.s3`). PERSISTED, never rename.
 */
export const S3_ADAPTER_ID = qualifyId({
  pluginId: pluginMetadata.pluginId,
  localId: "s3",
});
