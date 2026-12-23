import {
  HomeVerdictWarningSlot,
  createFrontendPlugin,
  extensionScope,
} from "@checkstack/frontend-api";
import {
  QueueApi,
  pluginMetadata,
  queueAndCacheSettingsPage,
  queueLegacyRedirects,
} from "@checkstack/queue-common";
import { queueLagEvidence } from "./problem-evidence";
import { queueStoryLinkResolver } from "./story-links";

const ext = extensionScope({ plugin: pluginMetadata });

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
  extensions: [
    queueLagEvidence,
    queueStoryLinkResolver,
    // Home's verdict bar shows the lag as a warning chip (it no longer has a
    // banner of its own). Only a caller who may read the lag sees it.
    ext.slot(HomeVerdictWarningSlot, {
      id: "home.queue-lag-chip",
      optionalReads: [QueueApi.contract.getLagStatus],
      load: () =>
        import("./components/QueueLagChip").then((m) => ({
          default: m.QueueLagChip,
        })),
    }),
  ],
});

export * from "./api";
export { QueueLagAlert } from "./components/QueueLagAlert";
