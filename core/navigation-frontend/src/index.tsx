import {
  BreadcrumbActionsSlot,
  createFrontendPlugin,
  createSlotExtension,
  PaletteResultsSlot,
  ShellHeadlessSlot,
  SidebarTopBandSlot,
} from "@checkstack/frontend-api";
import {
  findabilitySettingsPage,
  navigationAccess,
  navigationRoutes,
  pluginMetadata,
} from "@checkstack/navigation-common";
import { Compass } from "lucide-react";
import { StarredRecentBand } from "./components/StarredRecentBand";
import { StarToggle } from "./components/StarToggle";
import { RecentPaletteSource } from "./components/RecentPaletteSource";
import {
  RecentVisitRecorder,
  UserDefaultEnvironmentReporter,
} from "./components/Headless";
import { FindabilityRecorder } from "./components/FindabilityRecorder";

export { hrefForTarget, targetForPage } from "./nav-target.logic";

const loadFindabilityPage = () =>
  import("./pages/FindabilitySettingsPage").then((m) => ({
    default: m.FindabilitySettingsPage,
  }));

/**
 * Starred and Recent (sidebar band, star toggle, visit recorder), the user's
 * default environment, and findability telemetry (admin opt-in recorder plus
 * Settings > Platform > Findability). Pages opt in to star / recent with
 * `recent` on their route.
 */
export const navigationPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: navigationRoutes.routes.findability,
      load: loadFindabilityPage,
      title: "Findability",
      accessRule: navigationAccess.findability,
      nav: { icon: Compass },
    },
    {
      route: navigationRoutes.routes.findabilitySection,
      load: loadFindabilityPage,
      title: "Findability",
      accessRule: navigationAccess.findability,
    },
  ],
  settings: {
    pages: [{ descriptor: findabilitySettingsPage, sectionLayout: "stack" }],
  },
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
    createSlotExtension(PaletteResultsSlot, {
      id: "navigation.palette.recent",
      component: RecentPaletteSource,
    }),
    createSlotExtension(ShellHeadlessSlot, {
      id: "navigation.shell.recent-recorder",
      component: RecentVisitRecorder,
    }),
    createSlotExtension(ShellHeadlessSlot, {
      id: "navigation.shell.default-environment",
      component: UserDefaultEnvironmentReporter,
    }),
    createSlotExtension(ShellHeadlessSlot, {
      id: "navigation.shell.findability-recorder",
      component: FindabilityRecorder,
    }),
  ],
});

export default navigationPlugin;
