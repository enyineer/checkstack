import { createSignal } from "@checkstack/signal-common";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata";
import { RunStatusSchema } from "./schemas";

/**
 * Fired when an automation definition is created, updated, or deleted.
 * Frontends use this to invalidate caches.
 */
export const AUTOMATION_DEFINITION_CHANGED = createSignal({
  plugin: pluginMetadata,
  id: "automation_definition_changed",
  scope: "plugin",
  payloadSchema: z.object({
    action: z.enum(["created", "updated", "deleted"]),
    automationId: z.string(),
  }),
});

/**
 * Fired when a run transitions to a terminal state.
 */
export const AUTOMATION_RUN_COMPLETED = createSignal({
  plugin: pluginMetadata,
  id: "automation_run_completed",
  scope: "plugin",
  payloadSchema: z.object({
    runId: z.string(),
    automationId: z.string(),
    status: RunStatusSchema,
    errorMessage: z.string().optional(),
  }),
});
