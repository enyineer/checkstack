import { pluginMetadata } from "./plugin-metadata";
import { createRoutes, IaNodes } from "@checkstack/common";
import { maintenanceMessages } from "./messages";

/**
 * Route definitions for the maintenance plugin.
 *
 * The per-system history page (`/systems/:systemId/maintenance`) is now a
 * section of the system hub's Incidents tab; catalog redirects the old URLs
 * (`/systems/:systemId/maintenance`, `/maintenance/system/:systemId/history`).
 */
export const maintenanceRoutes = createRoutes({
  plugin: pluginMetadata,
  routes: {
    overview: {
      path: "/",
      ia: {
        parent: IaNodes.incidents,
        icon: "Wrench",
        label: maintenanceMessages.maintenance,
        order: 1,
      },
      // The former management page folded into the index (the query is kept,
      // so `?action=create&systemId=` still reaches the editor: the index
      // forwards it to `create`).
      legacy: ["/maintenance/config"],
    },
    // The full-page editor for a new window (`?system=` pre-selects a system,
    // e.g. from a system's "Schedule maintenance").
    create: {
      path: "/new",
      ia: { parentRoute: "overview", label: "Schedule maintenance" },
    },
    detail: {
      path: "/:maintenanceId",
      ia: { parentRoute: "overview", label: maintenanceMessages.maintenanceWindow },
    },
    // The full-page editor of one window, below it in the breadcrumbs.
    edit: {
      path: "/:maintenanceId/edit",
      ia: { parentRoute: "detail", label: "Edit" },
    },
  },
});
