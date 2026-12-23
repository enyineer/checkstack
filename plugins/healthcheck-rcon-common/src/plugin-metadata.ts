import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the RCON Health Check.
 *
 * @public Names the plugin for code that refers to it.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-rcon",
  title: "RCON health check",
});
