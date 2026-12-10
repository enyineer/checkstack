import { navAnchor } from "@checkstack/common";
import { defineTourContribution, defineTourChapter } from "@checkstack/tips-common";
import { pluginMetadata } from "./plugin-metadata";
import { anomalyContract } from "./rpc-contract";
import { anomalyRoutes } from "./routes";


/** Tour chapters this plugin owns (see `@checkstack/tips-common` `defineTourChapter`). */
export const anomalyTourContribution = defineTourContribution({
  chapters: [
  defineTourChapter({
    plugin: pluginMetadata,
    key: "anomalies",
    title: "Anomalies",
    promise: "Anomalies flag metrics that drift outside their usual range.",
    order: 35,
    since: "1.0.0",
    covers: [anomalyRoutes.routes.index],
    levels: [
    {
      level: "view",
      gate: anomalyContract.getAnomalies,
      promise: "See which metrics look unusual.",
      steps: [
      {
        id: "feed",
        title: "Open the anomalies page",
        text: "Anomalies lists the metrics that moved outside their expected range, per environment. They do not change a system's health state.",
        anchor: navAnchor(anomalyRoutes.routes.index),
        route: anomalyRoutes.routes.index,
      },
      {
        id: "read",
        title: "Read an anomaly",
        text: "Each entry shows the metric and how far it drifted from its recent history, so you can judge whether it needs attention.",
        anchor: navAnchor(anomalyRoutes.routes.index),
      },
      ],
    },
    {
      level: "edit",
      gate: anomalyContract.updateAnomalyConfig,
      promise: "See which metrics look unusual, and tune what counts as unusual.",
      steps: [
{
        id: "tune",
        title: "Tune the detection",
        text: "Adjust the sensitivity for a health check and mute an anomaly that is expected, so the feed stays worth reading.",
        anchor: navAnchor(anomalyRoutes.routes.index),
      },
],
    },
    ],
  }),
  ],
});
