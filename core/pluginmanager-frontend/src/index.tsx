import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  PluginManagerApi,
  pluginMetadata,
  pluginManagerSettingsPage,
} from "@checkstack/pluginmanager-common";

export default createFrontendPlugin({
  metadata: pluginMetadata,
  // The product name of every plugin id, for "owned by" badges everywhere.
  displayNames: [
    {
      namespace: "plugin",
      noun: "plugin",
      resolve: async ({ ids, client }) => {
        const { titles } = await client(PluginManagerApi).getPluginTitles.call({
          pluginIds: ids,
        });
        return titles;
      },
    },
  ],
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
