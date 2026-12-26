import {
  AppBannerSlot,
  createFrontendPlugin,
  extensionScope,
} from "@checkstack/frontend-api";
import {
  PluginManagerApi,
  pluginManagerContract,
  pluginMetadata,
  pluginManagerSettingsPage,
} from "@checkstack/pluginmanager-common";
import { DataConflictBanner } from "./components/DataConflictBanner";

const ext = extensionScope({ plugin: pluginMetadata });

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
  extensions: [
    // On every page: until an administrator chose, a renamed plugin may be
    // running without the data people expect.
    ext.slot(AppBannerSlot, {
      id: "data-conflicts",
      reads: [pluginManagerContract.listDataConflicts],
      component: DataConflictBanner,
    }),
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
