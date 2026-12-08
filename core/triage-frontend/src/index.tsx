import {
  AppStatusSlot,
  HomeViewSlot,
  IaBadgeSlot,
  createFrontendPlugin,
  createSlotExtension,
} from "@checkstack/frontend-api";
import { IaNodes } from "@checkstack/common";
import { pluginMetadata } from "@checkstack/triage-common";

/**
 * Home (`/`): the triage queue, the Home sidebar badge and the live favicon.
 * Triage is a platform plugin: everything it shows comes from
 * `triage.getIssues` / `getIssueCount` / `getMyTasks`, which domain plugins
 * feed on the backend. No routes of its own: the shell renders Home's views
 * from `HomeViewSlot`. Live updates come from the plugin's own
 * `TRIAGE_ISSUES_CHANGED` signal (auto-invalidates `[[triage]]` queries).
 */
export const triagePlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [],
  extensions: [
    createSlotExtension(HomeViewSlot, {
      id: "triage.home-view",
      metadata: { id: "triage", title: "Triage", order: 0 },
      load: () =>
        import("./pages/HomeTriagePage").then((m) => ({
          default: m.HomeTriagePage,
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
