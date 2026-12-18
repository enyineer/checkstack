import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the storage plugin. Exported from the common package so
 * the backend, the frontend and feature plugins reference the same id.
 */
export const pluginMetadata = definePluginMetadata({
  // The id lives here, once: `plugin-pack` writes it into the packed
  // package.json, and `checkstack-scripts doctor` fails on a mismatch.
  pluginId: "storage",
  // The name people see (sentence case).
  title: "Storage",
});
