import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { pluginManagerAccess } from "./access";

/**
 * Settings > Platform > Plugins (`/settings/plugins`): installed plugins with
 * the install flow and the install event log as sub-routes. The plugin
 * manager has no backend plugin, so `command-backend` registers this
 * descriptor for the palette and the `findSettings` tool.
 */
export const pluginManagerSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "plugins",
  group: "platform",
  label: "Plugins",
  description: "Plugins running on this instance, and installing new ones.",
  icon: "Puzzle",
  routes: { page: "installed", legacy: ["/pluginmanager"] },
  keywords: ["plugin manager", "extensions", "install", "uninstall", "npm"],
  order: 1,
  sections: [
    {
      id: "installed",
      label: "Installed plugins",
      description: "Built-in and runtime-installed plugins with their versions.",
      keywords: ["version", "uninstall"],
      gate: { anyRule: [pluginManagerAccess.manage] },
      aiTools: [
        "pluginmanager.list",
        "pluginmanager.previewUninstall",
        "pluginmanager.uninstall",
      ],
    },
  ],
  subRoutes: [
    {
      path: "/install",
      label: "Install plugin",
      key: "install",
      legacy: ["/pluginmanager/install"],
    },
    {
      path: "/events",
      label: "Plugin events",
      key: "events",
      legacy: ["/pluginmanager/events"],
    },
  ],
});
