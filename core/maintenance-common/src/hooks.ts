import { pluginMetadata } from "./plugin-metadata";
import { z } from "zod";
import { defineHook } from "@checkstack/common";
import { MaintenanceStatusEnum } from "./schemas";

/**
 * Payload of `maintenance.window.started` and `maintenance.window.ended`: the
 * ids and key facts a listener needs to decide whether to react, never the
 * record. A listener that wants the title or the timeline re-reads the window
 * through the maintenance API with its own access.
 */
export const MaintenanceWindowEventPayloadSchema = z.object({
  maintenanceId: z.string(),
  /** Every system the window covers at the moment of the transition. */
  systemIds: z.array(z.string()),
  /** The window's scheduled start, ISO-8601 UTC. */
  startAt: z.iso.datetime(),
  /** The window's scheduled end, ISO-8601 UTC. */
  endAt: z.iso.datetime(),
  /** The window's stored status right after the transition. */
  status: MaintenanceStatusEnum,
});

export type MaintenanceWindowEventPayload = z.infer<
  typeof MaintenanceWindowEventPayloadSchema
>;

/**
 * `maintenance.window.ended` additionally says whether the window was closed
 * before its scheduled end (a manual close, a status update by a person, a move
 * to a later start).
 */
export const MaintenanceWindowEndedPayloadSchema =
  MaintenanceWindowEventPayloadSchema.extend({
    endedEarly: z.boolean(),
  });

export type MaintenanceWindowEndedPayload = z.infer<
  typeof MaintenanceWindowEndedPayloadSchema
>;

/**
 * Maintenance domain hooks. Each fires ONCE PER CLUSTER per transition: the
 * emitter is the code that flips the stored status, guarded by a row lock, so a
 * duplicate job run, a retry or a second pod finds the status already flipped
 * and emits nothing.
 */
export const maintenanceHooks = {
  windowStarted: defineHook({
    plugin: pluginMetadata,
    id: "window.started",
    version: 1,
    outbox: true,
    description:
      "A maintenance window went in progress (its scheduled start, or a person starting it early).",
    payload: MaintenanceWindowEventPayloadSchema,
  }),
  windowEnded: defineHook({
    plugin: pluginMetadata,
    id: "window.ended",
    version: 1,
    outbox: true,
    description:
      "A maintenance window ended: its scheduled end, or it was closed, canceled or moved to a later start while running.",
    payload: MaintenanceWindowEndedPayloadSchema,
  }),
} as const;
