import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for outbound network access: the one place that configures how
 * this instance reaches the public internet (proxy, trusted certificates,
 * mirrors) and the verified download service.
 * A platform mechanism other plugins read from, owned by neither feature.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "outbound-proxy",
  title: "Outbound network",
});
