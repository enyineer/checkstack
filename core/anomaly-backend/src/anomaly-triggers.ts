import { defineTrigger } from "@checkstack/automation-backend-api";
import { entityRef } from "@checkstack/automation-common";
import { anomalyHooks, AnomalyHookPayloadSchema } from "@checkstack/anomaly-common";

const payloadSchema = AnomalyHookPayloadSchema.extend({
  systemId: entityRef("catalog.system"),
});

/** Hook-backed anomaly triggers (`anomaly.detected`, `anomaly.cleared`). */
export const anomalyDetectedTrigger = defineTrigger({
  id: "detected",
  label: "Anomaly detected",
  description:
    "Fires once when an anomaly is confirmed on a health-check signal (a suspicion that held, or a recovered anomaly that came back)",
  category: "Anomaly",
  icon: "TrendingUp",
  payloadSchema,
  hook: anomalyHooks.detected,
  contextKey: ({ payload: p }) => p.systemId,
  contextKeyLabel: "system",
});

export const anomalyClearedTrigger = defineTrigger({
  id: "cleared",
  label: "Anomaly cleared",
  description:
    "Fires once when a confirmed anomaly ends (the signal recovered, or the anomaly was removed)",
  category: "Anomaly",
  icon: "CircleCheck",
  payloadSchema,
  hook: anomalyHooks.cleared,
  contextKey: ({ payload: p }) => p.systemId,
  contextKeyLabel: "system",
});

export const anomalyTriggers = [anomalyDetectedTrigger, anomalyClearedTrigger];
