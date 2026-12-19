import { describe, expect, test } from "bun:test";
import {
  addCalendarDays,
  hmToMinutes,
  isoWeekday,
  isValidTimeZone,
  parseLocalDate,
  zonedParts,
  zonedTimeToUtc,
} from "./time";

describe("zonedTimeToUtc", () => {
  test("applies the winter and the summer offset of a zone", () => {
    expect(
      zonedTimeToUtc({
        timeZone: "Europe/Berlin",
        year: 2026,
        month: 1,
        day: 15,
        hour: 9,
        minute: 0,
      }).toISOString(),
    ).toBe("2026-01-15T08:00:00.000Z");
    expect(
      zonedTimeToUtc({
        timeZone: "Europe/Berlin",
        year: 2026,
        month: 7,
        day: 15,
        hour: 9,
        minute: 0,
      }).toISOString(),
    ).toBe("2026-07-15T07:00:00.000Z");
  });

  test("UTC is the identity and negative offsets work", () => {
    expect(
      zonedTimeToUtc({
        timeZone: "UTC",
        year: 2026,
        month: 5,
        day: 1,
        hour: 0,
        minute: 30,
      }).toISOString(),
    ).toBe("2026-05-01T00:30:00.000Z");
    expect(
      zonedTimeToUtc({
        timeZone: "America/New_York",
        year: 2026,
        month: 1,
        day: 5,
        hour: 9,
        minute: 0,
      }).toISOString(),
    ).toBe("2026-01-05T14:00:00.000Z");
  });

  test("rolls day overflow into the next month", () => {
    expect(
      zonedTimeToUtc({
        timeZone: "UTC",
        year: 2026,
        month: 1,
        day: 32,
        hour: 0,
        minute: 0,
      }).toISOString(),
    ).toBe("2026-02-01T00:00:00.000Z");
  });

  test("a wall time skipped by DST still resolves to a real instant, the same every time", () => {
    const args = {
      timeZone: "Europe/Berlin",
      year: 2026,
      month: 3,
      day: 29,
      hour: 2,
      minute: 30,
    };
    const first = zonedTimeToUtc(args);
    expect(zonedTimeToUtc(args).getTime()).toBe(first.getTime());
    // The clock jumped 02:00 -> 03:00: the result is within an hour of 02:30.
    const parts = zonedParts({ at: first, timeZone: "Europe/Berlin" });
    expect([1, 3]).toContain(parts.hour);
  });

  test("an ambiguous wall time (DST overlap) resolves to one of its two instants, deterministically", () => {
    const args = {
      timeZone: "Europe/Berlin",
      year: 2026,
      month: 10,
      day: 25,
      hour: 2,
      minute: 30,
    };
    const first = zonedTimeToUtc(args);
    expect(zonedTimeToUtc(args).getTime()).toBe(first.getTime());
    expect(["2026-10-25T00:30:00.000Z", "2026-10-25T01:30:00.000Z"]).toContain(
      first.toISOString(),
    );
  });
});

describe("zonedParts", () => {
  test("reads the wall clock of a zone", () => {
    expect(
      zonedParts({
        at: new Date("2026-07-15T07:05:00Z"),
        timeZone: "Europe/Berlin",
      }),
    ).toEqual({ year: 2026, month: 7, day: 15, hour: 9, minute: 5 });
  });

  test("midnight is hour 0, never 24", () => {
    expect(
      zonedParts({
        at: new Date("2026-07-14T22:00:00Z"),
        timeZone: "Europe/Berlin",
      }).hour,
    ).toBe(0);
  });
});

describe("calendar helpers", () => {
  test("isoWeekday numbers Monday 1 and Sunday 7", () => {
    expect(isoWeekday({ year: 2026, month: 12, day: 14 })).toBe(1);
    expect(isoWeekday({ year: 2026, month: 12, day: 17 })).toBe(4);
    expect(isoWeekday({ year: 2026, month: 12, day: 20 })).toBe(7);
  });

  test("addCalendarDays crosses month and year ends", () => {
    expect(
      addCalendarDays({ year: 2026, month: 12, day: 31, days: 1 }),
    ).toEqual({
      year: 2027,
      month: 1,
      day: 1,
    });
    expect(addCalendarDays({ year: 2026, month: 3, day: 1, days: -1 })).toEqual(
      {
        year: 2026,
        month: 2,
        day: 28,
      },
    );
  });

  test("parseLocalDate and hmToMinutes reject bad input", () => {
    expect(parseLocalDate({ value: "2026-02-28" })).toEqual({
      year: 2026,
      month: 2,
      day: 28,
    });
    expect(() => parseLocalDate({ value: "2026-02-30" })).toThrow();
    expect(() => parseLocalDate({ value: "26-02-01" })).toThrow();
    expect(hmToMinutes({ value: "09:30" })).toBe(570);
    expect(() => hmToMinutes({ value: "24:00" })).toThrow();
  });

  test("isValidTimeZone", () => {
    expect(isValidTimeZone({ timeZone: "Europe/Berlin" })).toBe(true);
    expect(isValidTimeZone({ timeZone: "Mars/Olympus" })).toBe(false);
  });
});
