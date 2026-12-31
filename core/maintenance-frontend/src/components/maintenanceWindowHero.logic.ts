import type { MaintenanceStatus } from "@checkstack/maintenance-common";
import { formatWindowDuration, windowLengthMs } from "../utils/duration";

/**
 * The figure of the maintenance page: how long the window is, or how much of it
 * is left while it is in progress. The page passes `now` from the shared clock
 * (`useNow`), so the rest counts down on screen.
 */
export function deriveWindowHero({
  startAt,
  endAt,
  status,
  now,
}: {
  startAt: string | number | Date;
  endAt: string | number | Date;
  status: MaintenanceStatus;
  now: Date;
}): { value: string; label: string } {
  if (status === "in_progress") {
    const remaining = Math.max(0, new Date(endAt).getTime() - now.getTime());
    return { value: formatWindowDuration(remaining), label: "Time remaining" };
  }
  return {
    value: formatWindowDuration(windowLengthMs({ startAt, endAt })),
    label: "Window length",
  };
}
