import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the Notification SMTP backend.
 * This is the single source of truth for the plugin ID.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "notification-smtp",
  title: "Email notifications",
});
