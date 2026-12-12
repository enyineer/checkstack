/** A personal snooze choice on Home. */
export type SnoozePreset = "1h" | "4h" | "24h" | "tomorrow";

export const SNOOZE_PRESETS: readonly { id: SnoozePreset; label: string }[] = [
  { id: "1h", label: "1 hour" },
  { id: "4h", label: "4 hours" },
  { id: "24h", label: "24 hours" },
  { id: "tomorrow", label: "Until tomorrow 9:00" },
];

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

const twoDigits = (value: number): string => String(value).padStart(2, "0");

/**
 * "Snoozed until 14:30" (today), "Snoozed until tomorrow 09:00", or with the
 * date further out ("Snoozed until 12 Dec 09:00"). Local time.
 */
export function snoozedUntilText({
  until,
  now,
}: {
  until: Date;
  now: Date;
}): string {
  const clock = `${twoDigits(until.getHours())}:${twoDigits(until.getMinutes())}`;
  const startOfDay = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((startOfDay(until) - startOfDay(now)) / (24 * HOUR_MS));
  if (days <= 0) return `Snoozed until ${clock}`;
  if (days === 1) return `Snoozed until tomorrow ${clock}`;
  const date = until.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
  return `Snoozed until ${date} ${clock}`;
}
