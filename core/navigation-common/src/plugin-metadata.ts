import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the navigation plugin (Starred, Recent and the user's
 * navigation preferences). Exported from the common package so both backend
 * and frontend can reference it.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "navigation",
  title: "Navigation",
});
