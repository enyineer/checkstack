import {
  IaLandingStatSlot,
  createFrontendPlugin,
  extensionScope,
} from "@checkstack/frontend-api";
import { Target } from "lucide-react";
import {
  sloRoutes,
  pluginMetadata,
  sloAccess,
  sloResourceTypes,
} from "@checkstack/slo-common";
import { sloSystemHubExtensions } from "./system-hub";
import { SystemSloBadge } from "./components/SystemSloBadge";
import { CatalogBrowseSloDataFiller } from "./components/CatalogBrowseSloDataFiller";
import { SloLandingStat } from "./components/SloLandingStat";
import { sloObjectivesDataSource } from "./dashboards/extensions";
import {
  SystemStateBadgesSlot,
  CatalogBrowseDataBoundarySlot,
} from "@checkstack/catalog-common";
import { sloTourContribution } from "@checkstack/slo-common";

const ext = extensionScope(pluginMetadata);


export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: sloRoutes.routes.overview,
      load: () =>
        import("./pages/SlosPage").then((m) => ({
          default: m.SlosPage,
        })),
      // One index for viewing and managing SLOs. Read-gated; create, edit
      // and delete are gated per action on the contract (team-scoped users
      // with a system or SLO grant see them).
      accessRule: sloAccess.slo.read,
      nav: {
        icon: Target,
      },
    },
    {
      route: sloRoutes.routes.detail,
      load: () =>
        import("./pages/SloDetailPage").then((m) => ({
          default: m.SloDetailPage,
        })),
      // Read-gated; anonymous holds this by default (isPublic), admin-revocable.
      accessRule: sloAccess.slo.read,
      // `getObjective` is object-scoped: a team grant on THIS objective opens
      // it without the global read rule. (The overview stays global-only:
      // `listObjectives` is a `global: true` read, so a capability there would
      // reveal a page whose list call is refused.)
      manageCapability: { objectType: sloResourceTypes.slo },
    },
  ],
  tour: { contribution: sloTourContribution },
  extensions: [
    ext.slot(IaLandingStatSlot, {
      id: "landing.breaching-count",
      component: SloLandingStat,
      metadata: { routeIds: [sloRoutes.routes.overview.id] },
    }),
    // System dashboard data source (dashboards plugin slot).
    sloObjectivesDataSource,
    ext.slot(SystemStateBadgesSlot, {
      id: "system-state-badge",
      component: SystemSloBadge,
    }),
    // Bulk-fills the catalog browse tree with SLO objectives keyed on the whole
    // visible systemIds set, so the per-row SystemSloBadges read from context
    // instead of each firing getObjectivesForSystem — eliminating the N+1.
    ext.slot(CatalogBrowseDataBoundarySlot, {
      id: "catalog.browse-slo-data",
      component: CatalogBrowseSloDataFiller,
    }),
    // System hub: SLOs tab, Overview card and "Add SLO".
    ...sloSystemHubExtensions,
  ],
});
