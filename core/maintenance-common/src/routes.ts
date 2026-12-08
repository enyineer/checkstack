import { createRoutes, IaNodes, mergeRoutes } from "@checkstack/common";

/**
 * Route definitions for the maintenance plugin.
 */
export const maintenanceRoutes = mergeRoutes(
  createRoutes("maintenance", {
    overview: {
      path: "/",
      ia: { parent: IaNodes.incidents, label: "Maintenance", order: 1 },
      // The former management page folded into the index (the query is kept,
      // so `?action=create&systemId=` still opens the editor).
      legacy: ["/maintenance/config"],
    },
    detail: {
      path: "/:maintenanceId",
      ia: { parentRoute: "maintenance.overview", label: "Maintenance window" },
    },
  }),
  createRoutes(
    "maintenance",
    {
      systemHistory: {
        path: "/:systemId/maintenance",
        ia: { parentRoute: "catalog.systemDetail", label: "Maintenance" },
        legacy: ["/maintenance/system/:systemId/history"],
      },
    },
    { mount: "/systems" },
  ),
);
