/**
 * Pure helpers between the automation `Duration` union and `DurationInput`.
 * Kept free of React / `@checkstack/ui` so they can be unit-tested under bun.
 */
import type { Duration } from "@checkstack/automation-common";

/** The single-unit object `DurationInput` edits (`storedAs: "object"`). */
export type FixedDuration = Exclude<Duration, { template: string }>;

/** A `{ template }` dwell: rendered to seconds at run time. */
export function isTemplateDuration(
  value: Duration | undefined,
): value is { template: string } {
  return value !== undefined && "template" in value;
}

/** The fixed part of a dwell, or undefined for an empty or templated one. */
export function fixedDuration(value: Duration | undefined): FixedDuration | undefined {
  return value === undefined || isTemplateDuration(value) ? undefined : value;
}

/**
 * What to store when the duration input changes (it emits a loose
 * `{ seconds? minutes? hours? }`). Clearing the number keeps the dwell
 * switched on as `{ seconds: 0 }`, so the field stays visible with its
 * "at least 1 second" message instead of the whole dwell vanishing.
 */
export function nextFixedDuration(
  next: Partial<Record<"seconds" | "minutes" | "hours", number>> | undefined,
): FixedDuration {
  if (next?.hours !== undefined) return { hours: next.hours };
  if (next?.minutes !== undefined) return { minutes: next.minutes };
  return { seconds: next?.seconds ?? 0 };
}
