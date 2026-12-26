import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the updates plugin: the daily check for a newer
 * Checkstack release and the outbound proxy for calls to the public internet.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "updates",
  title: "Updates",
});
