import { defineCapabilities } from "@checkstack/common";
import { catalogCapabilities, catalogResourceTypes } from "@checkstack/catalog-common";
import { healthcheckCapabilities } from "@checkstack/healthcheck-common";

import { anomalyAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Anomaly capabilities. Viewing the detection SETTINGS of a check is part of
 * "View health check configuration" (healthcheck), not of the anomaly feed.
 */
export const anomalyCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    viewAnomalies: {
      title: "View anomalies",
      description:
        "See anomalies, the values that are usual and the anomaly badges on systems.",
      level: "view",
      rules: [anomalyAccess.feed.read],
      requires: [
        catalogCapabilities.viewSystems.ref,
        healthcheckCapabilities.viewStatus.ref,
      ],
      publicSafe: true,
      scopedBy: { type: catalogResourceTypes.system, via: "systemId" },
    },
    handleAnomalies: {
      title: "Ignore anomalies",
      description:
        "Hide an anomaly for everyone until the value changes again, and bring it back.",
      level: "operate",
      rules: [anomalyAccess.feed.operate],
      requires: ["viewAnomalies"],
      scopedBy: { type: catalogResourceTypes.system, via: "systemId" },
    },
    configureAnomalies: {
      title: "Configure anomaly detection",
      description:
        "Change anomaly detection settings of health checks and their per-system exceptions.",
      level: "edit",
      rules: [anomalyAccess.feed.manage],
      requires: ["handleAnomalies", healthcheckCapabilities.viewConfigurations.ref],
      scopedBy: { type: catalogResourceTypes.system, via: "systemId" },
    },
  },
});
