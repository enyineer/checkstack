import {
  IaLandingStatSlot,
  createFrontendPlugin,
  createSlotExtension,
} from "@checkstack/frontend-api";
import { Target } from "lucide-react";
import {
  sloRoutes,
  pluginMetadata,
  sloAccess,
} from "@checkstack/slo-common";
import { SystemSloPanel } from "./components/SystemSloPanel";
import { SystemSloBadge } from "./components/SystemSloBadge";
import { CatalogBrowseSloDataFiller } from "./components/CatalogBrowseSloDataFiller";
import { SloLandingStat } from "./components/SloLandingStat";
import { sloObjectivesDataSource } from "./dashboards/extensions";
import {
  SystemDetailsSlot,
  SystemStateBadgesSlot,
  SystemSignalsSlot,
  CatalogBrowseDataBoundarySlot,
} from "@checkstack/catalog-common";

export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: sloRoutes.routes.overview,
      load: () =>
        import("./pages/SlosPage").then((m) => ({
          default: m.SlosPage,
        })),
      title: "SLOs",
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
      title: "SLO Detail",
      // Read-gated; anonymous holds this by default (isPublic), admin-revocable.
      accessRule: sloAccess.slo.read,
    },
  ],
  apis: [],
  extensions: [
    createSlotExtension(IaLandingStatSlot, {
      id: "slo.landing.breaching-count",
      component: SloLandingStat,
      metadata: { routeIds: [sloRoutes.routes.overview.id] },
    }),
    // System dashboard data source (dashboards plugin slot).
    sloObjectivesDataSource,
    createSlotExtension(SystemStateBadgesSlot, {
      id: "slo.system-state-badge",
      component: SystemSloBadge,
    }),
    // Bulk-fills the catalog browse tree with SLO objectives keyed on the whole
    // visible systemIds set, so the per-row SystemSloBadges read from context
    // instead of each firing getObjectivesForSystem — eliminating the N+1.
    createSlotExtension(CatalogBrowseDataBoundarySlot, {
      id: "slo.catalog.browse-slo-data",
      component: CatalogBrowseSloDataFiller,
    }),
    createSlotExtension(SystemDetailsSlot, {
      id: "slo.system-details.panel",
      component: SystemSloPanel,
    }),
    createSlotExtension(SystemSignalsSlot, {
      id: "slo.dashboard.signals",
      load: () =>
        import("./components/SloSignalsFiller").then((m) => ({
          default: m.SloSignalsFiller,
        })),
    }),
  ],
});
