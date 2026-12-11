import { AutomationOptionsResolverSlot } from "@checkstack/automation-common";
import { buildIncidentAutomationResolvers } from "./automation-options-resolvers";
import {
  createFrontendPlugin,
  extensionScope,
  IaBadgeSlot,
} from "@checkstack/frontend-api";
import { IaNodes } from "@checkstack/common";
import {
  incidentRoutes,
  pluginMetadata,
  incidentContract,
  incidentResourceTypes,
  IncidentDetailsSlot,
} from "@checkstack/incident-common";
import {
  SystemStateBadgesSlot,
} from "@checkstack/catalog-common";
import { incidentSystemHubExtensions } from "./system-hub";
import { IncidentMentionRegistrar } from "./components/IncidentMentionRegistrar";
import { incidentMention } from "./utils/mentions";
import { SystemIncidentBadge } from "./components/SystemIncidentBadge";
import { IncidentAccessMeta } from "./components/IncidentAccessMeta";
import { IncidentsNavBadge } from "./components/IncidentsNavBadge";
import { ProblemActionsSlot } from "@checkstack/problems-common";
import { incidentTourContribution } from "@checkstack/incident-common";

const ext = extensionScope(pluginMetadata);


export default createFrontendPlugin({
  metadata: pluginMetadata,
  // Routing half of the mention provider; the search half installs from
  // `IncidentMentionRegistrar`.
  mentions: [incidentMention],
  routes: [
    {
      // The ONE incidents page. Read-gated, so it shows logged-out
      // (anonymous holds `incident.read` by default); the management controls
      // are layered on per capability (see IncidentsPage). A team-scoped
      // manager without the read rule reaches it too: a grant on an incident
      // (`getIncident`) or on a system (`getBulkIncidentsForSystems`).
      route: incidentRoutes.routes.overview,
      load: () =>
        import("./pages/IncidentsPage").then((m) => ({
          default: m.IncidentsPage,
        })),
      gate: {
        any: [
          { procedure: incidentContract.getIncident },
          { procedure: incidentContract.getBulkIncidentsForSystems },
        ],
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
      // admin can revoke it, so the route guard always checks the actual
      // grant. `getIncident` is object-scoped: a team grant on THIS incident
      // opens it without the global read rule.
      gate: { procedure: incidentContract.getIncident },
    },
  ],
  tour: { contribution: incidentTourContribution },
  extensions: [
    // Open-incident count on the Incidents sidebar entry.
    ext.slot(IaBadgeSlot, {
      id: "nav-badge.open",
      component: IncidentsNavBadge,
      metadata: { node: IaNodes.incidents },
    }),
    // Incident's own detail slot, filled with auth's generic ResourceManagedBy
    // here so auth-frontend (platform) never imports the incident domain.
    ext.slot(IncidentDetailsSlot, {
      id: "access-meta",
      component: IncidentAccessMeta,
    }),
    ext.metadata(AutomationOptionsResolverSlot, {
      id: "automation-options-resolvers",
      metadata: { buildResolvers: buildIncidentAutomationResolvers },
    }),
    // Mounted once by the shell (ShellHeadlessSlot), NOT on a per-row slot:
    // this is a headless singleton that issues one query, and a per-row slot
    // would mount (and query) once per visible system.
    ext.headless({
      id: "mention-registrar",
      component: IncidentMentionRegistrar,
    }),
    // "Open incident" / "Link to incident" on the problem page. Each button
    // gates itself on the incident contract (createIncident / linkProblems).
    ext.slot(ProblemActionsSlot, {
      id: "problem-actions.incident",
      load: () =>
        import("./components/ProblemIncidentActions").then((m) => ({
          default: m.ProblemIncidentActions,
        })),
    }),
    ext.slot(SystemStateBadgesSlot, {
      id: "system-incident-badge",
      component: SystemIncidentBadge,
    }),
    // System hub: Incidents tab, open-incidents Overview card and the
    // "Open INC-n" / "Declare incident" actions.
    ...incidentSystemHubExtensions,
  ],
});
