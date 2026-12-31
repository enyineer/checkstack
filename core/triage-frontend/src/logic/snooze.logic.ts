import { formatClockTime, formatDate, formatDateTime } from "@checkstack/ui";

/** A personal snooze choice on Home. */
export type SnoozePreset = "1h" | "4h" | "24h" | "tomorrow";

export const SNOOZE_PRESETS: readonly SnoozePreset[] = ["1h", "4h", "24h", "tomorrow"];

const HOUR_MS = 3_600_000;

/** Local hour "until tomorrow" snoozes end at. */
export const TOMORROW_HOUR = 9;

/**
 * When a snooze ends, in the browser's local time. "Tomorrow" is the next
 * calendar day at 09:00 local time (DST-safe: built from calendar fields, not
 * by adding 24 hours).
 */
export function snoozeUntil({
  preset,
  now,
}: {
  preset: SnoozePreset;
  now: Date;
}): Date {
  switch (preset) {
    case "1h": {
      return new Date(now.getTime() + HOUR_MS);
    }
    case "4h": {
      return new Date(now.getTime() + 4 * HOUR_MS);
    }
    case "24h": {
      return new Date(now.getTime() + 24 * HOUR_MS);
    }
    case "tomorrow": {
      return new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1,
        TOMORROW_HOUR,
        0,
        0,
        0,
      );
    }
  }
}

/** What a choice is called; "tomorrow" says the time in the viewer's clock. */
export function snoozePresetLabel({
  preset,
  now,
}: {
  preset: SnoozePreset;
  now: Date;
}): string {
  switch (preset) {
    case "1h": {
      return "1 hour";
    }
    case "4h": {
      return "4 hours";
    }
    case "24h": {
      return "24 hours";
    }
    case "tomorrow": {
      return `Until tomorrow, ${formatClockTime({ value: snoozeUntil({ preset, now }) })}`;
    }
  }
}

/**
 * "Hidden until 2:30 PM" (today), "Hidden until tomorrow, 9:00 AM", or with the
 * date further out ("Hidden until Dec 12, 9:00 AM"). Written in the viewer's own
 * clock, date order and time zone, like every other time in the product.
 */
export function snoozedUntilText({
  until,
  now,
}: {
  until: Date;
  now: Date;
}): string {
  const clock = formatClockTime({ value: until });
  if (formatDate(until) === formatDate(now)) return `Hidden until ${clock}`;
  const tomorrow = new Date(now.getTime() + 24 * HOUR_MS);
  if (formatDate(until) === formatDate(tomorrow)) return `Hidden until tomorrow, ${clock}`;
  return `Hidden until ${formatDateTime(until)}`;
}
