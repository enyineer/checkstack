import { AutomationOptionsResolverSlot } from "@checkstack/automation-common";
import { buildDependencyAutomationResolvers } from "./automation-options-resolvers";
import {
  createFrontendPlugin,
  createSlotExtension,
} from "@checkstack/frontend-api";
import { GitBranch } from "lucide-react";
import {
  pluginMetadata,
  dependencyRoutes,
  dependencyAccess,
} from "@checkstack/dependency-common";
import { SYSTEM_STATUS_CHANGED } from "@checkstack/healthcheck-common";
import {
  SystemStateBadgesSlot,
  SystemSignalsSlot,
  CatalogBrowseDataBoundarySlot,
} from "@checkstack/catalog-common";
import { DependencyBadge } from "./components/DependencyBadge";
import { dependencySystemHubExtensions } from "./system-hub";
import { CatalogBrowseDependencyDataFiller } from "./components/CatalogBrowseDependencyDataFiller";

export default createFrontendPlugin({
  metadata: pluginMetadata,
  // Dependency queries embed system health, so a system status change must
  // also invalidate this plugin's cache. Same-plugin signals (DEPENDENCY_*)
  // are auto-invalidated and must NOT be listed here.
  foreignSignals: [SYSTEM_STATUS_CHANGED],
  routes: [
    {
      route: dependencyRoutes.routes.map,
      load: () =>
        import("./components/DependencyMapPage").then((m) => ({
          default: m.DependencyMapPage,
        })),
      title: "Dependency map",
      accessRule: dependencyAccess.map,
      nav: { icon: GitBranch },
    },
  ],
  apis: [],
  extensions: [
    createSlotExtension(AutomationOptionsResolverSlot, {
      id: "dependency.automation-options-resolvers",
      component: () => null,
      metadata: { buildResolvers: buildDependencyAutomationResolvers },
    }),
    createSlotExtension(SystemStateBadgesSlot, {
      id: "dependency.system-state-badge",
      component: DependencyBadge,
    }),
    // Eager filler for catalog's browse-view data boundary: wraps the whole
    // browse tree in DependencyBadgeDataProvider so the per-row DependencyBadge
    // reads bulk dependency warnings from context instead of fetching per row
    // (fixes the browse N+1). Eager (not lazy) so the provider is in place
    // before the first row renders and no badge falls back to its singular RPC.
    createSlotExtension(CatalogBrowseDataBoundarySlot, {
      id: "dependency.catalog.browse-dependency-data",
      component: CatalogBrowseDependencyDataFiller,
    }),
    // System hub: Dependencies tab (inline editor for managers) and the
    // right-rail "Depends on" list.
    ...dependencySystemHubExtensions,
    createSlotExtension(SystemSignalsSlot, {
      id: "dependency.dashboard.signals",
      load: () =>
        import("./components/DependencySignalsFiller").then((m) => ({
          default: m.DependencySignalsFiller,
        })),
    }),
  ],
});
