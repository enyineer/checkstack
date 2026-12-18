import {
  addCalendarDays,
  isoWeekday,
  zonedParts,
  zonedTimeToUtc,
  type Shift,
} from "@checkstack/oncall-common";

/** Number of chart colors a person can have (`--chart-1` ... `--chart-5`). */
export const TIMELINE_COLORS = 5;

export interface TimelineBar {
  key: string;
  userKey: string;
  name: string;
  /** 0-100, clipped to the visible range. */
  leftPercent: number;
  widthPercent: number;
  start: Date;
  end: Date;
  colorIndex: number;
}

/** A stable color for a person: the same id always gets the same color. */
export function colorIndexFor({ userKey }: { userKey: string }): number {
  let hash = 0;
  for (const char of userKey)
    hash = (hash * 31 + (char.codePointAt(0) as number)) >>> 0;
  return hash % TIMELINE_COLORS;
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
    const userKey = shift.user.userId ?? shift.user.name ?? "unknown";
    bars.push({
      key: `${userKey}-${shift.start.getTime()}-${index}`,
      userKey,
      name: shift.user.name ?? shift.user.userId ?? "Unknown person",
      leftPercent: ((start - from.getTime()) / span) * 100,
      widthPercent: ((end - start) / span) * 100,
      start: new Date(start),
      end: new Date(end),
      colorIndex: colorIndexFor({ userKey }),
    });
  }
  return bars;
}

export interface DayMark {
  leftPercent: number;
  /** "Mon 5" in the schedule's zone. */
  label: string;
  /** Monday: drawn heavier. */
  weekStart: boolean;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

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
    marks.push({
      leftPercent: ((at.getTime() - from.getTime()) / span) * 100,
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
  const fmt = (d: Date) =>
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(d);
  return `${bar.name}, ${fmt(bar.start)} to ${fmt(bar.end)}`;
}
