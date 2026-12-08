import { createRoutes, IaNodes, mergeRoutes } from "@checkstack/common";

/**
 * Route definitions for the metricstream plugin. The stream LIST is a section of
 * Settings > Organization > Telemetry (`/settings/telemetry/metric-streams`,
 * contributed to the telemetry page); a stream's detail page stays under
 * `/signals/metrics/streams/:streamId`.
 */
export const metricstreamRoutes = mergeRoutes(
  createRoutes(
    "metricstream",
    {
      home: {
        path: "/telemetry/metric-streams",
        ia: {
          parent: IaNodes.settingsOrganization,
          label: "Metric streams",
          listed: false,
          keywords: ["telemetry", "metrics", "streams"],
        },
        legacy: ["/metricstream", "/signals/metrics/streams"],
      },
    },
    { mount: "/settings" },
  ),
  createRoutes(
    "metricstream",
    {
      detail: {
        path: "/metrics/streams/:streamId",
        ia: { parentRoute: "metricstream.home", label: "Metric stream" },
        legacy: ["/metricstream/:streamId"],
      },
    },
    { mount: "/signals" },
  ),
);
