const INSTANT_PARTS_FORMAT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
  hour12: true,
  timeZone: "UTC",
});

/**
 * A moment as a reader would write it ("Dec 21, 2026, 2:44:47 PM UTC"), never
 * the machine form ("2026-12-21T14:44:47.661Z"). The explanation is written on
 * the server, which does not know the reader's time zone, so it names UTC.
 *
 * The joiner between date and time is written here, not taken from the
 * locale: newer ICU versions render `dateStyle`/`timeStyle` pairs with " at "
 * and older ones with ", ", which made the output differ between machines.
 */
export function formatInstant({ date }: { date: Date }): string {
  const parts = Object.fromEntries(
    INSTANT_PARTS_FORMAT.formatToParts(date).map((part) => [part.type, part.value]),
  );
  return `${parts.month} ${parts.day}, ${parts.year}, ${parts.hour}:${parts.minute}:${parts.second} ${parts.dayPeriod} UTC`;
}
