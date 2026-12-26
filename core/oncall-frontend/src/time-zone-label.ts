/**
 * A time zone as a person says it: "Berlin (UTC+1)" instead of the IANA id
 * "Europe/Berlin". The offset is the zone's current one, so it follows summer
 * time. An unknown id is returned as written rather than hidden.
 */
export function formatTimeZone({
  timeZone,
  at = new Date(),
}: {
  timeZone: string;
  at?: Date;
}): string {
  try {
    // ui-kit-allow: hardcoded-locale parses the English "GMT+1" offset token out of formatToParts; the locale is a parsing contract, not display
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "shortOffset",
    }).formatToParts(at);
    const raw = parts.find((part) => part.type === "timeZoneName")?.value ?? "";
    const offset = raw.replace("GMT", "UTC") || "UTC";
    const city = (timeZone.split("/").pop() ?? timeZone).replaceAll("_", " ");
    return city === "UTC" ? "UTC" : `${city} (${offset})`;
  } catch {
    return timeZone;
  }
}

/** The zones a person can pick: named by city, with the region to tell them apart. */
export function timeZoneItems({
  zones,
  at,
}: {
  zones: readonly string[];
  at?: Date;
}): Array<{ id: string; name: string; description?: string }> {
  return [...new Set(["UTC", ...zones])]
    .map((zone) => {
      const region = zone.split("/").slice(0, -1).join(", ").replaceAll("_", " ");
      return {
        id: zone,
        name: formatTimeZone({ timeZone: zone, at }),
        ...(region ? { description: region } : {}),
      };
    })
    .toSorted((a, b) => a.name.localeCompare(b.name));
}
