import { afterEach, describe, expect, it } from "bun:test";
import { formatClockParts, setClockPreference, to12Hour, uses12Hour, usesTwelveHourClock } from "./clock";

afterEach(() => setClockPreference(undefined));

describe("formatClockParts", () => {
  it("writes a 12-hour clock without a leading zero", () => {
    expect(formatClockParts({ hour: 15, minute: 37, twelveHour: true })).toBe("3:37 PM");
    expect(formatClockParts({ hour: 0, minute: 5, twelveHour: true })).toBe("12:05 AM");
    expect(formatClockParts({ hour: 12, minute: 0, second: 9, twelveHour: true })).toBe("12:00:09 PM");
  });

  it("writes a 24-hour clock zero-padded", () => {
    expect(formatClockParts({ hour: 9, minute: 5, twelveHour: false })).toBe("09:05");
    expect(formatClockParts({ hour: 15, minute: 37, second: 4, twelveHour: false })).toBe("15:37:04");
  });

  it("follows the pinned preference, else the locale", () => {
    setClockPreference("24h");
    expect(usesTwelveHourClock()).toBe(false);
    expect(formatClockParts({ hour: 15, minute: 37 })).toBe("15:37");
    setClockPreference("12h");
    expect(formatClockParts({ hour: 15, minute: 37 })).toBe("3:37 PM");
    setClockPreference(undefined);
    expect(usesTwelveHourClock()).toBe(uses12Hour());
  });
});

describe("to12Hour", () => {
  it("maps midnight and noon to 12", () => {
    expect(to12Hour({ hour24: 0 })).toEqual({ hour12: 12, period: "AM" });
    expect(to12Hour({ hour24: 12 })).toEqual({ hour12: 12, period: "PM" });
  });
});
