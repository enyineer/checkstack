import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the system dashboards plugin.
 *
 * NOTE: `dashboard` (singular) is the home overview page
 * (`@checkstack/dashboard-frontend`); this plugin owns the user-built,
 * per-system dashboards.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "dashboards",
  title: "Dashboards",
});
