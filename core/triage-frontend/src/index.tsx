import {
  AppStatusSlot,
  HomeSectionSlot,
  IaBadgeSlot,
  createFrontendPlugin,
  extensionScope,
} from "@checkstack/frontend-api";
import { defineTourChapters, TipsApi } from "@checkstack/tips-common";
import { IaNodes, PUBLIC_GATE } from "@checkstack/common";
import {
  pluginMetadata,
  triageContract,
  triageRoutes,
  wallLinksSettingsPage,
} from "@checkstack/triage-common";
import { problemsContract } from "@checkstack/problems-common";
import { triageTourContribution } from "@checkstack/triage-common";
import { HomeTriageSkeleton } from "./components/HomeTriageSkeleton";

const ext = extensionScope({ plugin: pluginMetadata });

/**
 * Home (`/`): the triage queue, the Home sidebar badge and the live favicon.
 * Triage is a platform plugin: everything it shows comes from
 * `triage.getIssues` / `getIssueCount` / `getMyTasks`, which domain plugins
 * feed on the backend. Triage contributes Home's first section (verdict and "Needs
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
  extensions: [
    defineTourChapters({ scope: ext, contribution: triageTourContribution }),
    ext.slot(HomeSectionSlot, {
      id: "home-section",
      // The queue itself; a caller who may not read it gets no section (Home
      // then shows `home-open-problems` instead).
      reads: [triageContract.getIssues],
      // The kiosk wall, the task strip, the saved scope and the embedded open
      // problems each render nothing when the caller may not read them.
      optionalReads: [
        triageContract.getWall,
        triageContract.getMyTasks,
        triageContract.getHomePreferences,
        problemsContract.listProblems,
        TipsApi.contract.listDismissed,
      ],
      metadata: {
        id: "triage",
        title: "Home",
        order: 0,
        // Renders Home's title ("Home"), the verdict, "Needs attention" and the
        // top cards under it. Top band: it never collapses or hides.
        pageTitle: true,
        // Home's loading frame while this chunk downloads: the real header and
        // the queue's skeletons, so nothing moves when the page arrives.
        fallback: HomeTriageSkeleton,
        // No `gate`: the queue gates itself on `triage.getIssues` (the issues
        // rule OR a team grant on a system) and shows the open problems to a
        // caller it is hidden from.
      },
      load: () =>
        import("./pages/HomeTriagePage").then((m) => ({
          default: m.HomeTriagePage,
        })),
    }),
    // Lower band: how many systems lack an owner, checks or an alert route.
    ext.slot(HomeSectionSlot, {
      id: "home-coverage-gaps",
      // Hidden at zero gaps, and for a caller who may not read it.
      reads: [triageContract.getCoverageGaps],
      optionalReads: [triageContract.getHomePreferences],
      metadata: {
        id: "coverage-gaps",
        order: 400,
        band: "lower",
        title: "Coverage gaps",
        // The queue's gate: the counts cover the systems the caller sees.
        gate: { procedure: triageContract.getIssues },
      },
      load: () =>
        import("./components/CoverageGapsSection").then((m) => ({
          default: m.CoverageGapsSection,
        })),
    }),
    // Open problems for a caller the queue is hidden from (neither the issues
    // rule nor a team grant on a system): the queue embeds the same list.
    ext.slot(HomeSectionSlot, {
      id: "home-open-problems",
      // Problems are signed-in only: a guest gets no section (the shell then
      // renders Home's title and top cards), never a "No open problems".
      reads: [problemsContract.listProblems],
      // Renders Home's title ("Home") and the top cards under it when the
      // queue is hidden; the two never render together.
      metadata: { id: "open-problems", title: "Open problems", order: 1, pageTitle: true },
      load: () =>
        import("./components/HomeOpenProblems").then((m) => ({
          default: m.HomeOpenProblemsSection,
        })),
    }),
    // Headless: reports the saved Home layout (hidden sections) and the
    // previous visit to the shell, and records a visit each time Home opens.
    ext.headless({
      id: "shell.home-state-reporter",
      optionalReads: [
        triageContract.getHomePreferences,
        triageContract.recordHomeVisit,
      ],
      load: () =>
        import("./components/HomeStateReporter").then((m) => ({
          default: m.HomeStateReporter,
        })),
    }),
    // Headless: moves this browser's old Home choices to the server once.
    ext.headless({
      id: "shell.home-preferences-sync",
      reads: [triageContract.getHomePreferences],
      load: () =>
        import("./components/HomePreferencesSynchronizer").then((m) => ({
          default: m.HomePreferencesSynchronizer,
        })),
    }),
    ext.slot(IaBadgeSlot, {
      id: "ia-badge.home",
      reads: [triageContract.getIssueCount],
      optionalReads: [triageContract.getHomePreferences],
      metadata: { node: IaNodes.home },
      load: () =>
        import("./components/HomeIssueBadge").then((m) => ({
          default: m.HomeIssueBadge,
        })),
    }),
    ext.slot(AppStatusSlot, {
      id: "app-status.favicon",
      reads: [triageContract.getIssueCount],
      optionalReads: [triageContract.getHomePreferences],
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
