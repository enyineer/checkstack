export type DateField = "day" | "month" | "year";

/**
 * The order the viewer's locale writes a date in ("en-US": month, day, year;
 * "de-DE": day, month, year; "ja-JP": year, month, day). A hard-coded
 * DD/MM/YYYY read as November 12th to a US reader while meaning December 11th.
 */
export function dateFieldOrder({
  locale,
}: {
  locale?: string | readonly string[];
} = {}): readonly [DateField, DateField, DateField] {
  const parts = new Intl.DateTimeFormat(locale as string | string[] | undefined, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(new Date(2000, 10, 12));
  const order = parts.flatMap((part) =>
    part.type === "day" || part.type === "month" || part.type === "year" ? [part.type] : [],
  );
  const [first, second, third] = order;
  if (order.length !== 3 || !first || !second || !third) return ["month", "day", "year"];
  return [first, second, third];
}

/** Does the viewer's locale write the clock in 12 hours ("en-US") or 24 ("de-DE")? */
export function uses12Hour({
  locale,
}: { locale?: string | readonly string[] } = {}): boolean {
  const resolved = new Intl.DateTimeFormat(locale as string | string[] | undefined, {
    hour: "numeric",
  }).resolvedOptions();
  return resolved.hour12 === true || resolved.hourCycle === "h12" || resolved.hourCycle === "h11";
}

export type DayPeriod = "AM" | "PM";

/** A 24-hour value (0-23) as the 12-hour clock face: 0 -> 12 AM, 12 -> 12 PM, 13 -> 1 PM. */
export function to12Hour({ hour24 }: { hour24: number }): { hour12: number; period: DayPeriod } {
  const period: DayPeriod = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return { hour12, period };
}

/**
 * Typed 12-hour text and the current period to a 24-hour value. 1-12 follow
 * the period; 13-23 are taken as a 24-hour entry (forgiving). Anything else is
 * undefined (not a valid hour yet).
 */
export function from12HourInput({
  text,
  period,
}: {
  text: string;
  period: DayPeriod;
}): number | undefined {
  if (text === "") return undefined;
  const typed = Number.parseInt(text, 10);
  if (Number.isNaN(typed) || typed < 1 || typed > 23) return undefined;
  if (typed > 12) return typed;
  if (period === "PM") return typed === 12 ? 12 : typed + 12;
  return typed === 12 ? 0 : typed;
}
