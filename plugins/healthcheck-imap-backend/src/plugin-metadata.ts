import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the imap health check backend.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-imap",
  title: "IMAP health check",
});
