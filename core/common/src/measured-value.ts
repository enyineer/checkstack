import { z } from "zod";
import { formatDuration } from "./duration";

/**
 * One measured value with its type, for a fact that a server stores and a
 * browser shows: "Last heartbeat", "Waiting jobs", "Silent for". Store this
 * instead of finished text, so a time follows the viewer's clock and time zone
 * and a number gets its separators and its unit in one way.
 *
 * Values that were stored as finished text stay readable: both formatters take
 * a plain string and return it unchanged.
 */
export const MeasuredValueSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("time"), at: z.string().datetime({ offset: true }) }),
  z.object({
    type: z.literal("number"),
    value: z.number(),
    /** "jobs", "%", "/min". A word gets a space before it, a sign does not. */
    unit: z.string().max(40).optional(),
    /** Write the plus of a change: "+86 jobs". */
    signed: z.boolean().optional(),
  }),
  z.object({ type: z.literal("duration"), ms: z.number().nonnegative() }),
  z.object({ type: z.literal("text"), text: z.string().max(200) }),
]);
export type MeasuredValue = z.infer<typeof MeasuredValueSchema>;

const UTC_TIME = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "UTC",
});

/** "Dec 21, 2026, 2:44 PM UTC": a server knows no viewer, so it names UTC. */
function utcTime(at: Date): string {
  const parts = Object.fromEntries(
    UTC_TIME.formatToParts(at).map((part) => [part.type, part.value]),
  );
  return `${parts.month} ${parts.day}, ${parts.year}, ${parts.hour}:${parts.minute} ${parts.dayPeriod} UTC`;
}

/**
 * A measured value as text. Used as it is for messages and AI text made on a
 * server; in the browser use `formatMeasuredValue` from `@checkstack/ui`,
 * which writes a time on the viewer's clock.
 */
export function measuredValueText({
  value,
  formatTime = utcTime,
}: {
  value: MeasuredValue | string;
  formatTime?: (at: Date) => string;
}): string {
  if (typeof value === "string") return value;
  switch (value.type) {
    case "time": {
      return formatTime(new Date(value.at));
    }
    case "duration": {
      return formatDuration({ ms: value.ms, maxParts: 2 });
    }
    case "text": {
      return value.text;
    }
    case "number": {
      const plus = value.signed && value.value > 0 ? "+" : "";
      const number = `${plus}${value.value.toLocaleString("en-US")}`;
      if (!value.unit) return number;
      return /^\p{L}/u.test(value.unit) ? `${number} ${value.unit}` : `${number}${value.unit}`;
    }
  }
}
