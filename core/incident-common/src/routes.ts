import { pluginMetadata } from "./plugin-metadata";
import { createRoutes, IaNodes } from "@checkstack/common";
import { incidentMessages } from "./messages";

// The per-system history page (`/systems/:systemId/incidents`) is now the
// system hub's Incidents tab, owned by catalog; catalog also redirects the old
// `/incident/system/:systemId/incidents` URL.
const definedRoutes = createRoutes({
  plugin: pluginMetadata,
  mount: "/incidents",
  routes: {
    overview: {
      path: "/",
      ia: {
        parent: IaNodes.incidents,
        icon: "TriangleExclamationPoint",
        label: incidentMessages.incidents,
        order: 0,
      },
      // The former management page folded into the index (the query is
      // kept, so `?action=create&systemId=` still reaches the editor: the
      // index forwards it to `create`).
      legacy: ["/incident", "/incident/config", "/incidents/config"],
    },
    // The full-page editors. "Report incident" sits under the list; editing
    // sits under the incident it changes, so the breadcrumbs read
    // Incidents > INC title > Edit. `/new` outranks `/:incidentId`.
    create: {
      path: "/new",
      ia: { parentRoute: "overview", label: incidentMessages.reportIncident },
    },
    edit: {
      path: "/:incidentId/edit",
      ia: { parentRoute: "detail", label: incidentMessages.editIncident },
    },
    detail: {
      path: "/:incidentId",
      ia: { parentRoute: "overview", label: incidentMessages.incident },
      legacy: ["/incident/:incidentId"],
    },
  },
});

/**
 * Route definitions for the incident plugin.
 */
export const incidentRoutes = definedRoutes;
