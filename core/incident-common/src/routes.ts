import { createRoutes, IaNodes, mergeRoutes } from "@checkstack/common";

const definedRoutes = mergeRoutes(
  createRoutes(
    "incident",
    {
      overview: {
        path: "/",
        ia: { parent: IaNodes.incidents, label: "Incidents", order: 0 },
        // The former management page folded into the index (the query is
        // kept, so `?action=create&systemId=` still opens the editor).
        legacy: ["/incident", "/incident/config", "/incidents/config"],
      },
      detail: {
        path: "/:incidentId",
        ia: { parentRoute: "incident.overview", label: "Incident" },
        legacy: ["/incident/:incidentId"],
      },
    },
    { mount: "/incidents" },
  ),
  createRoutes(
    "incident",
    {
      systemHistory: {
        path: "/:systemId/incidents",
        ia: { parentRoute: "catalog.systemDetail", label: "Incidents" },
        legacy: ["/incident/system/:systemId/incidents"],
      },
    },
    { mount: "/systems" },
  ),
);

/**
 * Route definitions for the incident plugin.
 */
export const incidentRoutes = {
  ...definedRoutes,
  routes: {
    ...definedRoutes.routes,
    /**
     * @deprecated The management page (`/incidents/config`) folded into the
     * Incidents index; this alias resolves to `overview`. Kept only so
     * existing callers (incident-backend's command palette entries) keep
     * compiling; switch them to `overview` and delete this alias. It is NOT
     * registered as a frontend route.
     */
    config: definedRoutes.routes.overview,
  },
};
