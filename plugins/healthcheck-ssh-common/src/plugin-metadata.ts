import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the SSH Health Check.
 * Shared between backend and collectors that support SSH transport.
 *
 * @public Names the plugin for code that refers to it.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "healthcheck-ssh",
  title: "SSH health check",
});
