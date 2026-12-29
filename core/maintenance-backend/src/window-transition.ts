import type { MaintenanceStatus } from "@checkstack/maintenance-common";

/** The window moments announced as domain hooks. */
export type WindowTransition = "started" | "ended";

/**
 * Which window moment a stored status change is, if any.
 *
 * - `started`: the window went `in_progress` from any other status (its
 *   scheduled start, or a person starting or re-opening it).
 * - `ended`: a running or scheduled window became `completed` (its scheduled
 *   end, or a manual close, which also covers closing before the start), or a
 *   running window was `cancelled` or moved to a later start.
 *
 * Cancelling a window that never started, and any change that leaves the status
 * where it was, is not a window moment.
 */
export function classifyWindowTransition({
  from,
  to,
}: {
  from: MaintenanceStatus;
  to: MaintenanceStatus;
}): WindowTransition | undefined {
  if (from === to) return undefined;
  if (to === "in_progress") return "started";
  if (to === "completed" && (from === "scheduled" || from === "in_progress")) {
    return "ended";
  }
  if (from === "in_progress") return "ended";
  return undefined;
}
