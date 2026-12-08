import { AutomationOptionsResolverSlot } from "@checkstack/automation-common";
import { buildIncidentAutomationResolvers } from "./automation-options-resolvers";
import {
  createFrontendPlugin,
  createSlotExtension,
  ShellHeadlessSlot,
} from "@checkstack/frontend-api";
import {
  incidentRoutes,
  pluginMetadata,
  incidentAccess,
  incidentResourceTypes,
  IncidentDetailsSlot,
} from "@checkstack/incident-common";
import {
  SystemDetailsTopSlot,
  SystemStateBadgesSlot,
  SystemSignalsSlot,
  catalogResourceTypes,
} from "@checkstack/catalog-common";
import { AlertTriangle } from "lucide-react";
import { SystemIncidentPanel } from "./components/SystemIncidentPanel";
import { IncidentMentionRegistrar } from "./components/IncidentMentionRegistrar";
import { registerIncidentMentions } from "./utils/mentions";
import { SystemIncidentBadge } from "./components/SystemIncidentBadge";
import { IncidentAccessMeta } from "./components/IncidentAccessMeta";

// Registered at MODULE scope so every already-written incident mention
// resolves as soon as this plugin loads - before, and independently of,
// anything React renders. The search half installs later (see the registrar).
registerIncidentMentions();

export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      // The ONE sidebar destination for incidents. Read-gated, so it shows
      // logged-out (anonymous holds `incident.read` by default, Item 6); the
      // page itself switches to the management table for users who can manage
      // (see IncidentsPage). The manageCapability lets a team-scoped manager
      // without the read rule reach it too.
      route: incidentRoutes.routes.overview,
      load: () =>
        import("./pages/IncidentsPage").then((m) => ({
          default: m.IncidentsPage,
        })),
      title: "Incidents",
      accessRule: incidentAccess.incident.read,
      manageCapability: {
        objectType: incidentResourceTypes.incident,
        parentType: catalogResourceTypes.system,
      },
      nav: {
        icon: AlertTriangle,
      },
    },
    {
      route: incidentRoutes.routes.config,
      load: () =>
        import("./pages/IncidentConfigPage").then((m) => ({
          default: m.IncidentConfigPage,
        })),
      title: "Incidents",
      accessRule: incidentAccess.incident.manage,
      // Team-scoped: managing a system unlocks the incidents surface for it.
      manageCapability: {
        objectType: incidentResourceTypes.incident,
        parentType: catalogResourceTypes.system,
      },
      // No nav: the Incidents entry above already lands managers here, and
      // stays highlighted on this deep-linkable URL (?action=create, etc.).
    },
    {
      route: incidentRoutes.routes.detail,
      load: () =>
        import("./pages/IncidentDetailPage").then((m) => ({
          default: m.IncidentDetailPage,
        })),
      recent: {
        resourceType: incidentResourceTypes.incident,
        idParam: "incidentId",
      },
      title: "Incident Details",
      // Read-gated; the anonymous role holds this by default (isPublic) but an
      // admin can revoke it, so the route guard always checks the actual grant.
      accessRule: incidentAccess.incident.read,
    },
    {
      route: incidentRoutes.routes.systemHistory,
      load: () =>
        import("./pages/SystemIncidentHistoryPage").then((m) => ({
          default: m.SystemIncidentHistoryPage,
        })),
      title: "System Incident History",
    },
  ],
  // No APIs needed - components use usePluginClient() directly
  apis: [],
  extensions: [
    // Incident's own detail slot, filled with auth's generic ResourceManagedBy
    // here so auth-frontend (platform) never imports the incident domain.
    createSlotExtension(IncidentDetailsSlot, {
      id: "incident.access-meta",
      component: IncidentAccessMeta,
    }),
    createSlotExtension(AutomationOptionsResolverSlot, {
      id: "incident.automation-options-resolvers",
      component: () => null,
      metadata: { buildResolvers: buildIncidentAutomationResolvers },
    }),
    // Mounted once by the shell (ShellHeadlessSlot), NOT on a per-row slot:
    // this is a headless singleton that issues one query, and a per-row slot
    // would mount (and query) once per visible system.
    createSlotExtension(ShellHeadlessSlot, {
      id: "incident.mention-registrar",
      component: IncidentMentionRegistrar,
    }),
    createSlotExtension(SystemStateBadgesSlot, {
      id: "incident.system-incident-badge",
      component: SystemIncidentBadge,
    }),
    createSlotExtension(SystemDetailsTopSlot, {
      id: "incident.system-details-top.panel",
      component: SystemIncidentPanel,
    }),
    createSlotExtension(SystemSignalsSlot, {
      id: "incident.dashboard.signals",
      load: () =>
        import("./components/IncidentSignalsFiller").then((m) => ({
          default: m.IncidentSignalsFiller,
        })),
    }),
  ],
});
