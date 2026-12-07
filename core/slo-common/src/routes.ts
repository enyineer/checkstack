import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the SLO plugin (Monitors > SLOs).
 */
export const sloRoutes = createRoutes(
  "slo",
  {
    overview: {
      path: "/",
      ia: {
        parent: IaNodes.monitors,
        label: "SLOs",
        order: 1,
        keywords: ["objectives", "error budget", "uptime"],
      },
      legacy: ["/slo"],
    },
    /**
     * SLO management. Interim page: merged into the SLOs view in a later
     * phase.
     */
    config: {
      path: "/config",
      ia: { parentRoute: "slo.overview", label: "Manage SLOs" },
      legacy: ["/slo/config"],
    },
    detail: {
      path: "/:sloId",
      ia: { parentRoute: "slo.overview", label: "SLO" },
      // `/slo/config/:sloId` was defined but never registered; kept as a
      // defensive redirect.
      legacy: ["/slo/:sloId", "/slo/config/:sloId"],
    },
  },
  { mount: "/slos" },
);
