import {
  LOCAL_TIME_ZONE,
  UTC_TIME_ZONE,
  isValidTimeZonePreference,
} from "@checkstack/ui";

export interface TimeZoneOption {
  /** `local`, `utc` or an IANA zone id. */
  value: string;
  label: string;
}

/**
 * The choices of the time zone picker: the browser's own zone, UTC, then every
 * IANA zone the runtime knows (alphabetical). A saved zone this runtime does
 * not list is kept as an option so the picker never shows an empty value.
 */
export const buildTimeZoneOptions = ({
  supported,
  localZone,
  current,
}: {
  supported: ReadonlyArray<string>;
  localZone: string | undefined;
  current: string;
}): TimeZoneOption[] => {
  const zones = supported
    .filter((zone) => zone !== "UTC" && zone !== "Etc/UTC")
    .toSorted((a, b) => a.localeCompare(b));
  const options: TimeZoneOption[] = [
    {
      value: LOCAL_TIME_ZONE,
      label: localZone
        ? `Local time (${localZone.replaceAll("_", " ")})`
        : "Local time",
    },
    { value: UTC_TIME_ZONE, label: "UTC" },
    ...zones.map((zone) => ({ value: zone, label: zone.replaceAll("_", " ") })),
  ];
  if (
    !options.some((option) => option.value === current) &&
    isValidTimeZonePreference({ value: current })
  ) {
    options.push({ value: current, label: current.replaceAll("_", " ") });
  }
  return options;
};
