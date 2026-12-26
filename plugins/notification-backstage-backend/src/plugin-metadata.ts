import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the Backstage Notification backend.
 * This is the single source of truth for the plugin ID.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "notification-backstage",
  title: "Backstage notifications",
});
