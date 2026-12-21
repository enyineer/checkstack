import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the Kubernetes Health Check backend.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-kubernetes",
  title: "Kubernetes health check",
});
