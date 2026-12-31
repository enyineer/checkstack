import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the gRPC Health Check backend.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-grpc",
  title: "gRPC health check",
});
