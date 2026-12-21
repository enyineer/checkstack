const INSTANT_FORMAT = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "UTC",
});

/**
 * A moment as a reader would write it ("Dec 21, 2026, 2:44:47 PM UTC"), never
 * the machine form ("2026-12-21T14:44:47.661Z"). The explanation is written on
 * the server, which does not know the reader's time zone, so it names UTC.
 */
export function formatInstant({ date }: { date: Date }): string {
  return `${INSTANT_FORMAT.format(date)} UTC`;
}
