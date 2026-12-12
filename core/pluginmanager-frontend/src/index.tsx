import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  pluginMetadata,
  pluginManagerSettingsPage,
} from "@checkstack/pluginmanager-common";

export default createFrontendPlugin({
  metadata: pluginMetadata,
  settings: {
    pages: [
      {
        descriptor: pluginManagerSettingsPage,
        sectionLayout: "stack",
        load: () =>
          import("./pages/InstalledPluginsPage").then((m) => ({
            default: m.InstalledPluginsPage,
          })),
        subRouteLoads: {
          "/install": () =>
            import("./pages/InstallPluginPage").then((m) => ({
              default: m.InstallPluginPage,
            })),
          "/events": () =>
            import("./pages/PluginEventsPage").then((m) => ({
              default: m.PluginEventsPage,
            })),
        },
      },
    ],
  },
});
