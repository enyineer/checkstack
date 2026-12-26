import { sharedState } from "@checkstack/common";

/**
 * The viewer's clock convention, shared by every time the product prints: the
 * date-time picker, log lines, chart axes and tooltips, on-call hand-offs. One
 * source of truth, so a page never mixes "3:37 PM" with "15:37".
 */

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


/** A clock convention: 12-hour with AM/PM, or 24-hour. */
export type ClockPreference = "12h" | "24h";

/** The pinned convention; the host sets it, every plugin's copy reads it. */
const clock = sharedState({
  key: "ui.clock",
  create: (): { override: ClockPreference | undefined } => ({
    override: undefined,
  }),
});

/**
 * Pin the clock convention (a future user setting; tests). `undefined` goes
 * back to the viewer's locale.
 */
export function setClockPreference(preference: ClockPreference | undefined): void {
  clock.override = preference;
}

/** Whether times print on a 12-hour clock: the pinned preference, else the locale's. */
export function usesTwelveHourClock(): boolean {
  return clock.override === undefined ? uses12Hour() : clock.override === "12h";
}

const two = (value: number): string => String(value).padStart(2, "0");

/**
 * Hour, minute (and optionally second) of a wall-clock reading on the viewer's
 * clock: "3:37 PM" on a 12-hour clock, "15:37" on a 24-hour one. No leading
 * zero on a 12-hour hour ("3:37 PM", never "03:37 PM").
 */
export function formatClockParts({
  hour,
  minute,
  second,
  twelveHour = usesTwelveHourClock(),
}: {
  hour: number;
  minute: number;
  second?: number;
  twelveHour?: boolean;
}): string {
  const tail = `${two(minute)}${second === undefined ? "" : `:${two(second)}`}`;
  if (!twelveHour) return `${two(hour)}:${tail}`;
  const { hour12, period } = to12Hour({ hour24: hour });
  return `${hour12}:${tail} ${period}`;
}
