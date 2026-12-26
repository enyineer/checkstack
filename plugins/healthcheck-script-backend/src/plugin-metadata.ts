import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the Script Health Check backend.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-script",
  title: "Script health check",
});
