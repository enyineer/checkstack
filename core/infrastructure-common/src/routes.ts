import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the infrastructure plugin (Settings > Platform >
 * Queue and cache). The tab (`?tab=<extension id>`) stays a query param.
 */
export const infrastructureRoutes = createRoutes(
  "infrastructure",
  {
    config: {
      path: "/queue-and-cache",
      ia: {
        parent: IaNodes.settingsPlatform,
        label: "Queue and cache",
        order: 0,
        keywords: ["infrastructure", "jobs", "workers", "redis"],
        sections: [
          { id: "queue", label: "Queue" },
          { id: "cache", label: "Cache" },
        ],
      },
      legacy: ["/infrastructure/config"],
    },
  },
  { mount: "/settings" },
);
