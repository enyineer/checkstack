import { defineHook } from "@checkstack/backend-api";
import { z } from "zod";

/**
 * Notification-backend hooks for cross-plugin reaction.
 *
 * Emitted from the shared `dispatchWithAttempt` funnel — so every
 * external delivery (whether triggered by `notifyForSubscription`,
 * `sendTransactional`, or any future fan-out path) is observable via
 * the same two hooks. Internal-only notifications (those not sent via
 * an external strategy) don't fire these. Both are best-effort: the
 * attempt row is already persisted, so a delivery failure of the hook
 * must never fail the notification dispatch.
 */
export const notificationHooks = {
  /**
   * Emitted when a delivery attempt succeeded for a specific strategy.
   * Carries enough to correlate against the persisted attempt row
   * (`notificationDeliveryAttempts.notificationId + strategyQualifiedId`)
   * without forcing subscribers to round-trip the DB.
   */
  delivered: defineHook({
    id: "notification.delivered",
    payload: z.object({
      notificationId: z.string(),
      strategyQualifiedId: z.string(),
      durationMs: z.number(),
      timestamp: z.string(),
    }),
    bestEffort: true,
  }),

  /**
   * Emitted when a delivery attempt failed (either the strategy
   * returned `success: false` or `.send(...)` threw). `errorMessage`
   * is the same already-sanitised string written to the attempt row.
   */
  failed: defineHook({
    id: "notification.failed",
    payload: z.object({
      notificationId: z.string(),
      strategyQualifiedId: z.string(),
      errorMessage: z.string(),
      durationMs: z.number(),
      timestamp: z.string(),
    }),
    bestEffort: true,
  }),
} as const;
