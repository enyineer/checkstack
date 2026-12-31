import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the TLS/SSL Health Check backend.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-tls",
  title: "TLS health check",
});
