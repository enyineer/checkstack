import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the Container Health Check.
 *
 * @public Names the plugin for code that refers to it.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-container",
  title: "Container health check",
});
