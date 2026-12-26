import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the smtp health check backend.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-smtp",
  title: "SMTP health check",
});
