import { NO_VALUE } from "@checkstack/ui";
import { formatDuration } from "@checkstack/common";
import { runHasStarted, type RunStatus } from "@checkstack/automation-common";

/**
 * Elapsed time between a run's start and finish, in the shared compact style
 * with sub-second precision ("450ms", "12.3s", "2m 30s"). The mark for a missing value while the
 * run has not finished yet. Shared by the run history list and the run-detail
 * hero so both surface the same figure.
 */
export function runElapsed({
  startedAt,
  finishedAt,
  status,
  queuedAt,
}: {
  startedAt: Date | string;
  finishedAt?: Date | string | null;
  status?: RunStatus;
  queuedAt?: Date | string;
}): string {
  if (!finishedAt) return NO_VALUE;
  // A run canceled while it waited ran for no time, however long it waited.
  if (status && !runHasStarted({ status, startedAt, queuedAt })) return NO_VALUE;
  const ms = new Date(finishedAt).getTime() - new Date(startedAt).getTime();
  return formatDuration({ ms, style: "compact", fractional: true });
}
