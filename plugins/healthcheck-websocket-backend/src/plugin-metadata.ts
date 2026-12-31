import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the websocket health check backend.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-websocket",
  title: "WebSocket health check",
});
