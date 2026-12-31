import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the TCP Health Check backend.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-tcp",
  title: "TCP health check",
});
