import { defineHook } from "@checkstack/backend-api";
import { HealthCheckStatusSchema, pluginMetadata } from "@checkstack/healthcheck-common";
import { z } from "zod";

const checkRunPayloadSchema = z.object({
  systemId: z.string(),
  configurationId: z.string(),
  status: HealthCheckStatusSchema,
  latencyMs: z.number().optional(),
  result: z.record(z.string(), z.unknown()).optional(),
  /** When the run completed: ISO-8601 UTC (`Date#toISOString()`), never a `Date`. */
  timestamp: z.iso.datetime(),
  /**
   * Environment the run was executed for. null = the env-less slice (no
   * environment membership). Forwarded by the anomaly plugin so its inline
   * detector resolves the per-env baseline rather than a cross-env one.
   */
  environmentId: z.string().nullable(),
  /** Display name of the system when the run completed; absent when the catalog did not answer. */
  systemName: z.string().optional(),
  /** Display name of the health check. */
  configurationName: z.string().optional(),
});

/**
 * Health check hooks for cross-plugin communication and external integrations.
 * These hooks are registered as integration events for webhook subscriptions.
 *
 * `status` / `previousStatus` / `newStatus` carry the canonical
 * `HealthCheckStatus` enum values, so automation triggers built on
 * these hooks can offer the known values for `==` comparisons in the
 * editor.
 */
export const healthCheckHooks = {
  // The `healthcheck.system.degraded` / `.healthy` / `.health_changed` hooks
  // were removed in Phase 4 (§10.3): the per-system aggregated health is now
  // the reactive `health` entity, whose change deriver fires the
  // `healthcheck.system_degraded` / `_healthy` / `_health_changed` trigger
  // events through Stage-1 routing. The remaining hooks below are KEPT:
  // `assignmentChanged` (config signal) and `checkCompleted` / `checkFailed`
  // (high-frequency raw samples + numeric_state wake source).
  //
  // The `flappingDetected` hook was removed: flapping is now detected in the
  // automation engine by the windowed-count gate on the
  // `healthcheck.system_health_changed` trigger (base raw change event +
  // `filter` + `window: { count, minutes, refire: "once" }`), so healthcheck
  // no longer computes or emits a pre-derived flapping signal.

  /**
   * Emitted when a health check ↔ system association changes.
   * Subscribers (e.g., satellite-backend) can use this to push
   * updated assignments to connected satellites.
   */
  assignmentChanged: defineHook({
    plugin: pluginMetadata,
    id: "assignment.changed",
    version: 1,
    description: "A health check to system assignment changed.",
    payload: z.object({ systemId: z.string(), configurationId: z.string() }),
  }),

  /**
   * Emitted when a single health check execution finishes.
   * This is used by the anomaly detection engine to run the inline fast detector.
   */
  checkCompleted: defineHook({
    plugin: pluginMetadata,
    id: "check.completed",
    version: 1,
    description: "A health check run completed.",
    payload: checkRunPayloadSchema,
  }),

  /**
   * Narrow variant of `checkCompleted` — fires only when an individual
   * check run completed with a non-`healthy` status. Carries the
   * latency + raw result so subscribers can branch on collector-
   * specific fields without re-querying. Operators usually prefer
   * this over `checkCompleted` for incident-style automation because
   * a "trigger on any completion, then filter" automation is harder
   * to read at a glance than a typed `check_failed` entry point.
   */
  checkFailed: defineHook({
    plugin: pluginMetadata,
    id: "check.failed",
    version: 1,
    description: "A health check run completed with a non-healthy status.",
    payload: checkRunPayloadSchema,
  }),
} as const;
