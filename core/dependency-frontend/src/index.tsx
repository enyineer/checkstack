import {
  createFrontendPlugin,
  extensionScope,
  ForeignSignalsSlot,
} from "@checkstack/frontend-api";
import { defineTourChapters } from "@checkstack/tips-common";
import {
  DependencyApi,
  pluginMetadata,
  dependencyRoutes,
} from "@checkstack/dependency-common";
import { SYSTEM_STATUS_CHANGED } from "@checkstack/healthcheck-common";
import {
  SystemStateBadgesSlot,
  CatalogBrowseDataBoundarySlot,
} from "@checkstack/catalog-common";
import { DependencyBadge } from "./components/DependencyBadge";
import { dependencySystemHubExtensions } from "./system-hub";
import { dependencyMapGate } from "./gates";
import { CatalogBrowseDependencyDataFiller } from "./components/CatalogBrowseDependencyDataFiller";
import { dependencyTourContribution } from "@checkstack/dependency-common";

const ext = extensionScope({ plugin: pluginMetadata });


export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: dependencyRoutes.routes.map,
      load: () =>
        import("./components/DependencyMapPage").then((m) => ({
          default: m.DependencyMapPage,
        })),
      scope: { environment: true },
      gate: dependencyMapGate,
    },
  ],
  extensions: [
    // Dependency queries embed system health, so a system status change must
    // also invalidate this plugin's cache. Same-plugin signals (DEPENDENCY_*)
    // are auto-invalidated and must NOT be listed here.
    ext.metadata(ForeignSignalsSlot, {
      id: "foreign-signals",
      metadata: { signals: [SYSTEM_STATUS_CHANGED] },
    }),
    defineTourChapters({ scope: ext, contribution: dependencyTourContribution }),
    ext.slot(SystemStateBadgesSlot, {
      id: "system-state-badge",
      component: DependencyBadge,
      // Its own fallback read (the bulk provider usually supplies the data).
      reads: [DependencyApi.contract.getWarningsForSystem],
    }),
    // Eager filler for catalog's browse-view data boundary: wraps the whole
    // browse tree in DependencyBadgeDataProvider so the per-row DependencyBadge
    // reads bulk dependency warnings from context instead of fetching per row
    // (fixes the browse N+1). Eager (not lazy) so the provider is in place
    // before the first row renders and no badge falls back to its singular RPC.
    ext.slot(CatalogBrowseDataBoundarySlot, {
      id: "catalog.browse-dependency-data",
      component: CatalogBrowseDependencyDataFiller,
      reads: [DependencyApi.contract.getBulkWarnings],
    }),
    // System hub: Dependencies tab (inline editor for managers) and the
    // right-rail "Depends on" list.
    ...dependencySystemHubExtensions,
  ],
});
