import type { Logger } from "@checkstack/common";
import type { PushRunRecorder } from "@checkstack/healthcheck-backend-api";
import { pushConfigSchema } from "./config";
import type { EndpointStore } from "./endpoint-store";
import { deadlineAfterMiss, describeMiss } from "./schedule";

/** The part of the endpoint store the sweeper uses. */
export type SweepStore = Pick<
  EndpointStore,
  "claimDue" | "advanceAfterMiss" | "unclaim" | "removeById" | "dbNow"
>;

/** Rows claimed per database round trip. */
const CLAIM_BATCH = 200;

/** The key of the run for one missed window: a retry or a reclaim records it once. */
export function missIdempotencyKey({ id, deadline }: { id: string; deadline: Date }): string {
  return `push-miss:${id}:${deadline.getTime()}`;
}

/** What one sweep did (for logs and tests). */
export interface SweepResult {
  /** Missed runs recorded. */
  recorded: number;
  /** Deadlines passed over without a run (paused, maintenance, gone). */
  skipped: number;
}

/**
 * One sweep: record a synthesized `unhealthy` run for every endpoint whose
 * deadline passed without a ping.
 *
 * Correct across N pods: every pod runs this on the same cluster-wide tick (or
 * even at the same instant), and `store.claimDue` hands each overdue endpoint
 * to exactly ONE of them (see its statement). A pod that claims a row and then
 * fails to record gives it back so the next sweep retries; a crash between
 * claim and record loses that one window, never records it twice.
 *
 * Honors paused checks and maintenance windows: the recorder declines to
 * record for either, and the deadline still advances to the next window, so a
 * paused check does not "owe" a miss when it resumes.
 */
export async function sweepMissedPings({
  store,
  recorder,
  logger,
}: {
  store: SweepStore;
  recorder: PushRunRecorder;
  logger: Logger;
}): Promise<SweepResult> {
  const result: SweepResult = { recorded: 0, skipped: 0 };
  for (;;) {
    const claimed = await store.claimDue({ limit: CLAIM_BATCH });
    for (const miss of claimed) {
      try {
        const state = await recorder.getSliceState({ slice: miss.slice });
        if (state.kind === "unassigned") {
          // The assignment (or the check) is gone: the endpoint is garbage.
          await store.removeById({ id: miss.id });
          result.skipped += 1;
          continue;
        }
        const config = pushConfigSchema.safeParse(state.config);
        if (!config.success) {
          logger.warn(`Push endpoint ${miss.id}: invalid check config, skipping its miss`);
          result.skipped += 1;
          continue;
        }
        const now = await store.dbNow();
        if (state.kind === "active") {
          const recorded = await recorder.recordMissedRun({
            slice: miss.slice,
            deadline: miss.deadline,
            idempotencyKey: missIdempotencyKey({ id: miss.id, deadline: miss.deadline }),
            message: describeMiss({
              config: config.data,
              deadline: miss.deadline,
              // The run this deadline belonged to: a later one may have started since.
              startedAt:
                config.data.expectStartPing && miss.lastStartAt
                  ? new Date(miss.deadline.getTime() - config.data.maxRunSeconds * 1000)
                  : null,
            }),
          });
          if (recorded) result.recorded += 1;
          else result.skipped += 1;
        } else {
          result.skipped += 1;
        }
        await store.advanceAfterMiss({
          id: miss.id,
          fromDeadline: miss.deadline,
          nextDeadline: deadlineAfterMiss({
            config: config.data,
            missedDeadline: miss.deadline,
            now,
          }),
        });
      } catch (error) {
        logger.warn(`Push endpoint ${miss.id}: recording a missed call failed, will retry`, error);
        await store.unclaim({ id: miss.id, deadline: miss.deadline });
      }
    }
    if (claimed.length < CLAIM_BATCH) return result;
  }
}
