import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the SSH Health Check backend.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-ssh",
  title: "SSH health check",
});
