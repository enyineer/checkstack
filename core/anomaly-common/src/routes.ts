import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the anomaly plugin (Monitors > Anomalies). One page
 * with two tabs: Detected (the default) and Rules (`?tab=rules`). Filters
 * live in the URL (`?system=<id>`, `?view=`).
 */
export const anomalyRoutes = createRoutes(
  "anomaly",
  {
    index: {
      path: "/",
      ia: {
        parent: IaNodes.monitors,
        icon: "ScanSearch",
        label: "Anomalies",
        order: 2,
        keywords: ["anomaly detection", "spikes", "drift", "baselines"],
        sections: [
          { id: "detected", label: "Detected" },
          { id: "rules", label: "Rules", keywords: ["exceptions", "settings"] },
        ],
      },
    },
  },
  { mount: "/anomalies" },
);
