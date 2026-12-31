import { definePluginMetadata } from "@checkstack/common";

/** The settings shell plugin. It owns no settings page and no route. */
export const pluginMetadata = definePluginMetadata({
  pluginId: "settings",
  title: "Settings",
});
