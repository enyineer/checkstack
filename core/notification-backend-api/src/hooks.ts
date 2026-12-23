import { pluginMetadata } from "@checkstack/notification-common";
import { defineHook } from "@checkstack/backend-api";
import { z } from "zod";

/**
 * Notification-backend hooks for cross-plugin reaction.
 *
 * Emitted from the shared `dispatchWithAttempt` funnel — so every
 * external delivery (whether triggered by `notifyFollowers`,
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
    plugin: pluginMetadata,
    id: "delivery.succeeded",
    legacyIds: ["notification.delivered"],
    version: 1,
    description: "A notification was delivered through a channel.",
    payload: z.object({
      notificationId: z.string(),
      strategyQualifiedId: z.string(),
      durationMs: z.number(),
      timestamp: z.string(),
    }),
    bestEffort: true,
  }),

  /**
   * Emitted when an admin saved a channel's config. EVERY pod receives it
   * (broadcast), so a channel that caches something built from its config (an
   * SMTP transport, a bot client) drops it on each pod through its
   * `onConfigChanged`, not only on the pod that served the save.
   */
  strategyConfigChanged: defineHook({
    plugin: pluginMetadata,
    id: "strategy.config-changed",
    version: 1,
    description: "A delivery strategy's configuration changed.",
    payload: z.object({
      strategyQualifiedId: z.string(),
    }),
    bestEffort: true,
  }),

  /**
   * Emitted when a delivery attempt failed (either the strategy
   * returned `success: false` or `.send(...)` threw). `errorMessage`
   * is the same already-sanitised string written to the attempt row.
   */
  failed: defineHook({
    plugin: pluginMetadata,
    id: "delivery.failed",
    legacyIds: ["notification.failed"],
    version: 1,
    description: "A notification delivery attempt failed.",
    payload: z.object({
      notificationId: z.string(),
      strategyQualifiedId: z.string(),
      errorMessage: z.string(),
      /** How the channel classified the failure (absent when it named none). */
      failure: z.enum(["retryable", "permanent", "recipient-gone"]).optional(),
      /** The platform sends it again later, so this is not the final outcome. */
      willRetry: z.boolean().optional(),
      durationMs: z.number(),
      timestamp: z.string(),
    }),
    bestEffort: true,
  }),
} as const;
