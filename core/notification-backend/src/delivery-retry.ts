import { z } from "zod";
import {
  OUTWARD_STALE_AFTER_SECONDS,
  type WorkerSpec,
} from "@checkstack/backend-api";
import type { NotificationDeliveryResult } from "@checkstack/notification-backend-api";
import { HeldNotificationPayloadSchema } from "./held-payload";

/**
 * Retry of ONE failed channel delivery. A channel says what kind of failure it
 * was (`NotificationDeliveryResult.failure`): a `retryable` one (the default) is
 * sent again after a delay, a `permanent` or `recipient-gone` one is recorded
 * and left alone. The retry is a queue job, so it survives a restart and runs
 * on whichever pod is free.
 */

/**
 * The id is persisted: queue names derive from it.
 *
 * An hour counts from when the retry is DUE, not from when it was queued, so
 * neither the longest backoff nor a channel that asks to wait an hour makes a
 * retry stale. Only a downtime can, and then nobody wants the old message.
 */
export const deliveryRetryWorker = {
  id: "delivery-retry",
  label: "Send a notification again",
  retries: 3,
  staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS,
} satisfies WorkerSpec;

/** Seconds before the 2nd, 3rd and 4th send of a notification. */
export const RETRY_DELAYS_SECONDS = [15, 60, 300] as const;
/** A channel that asks to wait longer than this is not waited for. */
export const MAX_RETRY_AFTER_MS = 60 * 60_000;

/** Whether, and when, a failed send is repeated. */
export function planRetry({
  result,
  sent,
}: {
  result: Pick<NotificationDeliveryResult, "ok" | "failure" | "retryAfterMs">;
  /** Sends so far, the failed one included. */
  sent: number;
}): { delaySeconds: number } | undefined {
  if (result.ok) return undefined;
  if ((result.failure ?? "retryable") !== "retryable") return undefined;
  const backoff = RETRY_DELAYS_SECONDS[sent - 1];
  if (backoff === undefined) return undefined;
  const asked = result.retryAfterMs ?? 0;
  if (asked > MAX_RETRY_AFTER_MS) return undefined;
  return { delaySeconds: Math.max(backoff, Math.ceil(asked / 1000)) };
}

const common = {
  /** The message as it was sent, without the recipient's address or any config. */
  payload: HeldNotificationPayloadSchema,
  /** Sends so far. */
  sent: z.number().int().min(1).max(100),
  /** A newer message of this thread replaces a retry. */
  threadKey: z.string().optional(),
};

export const DeliveryRetryPayloadSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("user"),
    userId: z.string(),
    strategyQualifiedId: z.string(),
    notificationId: z.string(),
    /** The alert behind the message: a retry is dropped once it is handled. */
    acknowledge: z
      .object({
        actionId: z.string(),
        params: z.record(z.string(), z.unknown()),
      })
      .optional(),
    ...common,
  }),
  z.object({
    kind: z.literal("team-channel"),
    channelId: z.string(),
    /** The `notification_team_deliveries` row that reports the outcome. */
    deliveryId: z.string(),
    /** The stored thread root's `updated_at` at the first send, when it had one. */
    rootUpdatedAt: z.iso.datetime().optional(),
    ...common,
  }),
]);
export type DeliveryRetry = z.infer<typeof DeliveryRetryPayloadSchema>;

/** Queues a retry; `undefined` in tests and callers without a queue. */
export type EnqueueDeliveryRetry = (args: {
  data: DeliveryRetry;
  delaySeconds: number;
}) => Promise<void>;

/** One job per send of a delivery, however often it is queued. */
export function deliveryRetryJobId({ data }: { data: DeliveryRetry }): string {
  const target =
    data.kind === "user"
      ? `${data.notificationId}-${data.strategyQualifiedId}`
      : data.deliveryId;
  return `delivery-retry-${target}-${data.sent}`;
}
