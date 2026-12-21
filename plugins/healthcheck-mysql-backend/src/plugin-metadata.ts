import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the MySQL Health Check backend.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-mysql",
  title: "MySQL health check",
});
