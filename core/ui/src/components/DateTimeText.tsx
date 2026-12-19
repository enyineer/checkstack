import * as React from "react";
import { cn } from "../utils";
import { formatDate, formatDateTime, type DateInput } from "../formatting";
import { formatRelativeTime } from "../formatting/relativeTime";

export interface DateTimeTextProps {
  value: DateInput | null | undefined;
  /**
   * `relative` ("5 minutes ago", full date on hover; the default for table
   * cells), `datetime` (the full date and time) or `date` (the date only).
   * Shown on ONE line in every mode: a table cell must never wrap a date.
   */
  mode?: "relative" | "datetime" | "date";
  className?: string;
}

/**
 * A timestamp for a table cell or tight row: never wraps (a date wrapped over
 * five lines in a narrow column is unreadable) and always carries the full date
 * and time as its tooltip.
 */
export function DateTimeText({
  value,
  mode = "relative",
  className,
}: DateTimeTextProps): React.ReactElement | null {
  const full = formatDateTime(value);
  if (full === "") return null;
  const text =
    mode === "relative" ? formatRelativeTime(value) : mode === "date" ? formatDate(value) : full;
  const iso = new Date(value as DateInput).toISOString();
  return (
    <time
      dateTime={iso}
      title={full}
      className={cn("whitespace-nowrap tabular-nums", className)}
    >
      {text}
    </time>
  );
}
