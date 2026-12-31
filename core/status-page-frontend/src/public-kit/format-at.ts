import { getDisplayIntlZone } from "@checkstack/ui";
const AT_OPTIONS: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
};

/**
 * Absolute date + time in the viewer's locale, with the time zone it is shown
 * in ("Dec 21, 2026, 3:37 PM UTC"): a public visitor has no way to guess it.
 * Shared by the public status page widgets and the public incident /
 * maintenance detail pages so both read the same way.
 */
export const formatAt = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    ...AT_OPTIONS,
    timeZoneName: "short",
    timeZone: getDisplayIntlZone(),
  });

const sameDay = ({ from, to }: { from: Date; to: Date }) => {
  const key = (date: Date) =>
    date.toLocaleDateString("en-CA", { timeZone: getDisplayIntlZone() });
  return key(from) === key(to);
};

/**
 * A window as one range: the date is written once when both ends fall on the
 * same day ("Dec 21, 2026, 5:37 PM to 6:37 PM UTC"), and in full otherwise.
 */
export const formatAtRange = ({ from, to }: { from: string; to: string }) => {
  const start = new Date(from);
  const end = new Date(to);
  const startText = start.toLocaleString(undefined, {
    ...AT_OPTIONS,
    timeZone: getDisplayIntlZone(),
  });
  if (!sameDay({ from: start, to: end })) {
    return `${startText} to ${formatAt(to)}`;
  }
  const time = end.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
    timeZone: getDisplayIntlZone(),
  });
  return `${startText} to ${time}`;
};

/**
 * The name of a UTC day ("Jul 1"), the same for every visitor: the daily bars
 * are counted per UTC day, so another zone would name the day before or after.
 */
export const utcDay = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

/** Short month + day in the viewer's display zone (`Jul 1`). */
export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: getDisplayIntlZone(),
  });
