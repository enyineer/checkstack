import { z } from "zod";

/**
 * A point in time or a time range a notification tells about ("When: ...").
 * It travels as data, never as finished text: the inbox writes it in the
 * reader's own time zone, a chat or email in the recipient's saved zone.
 */
export const NotificationTimeSchema = z.object({
  label: z.string().min(1).max(60).describe("What the time is, e.g. 'When'."),
  start: z.iso
    .datetime({ offset: true })
    .describe("The moment, or the start of the range (RFC 3339)."),
  end: z.iso
    .datetime({ offset: true })
    .optional()
    .describe("The end of the range (RFC 3339). Omit for a single moment."),
});
export type NotificationTime = z.infer<typeof NotificationTimeSchema>;

/** Facts of a notification that the reader's side has to write out. */
export const NotificationDetailsSchema = z.object({
  times: z.array(NotificationTimeSchema).max(5).optional(),
});
export type NotificationDetails = z.infer<typeof NotificationDetailsSchema>;

function partsIn({
  at,
  timeZone,
}: {
  at: Date;
  timeZone: string;
}): { day: string; year: string; clock: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone,
    })
      .formatToParts(at)
      .map((part) => [part.type, part.value]),
  );
  return {
    day: `${parts.month} ${parts.day}`,
    year: parts.year ?? "",
    clock: `${parts.hour}:${parts.minute} ${parts.dayPeriod}`,
  };
}

/**
 * One time for a channel that has no browser (email, chat): "Dec 22, 2:00 PM to
 * 3:00 PM (Europe/Berlin)". It always names the zone, because nobody can see
 * which one was used. The year is written only when it is not this year.
 */
export function formatNotificationTime({
  time,
  timeZone,
  now,
}: {
  time: Pick<NotificationTime, "start" | "end">;
  timeZone: string;
  now: Date;
}): string {
  const thisYear = partsIn({ at: now, timeZone }).year;
  const dayOf = ({ day, year }: { day: string; year: string }) =>
    year === thisYear ? day : `${day}, ${year}`;
  const start = partsIn({ at: new Date(time.start), timeZone });
  const zone = timeZone === "UTC" ? "UTC" : `(${timeZone})`;
  const from = `${dayOf(start)}, ${start.clock}`;
  if (time.end === undefined) return `${from} ${zone}`;
  const end = partsIn({ at: new Date(time.end), timeZone });
  const sameDay = start.day === end.day && start.year === end.year;
  return `${from} to ${sameDay ? "" : `${dayOf(end)}, `}${end.clock} ${zone}`;
}

/**
 * The body of a message for a channel without a browser: the times are written
 * as lines of their own after the first paragraph, which says what happened.
 */
export function bodyWithTimes<B extends string | undefined>({
  body,
  details,
  timeZone,
  now,
}: {
  body: B;
  details: NotificationDetails | undefined;
  timeZone: string;
  now: Date;
}): B | string {
  const lines = (details?.times ?? []).map(
    (time) => `**${time.label}:** ${formatNotificationTime({ time, timeZone, now })}`,
  );
  if (lines.length === 0) return body;
  const [first, ...rest] = (body ?? "").split("\n\n");
  return [first, ...lines, ...rest].filter(Boolean).join("\n\n");
}
