import { useMemo } from "react";
import {
  formatClockTime,
  formatDate,
  formatDateTime,
  formatDateTimeMilliseconds,
  formatDateTimeSeconds,
  formatRelativeTime,
  type DateInput,
} from "../formatting";
import { useTimeZonePreference } from "./useTimeZonePreference";

export interface DateFormatters {
  /** "Jan 5" (with the year when it is not this year) in the display zone. */
  date: (value: DateInput | null | undefined) => string;
  /** "Jan 5, 2:30 PM" in the display zone. */
  dateTime: (value: DateInput | null | undefined) => string;
  /** "Jan 5, 2:30:05 PM" in the display zone. */
  dateTimeSeconds: (value: DateInput | null | undefined) => string;
  /** "Jan 5, 2:30:05.123 PM" in the display zone. */
  dateTimeMilliseconds: (value: DateInput | null | undefined) => string;
  /** "2:30 PM" in the display zone, on the viewer's clock. */
  time: (value: DateInput | null | undefined) => string;
  /** "5 min ago" / "in 2 h"; `style: "long"` for a sentence. */
  relative: typeof formatRelativeTime;
}

/**
 * The shared date formatters bound to the user's display time zone. Use it
 * for dates that end up in a STRING (an `aria-label`, a `title`, a toast, a
 * chart label); for visible timestamps use `DateTimeText`. The hook
 * re-renders the component when the time zone preference changes, which a
 * bare `formatDateTime` call in render does not. Never format with `date-fns`
 * `format()` in UI code: it uses the browser zone and ignores the preference
 * (guard: `date-fns-format` in `scripts/ui-kit-consistency.guard.test.ts`).
 */
export function useDateFormatters(): DateFormatters {
  const preference = useTimeZonePreference();
  return useMemo(
    () => ({
      date: formatDate,
      dateTime: formatDateTime,
      dateTimeSeconds: formatDateTimeSeconds,
      dateTimeMilliseconds: formatDateTimeMilliseconds,
      time: (value) => formatClockTime({ value }),
      relative: formatRelativeTime,
    }),
    // The formatters read the store at call time; the preference is the
    // identity that makes consumers recompute when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
    [preference],
  );
}
