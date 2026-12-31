import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the Webhook Integration Provider.
 * This is the single source of truth for the plugin ID (backend, common and
 * frontend share it).
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "integration-webhook",
  title: "Webhook",
});
