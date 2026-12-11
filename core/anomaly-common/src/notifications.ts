import {
  createCollapseKeyBuilder,
  createAlertTypeFactory,
} from "@checkstack/notification-common";
import { catalogSystemTarget } from "@checkstack/catalog-common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Collapse key for anomaly lifecycle events (confirmed, recovered, drift
 * variants) for a specific (system, fieldPath) pair.
 */
export const anomalyCollapseKey = createCollapseKeyBuilder(
  pluginMetadata,
  "anomaly",
);

const { defineAlertType } = createAlertTypeFactory(pluginMetadata);

export const anomalyAlertType = defineAlertType({
  localId: "anomalies",
  about: [catalogSystemTarget],
  display: {
    title: "Anomaly detection",
    description: "Spikes and drifts in a system's metrics.",
    iconName: "Activity",
  },
  replacesSpecLocalIds: ["system", "group"],
});

