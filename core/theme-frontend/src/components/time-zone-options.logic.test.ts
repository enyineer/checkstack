import { describe, expect, it } from "bun:test";
import { buildTimeZoneOptions } from "./time-zone-options.logic";

describe("buildTimeZoneOptions", () => {
  const supported = ["Europe/Berlin", "America/New_York", "UTC", "Asia/Tokyo"];

  it("lists local time, UTC, then the zones alphabetically", () => {
    const options = buildTimeZoneOptions({
      supported,
      localZone: "Europe/Berlin",
      current: "local",
    });
    expect(options.map((o) => o.value)).toEqual([
      "local",
      "utc",
      "America/New_York",
      "Asia/Tokyo",
      "Europe/Berlin",
    ]);
    expect(options[0].label).toBe("Local time (Europe/Berlin)");
    expect(options[2].label).toBe("America/New York");
  });

  it("keeps a saved zone the runtime does not list", () => {
    const options = buildTimeZoneOptions({
      supported: ["Europe/Berlin"],
      localZone: undefined,
      current: "Asia/Kolkata",
    });
    expect(options.at(-1)?.value).toBe("Asia/Kolkata");
    expect(options[0].label).toBe("Local time");
  });

  it("does not add an invalid saved value", () => {
    const options = buildTimeZoneOptions({
      supported: [],
      localZone: undefined,
      current: "Nowhere/Land",
    });
    expect(options.map((o) => o.value)).toEqual(["local", "utc"]);
  });
});
