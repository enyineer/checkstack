import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  pluginMetadata,
  storageSettingsPage,
} from "@checkstack/storage-common";

/**
 * Frontend plugin for the storage platform.
 *
 * Route: `/settings/storage` -> Settings > Platform > Storage (adapters per
 * size class, the adapter library, usage per feature, moves, clean-up and the
 * per-instance view of a shared folder). Needs the global `storage.manage`
 * rule: storage is cluster-wide, so there are no team grants.
 *
 * Route: `/settings/storage/adapter/:adapterId` -> an adapter's setup page
 * (its settings, a connection test of the unsaved draft, and shortcuts to use
 * it for small or large files).
 */
export default createFrontendPlugin({
  metadata: pluginMetadata,
  settings: {
    pages: [
      {
        descriptor: storageSettingsPage,
        sectionLayout: "stack",
        load: () =>
          import("./pages/StorageOverviewPage").then((m) => ({
            default: m.StorageOverviewPage,
          })),
        subRouteLoads: {
          "/adapter/:adapterId": () =>
            import("./pages/AdapterSetupPage").then((m) => ({
              default: m.AdapterSetupPage,
            })),
        },
      },
    ],
  },
});

export { StorageApi } from "./api";
