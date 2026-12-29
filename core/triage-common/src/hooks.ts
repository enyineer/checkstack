import { AcknowledgeSourceSchema } from "./schemas";
import { pluginMetadata } from "./plugin-metadata";
import { z } from "zod";
import { defineHook } from "@checkstack/common";

/**
 * Triage lifecycle hooks other plugins can react to (a domain plugin
 * subscribes; triage knows none of them).
 */
export const triageHooks = {
  /**
   * Somebody acknowledged a system's current problems on Home (or through an
   * Acknowledge button). Emitted once per acknowledge, after it is stored.
   * Delivery is best effort: a failed emit never fails the acknowledge.
   */
  systemAcknowledged: defineHook({
    plugin: pluginMetadata,
    id: "system.acknowledged",
    version: 1,
    description: "A system was acknowledged in triage.",
    payload: z.object({
      systemId: z.string(),
      userId: z.string(),
      userName: z.string(),
      /** ISO 8601. */
      acknowledgedAt: z.string(),
      /**
       * `alert` when somebody answered one on-call alert: that says nothing
       * about the system's other alerts. An event that was stored before this
       * field existed was an acknowledge on Home.
       */
      source: AcknowledgeSourceSchema.default("home"),
    }),
  }),
} as const;
