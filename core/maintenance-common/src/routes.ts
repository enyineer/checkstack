import { createRoutes, IaNodes, mergeRoutes } from "@checkstack/common";

/**
 * Route definitions for the maintenance plugin.
 */
export const maintenanceRoutes = mergeRoutes(
  createRoutes("maintenance", {
    overview: {
      path: "/",
      ia: { parent: IaNodes.incidents, label: "Maintenance", order: 1 },
    },
    /**
     * Maintenance management. Interim page: merged into the Maintenance view
     * in a later phase.
     */
    config: {
      path: "/config",
      ia: { parentRoute: "maintenance.overview", label: "Manage maintenance" },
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
