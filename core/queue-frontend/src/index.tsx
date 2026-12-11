import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  pluginMetadata,
  queueAndCacheSettingsPage,
  queueLegacyRedirects,
} from "@checkstack/queue-common";
import { queueLagEvidence } from "./problem-evidence";

const loadPage = () =>
  import("./pages/QueueAndCachePage").then((m) => ({
    default: m.QueueAndCachePage,
  }));

export const queuePlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  // `/infrastructure/config?tab=*` -> the matching section.
  redirects: [...queueLegacyRedirects],
  // Settings > Platform > Queue and cache. The page route is gated by the union
  // of its sections (queue or cache settings manage: change-level only, a
  // caller who can merely read sees no page), and the settings shell then shows
  // each section only to who may change it (a cache-only manager sees the page
  // with just the contributed Cache section).
  settings: {
    pages: [
      {
        descriptor: queueAndCacheSettingsPage,
        sectionLayout: "tabs",
        load: loadPage,
      },
    ],
  },
  extensions: [queueLagEvidence],
});

export * from "./api";
export { QueueLagAlert } from "./components/QueueLagAlert";
