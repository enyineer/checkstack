import { defineTrigger } from "@checkstack/automation-backend-api";
import { entityRef } from "@checkstack/automation-common";
import { anomalyAccess, anomalyHooks, AnomalyHookPayloadSchema } from "@checkstack/anomaly-common";

const payloadSchema = AnomalyHookPayloadSchema.extend({
  systemId: entityRef("catalog.system"),
});

/**
 * As on the anomaly page, an account needs the anomaly rule and the system.
 * Hook-backed anomaly triggers (`anomaly.detected`, `anomaly.cleared`).
 */
export const anomalyDetectedTrigger = defineTrigger({
  id: "detected",
  label: "Anomaly detected",
  description:
    "Runs once when an anomaly is confirmed: a health check result stayed unusual, or became unusual again",
  category: "Anomaly",
  icon: "TrendingUp",
  payloadSchema,
  hook: anomalyHooks.detected,
  requiredAccessRules: [anomalyAccess.feed.read],
  contextKey: ({ payload: p }) => p.systemId,
  contextKeyLabel: "system",
});

export const anomalyClearedTrigger = defineTrigger({
  id: "cleared",
  label: "Anomaly cleared",
  description:
    "Runs once when a confirmed anomaly ends: the value is back to normal, or the anomaly was removed",
  category: "Anomaly",
  icon: "CircleCheck",
  payloadSchema,
  hook: anomalyHooks.cleared,
  requiredAccessRules: [anomalyAccess.feed.read],
  contextKey: ({ payload: p }) => p.systemId,
  contextKeyLabel: "system",
});

export const anomalyTriggers = [anomalyDetectedTrigger, anomalyClearedTrigger];
