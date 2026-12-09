import {
  AppStatusSlot,
  HomeViewSlot,
  IaBadgeSlot,
  ShellHeadlessSlot,
  createFrontendPlugin,
  createSlotExtension,
} from "@checkstack/frontend-api";
import { IaNodes } from "@checkstack/common";
import { Tv } from "lucide-react";
import {
  pluginMetadata,
  triageAccess,
  triageRoutes,
  wallLinksSettingsPage,
} from "@checkstack/triage-common";
import { tourChaptersExtension } from "@checkstack/tips-common";
import { triageTourContribution } from "@checkstack/triage-common";

/**
 * Home (`/`): the triage queue, the Home sidebar badge and the live favicon.
 * Triage is a platform plugin: everything it shows comes from
 * `triage.getIssues` / `getIssueCount` / `getMyTasks`, which domain plugins
 * feed on the backend. The shell renders Home's views from `HomeViewSlot`;
 * triage's own routes are the wall-link pages (Settings > Organization > Wall
 * links, and the anonymous wall a link opens). Live updates come from the plugin's own
 * `TRIAGE_ISSUES_CHANGED` signal (auto-invalidates `[[triage]]` queries).
 */
export const triagePlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: triageRoutes.routes.wallLinks,
      load: () =>
        import("./pages/WallLinksSettingsPage").then((m) => ({
          default: m.WallLinksSettingsPage,
        })),
      accessRule: triageAccess.wallLinks,
      nav: { icon: Tv },
    },
    {
      // PUBLIC: no access rule, no chrome. The page calls only
      // `getWallLinkSnapshot`, whose trusted reader returns the public-safe
      // wall DTO for the link's frozen scope.
      route: triageRoutes.routes.wall,
      load: () =>
        import("./pages/PublicWallPage").then((m) => ({
          default: m.PublicWallPage,
        })),
      chrome: "none",
    },
  ],
  settings: {
    pages: [{ descriptor: wallLinksSettingsPage, sectionLayout: "stack" }],
  },
  extensions: [
    tourChaptersExtension({ id: "triage.tour", contribution: triageTourContribution }),
    createSlotExtension(HomeViewSlot, {
      id: "triage.home-view",
      metadata: {
        id: "triage",
        title: "Triage",
        order: 0,
        accessRule: triageAccess.issues,
      },
      load: () =>
        import("./pages/HomeTriagePage").then((m) => ({
          default: m.HomeTriagePage,
        })),
    }),
    // Headless: moves this browser's old Home choices to the server once.
    createSlotExtension(ShellHeadlessSlot, {
      id: "triage.shell.home-preferences-sync",
      load: () =>
        import("./components/HomePreferencesSynchronizer").then((m) => ({
          default: m.HomePreferencesSynchronizer,
        })),
    }),
    createSlotExtension(IaBadgeSlot, {
      id: "triage.ia-badge.home",
      metadata: { node: IaNodes.home },
      load: () =>
        import("./components/HomeIssueBadge").then((m) => ({
          default: m.HomeIssueBadge,
        })),
    }),
    createSlotExtension(AppStatusSlot, {
      id: "triage.app-status.favicon",
      // Headless: the worst status on the user's Home drives the favicon.
      load: () =>
        import("./components/TriageFaviconStatusSource").then((m) => ({
          default: m.TriageFaviconStatusSource,
        })),
    }),
  ],
});

export default triagePlugin;

// Shared triage controls for other pages that show one system's issue state
// (the system hub's outage banner): a domain plugin imports these from the
// platform, never the other way round.
export { AcknowledgeButton } from "./components/GroupActions";
export { acknowledgementText } from "./logic/group.logic";

// The wall header pieces, reused by the dashboard wall view (dashboards plugin).
export { WallClock, WallFreshness } from "./components/WallView";
