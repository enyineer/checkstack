import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the catalog plugin (the Systems area).
 */
export const catalogRoutes = createRoutes(
  "catalog",
  {
    home: {
      path: "/",
      ia: {
        parent: IaNodes.systems,
        label: "Systems",
        order: 0,
        keywords: ["catalog", "services"],
      },
      legacy: ["/catalog"],
    },
    /**
     * System, group and environment management. Interim page: it is merged
     * into the Systems view (inline manage, `/systems/groups`,
     * `/systems/environments`) in a later phase.
     */
    config: {
      path: "/config",
      ia: {
        parentRoute: "catalog.home",
        label: "Manage systems",
        keywords: ["groups", "environments"],
        sections: [
          { id: "systems", label: "Systems" },
          { id: "groups", label: "Groups" },
          { id: "environments", label: "Environments" },
        ],
      },
      legacy: ["/catalog/config"],
    },
    systemDetail: {
      path: "/:systemId",
      ia: { parentRoute: "catalog.home", label: "System" },
      // `/dependency/system/:systemId` was defined but never registered; it
      // is kept as a defensive redirect to the system page.
      legacy: ["/catalog/system/:systemId", "/dependency/system/:systemId"],
    },
  },
  { mount: "/systems" },
);
