import {
  type DeliveryReportService,
  type ErasedNotificationSendContext,
  type NotificationDeliveryResult,
  type NotificationFailureKind,
} from "@checkstack/notification-backend-api";
import { extractErrorMessage } from "@checkstack/common";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { inArray } from "drizzle-orm";
import * as schema from "./schema";
import { planRetry } from "./delivery-retry";

/**
 * Shape of the per-attempt row persisted to
 * `notification_delivery_attempts`. Kept structural (not the Drizzle
 * select type) so callers and tests don't have to know about the
 * underlying ORM type.
 */
export interface DeliveryAttemptRow {
  notificationId: string;
  strategyQualifiedId: string;
  status: "success" | "failure";
  errorMessage: string | null;
  durationMs: number;
}

/**
 * Best-effort: persist a single delivery-attempt row. If the insert
 * itself errors (e.g. transient DB blip), we log and continue so we
 * don't replace one silent dispatch failure with a new one. Wrapping
 * caller MUST NOT rely on the attempt row existing on the happy
 * path - visibility, not correctness.
 *
 * Exported so the dispatch loop in `router.ts` can compose it with the
 * `strategy.send` call, and so unit tests can exercise the best-effort
 * guarantee directly.
 */
/**
 * Fold `GROUP BY status` count rows into a fixed per-outcome summary.
 * Unknown statuses are ignored; missing ones count as zero.
 */
export function summarizeAttemptCounts({
  rows,
}: {
  rows: ReadonlyArray<{ status: string; value: number }>;
}): { success: number; failure: number } {
  const counts = { success: 0, failure: 0 };
  for (const row of rows) {
    if (row.status === "success" || row.status === "failure") {
      counts[row.status] += Number(row.value);
    }
  }
  return counts;
}

/** Who a delivery was for and what it said. */
export interface AttemptSubject {
  recipientName: string | null;
  notificationTitle: string;
}

/**
 * The person and the notification behind each attempt of one page: one query
 * for the notifications and one name lookup per different person. A name that
 * cannot be read leaves the row without it, never the page without rows.
 */
export async function describeAttempts({
  database,
  logger,
  notificationIds,
  getUser,
}: {
  database: SafeDatabase<typeof schema>;
  logger: Logger;
  notificationIds: readonly string[];
  getUser: (args: {
    userId: string;
  }) => Promise<{ name: string | null; email: string } | undefined>;
}): Promise<Map<string, AttemptSubject>> {
  if (notificationIds.length === 0) return new Map();
  const rows = await database
    .select({
      id: schema.notifications.id,
      title: schema.notifications.title,
      userId: schema.notifications.userId,
    })
    .from(schema.notifications)
    .where(inArray(schema.notifications.id, [...new Set(notificationIds)]));
  const names = new Map(
    await Promise.all(
      [...new Set(rows.map((row) => row.userId))].map(
        async (userId): Promise<[string, string | null]> => {
          try {
            const user = await getUser({ userId });
            return [userId, user ? (user.name?.trim() || user.email) : null];
          } catch (error) {
            logger.warn(
              `[delivery-attempts] Could not read the name of user ${userId}: ${extractErrorMessage(error)}`,
            );
            return [userId, null];
          }
        },
      ),
    ),
  );
  return new Map(
    rows.map((row) => [
      row.id,
      {
        recipientName: names.get(row.userId) ?? null,
        notificationTitle: row.title,
      },
    ]),
  );
}

/** A failure always carries a readable reason, even if a strategy sent "". */
export function failureReason(error: string | null | undefined): string {
  const trimmed = error?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : "Strategy reported failure";
}

export const recordDeliveryAttempt = async ({
  database,
  logger,
  row,
}: {
  database: SafeDatabase<typeof schema>;
  logger: Logger;
  row: DeliveryAttemptRow;
}): Promise<void> => {
  try {
    await database.insert(schema.notificationDeliveryAttempts).values(row);
  } catch (insertError) {
    logger.error(
      `[external-delivery] Failed to persist delivery attempt for ${row.strategyQualifiedId} (notification ${row.notificationId}):`,
      insertError,
    );
  }
};

