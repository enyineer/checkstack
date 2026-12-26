/**
 * Runs that would continue long after they should have.
 *
 * A wait ends by a timer or an event. While no instance of the platform runs
 * neither is handled, so when it starts again after days every such run would
 * go on at once: send its message, open its ticket, about something that is long
 * over. A run whose next step is too old ends as failed instead and says why.
 * A run that waits for something NEW is not affected, however old it is.
 */
import { OUTWARD_STALE_AFTER_SECONDS, isStale } from "@checkstack/backend-api";
import type { DispatchDeps } from "./types";

/** Whether work that was due (or happened) at `since` may no longer start or continue a run. */
export function isTooLate({
  since,
  now,
}: {
  since: Date;
  now?: Date;
}): boolean {
  return isStale({ since, staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS, now });
}

export function tooLateMessage({ since }: { since: Date }): string {
  return `Not continued: this step was due at ${since.toISOString()}, but the platform was not running then, and it is too late for it now.`;
}

/** End a suspended or stalled run that is too late to continue. */
export async function expireRun({
  deps,
  runId,
  since,
}: {
  deps: DispatchDeps;
  runId: string;
  since: Date;
}): Promise<void> {
  for (const lock of await deps.runStore.findWaitLocksByRun(runId)) {
    await deps.runStore.deleteWaitLock(lock.id);
  }
  await deps.runStore.updateRunStatus(runId, "failed", tooLateMessage({ since }));
  await deps.runStateStore.clear(runId);
  deps.logger.info(`Run ${runId} was not continued: its next step was due at ${since.toISOString()}.`);
}
