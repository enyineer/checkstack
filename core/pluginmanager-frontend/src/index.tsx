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
      accessRule: pluginManagerAccess.manage,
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
      accessRule: pluginManagerAccess.manage,
    },
    {
      route: pluginManagerRoutes.routes.events,
      load: () =>
        import("./pages/PluginEventsPage").then((m) => ({
          default: m.PluginEventsPage,
        })),
      accessRule: pluginManagerAccess.manage,
    },
  ],
  settings: {
    pages: [{ descriptor: pluginManagerSettingsPage, sectionLayout: "stack" }],
  },
});
