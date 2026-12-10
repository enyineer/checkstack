import { AutomationOptionsResolverSlot } from "@checkstack/automation-common";
import { buildMaintenanceAutomationResolvers } from "./automation-options-resolvers";
import {
  createFrontendPlugin,
  extensionScope,
} from "@checkstack/frontend-api";
import { CalendarClock, Wrench } from "lucide-react";
import {
  maintenanceRoutes,
  pluginMetadata,
  maintenanceAccess,
  maintenanceResourceTypes,
  MaintenanceDetailsSlot,
} from "@checkstack/maintenance-common";
import {
  SystemStateBadgesSlot,
  catalogResourceTypes,
} from "@checkstack/catalog-common";
import { maintenanceSystemHubExtensions } from "./system-hub";
import { MaintenanceMentionRegistrar } from "./components/MaintenanceMentionRegistrar";
import { maintenanceMention } from "./utils/mentions";
import { SystemMaintenanceBadge } from "./components/SystemMaintenanceBadge";
import { MaintenanceAccessMeta } from "./components/MaintenanceAccessMeta";
import { maintenanceTourContribution } from "@checkstack/maintenance-common";

const ext = extensionScope(pluginMetadata);


export default createFrontendPlugin({
  metadata: pluginMetadata,
  // Routing half of the mention provider; the search half installs from
  // `MaintenanceMentionRegistrar`.
  mentions: [maintenanceMention],
  routes: [
    {
      // The ONE maintenance page. Read-gated, so it shows logged-out
      // (anonymous holds `maintenance.read` by default); the management
      // controls are layered on per capability (see MaintenancesPage). The
      // manageCapability lets a team-scoped manager without the read rule
      // reach it too.
      route: maintenanceRoutes.routes.overview,
      load: () =>
        import("./pages/MaintenancesPage").then((m) => ({
          default: m.MaintenancesPage,
        })),
      accessRule: maintenanceAccess.maintenance.read,
      manageCapability: {
        objectType: maintenanceResourceTypes.maintenance,
        parentType: catalogResourceTypes.system,
      },
      nav: { icon: Wrench },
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
      accessRule: maintenanceAccess.maintenance.read,
      // `getMaintenance` is object-scoped: a team grant on THIS window opens it
      // without the global read rule.
      manageCapability: { objectType: maintenanceResourceTypes.maintenance },
    },
  ],
  tour: { contribution: maintenanceTourContribution },
  extensions: [
    // Maintenance's own detail slot, filled with auth's generic
    // ResourceManagedBy here so auth-frontend (platform) never imports the
    // maintenance domain.
    ext.slot(MaintenanceDetailsSlot, {
      id: "access-meta",
      component: MaintenanceAccessMeta,
    }),
    ext.metadata(AutomationOptionsResolverSlot, {
      id: "automation-options-resolvers",
      metadata: { buildResolvers: buildMaintenanceAutomationResolvers },
    }),
    // Mounted once by the shell (ShellHeadlessSlot), NOT a per-row slot: this
    // is a headless singleton issuing a single query, and a per-row slot would
    // mount it once per visible system.
    ext.headless({
      id: "mention-registrar",
      component: MaintenanceMentionRegistrar,
    }),
    ext.slot(SystemStateBadgesSlot, {
      id: "system-maintenance-badge",
      component: SystemMaintenanceBadge,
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
      priority: 20,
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
