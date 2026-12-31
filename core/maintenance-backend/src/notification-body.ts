import {
  sanitizeUpdateMessage,
  type NotificationDetails,
} from "@checkstack/notification-common";

/**
 * The maintenance window as data. One body goes to every follower, wherever
 * they are, so it never holds a finished time: the inbox writes the window in
 * the reader's time zone and other channels in the recipient's saved one.
 */
export function maintenanceNotificationDetails({
  startAt,
  endAt,
}: {
  startAt?: Date | string | null;
  endAt?: Date | string | null;
}): NotificationDetails | undefined {
  const start = toValidDate(startAt);
  const end = toValidDate(endAt);
  if (!start || !end) return undefined;
  return {
    times: [{ label: "When", start: start.toISOString(), end: end.toISOString() }],
  };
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
 * Build the maintenance notification body: what happened and the author's
 * description. When it takes place is sent as data next to it
 * ({@link maintenanceNotificationDetails}).
 *
 * The description is user-supplied markdown and is normalized through the same
 * `sanitizeUpdateMessage` path as an update message: control characters
 * stripped, blank-line padding collapsed, length-bounded, authored markdown
 * preserved (see that module for why escaping here would be wrong).
 */
export function buildMaintenanceNotificationBody({
  maintenanceTitle,
  actionText,
  description,
  updateMessageSuffix,
}: {
  maintenanceTitle: string;
  actionText: string;
  description?: string | null;
  /** Pre-built suffix for the latest update message (may be empty). */
  updateMessageSuffix: string;
}): string {
  const lines = [
    `Maintenance **"${maintenanceTitle}"** has been ${actionText}.`,
  ];

  const sanitizedDescription = sanitizeUpdateMessage(description ?? undefined);
  if (sanitizedDescription) lines.push(sanitizedDescription);

  return `${lines.join("\n\n")}${updateMessageSuffix}`;
}