/**
 * Minimal subset of `NotificationStrategy` the dispatch loop uses when
 * invoking `.send(...)`. Kept structural so `dispatchWithAttempt` can
 * be unit-tested with a fake strategy and so the type doesn't drag in
 * the full `NotificationStrategy<...>` shape (config schemas,
 * contactResolution, etc.) that's irrelevant to attempt persistence.
 */
export interface SendableStrategy {
  qualifiedId: string;
  send: (
    context: ErasedNotificationSendContext,
  ) => Promise<NotificationDeliveryResult>;
}

/**
 * What to run inside the timed, recorded envelope: the strategy's `send` with a
 * context (the normal path), or any other delivery call (a digest).
 */
export type DispatchTarget =
  | {
      sendContext: ErasedNotificationSendContext;
      send?: never;
    }
  | { send: () => Promise<NotificationDeliveryResult>; sendContext?: never };

/**
 * Optional hook-emission callbacks the dispatch funnel can fire to
 * surface the per-attempt outcome to other plugins (e.g. as
 * automation triggers). Bound from `afterPluginsReady` where
 * `emitHook` becomes available — when not provided, no hook fires
 * and behavior is unchanged.
 */
export interface DispatchAttemptHookSink {
  onDelivered: (event: {
    notificationId: string;
    strategyQualifiedId: string;
    durationMs: number;
    timestamp: string;
  }) => Promise<void>;
  onFailed: (event: {
    notificationId: string;
    strategyQualifiedId: string;
    errorMessage: string;
    failure?: NotificationFailureKind;
    willRetry: boolean;
    durationMs: number;
    timestamp: string;
  }) => Promise<void>;
}

export interface AttemptOutcome {
  status: "success" | "failure";
  errorMessage: string | null;
  failure?: NotificationFailureKind;
  willRetry?: boolean;
  durationMs: number;
}

/** Record one outcome and fire its hook. Both are best-effort; never throws. */
export async function settleAttempt({
  database,
  logger,
  hookSink,
  notificationId,
  strategyQualifiedId,
  timestamp,
  status,
  errorMessage,
  failure,
  willRetry = false,
  durationMs,
}: AttemptOutcome & {
  database: SafeDatabase<typeof schema>;
  logger: Logger;
  hookSink: DispatchAttemptHookSink | undefined;
  notificationId: string;
  strategyQualifiedId: string;
  timestamp: string;
}): Promise<void> {
  await recordDeliveryAttempt({
    database,
    logger,
    row: {
      notificationId,
      strategyQualifiedId,
      status,
      errorMessage,
      durationMs,
    },
  });
  // Fire the per-attempt outcome hook for automation triggers. Best-effort:
  // failures here are logged but never propagated, the same as the
  // persist-attempt guarantee.
  if (!hookSink) return;
  try {
    await (status === "success"
      ? hookSink.onDelivered({
          notificationId,
          strategyQualifiedId,
          durationMs,
          timestamp,
        })
      : hookSink.onFailed({
          notificationId,
          strategyQualifiedId,
          errorMessage: failureReason(errorMessage),
          ...(failure ? { failure } : {}),
          willRetry,
          durationMs,
          timestamp,
        }));
  } catch (hookError) {
    logger.error(
      `[external-delivery] Hook sink failed for ${strategyQualifiedId}:`,
      hookError,
    );
  }
}

/**
 * The reports of channels that answered `pending`. A notification that was
 * deleted meanwhile leaves nothing to attach an outcome to, which
 * `recordDeliveryAttempt` logs.
 */
export function createDeliveryReports({
  database,
  logger,
  getHookSink,
}: {
  database: SafeDatabase<typeof schema>;
  logger: Logger;
  getHookSink: () => DispatchAttemptHookSink | undefined;
}): DeliveryReportService {
  return {
    report: ({
      notificationId,
      strategyQualifiedId,
      result,
      willRetry,
      durationMs,
    }) =>
      settleAttempt({
        database,
        logger,
        // Nothing was delivered when the message was no longer needed.
        hookSink: "notNeeded" in result ? undefined : getHookSink(),
        notificationId,
        strategyQualifiedId,
        timestamp: new Date().toISOString(),
        ...(result.ok
          ? {
              status: "success" as const,
              errorMessage: "notNeeded" in result ? result.notNeeded : null,
            }
          : {
              status: "failure" as const,
              errorMessage: failureReason(result.error),
              failure: result.failure,
              willRetry,
            }),
        durationMs,
      }),
  };
}

