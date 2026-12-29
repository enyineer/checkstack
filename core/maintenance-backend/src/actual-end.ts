import type { MaintenanceStatus } from "@checkstack/maintenance-common";

/**
 * When a completed window really ended. A window closed early keeps its planned
 * end, so the moment comes from the timeline: the first `completed` entry after
 * the last entry that says otherwise (a window can be reopened). Never later
 * than the planned end, which is also the answer when the timeline has no
 * `completed` entry.
 */
export function actualEndOf({
  endAt,
  statusEntries,
}: {
  endAt: Date;
  /** The timeline entries that set a status, oldest first. */
  statusEntries: readonly { statusChange: MaintenanceStatus; createdAt: Date }[];
}): Date {
  let completedAt: Date | undefined;
  for (const { statusChange, createdAt } of statusEntries) {
    completedAt =
      statusChange === "completed" ? (completedAt ?? createdAt) : undefined;
  }
  return completedAt && completedAt < endAt ? completedAt : endAt;
}
