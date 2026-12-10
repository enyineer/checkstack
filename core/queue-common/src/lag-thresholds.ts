import { defineSettings } from "@checkstack/common";
import { QueueLagThresholdsSchema } from "./schemas";

/**
 * The queue lag thresholds, an internal store (no procedures of its own: the
 * values are read through `getLagStatus` and changed with
 * `updateLagThresholds`). The id is the PERSISTED config id.
 */
export const queueLagThresholds = defineSettings({
  id: "queue:lag-thresholds",
  version: 1,
  schema: QueueLagThresholdsSchema,
  default: { warningThreshold: 100, criticalThreshold: 500 },
});