/**
 * Invoke `strategy.send(...)` with duration measurement + best-effort
 * attempt persistence on both branches. Centralized so the same
 * "wrap with timing + persist + don't propagate" contract holds for
 * every external delivery path.
 *
 * `strategy.send` may either:
 *   - resolve with `{ ok: true }` -> persisted as a `"success"` row.
 *   - resolve with `{ ok: true, pending: true }` -> nothing is persisted yet;
 *     the channel reports the outcome ({@link createDeliveryReports}).
 *   - resolve with `{ ok: false, error }` -> persisted as a
 *     `"failure"` row using the strategy's own (already-sanitized)
 *     error string.
 *   - throw -> persisted as a `"failure"` row using
 *     `extractErrorMessage(error)` so secrets embedded in raw error
 *     objects (webhook URLs, tokens) are not stored verbatim.
 *
 * Never throws to the caller, except when `beforeRecord` does - the dispatch
 * loop treats this as a fire-and-forget step.
 */
export const dispatchWithAttempt = async ({
  database,
  logger,
  strategy,
  sendContext,
  send,
  notificationId,
  hookSink,
  sent,
  beforeRecord,
}: {
  database: SafeDatabase<typeof schema>;
  logger: Logger;
  strategy: SendableStrategy;
  /**
   * The notification row this delivery belongs to. Absent (a digest whose
   * notifications were already deleted by retention) means the outcome is
   * returned but no attempt row or hook is written, as there is nothing to
   * attach them to.
   */
  notificationId: string | undefined;
  hookSink?: DispatchAttemptHookSink;
  /**
   * Which send of this delivery it is (1 = the first), when the caller repeats
   * a retryable failure (`planRetry`). Absent: the outcome is final.
   */
  sent?: number;
  /**
   * Runs between the send and the record of its outcome. Rejects the whole call
   * when it fails, and then nothing is recorded: a recorded attempt means that
   * everything it needs has been arranged.
   */
  beforeRecord?: (args: { result: NotificationDeliveryResult }) => Promise<void>;
} & DispatchTarget): Promise<NotificationDeliveryResult> => {
  const startMs = performance.now();
  const timestamp = new Date().toISOString();
  const invoke = (): Promise<NotificationDeliveryResult> =>
    send ? send() : strategy.send(sendContext);

  const retries = (result: NotificationDeliveryResult): boolean =>
    sent !== undefined && planRetry({ result, sent }) !== undefined;

  const settle = (outcome: AttemptOutcome): Promise<void> =>
    notificationId === undefined
      ? Promise.resolve()
      : settleAttempt({
          ...outcome,
          database,
          logger,
          hookSink,
          notificationId,
          strategyQualifiedId: strategy.qualifiedId,
          timestamp,
        });

  let result: NotificationDeliveryResult;
  try {
    result = await invoke();
    logger.debug(
      `[external-delivery] Send result for ${strategy.qualifiedId}:`,
      result,
    );
  } catch (sendError) {
    logger.error(
      `[external-delivery] Error sending via ${strategy.qualifiedId}:`,
      sendError,
    );
    // `extractErrorMessage` sanitizes arbitrary thrown values - never persist
    // the raw error object since it may embed webhook URLs / tokens via the
    // strategy's send context.
    result = { ok: false, error: extractErrorMessage(sendError) };
  }
  const durationMs = Math.round(performance.now() - startMs);
  await beforeRecord?.({ result });
  // The channel reports how it went later.
  if (result.ok && result.pending) return result;
  await settle(
    result.ok
      ? { status: "success", errorMessage: null, durationMs }
      : {
          status: "failure",
          errorMessage: failureReason(result.error),
          failure: result.failure,
          willRetry: retries(result),
          durationMs,
        },
  );
  return result;
};
