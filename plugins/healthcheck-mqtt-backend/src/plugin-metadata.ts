import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the mqtt health check backend.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-mqtt",
  title: "MQTT health check",
});
