import { AutomationOptionsResolverSlot } from "@checkstack/automation-common";
import { buildIncidentAutomationResolvers } from "./automation-options-resolvers";
import {
  createFrontendPlugin,
  createSlotExtension,
  IaBadgeSlot,
  ShellHeadlessSlot,
} from "@checkstack/frontend-api";
import { IaNodes } from "@checkstack/common";
import {
  incidentRoutes,
  pluginMetadata,
  incidentAccess,
  incidentResourceTypes,
  IncidentDetailsSlot,
} from "@checkstack/incident-common";
import {
  SystemStateBadgesSlot,
  catalogResourceTypes,
} from "@checkstack/catalog-common";
import { AlertTriangle } from "lucide-react";
import { incidentSystemHubExtensions } from "./system-hub";
import { IncidentMentionRegistrar } from "./components/IncidentMentionRegistrar";
import { registerIncidentMentions } from "./utils/mentions";
import { SystemIncidentBadge } from "./components/SystemIncidentBadge";
import { IncidentAccessMeta } from "./components/IncidentAccessMeta";
import { IncidentsNavBadge } from "./components/IncidentsNavBadge";
import { tourChaptersExtension } from "@checkstack/tips-common";
import { incidentTourContribution } from "@checkstack/incident-common";

// Registered at MODULE scope so every already-written incident mention
// resolves as soon as this plugin loads - before, and independently of,
// anything React renders. The search half installs later (see the registrar).
registerIncidentMentions();

export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      // The ONE incidents page. Read-gated, so it shows logged-out
      // (anonymous holds `incident.read` by default); the management controls
      // are layered on per capability (see IncidentsPage). The
      // manageCapability lets a team-scoped manager without the read rule
      // reach it too.
      route: incidentRoutes.routes.overview,
      load: () =>
        import("./pages/IncidentsPage").then((m) => ({
          default: m.IncidentsPage,
        })),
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
      route: incidentRoutes.routes.detail,
      load: () =>
        import("./pages/IncidentDetailPage").then((m) => ({
          default: m.IncidentDetailPage,
        })),
      recent: {
        resourceType: incidentResourceTypes.incident,
        idParam: "incidentId",
      },
      // Read-gated; the anonymous role holds this by default (isPublic) but an
      // admin can revoke it, so the route guard always checks the actual grant.
      accessRule: incidentAccess.incident.read,
      // `getIncident` is object-scoped: a team grant on THIS incident opens
      // it without the global read rule.
      manageCapability: { objectType: incidentResourceTypes.incident },
    },
  ],
  // No APIs needed - components use usePluginClient() directly
  apis: [],
  extensions: [
    tourChaptersExtension({ id: "incident.tour", contribution: incidentTourContribution }),
    // Open-incident count on the Incidents sidebar entry.
    createSlotExtension(IaBadgeSlot, {
      id: "incident.nav-badge.open",
      component: IncidentsNavBadge,
      metadata: { node: IaNodes.incidents },
    }),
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
    // System hub: Incidents tab, open-incidents Overview card and the
    // "Open INC-n" / "Declare incident" actions.
    ...incidentSystemHubExtensions,
  ],
});
