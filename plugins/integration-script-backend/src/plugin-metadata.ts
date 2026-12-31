import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the Script Integration Provider.
 * This is the single source of truth for the plugin ID.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "integration-script",
  title: "Script integration",
});
