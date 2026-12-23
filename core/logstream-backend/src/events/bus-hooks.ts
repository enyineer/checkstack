import { pluginMetadata } from "@checkstack/logstream-common";
import { defineHook } from "@checkstack/backend-api";
import { z } from "zod";

/**
 * Cross-pod user-pattern sync, emitted by the API area after a `createPattern` /
 * `deletePattern` commits and consumed (broadcast mode) by every pod's ingest
 * area, which calls `DrainEngine.upsertUserPattern` / `removeUserPattern` to
 * keep its in-memory tree in step.
 *
 * WHY THIS EXISTS: user patterns are protected clusters held in each pod's
 * process-local Drain tree (a throughput cache). The `log_patterns` row the API
 * writes is durable and every pod re-hydrates it on a stream's first line after
 * boot - but a pod that has ALREADY hydrated the stream would not pick up a
 * pattern authored moments later until it evicts and re-hydrates. This event
 * closes that window immediately, exactly as the tokens-invalidated hook does
 * for the per-connection auth cache.
 *
 * Both emitter and consumers live in this plugin, so the hook stays
 * backend-internal. Delivery is at-least-once and asynchronous; a pod that
 * misses it still converges on its next hydration (the durable row is the
 * source of truth).
 */
export const LogstreamPatternsChangedPayloadSchema = z.object({
  streamId: z.string(),
  patternId: z.string(),
  /** The pattern's masked template (so a consumer can seed without a DB read). */
  template: z.string(),
  /**
   * `upserted` after a create; `removed` after a delete; `hidden-changed`
   * after a hide/unhide toggle (the `hidden` field carries the new state);
   * `muted-changed` after a mute/unmute (the `mute` field carries it).
   */
  action: z.enum(["upserted", "removed", "hidden-changed", "muted-changed"]),
  /** New hidden state; only meaningful for `action: "hidden-changed"`. */
  hidden: z.boolean().optional(),
  /**
   * New alerting mute; only meaningful for `action: "muted-changed"`. `null`
   * = unmuted; `untilMs: null` = muted indefinitely. Plain numbers so the
   * payload survives JSON transport across pods.
   */
  mute: z.object({ untilMs: z.number().nullable() }).nullable().optional(),
});
export type LogstreamPatternsChangedPayload = z.infer<
  typeof LogstreamPatternsChangedPayloadSchema
>;

export const logstreamPatternsChangedHook = defineHook({
  plugin: pluginMetadata,
  id: "patterns.changed",
  version: 1,
  description:
    "A user pattern was created, removed, hidden or muted; every pod syncs its in-memory pattern tree.",
  internal: true,
  payload: LogstreamPatternsChangedPayloadSchema,
});
