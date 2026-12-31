import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the pop3 health check backend.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-pop3",
  title: "POP3 health check",
});
