import { resourceManagedByReads } from "@checkstack/auth-frontend";
import { defineTourChapters } from "@checkstack/tips-common";
import { createFrontendPlugin, extensionScope } from "@checkstack/frontend-api";
import { CalendarClock } from "lucide-react";
import {
  maintenanceRoutes,
  pluginMetadata,
  maintenanceContract,
  maintenanceResourceTypes,
  MaintenanceDetailsSlot,
} from "@checkstack/maintenance-common";
import {
  CatalogApi,
  CatalogBrowseDataBoundarySlot,
  SystemStateBadgesSlot,
} from "@checkstack/catalog-common";
import { maintenanceSystemHubExtensions } from "./system-hub";
import { MaintenanceMentionRegistrar } from "./components/MaintenanceMentionRegistrar";
import { maintenanceMention } from "./utils/mentions";
import { SystemMaintenanceBadge } from "./components/SystemMaintenanceBadge";
import { CatalogBrowseMaintenanceBadgeDataFiller } from "./components/CatalogBrowseMaintenanceBadgeDataFiller";
import { MaintenanceAccessMeta } from "./components/MaintenanceAccessMeta";
import { maintenanceTourContribution } from "@checkstack/maintenance-common";

import { maintenanceStatusPageExtensions } from "./status-page/extensions";

const ext = extensionScope({ plugin: pluginMetadata });

/** One loader for the create and edit routes, so switching between them keeps the page mounted. */
const loadMaintenanceEditorPage = () =>
  import("./pages/MaintenanceEditorPage").then((m) => ({ default: m.MaintenanceEditorPage }));

export default createFrontendPlugin({
  metadata: pluginMetadata,
  // Routing half of the mention provider; the search half installs from
  // `MaintenanceMentionRegistrar`.
  mentions: [maintenanceMention],
  routes: [
    {
      // The ONE maintenance page. Read-gated, so it shows logged-out
      // (anonymous holds `maintenance.read` by default); the management
      // controls are layered on per capability (see MaintenancesPage). A
      // team-scoped manager without the read rule reaches it too: a grant on
      // a window (`getMaintenance`) or on a system
      // (`getBulkMaintenancesForSystems`).
      route: maintenanceRoutes.routes.overview,
      load: () =>
        import("./pages/MaintenancesPage").then((m) => ({
          default: m.MaintenancesPage,
        })),
      gate: {
        any: [
          { procedure: maintenanceContract.getMaintenance },
          { procedure: maintenanceContract.getBulkMaintenancesForSystems },
        ],
      },
    },
    {
      // The full-page editor for a new window. Contract-gated: a global
      // maintenance manager, a team with a maintenance create grant, or a
      // manager of any system (the backend authorizes create by MANAGE on the
      // referenced systems) reaches it.
      route: maintenanceRoutes.routes.create,
      load: loadMaintenanceEditorPage,
      gate: { procedure: maintenanceContract.createMaintenance },
    },
    {
      // The full-page editor of one window: a team grant on THIS window opens
      // it without the global manage rule.
      route: maintenanceRoutes.routes.edit,
      load: loadMaintenanceEditorPage,
      gate: { procedure: maintenanceContract.updateMaintenance },
    },
    {
      route: maintenanceRoutes.routes.detail,
      load: () =>
        import("./pages/MaintenanceDetailPage").then((m) => ({
          default: m.MaintenanceDetailPage,
        })),
      recent: {
        resourceType: maintenanceResourceTypes.maintenance,
        idParam: "maintenanceId",
      },
      // Read-gated; anonymous holds this by default (isPublic), admin-revocable.
      // `getMaintenance` is object-scoped: a team grant on THIS window opens it
      // without the global read rule.
      gate: { procedure: maintenanceContract.getMaintenance },
    },
  ],
  extensions: [
    defineTourChapters({ scope: ext, contribution: maintenanceTourContribution }),
    // The status-page widget and public detail page maintenance owns. The public
    // page loads the same list from the lean public remote.
    ...maintenanceStatusPageExtensions,
    // Maintenance's own detail slot, filled with auth's generic
    // ResourceManagedBy here so auth-frontend (platform) never imports the
    // maintenance domain.
    ext.slot(MaintenanceDetailsSlot, {
      id: "access-meta",
      component: MaintenanceAccessMeta,
      optionalReads: [...resourceManagedByReads],
    }),
    // Mounted once by the shell (ShellHeadlessSlot), NOT a per-row slot: this
    // is a headless singleton issuing a single query, and a per-row slot would
    // mount it once per visible system.
    ext.headless({
      id: "mention-registrar",
      // Search reads the list; the resolver (resolveMaintenanceRefs) is an
      // imperative call that works without it.
      reads: [maintenanceContract.listMaintenances],
      optionalReads: [maintenanceContract.resolveMaintenanceRefs],
      component: MaintenanceMentionRegistrar,
    }),
    ext.slot(SystemStateBadgesSlot, {
      id: "system-maintenance-badge",
      // Inside the bulk maintenance provider the badge reads nothing itself.
      optionalReads: [maintenanceContract.getMaintenancesForSystem],
      component: SystemMaintenanceBadge,
    }),
    // Eager so the bulk provider is in place before the first row renders.
    ext.slot(CatalogBrowseDataBoundarySlot, {
      id: "catalog.browse-maintenance-badge-data",
      component: CatalogBrowseMaintenanceBadgeDataFiller,
      // Wraps the browse tree, so it renders for everyone; the bulk read is
      // gated on its own and a caller who cannot read maintenance gets no badge.
      optionalReads: [maintenanceContract.getBulkMaintenancesForSystems],
    }),
    // System hub: Maintenance section of the Incidents tab and the
    // "Open maintenance" / "Schedule maintenance" actions.
    ...maintenanceSystemHubExtensions,
    ext.dashboardWidget({
      // Forward-looking companion to the in-progress signals: surfaces upcoming
      // (scheduled) maintenance windows on the dashboard so operators can see
      // planned work at a glance. Priority 20 places it between System health
      // (10) and Recent activity (30). Lazy so it stays out of the initial
      // bundle; renders nothing when there is nothing upcoming.
      id: "dashboard.upcoming",
      reads: [maintenanceContract.listMaintenances],
      // Only labels the affected systems.
      optionalReads: [CatalogApi.contract.getEntities],
      order: 20,
      title: "Upcoming maintenance",
      description: "Scheduled maintenance windows coming up",
      icon: CalendarClock,
      defaultSize: { w: 24, h: 6 },
      load: () =>
        import("./components/DashboardUpcomingMaintenances").then((m) => ({
          default: m.DashboardUpcomingMaintenances,
        })),
    }),
  ],
});
