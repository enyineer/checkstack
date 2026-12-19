import { and, eq, gt, inArray, lte, or, type SQL } from "drizzle-orm";
import type { MaintenanceStatus } from "@checkstack/maintenance-common";
import { maintenances } from "./schema";

/**
 * The status a maintenance window HAS, as opposed to the status last STORED.
 *
 * The stored status only changes when the per-minute `status-transition` job
 * (or a person) flips it, so a window whose start time has passed can still be
 * stored as `scheduled` for up to a minute, and for longer when the job is
 * delayed or fails. Reads must not show that lag, so they derive the status
 * from the stored one and the window itself:
 *
 * - `scheduled` and `startAt <= now < endAt` reads `in_progress`;
 * - `scheduled` or `in_progress` and `endAt <= now` reads `completed`;
 * - `completed` and `cancelled` are decisions of a person and never change.
 *
 * The result depends only on the row and the clock, so every pod answers the
 * same (no pod-local state). The job still persists the transitions and fires
 * their side effects (notifications, problem muting, the reactive entity);
 * this only closes the window in which reads disagree with the schedule.
 */
export function deriveEffectiveStatus({
  status,
  startAt,
  endAt,
  now,
}: {
  status: MaintenanceStatus;
  startAt: Date;
  endAt: Date;
  now: Date;
}): MaintenanceStatus {
  if (status !== "scheduled" && status !== "in_progress") return status;
  if (endAt <= now) return "completed";
  if (status === "scheduled" && startAt <= now) return "in_progress";
  return status;
}

/** Copy of a row with its status replaced by the effective one. */
export function withEffectiveStatus<
  T extends { status: MaintenanceStatus; startAt: Date; endAt: Date },
>({ row, now }: { row: T; now: Date }): T {
  return { ...row, status: deriveEffectiveStatus({ ...row, now }) };
}

/**
 * SQL twins of {@link deriveEffectiveStatus}: predicates that select rows by
 * the effective status instead of the stored column. Keep the two in lock-step
 * (the unit tests pin the SQL shapes to the same cases).
 */
export function effectiveStatusPredicate({
  status,
  now,
}: {
  status: MaintenanceStatus;
  now: Date;
}): SQL {
  const open = inArray(maintenances.status, ["scheduled", "in_progress"]);
  switch (status) {
    case "scheduled": {
      return and(eq(maintenances.status, "scheduled"), gt(maintenances.startAt, now))!;
    }
    case "in_progress": {
      return and(
        gt(maintenances.endAt, now),
        or(
          eq(maintenances.status, "in_progress"),
          and(eq(maintenances.status, "scheduled"), lte(maintenances.startAt, now)),
        ),
      )!;
    }
    case "completed": {
      return or(
        eq(maintenances.status, "completed"),
        and(open, lte(maintenances.endAt, now)),
      )!;
    }
    case "cancelled": {
      return eq(maintenances.status, "cancelled");
    }
  }
}
