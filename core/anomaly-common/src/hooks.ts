import { pluginMetadata } from "./plugin-metadata";
import { z } from "zod";
import { defineHook } from "@checkstack/common";
import { AnomalyKindSchema } from "./schema";

/** What every anomaly hook carries: ids and the facts a listener decides on. */
export const AnomalyHookPayloadSchema = z.object({
  /** The anomaly row id. */
  anomalyId: z.string(),
  systemId: z.string(),
  /** null = the environment-less slice. */
  environmentId: z.string().nullable(),
  configurationId: z.string(),
  /** The result field the anomaly is on, e.g. `collectors.http.latencyMs`. */
  signal: z.string(),
  kind: AnomalyKindSchema,
  /** When the anomaly started (first suspicious run), ISO 8601. */
  startedAt: z.string(),
  /** When it was confirmed, ISO 8601. */
  confirmedAt: z.string().nullable(),
  /** When this hook's moment happened, ISO 8601. */
  occurredAt: z.string(),
});
export type AnomalyHookPayload = z.infer<typeof AnomalyHookPayloadSchema>;

export const anomalyHooks = {
  /**
   * An anomaly was confirmed (a suspicion crossed into an anomaly, or a
   * recovered one came back). Fires once per cluster per transition.
   */
  detected: defineHook({
    plugin: pluginMetadata,
    id: "anomaly.detected",
    version: 1,
    description: "An anomaly was confirmed on a system's health-check signal.",
    payload: AnomalyHookPayloadSchema,
    outbox: true,
  }),
  /**
   * A confirmed anomaly ended: the signal recovered, or the anomaly was
   * removed (its system was deleted).
   */
  cleared: defineHook({
    plugin: pluginMetadata,
    id: "anomaly.cleared",
    version: 1,
    description: "A confirmed anomaly ended (the signal recovered or it was removed).",
    payload: AnomalyHookPayloadSchema,
    outbox: true,
  }),
} as const;
