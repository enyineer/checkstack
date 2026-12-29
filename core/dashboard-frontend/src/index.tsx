import { tipReads } from "@checkstack/tips-frontend";
import { HeartPulse, Sparkles, Terminal } from "lucide-react";
import {
  createFrontendPlugin,
  extensionScope,
  HomeTopSlot,
} from "@checkstack/frontend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { TriageApi } from "@checkstack/triage-common";
import { pluginMetadata } from "./plugin-metadata";

const ext = extensionScope({ plugin: pluginMetadata });

export const dashboardPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  extensions: [
    // The guest sign-in card sits at the top of Home (it no longer has a
    // built-in dashboard). The welcome tip stays placeable as the "Welcome"
    // widget; each notice has one owner so none renders twice on Home. Queue
    // lag is a chip in the verdict bar (queue-frontend fills it).
    ext.slot(HomeTopSlot, {
      id: "home.notices",
      optionalReads: [...tipReads],
      load: () =>
        import("./components/DashboardWelcomeSection").then((m) => ({
          default: m.HomeTopNotices,
        })),
    }),
    ext.dashboardWidget({
      id: "welcome",
      order: 0,
      title: "Welcome",
      description: "Welcome tip for new users",
      icon: Sparkles,
      defaultSize: { w: 24, h: 6 },
      optionalReads: [...tipReads],
      load: () =>
        import("./components/DashboardWelcomeSection").then((m) => ({
          default: m.DashboardWelcomeSection,
        })),
    }),
    ext.dashboardWidget({
      id: "system-health",
      order: 10,
      title: "System health",
      description: "Health of all systems, and the ones that need attention",
      icon: HeartPulse,
      defaultSize: { w: 24, h: 14 },
      reads: [TriageApi.contract.getIssues],
      load: () =>
        import("./components/DashboardSystemHealthSection").then((m) => ({
          default: m.DashboardSystemHealthSection,
        })),
    }),
    ext.dashboardWidget({
      id: "recent-activity",
      order: 30,
      title: "Recent activity",
      description: "Live feed of health-check runs as they complete",
      icon: Terminal,
      defaultSize: { w: 24, h: 11 },
      // The feed shows health-check results and names the systems they are for.
      reads: [
        HealthCheckApi.contract.getBulkSystemHealthStatus,
        CatalogApi.contract.getEntities,
      ],
      optionalReads: [CatalogApi.contract.listEnvironments],
      load: () =>
        import("./components/DashboardRecentActivitySection").then((m) => ({
          default: m.DashboardRecentActivitySection,
        })),
    }),
  ],
});

export default dashboardPlugin;
