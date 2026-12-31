import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the Redis Health Check backend.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-redis",
  title: "Redis health check",
});
