import {
  BreadcrumbActionsSlot,
  createFrontendPlugin,
  createSlotExtension,
  ShellHeadlessSlot,
  SidebarTopBandSlot,
} from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/navigation-common";
import { StarredRecentBand } from "./components/StarredRecentBand";
import { StarToggle } from "./components/StarToggle";
import {
  RecentVisitRecorder,
  UserDefaultEnvironmentReporter,
} from "./components/Headless";

export { hrefForTarget, targetForPage } from "./nav-target.logic";

/**
 * Starred and Recent (sidebar band, star toggle, visit recorder) and the
 * user's default environment. Pages opt in to star / recent with `recent` on
 * their route.
 */
export const navigationPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [],
  extensions: [
    createSlotExtension(SidebarTopBandSlot, {
      id: "navigation.sidebar.starred-recent",
      metadata: { priority: 0 },
      component: StarredRecentBand,
    }),
    createSlotExtension(BreadcrumbActionsSlot, {
      id: "navigation.breadcrumb.star",
      component: StarToggle,
    }),
    createSlotExtension(ShellHeadlessSlot, {
      id: "navigation.shell.recent-recorder",
      component: RecentVisitRecorder,
    }),
    createSlotExtension(ShellHeadlessSlot, {
      id: "navigation.shell.default-environment",
      component: UserDefaultEnvironmentReporter,
    }),
  ],
});

export default navigationPlugin;
