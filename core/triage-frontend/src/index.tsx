import {
  AppStatusSlot,
  HomeSectionSlot,
  IaBadgeSlot,
  createFrontendPlugin,
  extensionScope,
} from "@checkstack/frontend-api";
import { IaNodes, PUBLIC_GATE } from "@checkstack/common";
import {
  pluginMetadata,
  triageRoutes,
  wallLinksSettingsPage,
} from "@checkstack/triage-common";
import { triageTourContribution } from "@checkstack/triage-common";

const ext = extensionScope(pluginMetadata);

/**
 * Home (`/`): the triage queue, the Home sidebar badge and the live favicon.
 * Triage is a platform plugin: everything it shows comes from
 * `triage.getIssues` / `getIssueCount` / `getMyTasks`, which domain plugins
 * feed on the backend. Triage contributes Home's first section ("Needs
 * attention", `HomeSectionSlot` order 0), which plugins extend through the
 * `TriageSummarySlot` / `TriageGroupActionsSlot` / `TriageGroupDetailSlot`
 * slots of `@checkstack/triage-common`; triage's own routes are the wall-link pages (Settings > Organization > Wall
 * links, and the anonymous wall a link opens). Live updates come from the plugin's own
 * `TRIAGE_ISSUES_CHANGED` signal (auto-invalidates `[[triage]]` queries).
 */
export const triagePlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      // PUBLIC: no access rule, no chrome. The page calls only
      // `getWallLinkSnapshot`, whose trusted reader returns the public-safe
      // wall DTO for the link's frozen scope.
      route: triageRoutes.routes.wall,
      load: () =>
        import("./pages/PublicWallPage").then((m) => ({
          default: m.PublicWallPage,
        })),
      gate: PUBLIC_GATE,
      chrome: "none",
    },
  ],
  settings: {
    pages: [
      {
        descriptor: wallLinksSettingsPage,
        sectionLayout: "stack",
        load: () =>
          import("./pages/WallLinksSettingsPage").then((m) => ({
            default: m.WallLinksSettingsPage,
          })),
      },
    ],
  },
  tour: { contribution: triageTourContribution },
  extensions: [
    ext.slot(HomeSectionSlot, {
      id: "home-section",
      metadata: {
        id: "triage",
        order: 0,
        // Renders Home's title ("Needs attention") and the top cards under it.
        pageTitle: true,
        // No `gate`: the queue gates itself on `triage.getIssues` (the issues
        // rule OR a team grant on a system) and shows the open problems to a
        // caller it is hidden from.
      },
      load: () =>
        import("./pages/HomeTriagePage").then((m) => ({
          default: m.HomeTriagePage,
        })),
    }),
    // Open problems for a caller the queue is hidden from (neither the issues
    // rule nor a team grant on a system): the queue embeds the same list.
    ext.slot(HomeSectionSlot, {
      id: "home-open-problems",
      // Renders Home's title ("Home") and the top cards under it when the
      // queue is hidden; the two never render together.
      metadata: { id: "open-problems", order: 1, pageTitle: true },
      load: () =>
        import("./components/HomeOpenProblems").then((m) => ({
          default: m.HomeOpenProblemsSection,
        })),
    }),
    // Headless: moves this browser's old Home choices to the server once.
    ext.headless({
      id: "shell.home-preferences-sync",
      load: () =>
        import("./components/HomePreferencesSynchronizer").then((m) => ({
          default: m.HomePreferencesSynchronizer,
        })),
    }),
    ext.slot(IaBadgeSlot, {
      id: "ia-badge.home",
      metadata: { node: IaNodes.home },
      load: () =>
        import("./components/HomeIssueBadge").then((m) => ({
          default: m.HomeIssueBadge,
        })),
    }),
    ext.slot(AppStatusSlot, {
      id: "app-status.favicon",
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
