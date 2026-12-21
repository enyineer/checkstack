import { describe, expect, it } from "bun:test";
import { formatTimeZone } from "./time-zone-label";

describe("formatTimeZone", () => {
  it("names the city and the current offset", () => {
    const winter = new Date("2026-01-15T12:00:00Z");
    expect(formatTimeZone({ timeZone: "Europe/Berlin", at: winter })).toBe("Berlin (UTC+1)");
    expect(formatTimeZone({ timeZone: "America/New_York", at: winter })).toBe("New York (UTC-5)");
  });
  it("follows summer time", () => {
    const summer = new Date("2026-07-15T12:00:00Z");
    expect(formatTimeZone({ timeZone: "Europe/Berlin", at: summer })).toBe("Berlin (UTC+2)");
  });
  it("keeps an unknown id as written", () => {
    expect(formatTimeZone({ timeZone: "Not/AZone" })).toBe("Not/AZone");
  });
});
