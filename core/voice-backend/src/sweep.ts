import { and, inArray, lt } from "drizzle-orm";
import type { CallEvent, CallStatus } from "@checkstack/voice-common";
import type { SafeDatabase } from "@checkstack/backend-api";
import { extractErrorMessage, type Logger } from "@checkstack/common";
import { callRecords } from "./schema";
import type * as schema from "./schema";

/** The sweep runs every minute on one pod. */
export const sweepStuckCallsJob = {
  id: "sweep-stuck-calls",
  label: "End phone calls that got stuck",
  intervalSeconds: 60,
} as const;

/**
 * A call that has not changed for this long, and has not ended, is lost: no
 * provider runs a call longer than the platform's own 15 minute deadline (which
 * is also the longest a call waits to be placed), and every event a provider
 * reports refreshes `updated_at`. The margin covers a
 * provider that reports the end late.
 */
export const STUCK_CALL_AFTER_MS = 20 * 60_000;

/** The reason recorded on a call the platform gave up on. */
export const STUCK_CALL_REASON = "no result from provider";

/** Statuses a call can be stuck in: every one before an end. */
const OPEN_STATUSES: CallStatus[] = [
  "queued",
  "placing",
  "ringing",
  "answered",
];

type Db = SafeDatabase<typeof schema>;

/** Pure: the instant before which an untouched, unfinished call counts as lost. */
export function stuckBefore({ now }: { now: Date }): Date {
  return new Date(now.getTime() - STUCK_CALL_AFTER_MS);
}

/**
 * Fail every call that is still open and untouched for {@link STUCK_CALL_AFTER_MS}.
 * Goes through the normal event path, so the call ends exactly like one the
 * provider reported failed (timeline, `callFinished` hook, no acknowledgement).
 * Safe on every pod at once: `handleEvent` locks the row and ignores a call
 * that already ended. Returns how many calls were failed.
 */
export async function sweepStuckCalls({
  db,
  now,
  handleEvent,
  logger,
}: {
  db: Db;
  now: Date;
  handleEvent: (args: { event: CallEvent }) => Promise<void>;
  logger: Logger;
}): Promise<number> {
  const stuck = await db
    .select({ callId: callRecords.callId, status: callRecords.status })
    .from(callRecords)
    .where(
      and(
        inArray(callRecords.status, OPEN_STATUSES),
        lt(callRecords.updatedAt, stuckBefore({ now })),
      ),
    )
    .limit(200);
  for (const call of stuck) {
    logger.warn(
      `[voice] Call ${call.callId} stuck in "${call.status}": ${STUCK_CALL_REASON}`,
    );
    try {
      await handleEvent({
        event: {
          type: "failed",
          callId: call.callId,
          at: now.toISOString(),
          // Nothing says whose side a lost call is on.
          failure: { cause: "unknown", message: STUCK_CALL_REASON },
        },
      });
    } catch (error) {
      // The other stuck calls are still ended.
      logger.warn(
        `[voice] Ending stuck call ${call.callId} failed: ${extractErrorMessage(error)}`,
      );
    }
  }
  return stuck.length;
}
