import { pluginMetadata } from "@checkstack/automation-common";
import { defineHook } from "@checkstack/common";
import { z } from "zod";

/**
 * Automation hooks other plugins may subscribe to.
 *
 * `runChanged` fires when a run that is about a system, or has a context key,
 * is created or changes status. A consumer (the system hub) refreshes the
 * recent runs of every system in `systemIds` from it. Cluster-wide:
 * subscribe in work-queue mode to act once per event.
 */
export const automationHooks = {
  runChanged: defineHook({
    plugin: pluginMetadata,
    id: "run.changed",
    description:
      "An automation run that is about a system, or has a context key, was created or changed status.",
    // The id was `automation.run.announced` before 1.0 (it never matched its
    // export name); deliveries queued under it still reach their consumers.
    legacyIds: ["automation.run.announced"],
    version: 1,
    payload: z.object({
      runId: z.string(),
      /** The run's context key, null when its trigger has none. */
      contextKey: z.string().nullable(),
      /** Every system the run is about. Missing on deliveries queued before 1.0. */
      systemIds: z.array(z.string()).optional(),
    }),
  }),
} as const;
