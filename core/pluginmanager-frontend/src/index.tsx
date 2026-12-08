import { createFrontendPlugin } from "@checkstack/frontend-api";
import { Puzzle } from "lucide-react";
import {
  pluginMetadata,
  pluginManagerRoutes,
  pluginManagerAccess,
  pluginManagerSettingsPage,
} from "@checkstack/pluginmanager-common";

export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: pluginManagerRoutes.routes.installed,
      load: () =>
        import("./pages/InstalledPluginsPage").then((m) => ({
          default: m.InstalledPluginsPage,
        })),
      title: "Plugins",
      accessRule: pluginManagerAccess.view,
      nav: {
        icon: Puzzle,
      },
    },
    {
      route: pluginManagerRoutes.routes.install,
      load: () =>
        import("./pages/InstallPluginPage").then((m) => ({
          default: m.InstallPluginPage,
        })),
      title: "Install plugin",
      accessRule: pluginManagerAccess.manage,
    },
    {
      route: pluginManagerRoutes.routes.events,
      load: () =>
        import("./pages/PluginEventsPage").then((m) => ({
          default: m.PluginEventsPage,
        })),
      title: "Plugin events",
      accessRule: pluginManagerAccess.view,
    },
  ],
  settings: {
    pages: [{ descriptor: pluginManagerSettingsPage, sectionLayout: "stack" }],
  },
});
