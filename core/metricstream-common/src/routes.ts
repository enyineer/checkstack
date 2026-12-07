import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the metricstream plugin. Stream management lives in
 * Settings > Organization (telemetry); the URL sits under `/signals/metrics`.
 */
export const metricstreamRoutes = createRoutes(
  "metricstream",
  {
    home: {
      path: "/metrics/streams",
      ia: {
        parent: IaNodes.settingsOrganization,
        label: "Metric streams",
        order: 8,
        keywords: ["telemetry", "metrics", "streams"],
      },
      legacy: ["/metricstream"],
    },
    detail: {
      path: "/metrics/streams/:streamId",
      ia: { parentRoute: "metricstream.home", label: "Metric stream" },
      legacy: ["/metricstream/:streamId"],
    },
  },
  { mount: "/signals" },
);
