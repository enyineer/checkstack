import { createFrontendPlugin } from "@checkstack/frontend-api";
import { isAccessRuleSatisfied } from "@checkstack/common";
import { cacheAccess } from "@checkstack/cache-common";
import {
  queueAccess,
  pluginMetadata,
  queueAndCacheSettingsPage,
  queueLegacyRedirects,
  queueRoutes,
} from "@checkstack/queue-common";
import { Server } from "lucide-react";

const loadPage = () =>
  import("./pages/QueueAndCachePage").then((m) => ({
    default: m.QueueAndCachePage,
  }));

export const queuePlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      // Settings > Platform > Queue and cache. The settings shell gates the
      // page and each section from the descriptors (a cache-only reader sees
      // the page with just the contributed Cache section).
      route: queueRoutes.routes.settings,
      load: loadPage,
      // Listed only for visitors who can read one of its sections (queue or
      // cache), never for everyone.
      nav: {
        icon: Server,
        isVisible: ({ accessRules }) =>
          isAccessRuleSatisfied(accessRules, queueAccess.settings.read) ||
          isAccessRuleSatisfied(accessRules, cacheAccess.settings.read),
      },
    },
    { route: queueRoutes.routes.settingsSection, load: loadPage },
  ],
  // `/infrastructure/config?tab=*` -> the matching section.
  redirects: [...queueLegacyRedirects],
  settings: {
    pages: [{ descriptor: queueAndCacheSettingsPage, sectionLayout: "tabs" }],
  },
});

export * from "./api";
export { QueueLagAlert } from "./components/QueueLagAlert";
