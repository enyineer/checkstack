import { sanitizeUpdateMessage } from "@checkstack/notification-common";

/**
 * Formats the maintenance window for a notification body.
 *
 * ## Why UTC
 *
 * The notification pipeline has no per-recipient timezone: one body is rendered
 * and delivered to every follower, who may be anywhere. Rendering the server's
 * local time would be silently wrong for most of them, and rendering a bare
 * local time with no zone would be worse - unfalsifiable. UTC with an explicit
 * `UTC` suffix is unambiguous for everyone, and the notification's "View
 * Maintenance" action leads to a page that localises properly for the reader.
 *
 * Do NOT swap this for a server-local time without also giving the pipeline a
 * per-recipient timezone; an unlabelled local time is the failure mode this
 * exists to avoid.
 */
export function formatMaintenanceWindow({
  startAt,
  endAt,
}: {
  startAt?: Date | string | null;
  endAt?: Date | string | null;
}): string | undefined {
  const start = toValidDate(startAt);
  const end = toValidDate(endAt);
  if (!start || !end) return undefined;

  // Same UTC day: "Aug 1, 2026, 10:00 PM - 11:30 PM UTC".
  const sameDay = start.toISOString().slice(0, 10) === end.toISOString().slice(0, 10);
  const endText = sameDay ? formatUtcTime(end) : formatUtc(end);
  return `${formatUtc(start)} - ${endText} UTC`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** `1:30 PM` (12-hour, no leading zero), in UTC. */
function formatUtcTime(date: Date): string {
  const hours = date.getUTCHours();
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  return `${hours % 12 === 0 ? 12 : hours % 12}:${minutes} ${hours < 12 ? "AM" : "PM"}`;
}

/** `Jul 28, 2026, 7:30 PM`, in UTC (the same style the app shows dates in). */
function formatUtc(date: Date): string {
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()}, ${formatUtcTime(date)}`;
}

/**
 * Coerce to a Date, rejecting an unparseable value.
 *
 * The wire form of a timestamp is a string, and a malformed one yields an
 * `Invalid Date` whose `toISOString()` THROWS - which would take down the whole
 * notification rather than just omitting a line.
 */
function toValidDate(value?: Date | string | null): Date | undefined {
  if (value === undefined || value === null) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/**
 * Build the maintenance notification body.
 *
 * The body used to be a single sentence naming only the title and what
 * happened, which told a follower nothing about WHAT was planned or WHEN - so
 * every recipient had to open the app to learn anything at all. It now carries
 * the scheduled window and the author's description, both of which the operator
 * already wrote.
 *
 * The description is user-supplied markdown and is normalised through the same
 * `sanitizeUpdateMessage` path as an update message: control characters
 * stripped, blank-line padding collapsed, length-bounded, authored markdown
 * preserved (see that module for why escaping here would be wrong).
 */
export function buildMaintenanceNotificationBody({
  maintenanceTitle,
  actionText,
  description,
  startAt,
  endAt,
  updateMessageSuffix,
}: {
  maintenanceTitle: string;
  actionText: string;
  description?: string | null;
  startAt?: Date | string | null;
  endAt?: Date | string | null;
  /** Pre-built suffix for the latest update message (may be empty). */
  updateMessageSuffix: string;
}): string {
  const lines = [
    `Maintenance **"${maintenanceTitle}"** has been ${actionText}.`,
  ];

  const window = formatMaintenanceWindow({ startAt, endAt });
  if (window) lines.push(`**When:** ${window}`);

  const sanitizedDescription = sanitizeUpdateMessage(description ?? undefined);
  if (sanitizedDescription) lines.push(sanitizedDescription);

  return `${lines.join("\n\n")}${updateMessageSuffix}`;
}
