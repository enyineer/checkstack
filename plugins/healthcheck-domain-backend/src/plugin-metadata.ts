import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the Domain expiry Health Check backend.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-domain",
  title: "Domain health check",
});
