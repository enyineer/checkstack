import { pluginMetadata } from "./plugin-metadata";
import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the anomaly plugin (Monitors > Anomalies). One page
 * with two tabs: Detected (the default) and Settings (`?tab=rules`). Filters
 * live in the URL (`?system=<id>`, `?view=`).
 */
export const anomalyRoutes = createRoutes({
  plugin: pluginMetadata,
  mount: "/anomalies",
  routes: {
    index: {
      path: "/",
      ia: {
        parent: IaNodes.monitors,
        icon: "ScanSearch",
        label: "Anomalies",
        description: "Unusual behavior the platform spots in your checks and signals.",
        order: 2,
        keywords: ["anomaly detection", "spikes", "drift", "baselines"],
        sections: [
          { id: "detected", label: "Detected" },
          { id: "rules", label: "Settings", keywords: ["rules", "exceptions", "settings"] },
        ],
      },
    },
  },
});
