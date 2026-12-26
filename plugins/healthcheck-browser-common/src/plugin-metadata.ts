import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the browser health check.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-browser",
  title: "Browser health check",
});
