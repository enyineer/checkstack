import type { StatusOrNeutral } from "@checkstack/common";

/**
 * Maintenance status -> colorblind-safe status + label for the PUBLIC
 * status page.
 *
 * Kept in lock-step with the canonical mapping in
 * `core/maintenance-frontend/src/utils/badges.tsx` (`presentMaintenanceStatus`):
 * `in_progress` -> degraded (amber), `scheduled` -> neutral (word only), `completed` -> up
 * (green), `cancelled` -> nodata (grey).
 *
 * status-page-frontend is a platform-layer package and MUST NOT import the
 * domain `maintenance-*` packages (see `.claude/rules/dependencies.md`), so the
 * mapping is replicated here against the shared status model
 * (`StatusOrNeutral` from `@checkstack/common`) rather than imported - the same arrangement `severityStatus.ts`
 * uses for incident severity.
 *
 * Every public maintenance surface used to hardcode the grey `nodata` status for
 * ALL statuses, so a window that was definitely planned and definitely coming
 * read as inert, and disagreed with how it was shown everywhere else.
 * Maintenance carries no severity, so its lifecycle is the one dimension that
 * gets the hue (see the "at most one coloured dimension per row" rule on
 * `StatusPill`).
 */
const MAINTENANCE_STATUS_KIND: Record<string, StatusOrNeutral> = {
  in_progress: "degraded",
  scheduled: "neutral",
  completed: "up",
  cancelled: "nodata",
};

/**
 * Human labels for the raw enum. The public surfaces previously rendered
 * `status.replace("_", " ")` under a `capitalize` class, which yields
 * "In progress" rather than the "In progress" every other surface shows.
 */
const MAINTENANCE_STATUS_LABEL: Record<string, string> = {
  in_progress: "In progress",
  scheduled: "Scheduled",
  completed: "Completed",
  cancelled: "Cancelled",
};

/** Resolves a maintenance status to its status, defaulting to `nodata`. */
export function maintenanceStatusKind(status: string): StatusOrNeutral {
  return MAINTENANCE_STATUS_KIND[status] ?? "nodata";
}

/**
 * Resolves a maintenance status to its display label. Falls back to the raw
 * value so an unrecognised status still reads as something rather than blank.
 */
export function maintenanceStatusLabel(status: string): string {
  return MAINTENANCE_STATUS_LABEL[status] ?? status.replace("_", " ");
}
