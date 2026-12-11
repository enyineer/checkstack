import {
  createCollapseKeyBuilder,
  createAlertTypeFactory,
} from "@checkstack/notification-common";
import { catalogSystemTarget } from "@checkstack/catalog-common";
import { pluginMetadata } from "./plugin-metadata";
import { anomalyAccess } from "./access";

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
  // Anomalies are visible only with the anomaly feed rule on top of the
  // system: people need it through their roles, a team channel needs a
  // current manager of the team holding it.
  readRules: [anomalyAccess.feed.read],
});

