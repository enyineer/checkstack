export * from "./schema";
export {
  ANOMALY_SENSITIVITY_LABELS,
  ANOMALY_SENSITIVITY_LEVELS,
  type AnomalySensitivity,
  anomalySensitivityField,
  sensitivityFromMultiplier,
  sensitivityLevelOf,
  sensitivityMultiplier,
} from "./sensitivity";
export * from "./engine/baseline";
export * from "./engine/thresholds";
export * from "./engine/config";
export * from "./engine/drift";
export {
  STABLE_DRIFT_RESOLUTION_RUN_COUNT,
  appendRecentSample,
  hasChangedSinceSuppression,
  hasSettledAtNewLevel,
  isDriftFlatRelative,
  settledLevelOf,
} from "./engine/self-resolution";
export * from "./access";
export * from "./capabilities";
export {
  parseFieldPath,
  collectorFieldPath,
  collectorPathOwner,
  sharedFieldPath,
  fieldUnitOf,
  roundAnomalyValue,
  type AnomalyDirectionWord,
  formatAnomalyValue,
  anomalyDirectionWord,
  describeAnomalyReading,
  anomalyFieldPhrase,
  anomalyHeadline,
} from "./field-path";
export * from "./rpc-contract";
export * from "./plugin-metadata";
export * from "./notifications";

import { createSignal } from "@checkstack/signal-common";
import { anomalyAccess as anomalySignalAccess } from "./access";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Broadcast on every state change of an anomaly, and when an unconfirmed one is
 * deleted. It says which anomaly, not its state: every signed-in browser
 * receives it.
 */
export const ANOMALY_STATE_CHANGED = createSignal({
  plugin: pluginMetadata,
  // Anonymous sockets get it only when the Anonymous role holds this rule.
  accessRule: anomalySignalAccess.feed.read,
  id: "state_changed",
  scope: "plugin",
  payloadSchema: z.object({
    systemId: z.string(),
    anomalyId: z.string(),
  }),
});

export const ANOMALY_BASELINE_UPDATED = createSignal({
  plugin: pluginMetadata,
  // Anonymous sockets get it only when the Anonymous role holds this rule.
  accessRule: anomalySignalAccess.feed.read,
  id: "baseline_updated",
  scope: "plugin",
  payloadSchema: z.object({
    systemId: z.string(),
    configurationId: z.string(),
    /**
     * Environment the recomputed baseline belongs to. null = the env-less
     * slice (no environment membership). Subscribers that only key on
     * (system, config, fieldPath) keep working; env-aware subscribers can
     * now scope their refetch.
     */
    environmentId: z.string().nullable(),
    fieldPath: z.string(),
  }),
});

export const ANOMALY_TREND_DETECTED = createSignal({
  plugin: pluginMetadata,
  // Anonymous sockets get it only when the Anonymous role holds this rule.
  accessRule: anomalySignalAccess.feed.read,
  id: "trend_detected",
  scope: "plugin",
  payloadSchema: z.object({
    systemId: z.string(),
    anomalyId: z.string(),
    fieldPath: z.string(),
  }),
});
export * from "./status-kind";
export * from "./routes";
export * from "./tour";
export * from "./problems";
export * from "./hooks";
export * from "./problem-story-links";
