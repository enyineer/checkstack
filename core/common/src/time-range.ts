import { z } from "zod";
import { countLabel } from "./count-label";

/**
 * Time-range grammar shared by every surface that shows data over time (the
 * shell's global time range, dashboards, signals, run history). Moved here
 * from `@checkstack/dashboards-common`, which re-exports it for compatibility.
 */

/**
 * A time expression: either an absolute ISO timestamp or a Grafana-style
 * relative expression anchored at `now`, e.g. `now`, `now-6h`, `now-7d`.
 * Supported units: s, m, h, d, w.
 */
export const TimeExpressionSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine(
    (v) => /^now(-\d+[smhdw])?$/.test(v) || !Number.isNaN(Date.parse(v)),
    { message: "Must be 'now', 'now-<n><s|m|h|d|w>' or an ISO timestamp" },
  );

export const TimeRangeSchema = z.object({
  from: TimeExpressionSchema,
  to: TimeExpressionSchema,
});
export type TimeRange = z.infer<typeof TimeRangeSchema>;

/** Auto-refresh interval in seconds (0 = off, at most one day). */
export const RefreshIntervalSchema = z.number().int().min(0).max(86_400);

/** A time range resolved to concrete instants. */
export interface ResolvedTimeRange {
  from: Date;
  to: Date;
}

const UNIT_MS: Record<string, number> = {
  s: 1000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
};

/**
 * Resolve one time expression (`now`, `now-6h`, ISO) against `now`.
 * Unparseable input falls back to `now` (the schema rejects it upstream).
 */
export function resolveTimeExpression({
  expr,
  now,
}: {
  expr: string;
  now: Date;
}): Date {
  const trimmed = expr.trim();
  if (trimmed === "now") return new Date(now);
  const match = /^now-(\d+)([smhdw])$/.exec(trimmed);
  if (match) {
    return new Date(now.getTime() - Number(match[1]) * UNIT_MS[match[2]]);
  }
  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? new Date(now) : new Date(parsed);
}

/** Resolve a time range; swaps the ends if `from` lands after `to`. */
export function resolveTimeRange({
  range,
  now,
}: {
  range: TimeRange;
  now: Date;
}): ResolvedTimeRange {
  const from = resolveTimeExpression({ expr: range.from, now });
  const to = resolveTimeExpression({ expr: range.to, now });
  return from.getTime() <= to.getTime() ? { from, to } : { from: to, to: from };
}

/** Whether a range moves with the clock (and so benefits from auto-refresh). */
export function isRelativeTimeRange({ range }: { range: TimeRange }): boolean {
  return range.to.startsWith("now");
}

export interface TimeRangePreset {
  label: string;
  /** Short label for compact pickers. */
  short: string;
  range: TimeRange;
}

export const TIME_RANGE_PRESETS: readonly TimeRangePreset[] = [
  { label: "Last 5 minutes", short: "5m", range: { from: "now-5m", to: "now" } },
  { label: "Last 15 minutes", short: "15m", range: { from: "now-15m", to: "now" } },
  { label: "Last 1 hour", short: "1h", range: { from: "now-1h", to: "now" } },
  { label: "Last 6 hours", short: "6h", range: { from: "now-6h", to: "now" } },
  { label: "Last 12 hours", short: "12h", range: { from: "now-12h", to: "now" } },
  { label: "Last 24 hours", short: "24h", range: { from: "now-24h", to: "now" } },
  { label: "Last 2 days", short: "2d", range: { from: "now-2d", to: "now" } },
  { label: "Last 7 days", short: "7d", range: { from: "now-7d", to: "now" } },
  { label: "Last 30 days", short: "30d", range: { from: "now-30d", to: "now" } },
];

export const REFRESH_INTERVALS: ReadonlyArray<{ seconds: number; label: string }> = [
  { seconds: 0, label: "Off" },
  { seconds: 10, label: "10s" },
  { seconds: 30, label: "30s" },
  { seconds: 60, label: "1m" },
  { seconds: 300, label: "5m" },
  { seconds: 900, label: "15m" },
];

const UNIT_NAMES: Record<string, string> = {
  s: "second",
  m: "minute",
  h: "hour",
  d: "day",
  w: "week",
};

/** "6 hours" of `now-6h`; `undefined` for anything else. */
function relativeAmount({ expr }: { expr: string }): string | undefined {
  const relative = /^now-(\d+)([smhdw])$/.exec(expr.trim());
  if (!relative) return undefined;
  return countLabel({
    count: Number(relative[1]),
    singular: UNIT_NAMES[relative[2]],
  });
}

/**
 * A range in words: "Last 6 hours", "30 days ago to 20 days ago", or two dates.
 * `formatInstant` writes a fixed date the way the caller's surface does
 * (`formatDateTime` of `@checkstack/ui` in the app), so no raw timestamp and
 * no expression such as `now-6h` reaches a person.
 */
export function describeTimeRange({
  range,
  formatInstant,
}: {
  range: TimeRange;
  formatInstant: (instant: Date) => string;
}): string {
  const start = relativeAmount({ expr: range.from });
  if (start && range.to.trim() === "now") return `Last ${start}`;
  const end = ({ expr }: { expr: string }): string => {
    if (expr.trim() === "now") return "now";
    const ago = relativeAmount({ expr });
    return ago
      ? `${ago} ago`
      : formatInstant(resolveTimeExpression({ expr, now: new Date() }));
  };
  return `${end({ expr: range.from })} to ${end({ expr: range.to })}`;
}

/**
 * Pick a bucket grain for stream data sources that support `minute`/`hour`
 * buckets: minute buckets up to ~2 days keep charts detailed without
 * returning thousands of points for long ranges.
 */
export function pickGrain({
  range,
}: {
  range: ResolvedTimeRange;
}): "minute" | "hour" {
  const spanMs = range.to.getTime() - range.from.getTime();
  return spanMs <= 2 * UNIT_MS.d ? "minute" : "hour";
}

/** Shift a range: zoom out x2 around its center (Grafana's ctrl+z). */
export function zoomOutTimeRange({
  range,
}: {
  range: ResolvedTimeRange;
}): TimeRange {
  const span = range.to.getTime() - range.from.getTime();
  const center = range.from.getTime() + span / 2;
  return {
    from: new Date(center - span).toISOString(),
    to: new Date(center + span).toISOString(),
  };
}
