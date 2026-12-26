import { definePluginMetadata } from "@checkstack/common";

/** Plugin metadata for the HTTP health check (flow model and cURL import). */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-http",
  title: "HTTP health check",
});
