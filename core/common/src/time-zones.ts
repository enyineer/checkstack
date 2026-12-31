/** Time zones offered in a picker when the runtime cannot list them all. */
const FALLBACK_TIME_ZONES = [
  "UTC",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
];

/** The browser's (or server's) IANA zone, `UTC` when it cannot be determined. */
export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/**
 * Every IANA zone the runtime knows, with `include` guaranteed to be present
 * (so an existing selection is never an unlisted option).
 */
export function listTimeZones({ include }: { include?: string }): string[] {
  let zones: string[];
  try {
    zones = Intl.supportedValuesOf("timeZone");
  } catch {
    zones = FALLBACK_TIME_ZONES;
  }
  const set = new Set(zones);
  set.add("UTC");
  if (include) set.add(include);
  return [...set].toSorted((a, b) => a.localeCompare(b));
}

/** True for a zone id the runtime accepts, such as `Europe/Berlin`. */
export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return value !== "";
  } catch {
    return false;
  }
}
