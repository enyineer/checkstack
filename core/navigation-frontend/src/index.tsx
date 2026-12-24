import {
  PageActionsSlot,
  createFrontendPlugin,
  extensionScope,
  PaletteResultsSlot,
  SidebarTopBandSlot,
} from "@checkstack/frontend-api";
import {
  findabilitySettingsPage,
  navigationContract,
  pluginMetadata,
} from "@checkstack/navigation-common";
import { StarredRecentBand } from "./components/StarredRecentBand";
import { StarToggle } from "./components/StarToggle";
import { RecentPaletteSource } from "./components/RecentPaletteSource";
import {
  RecentVisitRecorder,
  UserDefaultEnvironmentReporter,
} from "./components/Headless";
import { FindabilityRecorder } from "./components/FindabilityRecorder";

const ext = extensionScope({ plugin: pluginMetadata });


export { hrefForTarget, targetForPage } from "./nav-target.logic";

const loadFindabilityPage = () =>
  import("./pages/FindabilitySettingsPage").then((m) => ({
    default: m.FindabilitySettingsPage,
  }));

/**
 * Starred and Recent (sidebar band, star toggle, visit recorder), the user's
 * default environment, and findability telemetry (admin opt-in recorder plus
 * Settings > Platform > Search and navigation statistics). Pages opt in to star / recent with
 * `recent` on their route.
 */
export const navigationPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  settings: {
    pages: [
      {
        descriptor: findabilitySettingsPage,
        sectionLayout: "stack",
        load: loadFindabilityPage,
      },
    ],
  },
  extensions: [
    ext.slot(SidebarTopBandSlot, {
      id: "sidebar.starred-recent",
      reads: [navigationContract.listStarred, navigationContract.listRecent],
      metadata: { order: 0 },
      component: StarredRecentBand,
    }),
    ext.slot(PageActionsSlot, {
      id: "breadcrumb.star",
      reads: [navigationContract.listStarred],
      component: StarToggle,
    }),
    ext.slot(PaletteResultsSlot, {
      id: "palette.recent",
      reads: [navigationContract.listRecent],
      component: RecentPaletteSource,
    }),
    ext.headless({
      id: "shell.recent-recorder",
      component: RecentVisitRecorder,
    }),
    ext.headless({
      id: "shell.default-environment",
      reads: [navigationContract.getPreferences],
      component: UserDefaultEnvironmentReporter,
    }),
    ext.headless({
      id: "shell.findability-recorder",
      reads: [navigationContract.getFindabilityStatus],
      component: FindabilityRecorder,
    }),
  ],
});

export default navigationPlugin;
