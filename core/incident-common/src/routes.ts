import { createRoutes, IaNodes } from "@checkstack/common";

// The per-system history page (`/systems/:systemId/incidents`) is now the
// system hub's Incidents tab, owned by catalog; catalog also redirects the old
// `/incident/system/:systemId/incidents` URL.
const definedRoutes = createRoutes(
    "incident",
    {
      overview: {
        path: "/",
        ia: {
          parent: IaNodes.incidents,
          icon: "TriangleAlert",
          label: "Incidents",
          order: 0,
        },
        // The former management page folded into the index (the query is
        // kept, so `?action=create&systemId=` still opens the editor).
        legacy: ["/incident", "/incident/config", "/incidents/config"],
      },
      detail: {
        path: "/:incidentId",
        ia: { parentRoute: "overview", label: "Incident" },
        legacy: ["/incident/:incidentId"],
      },
    },
    { mount: "/incidents" },
);

/**
 * Route definitions for the incident plugin.
 */
export const incidentRoutes = definedRoutes;
