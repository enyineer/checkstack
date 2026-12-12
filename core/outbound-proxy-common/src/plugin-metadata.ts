import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the outbound proxy: the one place that configures how
 * this instance reaches the public internet (update checks and usage reports).
 * A platform mechanism other plugins read from, owned by neither feature.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "outbound-proxy",
  title: "Outbound proxy",
});
