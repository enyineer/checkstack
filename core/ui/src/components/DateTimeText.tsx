import * as React from "react";
import { cn } from "../utils";
import { type DateInput } from "../formatting";
import { useDateFormatters } from "../hooks/useDateFormatters";
import { useNow } from "../hooks/useNow";

export type DateTimeTextMode =
  | "relative"
  | "datetime"
  | "datetime-seconds"
  | "datetime-ms"
  | "date"
  | "time";

export interface DateTimeTextProps {
  value: DateInput | null | undefined;
  /**
   * `relative` ("5 minutes ago", full date on hover; the default for table
   * cells), `datetime` (the full date and time), `datetime-seconds` (with
   * seconds, for runs and audit rows), `datetime-ms` (with milliseconds, for
   * the steps of a trace), `date` (the date only) or `time` (the
   * time of day only). Shown on ONE line in every mode: a table cell must
   * never wrap a date. Every absolute mode renders in the user's display time
   * zone, and the text follows a change of that preference.
   */
  mode?: DateTimeTextMode;
  /**
   * Keep a `relative` text live: re-render every `liveMs` (default 30s, shared
   * timer). `false` freezes it at render time.
   */
  liveMs?: number | false;
  className?: string;
}

const DEFAULT_LIVE_MS = 30_000;

/**
 * A timestamp for a table cell or tight row: never wraps (a date wrapped over
 * five lines in a narrow column is unreadable), always carries the full date
 * and time as its tooltip, and renders in the user's display time zone.
 * This is the ONE way to show a date: do not format with `date-fns` directly.
 */
export function DateTimeText({
  value,
  mode = "relative",
  liveMs = DEFAULT_LIVE_MS,
  className,
}: DateTimeTextProps): React.ReactElement | null {
  const format = useDateFormatters();
  // A subscribed ticker only while the text is relative and live.
  useNow({ intervalMs: mode === "relative" && liveMs !== false ? liveMs : 3_600_000 });
  const full = format.dateTime(value);
  if (full === "") return null;
  const text = textFor({ mode, value, format });
  const iso = new Date(value as DateInput).toISOString();
  return (
    <time
      dateTime={iso}
      title={mode === "datetime-seconds" ? format.dateTimeSeconds(value) : full}
      className={cn("whitespace-nowrap tabular-nums", className)}
    >
      {text}
    </time>
  );
}

function textFor({
  mode,
  value,
  format,
}: {
  mode: DateTimeTextMode;
  value: DateInput | null | undefined;
  format: ReturnType<typeof useDateFormatters>;
}): string {
  switch (mode) {
    case "relative": {
      return format.relative(value);
    }
    case "date": {
      return format.date(value);
    }
    case "time": {
      return format.time(value);
    }
    case "datetime-ms": {
      return format.dateTimeMilliseconds(value);
    }
    case "datetime-seconds": {
      return format.dateTimeSeconds(value);
    }
    default: {
      return format.dateTime(value);
    }
  }
}
