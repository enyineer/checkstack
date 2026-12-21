import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the DNS Health Check backend.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-dns",
  title: "DNS health check",
});
