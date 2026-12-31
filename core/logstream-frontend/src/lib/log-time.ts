import {
  getTimeZonePreference,
  resolveIntlZone,
} from "@checkstack/ui";

/** The two halves of a log line's timestamp. */
export interface LogTimeParts {
  /** "Dec 21" (the year is added only for another year). */
  date: string;
  /** "03:36:12 PM" with seconds, in the user's display time zone. */
  time: string;
}

/**
 * A log line's timestamp as a date and a time. The date drops the current
 * year (every line of a live stream repeats it), and the caller can hide the
 * date on a narrow screen so the message keeps the room.
 */
export function logTimeParts({
  ts,
  now = new Date(),
  timeZone = resolveIntlZone({ preference: getTimeZonePreference() }),
}: {
  ts: Date | string;
  now?: Date;
  timeZone?: string;
}): LogTimeParts {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return { date: "", time: "" };
  const yearOf = (value: Date) =>
    new Intl.DateTimeFormat(undefined, { year: "numeric", timeZone }).format(value);
  const sameYear = yearOf(date) === yearOf(now);
  return {
    date: date.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      ...(sameYear ? {} : { year: "numeric" }),
      timeZone,
    }),
    time: date.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
      timeZone,
    }),
  };
}
