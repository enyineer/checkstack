import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the plugin manager (Settings > Platform > Plugins).
 */
export const pluginManagerRoutes = createRoutes(
  "pluginmanager",
  {
    installed: {
      path: "/plugins",
      ia: {
        parent: IaNodes.settingsPlatform,
        label: "Plugins",
        order: 1,
        keywords: ["plugin manager", "extensions", "install"],
      },
      legacy: ["/pluginmanager"],
    },
    install: {
      path: "/plugins/install",
      ia: { parentRoute: "pluginmanager.installed", label: "Install plugin" },
      legacy: ["/pluginmanager/install"],
    },
    events: {
      path: "/plugins/events",
      ia: { parentRoute: "pluginmanager.installed", label: "Plugin events" },
      legacy: ["/pluginmanager/events"],
    },
  },
  { mount: "/settings" },
);
