import { createRoutes, IaNodes, mergeRoutes } from "@checkstack/common";

/**
 * Route definitions for the incident plugin.
 */
export const incidentRoutes = mergeRoutes(
  createRoutes(
    "incident",
    {
      overview: {
        path: "/",
        ia: { parent: IaNodes.incidents, label: "Incidents", order: 0 },
        legacy: ["/incident"],
      },
      /**
       * Incident management. Interim page: merged into the Incidents view in a
       * later phase.
       */
      config: {
        path: "/config",
        ia: { parentRoute: "incident.overview", label: "Manage incidents" },
        legacy: ["/incident/config"],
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
