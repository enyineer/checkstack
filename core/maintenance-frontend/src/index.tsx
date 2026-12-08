import { AutomationOptionsResolverSlot } from "@checkstack/automation-common";
import { buildMaintenanceAutomationResolvers } from "./automation-options-resolvers";
import {
  createFrontendPlugin,
  createSlotExtension,
  DashboardSlot,
  ShellHeadlessSlot,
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
  SystemDetailsTopSlot,
  SystemStateBadgesSlot,
  SystemSignalsSlot,
  catalogResourceTypes,
} from "@checkstack/catalog-common";
import { SystemMaintenancePanel } from "./components/SystemMaintenancePanel";
import { MaintenanceMentionRegistrar } from "./components/MaintenanceMentionRegistrar";
import { registerMaintenanceMentions } from "./utils/mentions";
import { SystemMaintenanceBadge } from "./components/SystemMaintenanceBadge";
import { MaintenanceAccessMeta } from "./components/MaintenanceAccessMeta";

// Registered at MODULE scope so every already-written maintenance mention
// resolves as soon as this plugin loads. The search half installs later (see
// the registrar).
registerMaintenanceMentions();

export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      // The ONE sidebar destination for maintenances. Read-gated, so it shows
      // logged-out (anonymous holds `maintenance.read` by default, Item 6); the
      // page itself switches to the management table for users who can manage
      // (see MaintenancesPage). The manageCapability lets a team-scoped manager
      // without the read rule reach it too.
      route: maintenanceRoutes.routes.overview,
      load: () =>
        import("./pages/MaintenancesPage").then((m) => ({
          default: m.MaintenancesPage,
        })),
      title: "Maintenances",
      accessRule: maintenanceAccess.maintenance.read,
      manageCapability: {
        objectType: maintenanceResourceTypes.maintenance,
        parentType: catalogResourceTypes.system,
      },
      nav: { icon: Wrench },
    },
    {
      route: maintenanceRoutes.routes.config,
      load: () =>
        import("./pages/MaintenanceConfigPage").then((m) => ({
          default: m.MaintenanceConfigPage,
        })),
      title: "Maintenances",
      accessRule: maintenanceAccess.maintenance.manage,
      // Team-scoped: managing a system unlocks the maintenance surface for it.
      manageCapability: {
        objectType: maintenanceResourceTypes.maintenance,
        parentType: catalogResourceTypes.system,
      },
      // No nav: the Maintenances entry above already lands managers here, and
      // stays highlighted on this deep-linkable URL (?action=create, etc.).
    },
    {
      route: maintenanceRoutes.routes.systemHistory,
      load: () =>
        import("./pages/SystemMaintenanceHistoryPage").then((m) => ({
          default: m.SystemMaintenanceHistoryPage,
        })),
      title: "System Maintenance History",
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
      title: "Maintenance Details",
      // Read-gated; anonymous holds this by default (isPublic), admin-revocable.
      accessRule: maintenanceAccess.maintenance.read,
    },
  ],
  // No APIs needed - components use usePluginClient() directly
  apis: [],
  extensions: [
    // Maintenance's own detail slot, filled with auth's generic
    // ResourceManagedBy here so auth-frontend (platform) never imports the
    // maintenance domain.
    createSlotExtension(MaintenanceDetailsSlot, {
      id: "maintenance.access-meta",
      component: MaintenanceAccessMeta,
    }),
    createSlotExtension(AutomationOptionsResolverSlot, {
      id: "maintenance.automation-options-resolvers",
      component: () => null,
      metadata: { buildResolvers: buildMaintenanceAutomationResolvers },
    }),
    // Mounted once by the shell (ShellHeadlessSlot), NOT a per-row slot: this
    // is a headless singleton issuing a single query, and a per-row slot would
    // mount it once per visible system.
    createSlotExtension(ShellHeadlessSlot, {
      id: "maintenance.mention-registrar",
      component: MaintenanceMentionRegistrar,
    }),
    createSlotExtension(SystemStateBadgesSlot, {
      id: "maintenance.system-maintenance-badge",
      component: SystemMaintenanceBadge,
    }),
    createSlotExtension(SystemDetailsTopSlot, {
      id: "maintenance.system-details-top.panel",
      component: SystemMaintenancePanel,
    }),
    createSlotExtension(SystemSignalsSlot, {
      id: "maintenance.dashboard.signals",
      load: () =>
        import("./components/MaintenanceSignalsFiller").then((m) => ({
          default: m.MaintenanceSignalsFiller,
        })),
    }),
    {
      // Forward-looking companion to the in-progress signals: surfaces upcoming
      // (scheduled) maintenance windows on the dashboard so operators can see
      // planned work at a glance. Priority 20 places it between System health
      // (10) and Recent activity (30). Lazy so it stays out of the initial
      // bundle; renders nothing when there is nothing upcoming.
      id: "maintenance.dashboard.upcoming",
      slot: DashboardSlot,
      metadata: {
        priority: 20,
        title: "Upcoming maintenance",
        description: "Scheduled maintenance windows coming up",
        icon: CalendarClock,
        defaultSize: { w: 24, h: 6 },
      },
      load: () =>
        import("./components/DashboardUpcomingMaintenances").then((m) => ({
          default:
            m.DashboardUpcomingMaintenances as React.ComponentType<unknown>,
        })),
    },
  ],
});
