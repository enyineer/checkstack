import { Versioned } from "@checkstack/common";
import { z } from "zod";
import { catalogAccess, catalogResourceTypes } from "@checkstack/catalog-common";
import { defineProblemKind } from "@checkstack/problems-common";
import { pluginMetadata } from "./plugin-metadata";
import { anomalyAccess } from "./access";

/**
 * "Metric anomaly": a health-check metric left its learned normal range (a
 * spike) or trends away from it (a drift). Opens when the anomaly is CONFIRMED
 * (a suspicion that clears before confirming is never a problem) and recovers
 * when the detector sees the metric back to normal or the anomaly is
 * suppressed.
 *
 * Read gate: the anomaly feed rule AND read access to the system, exactly as
 * the anomaly feed itself is enforced. The gate id is the system id, so team
 * grants on the system apply.
 */
export const metricAnomalyProblem = defineProblemKind({
  plugin: pluginMetadata,
  localId: "metric-anomaly",
  label: "Metric anomaly",
  description: "A health-check metric left its normal range or drifts away from it.",
  icon: "Activity",
  key: new Versioned({ version: 1, schema: z.object({
    systemId: z.string(),
    environmentId: z.string().nullable(),
    configurationId: z.string(),
    fieldPath: z.string(),
    anomalyKind: z.enum(["spike", "drift"]),
  }) }),
  evidence: new Versioned({ version: 1, schema: z.object({
    systemName: z.string(),
    fieldPath: z.string(),
    anomalyKind: z.enum(["spike", "drift"]),
    /** The value that was observed (the current mean for a drift). */
    observedValue: z.string(),
    /** The learned normal value. */
    baselineMean: z.number(),
    /** Drift only: projected change over the baseline window. */
    projectedChange: z.number().nullable(),
    /** When the detector first saw the deviation (ISO). */
    startedAt: z.string(),
  }) }),
  gate: {
    all: [
      { by: "rule", rule: anomalyAccess.feed.read },
      {
        by: "resource",
        resourceType: catalogResourceTypes.system,
        rule: catalogAccess.system.read,
      },
    ],
  },
  gateId: (key) => key.systemId,
  systemId: (key) => key.systemId,
  recovery: { defaultMs: 10 * 60_000 },
});
