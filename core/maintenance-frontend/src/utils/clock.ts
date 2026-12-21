/**
 * A time of day in the viewer's own clock style ("5:37 PM" or "17:37"), the
 * same style the rest of the app uses, so one page never mixes 12-hour and
 * 24-hour times.
 */
export function formatClock(date: Date): string {
  return date.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}
