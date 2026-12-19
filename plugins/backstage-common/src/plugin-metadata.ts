import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the Backstage glue plugin. The `-common`, `-backend` and
 * `-frontend` packages all share the plugin id `backstage`.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "backstage",
  title: "Backstage",
});
