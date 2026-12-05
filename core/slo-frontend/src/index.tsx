import {
  createFrontendPlugin,
  createSlotExtension,
  NavGroups,
} from "@checkstack/frontend-api";
import { Target } from "lucide-react";
import {
  sloRoutes,
  pluginMetadata,
  sloAccess,
  sloResourceTypes,
} from "@checkstack/slo-common";
import { SystemSloPanel } from "./components/SystemSloPanel";
import { SystemSloBadge } from "./components/SystemSloBadge";
import { CatalogBrowseSloDataFiller } from "./components/CatalogBrowseSloDataFiller";
import { sloObjectivesDataSource } from "./dashboards/extensions";
import {
  SystemDetailsSlot,
  SystemStateBadgesSlot,
  SystemSignalsSlot,
  CatalogBrowseDataBoundarySlot,
  catalogResourceTypes,
} from "@checkstack/catalog-common";

export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: sloRoutes.routes.overview,
      load: () =>
        import("./pages/SloOverviewPage").then((m) => ({
          default: m.SloOverviewPage,
        })),
      title: "SLO Dashboard",
      // The ONE sidebar destination for SLOs. Management (/slo/config) is
      // reached from this page's "Manage SLOs" action; the entry stays
      // highlighted there (longest-match active state in the sidebar).
      nav: {
        group: NavGroups.monitoring,
        order: 2,
        icon: Target,
        label: "SLOs",
      },
    },
    {
      route: sloRoutes.routes.config,
      load: () =>
        import("./pages/SloConfigPage").then((m) => ({
          default: m.SloConfigPage,
        })),
      title: "SLO Management",
      accessRule: sloAccess.slo.manage,
      // Team-scoped: managing a system (the SLO's parent) unlocks this surface,
      // as does creating/managing an SLO via a team.
      manageCapability: {
        objectType: sloResourceTypes.slo,
        parentType: catalogResourceTypes.system,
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
