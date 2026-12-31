import {
  addCalendarDays,
  isoWeekday,
  zonedParts,
  zonedTimeToUtc,
  type Shift,
} from "@checkstack/oncall-common";
import { assignSeriesStyles, formatWeekdayDateTime, type SeriesStyle } from "@checkstack/ui";

export interface TimelineBar {
  key: string;
  userKey: string;
  name: string;
  /** 0-100, clipped to the visible range. */
  leftPercent: number;
  widthPercent: number;
  start: Date;
  end: Date;
}

const userKeyOf = (shift: Shift): string => shift.user.userId ?? shift.user.name ?? "unknown";

/**
 * The style of every person in a schedule. People are taken in sorted order
 * over all rows, so two of them never share a style and a person looks the same
 * in every row.
 */
export function personStyles({
  shifts,
}: {
  shifts: readonly Shift[];
}): Map<string, SeriesStyle> {
  return assignSeriesStyles({
    ids: [...new Set(shifts.map((shift) => userKeyOf(shift)))].toSorted(),
  });
}

/** Bars of `shifts` inside `[from, to)`: clipped, positioned in percent, never empty. */
export function timelineBars({
  shifts,
  from,
  to,
}: {
  shifts: readonly Shift[];
  from: Date;
  to: Date;
}): TimelineBar[] {
  const span = to.getTime() - from.getTime();
  if (span <= 0) return [];
  const bars: TimelineBar[] = [];
  for (const [index, shift] of shifts.entries()) {
    const start = Math.max(shift.start.getTime(), from.getTime());
    const end = Math.min(shift.end.getTime(), to.getTime());
    if (end <= start) continue;
    const userKey = userKeyOf(shift);
    bars.push({
      key: `${userKey}-${shift.start.getTime()}-${index}`,
      userKey,
      name: shift.user.name ?? shift.user.userId ?? "Unknown person",
      leftPercent: ((start - from.getTime()) / span) * 100,
      widthPercent: ((end - start) / span) * 100,
      start: new Date(start),
      end: new Date(end),
    });
  }
  return bars;
}

export interface DayMark {
  leftPercent: number;
  /** "Mon 5" in the schedule's zone. */
  label: string;
  /** False for a day too short to hold its name before the edge. */
  showLabel: boolean;
  /** Monday: drawn heavier. */
  weekStart: boolean;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** The share of the width a day name needs ("Wed 31" in the narrowest timeline). */
const LABEL_PERCENT = 6;

/** Where `now` is in `[from, to)`, in percent; null outside of it. */
export function nowPercent({
  now,
  from,
  to,
}: {
  now: Date;
  from: Date;
  to: Date;
}): number | null {
  if (now < from || now >= to) return null;
  return ((now.getTime() - from.getTime()) / (to.getTime() - from.getTime())) * 100;
}

/** One mark per local midnight inside `[from, to)`. */
export function dayMarks({
  from,
  to,
  timeZone,
}: {
  from: Date;
  to: Date;
  timeZone: string;
}): DayMark[] {
  const span = to.getTime() - from.getTime();
  if (span <= 0) return [];
  const first = zonedParts({ at: from, timeZone });
  const marks: DayMark[] = [];
  const days = Math.ceil(span / 86_400_000) + 2;
  for (let offset = 0; offset <= days; offset++) {
    const date = addCalendarDays({
      year: first.year,
      month: first.month,
      day: first.day,
      days: offset,
    });
    const at = zonedTimeToUtc({ timeZone, ...date, hour: 0, minute: 0 });
    if (at < from || at >= to) continue;
    const weekday = isoWeekday(date);
    const leftPercent = ((at.getTime() - from.getTime()) / span) * 100;
    marks.push({
      leftPercent,
      showLabel: leftPercent <= 100 - LABEL_PERCENT,
      label: `${WEEKDAYS[weekday - 1]} ${date.day}`,
      weekStart: weekday === 1,
    });
  }
  return marks;
}

/** "Alice, Mon 5 09:00 to Mon 12 09:00" for a screen reader. */
export function describeBar({
  bar,
  timeZone,
}: {
  bar: TimelineBar;
  timeZone: string;
}): string {
  const fmt = (value: Date) => formatWeekdayDateTime({ value, timeZone });
  return `${bar.name}, ${fmt(bar.start)} to ${fmt(bar.end)}`;
}
