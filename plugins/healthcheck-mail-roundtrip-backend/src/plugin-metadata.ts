import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the mail-roundtrip health check backend.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-mail-roundtrip",
  title: "Mail round-trip health check",
});
