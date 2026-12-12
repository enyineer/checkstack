import { defineHook } from "@checkstack/backend-api";
import { z } from "zod";

/**
 * Automation hooks other plugins may subscribe to.
 *
 * `runChanged` fires when a run with a context key is created or changes
 * status. System-scoped runs use the system id as context key, so a consumer
 * (the system hub) refreshes the system's recent runs from it. Cluster-wide:
 * subscribe in work-queue mode to act once per event.
 */
export const automationHooks = {
  runChanged: defineHook({
    id: "automation.run.announced",
    payload: z.object({
      runId: z.string(),
      /** The run's context key; for system-scoped runs this is the system id. */
      contextKey: z.string(),
    }),
  }),
} as const;
