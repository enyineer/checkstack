import {
  AppBannerSlot,
  createFrontendPlugin,
  extensionScope,
} from "@checkstack/frontend-api";
import { AboutSectionsSlot } from "@checkstack/about-common";
import { TipsApi } from "@checkstack/tips-common";
import {
  pluginMetadata,
  updatesContract,
  updatesSettingsPage,
} from "@checkstack/updates-common";
import { UpgradeNoticeBanner } from "./components/UpgradeNoticeBanner";
import { AboutUpdateAvailable } from "./components/AboutUpdateAvailable";

const ext = extensionScope({ plugin: pluginMetadata });

export const updatesPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  settings: {
    pages: [
      {
        // Settings > Platform > Updates. Global-only (no team grant): every
        // section needs the manage rule itself.
        descriptor: updatesSettingsPage,
        sectionLayout: "stack",
        load: () =>
          import("./pages/UpdatesSettingsPage").then((m) => ({
            default: m.UpdatesSettingsPage,
          })),
      },
    ],
  },
  extensions: [
    // One line for administrators after an upgrade that changed something here.
    ext.slot(AppBannerSlot, {
      id: "upgrade-notice",
      metadata: { order: 10 },
      reads: [updatesContract.getUpgradeSummary, TipsApi.contract.listDismissed],
      component: UpgradeNoticeBanner,
    }),
    // "Update available: <version>" on the About page, for callers who can
    // read the status. Renders nothing when there is no newer release.
    ext.slot(AboutSectionsSlot, {
      id: "about.update-available",
      metadata: { order: 95 },
      component: AboutUpdateAvailable,
      reads: [updatesContract.getStatus],
    }),
  ],
});

export default updatesPlugin;
