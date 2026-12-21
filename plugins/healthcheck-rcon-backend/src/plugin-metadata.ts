import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the RCON Health Check backend.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-rcon",
  title: "RCON health check",
});
