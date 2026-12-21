import { afterEach, describe, expect, it, beforeAll, afterAll } from "bun:test";
import { setClockPreference } from "./clock";
import { timeTicks } from "../components/charts/chart-axis";
import { formatDateTime, formatTime } from "./date";
import {
  formatChartTimestamp,
  getTimeZonePreference,
  isValidTimeZonePreference,
  normalizeTimeZonePreference,
  resolveIntlZone,
  setTimeZonePreference,
  startOfZonedDay,
  subscribeTimeZonePreference,
  timeZoneLabel,
  zoneOffsetMs,
  zonedParts,
} from "./time-zone";

// These assertions are about the 24-hour rendering; the locale-driven default is covered in clock.test.ts.
beforeAll(() => setClockPreference("24h"));
afterAll(() => setClockPreference(undefined));

const HOUR = 3_600_000;
// 2026-06-15 12:00 UTC (summer: Berlin is UTC+2, New York UTC-4)
const NOON = Date.UTC(2026, 5, 15, 12, 0);

afterEach(() => setTimeZonePreference({ preference: "local" }));

describe("preference validation", () => {
  it("accepts local, utc and IANA zones, rejects the rest", () => {
    expect(isValidTimeZonePreference({ value: "local" })).toBe(true);
    expect(isValidTimeZonePreference({ value: "utc" })).toBe(true);
    expect(isValidTimeZonePreference({ value: "Europe/Berlin" })).toBe(true);
    expect(isValidTimeZonePreference({ value: "Mars/Olympus" })).toBe(false);
  });

  it("falls back to local for unknown or missing values", () => {
    expect(normalizeTimeZonePreference({ value: "nope" })).toBe("local");
    expect(normalizeTimeZonePreference({ value: null })).toBe("local");
    expect(normalizeTimeZonePreference({ value: "utc" })).toBe("utc");
  });

  it("maps a preference to an Intl zone", () => {
    expect(resolveIntlZone({ preference: "local" })).toBeUndefined();
    expect(resolveIntlZone({ preference: "utc" })).toBe("UTC");
    expect(resolveIntlZone({ preference: "Europe/Berlin" })).toBe("Europe/Berlin");
  });
});

describe("zone math", () => {
  it("reads wall-clock parts and offsets in a named zone", () => {
    expect(zonedParts({ t: NOON, zone: "Europe/Berlin" }).hour).toBe(14);
    expect(zonedParts({ t: NOON, zone: "America/New_York" }).hour).toBe(8);
    expect(zoneOffsetMs({ t: NOON, zone: "Europe/Berlin" })).toBe(2 * HOUR);
    expect(zoneOffsetMs({ t: NOON, zone: "UTC" })).toBe(0);
  });

  it("finds the zone's midnight, also on a DST-change day", () => {
    expect(startOfZonedDay({ t: NOON, zone: "Europe/Berlin" })).toBe(
      Date.UTC(2026, 5, 14, 22, 0),
    );
    // 2026-03-29 is the spring-forward day in Berlin: midnight is still UTC+1.
    const springNoon = Date.UTC(2026, 2, 29, 12, 0);
    expect(startOfZonedDay({ t: springNoon, zone: "Europe/Berlin" })).toBe(
      Date.UTC(2026, 2, 28, 23, 0),
    );
  });
});

describe("store", () => {
  it("notifies subscribers and ignores unchanged values", () => {
    let calls = 0;
    const off = subscribeTimeZonePreference(() => {
      calls += 1;
    });
    setTimeZonePreference({ preference: "utc" });
    setTimeZonePreference({ preference: "utc" });
    expect(calls).toBe(1);
    expect(getTimeZonePreference()).toBe("utc");
    off();
    setTimeZonePreference({ preference: "local" });
    expect(calls).toBe(1);
  });
});

describe("zone-aware formatting", () => {
  it("labels and formats chart timestamps in the chosen zone", () => {
    expect(formatChartTimestamp({ t: NOON, preference: "utc" })).toBe(
      "Jun 15, 12:00 UTC",
    );
    expect(timeZoneLabel({ t: NOON, preference: "utc" })).toBe("UTC");
    expect(
      formatChartTimestamp({ t: NOON, preference: "Europe/Berlin" }),
    ).toStartWith("Jun 15, 14:00 ");
  });

  it("applies the preference to the shared formatters", () => {
    setTimeZonePreference({ preference: "Asia/Tokyo" });
    expect(formatTime(NOON)).toBe("21:00:00");
    expect(formatDateTime(NOON)).toContain("9:00");
    setTimeZonePreference({ preference: "utc" });
    expect(formatTime(NOON)).toBe("12:00:00");
  });

  it("puts time-axis ticks on round times of the chosen zone", () => {
    const ticks = timeTicks({
      from: NOON,
      to: NOON + 24 * HOUR,
      maxTicks: 5,
      preference: "Asia/Kolkata", // UTC+5:30: round local = :30 in UTC
    });
    expect(ticks.length).toBeGreaterThan(2);
    for (const tick of ticks) {
      expect(new Date(tick.t).getUTCMinutes()).toBe(30);
      expect(tick.label).toMatch(/^(\d\d:00|[A-Z][a-z]{2} \d+)$/);
    }
  });

  it("puts day ticks on zone midnights", () => {
    const ticks = timeTicks({
      from: NOON,
      to: NOON + 6 * 24 * HOUR,
      maxTicks: 8,
      preference: "America/New_York",
    });
    for (const tick of ticks) {
      expect(zonedParts({ t: tick.t, zone: "America/New_York" }).hour).toBe(0);
    }
  });
});
