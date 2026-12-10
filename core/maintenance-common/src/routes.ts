import { createRoutes, IaNodes } from "@checkstack/common";
import { maintenanceMessages } from "./messages";

/**
 * Route definitions for the maintenance plugin.
 *
 * The per-system history page (`/systems/:systemId/maintenance`) is now a
 * section of the system hub's Incidents tab; catalog redirects the old URLs
 * (`/systems/:systemId/maintenance`, `/maintenance/system/:systemId/history`).
 */
export const maintenanceRoutes = createRoutes("maintenance", {
  overview: {
    path: "/",
    ia: {
      parent: IaNodes.incidents,
      icon: "Wrench",
      label: maintenanceMessages.maintenance,
      order: 1,
    },
    // The former management page folded into the index (the query is kept,
    // so `?action=create&systemId=` still opens the editor).
    legacy: ["/maintenance/config"],
  },
  detail: {
    path: "/:maintenanceId",
    ia: { parentRoute: "overview", label: maintenanceMessages.maintenanceWindow },
  },
});
