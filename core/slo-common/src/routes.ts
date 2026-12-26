import { pluginMetadata } from "./plugin-metadata";
import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the SLO plugin (Monitors > SLOs): the index, the
 * full-page editor (`/slos/new`, `/slos/:sloId/edit`) and an SLO's detail.
 */
export const sloRoutes = createRoutes({
  plugin: pluginMetadata,
  mount: "/slos",
  routes: {
    overview: {
      path: "/",
      ia: {
        parent: IaNodes.monitors,
        label: "SLOs",
        description: "Reliability targets and how much downtime each still allows.",
        icon: "Target",
        order: 1,
        keywords: ["objectives", "error budget", "uptime"],
      },
      // `/slos/config` was the interim management page, now merged into the
      // SLOs index (`?action=create` is kept by the redirect).
      legacy: ["/slo", "/slo/config", "/slos/config"],
    },
    // The full-page SLO editor. `?system=<id>` preselects the system.
    create: {
      path: "/new",
      ia: { parentRoute: "overview", label: "New SLO" },
    },
    detail: {
      path: "/:sloId",
      ia: { parentRoute: "overview", label: "SLO" },
      // `/slo/config/:sloId` was defined but never registered; kept as a
      // defensive redirect.
      legacy: ["/slo/:sloId", "/slo/config/:sloId"],
    },
    // Editing sits under the SLO it changes (SLOs / SLO / Edit SLO).
    edit: {
      path: "/:sloId/edit",
      ia: { parentRoute: "detail", label: "Edit SLO" },
    },
  },
});
