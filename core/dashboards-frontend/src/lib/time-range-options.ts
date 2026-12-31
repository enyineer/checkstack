import { formatDateTime } from "@checkstack/ui";
import {
  TIME_RANGE_PRESETS,
  describeTimeRange,
  TimeRangeSchema,
  type TimeRange,
} from "@checkstack/common";
import { z } from "zod";

/** The range a malformed select value falls back to (the dashboard default). */
const FALLBACK_RANGE: TimeRange = { from: "now-6h", to: "now" };

const KeySchema = z
  .string()
  .transform((value, ctx) => {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "not JSON" });
      return z.NEVER;
    }
  })
  .pipe(TimeRangeSchema);

/**
 * A select value for a time range. JSON keeps `from` and `to` apart whatever
 * characters they contain, so the value always round-trips through
 * {@link parseTimeRangeKey}.
 */
export function timeRangeKey({ range }: { range: TimeRange }): string {
  return JSON.stringify({ from: range.from, to: range.to });
}

/** Reads a {@link timeRangeKey} value back, or the default range if malformed. */
export function parseTimeRangeKey({ key }: { key: string }): TimeRange {
  const parsed = KeySchema.safeParse(key);
  return parsed.success ? parsed.data : FALLBACK_RANGE;
}

/**
 * The options of the default-time-range select: every preset, plus `current`
 * first when it is a custom range no preset matches, so it stays selectable.
 */
export function timeRangeOptions({
  current,
}: {
  current: TimeRange;
}): Array<{ id: string; label: string }> {
  const options = TIME_RANGE_PRESETS.map((preset) => ({
    id: timeRangeKey({ range: preset.range }),
    label: preset.label,
  }));
  const currentKey = timeRangeKey({ range: current });
  if (!options.some((option) => option.id === currentKey)) {
    options.unshift({
      id: currentKey,
      label: describeTimeRange({ range: current, formatInstant: formatDateTime }),
    });
  }
  return options;
}
