import { HeartPulse, Sparkles, Terminal } from "lucide-react";
import {
  createFrontendPlugin,
  extensionScope,
  HomeTopSlot,
} from "@checkstack/frontend-api";
import { CatalogBrowseDataBoundarySlot } from "@checkstack/catalog-common";
import { pluginMetadata } from "./pluginMetadata";
import { CatalogBrowseBadgeDataFiller } from "./components/CatalogBrowseBadgeDataFiller";

const ext = extensionScope(pluginMetadata);


export const dashboardPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  extensions: [
    // The queue-lag alert and the guest sign-in card sit at the top of Home
    // (it no longer has a built-in dashboard). Together with the welcome tip
    // they stay placeable as the "Welcome" widget.
    ext.slot(HomeTopSlot, {
      id: "home.notices",
      load: () =>
        import("./components/DashboardWelcomeSection").then((m) => ({
          default: m.HomeTopNotices,
        })),
    }),
    ext.dashboardWidget({
      id: "welcome",
      priority: 0,
      title: "Welcome",
      description: "Welcome tip and queue-lag alert",
      icon: Sparkles,
      defaultSize: { w: 24, h: 6 },
      load: () =>
        import("./components/DashboardWelcomeSection").then((m) => ({
          default: m.DashboardWelcomeSection,
        })),
    }),
    ext.dashboardWidget({
      id: "system-health",
      priority: 10,
      title: "System health",
      description: "Fleet health overview and the systems that need attention",
      icon: HeartPulse,
      defaultSize: { w: 24, h: 14 },
      load: () =>
        import("./components/DashboardSystemHealthSection").then((m) => ({
          default: m.DashboardSystemHealthSection,
        })),
    }),
    ext.dashboardWidget({
      id: "recent-activity",
      priority: 30,
      title: "Recent activity",
      description: "Live feed of health-check runs as they complete",
      icon: Terminal,
      defaultSize: { w: 24, h: 11 },
      load: () =>
        import("./components/DashboardRecentActivitySection").then((m) => ({
          default: m.DashboardRecentActivitySection,
        })),
    }),
    // Eager filler for catalog's browse-view data boundary: wraps the whole
    // browse tree in SystemBadgeDataProvider so the per-row health / incident /
    // maintenance badges read bulk data from context instead of fetching per row
    // (fixes the browse N+1). Eager (not lazy) so the provider is in place before
    // the first row renders and no badge falls back to its singular RPC.
    ext.slot(CatalogBrowseDataBoundarySlot, {
      id: "catalog.browse-badge-data",
      component: CatalogBrowseBadgeDataFiller,
    }),
  ],
});

export default dashboardPlugin;

// Export provider for use in other plugins
export {
  SystemBadgeDataProvider,
  useSystemBadgeData,
  useSystemBadgeDataOptional,
  type SystemBadgeData,
} from "./components/SystemBadgeDataProvider";