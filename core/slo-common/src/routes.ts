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
        icon: "Target",
        order: 1,
        keywords: ["objectives", "error budget", "uptime"],
      },
      // `/slos/config` was the interim management page, now merged into the
      // SLOs index (`?action=create` is kept by the redirect).
      legacy: ["/slo", "/slo/config", "/slos/config"],
    },
    detail: {
      path: "/:sloId",
      ia: { parentRoute: "overview", label: "SLO" },
      // `/slo/config/:sloId` was defined but never registered; kept as a
      // defensive redirect.
      legacy: ["/slo/:sloId", "/slo/config/:sloId"],
    },
  },
  { mount: "/slos" },
);
