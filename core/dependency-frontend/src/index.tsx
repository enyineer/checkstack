import { AutomationOptionsResolverSlot } from "@checkstack/automation-common";
import { buildDependencyAutomationResolvers } from "./automation-options-resolvers";
import {
  createFrontendPlugin,
  extensionScope,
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
  CatalogBrowseDataBoundarySlot,
} from "@checkstack/catalog-common";
import { DependencyBadge } from "./components/DependencyBadge";
import { dependencySystemHubExtensions } from "./system-hub";
import { CatalogBrowseDependencyDataFiller } from "./components/CatalogBrowseDependencyDataFiller";
import { dependencyTourContribution } from "@checkstack/dependency-common";

const ext = extensionScope(pluginMetadata);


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
      accessRule: dependencyAccess.dependency.read,
      nav: { icon: GitBranch },
    },
  ],
  tour: { contribution: dependencyTourContribution },
  extensions: [
    ext.metadata(AutomationOptionsResolverSlot, {
      id: "automation-options-resolvers",
      metadata: { buildResolvers: buildDependencyAutomationResolvers },
    }),
    ext.slot(SystemStateBadgesSlot, {
      id: "system-state-badge",
      component: DependencyBadge,
    }),
    // Eager filler for catalog's browse-view data boundary: wraps the whole
    // browse tree in DependencyBadgeDataProvider so the per-row DependencyBadge
    // reads bulk dependency warnings from context instead of fetching per row
    // (fixes the browse N+1). Eager (not lazy) so the provider is in place
    // before the first row renders and no badge falls back to its singular RPC.
    ext.slot(CatalogBrowseDataBoundarySlot, {
      id: "catalog.browse-dependency-data",
      component: CatalogBrowseDependencyDataFiller,
    }),
    // System hub: Dependencies tab (inline editor for managers) and the
    // right-rail "Depends on" list.
    ...dependencySystemHubExtensions,
  ],
});
