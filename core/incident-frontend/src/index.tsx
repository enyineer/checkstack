import {
  resourceManagedByReads,
  teamOwnershipPickerReads,
  resourceNamesReads,
} from "@checkstack/auth-frontend";
import { defineTourChapters } from "@checkstack/tips-common";
import {
  createFrontendPlugin,
  extensionScope,
  HomeAttentionInsertSlot,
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
  CatalogBrowseDataBoundarySlot,
  SystemStateBadgesSlot,
} from "@checkstack/catalog-common";
import { incidentSystemHubExtensions } from "./system-hub";
import { incidentsIndexGate } from "./gates";
import { IncidentMentionRegistrar } from "./components/IncidentMentionRegistrar";
import { incidentMention } from "./utils/mentions";
import { SystemIncidentBadge } from "./components/SystemIncidentBadge";
import { CatalogBrowseIncidentBadgeDataFiller } from "./components/CatalogBrowseIncidentBadgeDataFiller";
import { IncidentAccessMeta } from "./components/IncidentAccessMeta";
import { IncidentsNavBadge } from "./components/IncidentsNavBadge";
import { ProblemActionsSlot } from "@checkstack/problems-common";
import { incidentTourContribution } from "@checkstack/incident-common";
import { HomeActiveIncidentsLine } from "./home/HomeActiveIncidentsLine";

import { incidentStatusPageExtensions } from "./status-page/extensions";

const ext = extensionScope({ plugin: pluginMetadata });

/** One loader for the create and edit routes, so switching between them keeps the page mounted. */
const loadIncidentEditorPage = () =>
  import("./pages/IncidentEditorPage").then((m) => ({ default: m.IncidentEditorPage }));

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
      gate: incidentsIndexGate,
    },
    {
      // Full-page "Report incident" editor. Gated on the create procedure, so
      // a team-scoped system manager (the `catalog.system` parent gate) or a
      // creator grant reaches it without the global rule.
      route: incidentRoutes.routes.create,
      load: loadIncidentEditorPage,
      gate: { procedure: incidentContract.createIncident },
    },
    {
      // Full-page edit of one incident: Manage on THIS incident (global rule
      // or a team grant); the page re-checks the instance verdict.
      route: incidentRoutes.routes.edit,
      load: loadIncidentEditorPage,
      gate: { procedure: incidentContract.updateIncident },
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
  extensions: [
    defineTourChapters({ scope: ext, contribution: incidentTourContribution }),
    // The status-page widget and public detail page incident owns. The public
    // page loads the same list from the lean public remote.
    ...incidentStatusPageExtensions,
    // Home: one compact line per active incident, between the verdict and
    // "Needs attention". Also reports Home as red while an incident is active.
    ext.slot(HomeAttentionInsertSlot, {
      id: "home-active-incidents",
      reads: [incidentContract.listIncidents],
      // The last-update time of each line; without it a line measures from
      // the incident's creation.
      optionalReads: [incidentContract.getBulkIncidentUpdates],
      component: HomeActiveIncidentsLine,
    }),
    // Open-incident count on the Incidents sidebar entry.
    ext.slot(IaBadgeSlot, {
      id: "nav-badge.open",
      reads: [incidentContract.listIncidents],
      component: IncidentsNavBadge,
      metadata: { node: IaNodes.incidents },
    }),
    // Incident's own detail slot, filled with auth's generic ResourceManagedBy
    // here so auth-frontend (platform) never imports the incident domain.
    ext.slot(IncidentDetailsSlot, {
      id: "access-meta",
      component: IncidentAccessMeta,
      optionalReads: [...resourceManagedByReads],
    }),
    // Mounted once by the shell (ShellHeadlessSlot), NOT on a per-row slot:
    // this is a headless singleton that issues one query, and a per-row slot
    // would mount (and query) once per visible system.
    ext.headless({
      id: "mention-registrar",
      // Search reads the list; the resolver (resolveIncidentRefs) is an
      // imperative call that works without it.
      reads: [incidentContract.listIncidents],
      optionalReads: [incidentContract.resolveIncidentRefs],
      component: IncidentMentionRegistrar,
    }),
    // "Open incident" / "Link to incident" on the problem page. Each button
    // gates itself on the incident contract (createIncident / linkProblems).
    ext.slot(ProblemActionsSlot, {
      id: "problem-actions.incident",
      // The "Link to incident" picker lists incidents; the create action
      // renders without it.
      optionalReads: [
        incidentContract.listIncidents,
        ...teamOwnershipPickerReads,
        ...resourceNamesReads,
      ],
      load: () =>
        import("./components/ProblemIncidentActions").then((m) => ({
          default: m.ProblemIncidentActions,
        })),
    }),
    ext.slot(SystemStateBadgesSlot, {
      id: "system-incident-badge",
      // Inside the bulk incident provider the badge reads nothing itself.
      optionalReads: [incidentContract.getIncidentsForSystem],
      component: SystemIncidentBadge,
    }),
    // Eager so the bulk provider is in place before the first row renders.
    ext.slot(CatalogBrowseDataBoundarySlot, {
      id: "catalog.browse-incident-badge-data",
      component: CatalogBrowseIncidentBadgeDataFiller,
      // Wraps the browse tree, so it renders for everyone; the bulk read is
      // gated on its own and a caller who cannot read incidents gets no badge.
      optionalReads: [incidentContract.getBulkIncidentsForSystems],
    }),
    // System hub: Incidents tab, open-incidents Overview card and the
    // "Open INC-n" / "Report incident" actions.
    ...incidentSystemHubExtensions,
  ],
});
