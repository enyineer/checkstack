import { describe, expect, it } from "bun:test";
import {
  DEFAULT_CHANNEL_PREFS,
  DEFAULT_QUIET_HOURS,
  decideDelivery,
  hmToMinutes,
  isValidTimeZone,
  isWithinQuietHours,
  nextDailyBoundary,
  nextHourBoundary,
  quietHoursEnd,
  zonedTimeToUtc,
  type QuietHoursSettings,
} from "./delivery-schedule";

const berlinNights: QuietHoursSettings = {
  ...DEFAULT_QUIET_HOURS,
  timeZone: "Europe/Berlin",
  quietHoursEnabled: true,
  quietStart: "22:00",
  quietEnd: "07:00",
};

describe("time helpers", () => {
  it("validates HH:MM and zones", () => {
    expect(hmToMinutes({ value: "07:05" })).toBe(425);
    expect(() => hmToMinutes({ value: "24:00" })).toThrow();
    expect(() => hmToMinutes({ value: "7:00" })).toThrow();
    expect(hmToMinutes({ value: "22:30" })).toBe(1350);
    expect(() => hmToMinutes({ value: "nope" })).toThrow();
    expect(isValidTimeZone({ timeZone: "Europe/Berlin" })).toBe(true);
    expect(isValidTimeZone({ timeZone: "Mars/Olympus" })).toBe(false);
  });

  it("converts local wall time to UTC across DST", () => {
    // CET (UTC+1) in winter, CEST (UTC+2) in summer.
    expect(
      zonedTimeToUtc({ timeZone: "Europe/Berlin", year: 2026, month: 1, day: 15, hour: 7, minute: 0 }).toISOString(),
    ).toBe("2026-01-15T06:00:00.000Z");
    expect(
      zonedTimeToUtc({ timeZone: "Europe/Berlin", year: 2026, month: 7, day: 15, hour: 7, minute: 0 }).toISOString(),
    ).toBe("2026-07-15T05:00:00.000Z");
    // Day overflow rolls into the next month.
    expect(
      zonedTimeToUtc({ timeZone: "UTC", year: 2026, month: 1, day: 32, hour: 0, minute: 0 }).toISOString(),
    ).toBe("2026-02-01T00:00:00.000Z");
  });
});

describe("quiet window", () => {
  it("spans midnight in the user's zone", () => {
    // 21:30Z = 22:30 Berlin (winter): inside. 20:30Z = 21:30: outside.
    expect(isWithinQuietHours({ at: new Date("2026-01-15T21:30:00Z"), settings: berlinNights })).toBe(true);
    expect(isWithinQuietHours({ at: new Date("2026-01-15T20:30:00Z"), settings: berlinNights })).toBe(false);
    // 05:59Z = 06:59 Berlin inside, 06:00Z = 07:00 outside (end exclusive).
    expect(isWithinQuietHours({ at: new Date("2026-01-16T05:59:00Z"), settings: berlinNights })).toBe(true);
    expect(isWithinQuietHours({ at: new Date("2026-01-16T06:00:00Z"), settings: berlinNights })).toBe(false);
  });

  it("supports a same-day window and ignores a disabled or empty one", () => {
    const afternoon = { ...berlinNights, quietStart: "13:00", quietEnd: "15:00" };
    expect(isWithinQuietHours({ at: new Date("2026-01-15T12:30:00Z"), settings: afternoon })).toBe(true);
    expect(isWithinQuietHours({ at: new Date("2026-01-15T14:30:00Z"), settings: afternoon })).toBe(false);
    expect(isWithinQuietHours({ at: new Date("2026-01-15T21:30:00Z"), settings: { ...berlinNights, quietHoursEnabled: false } })).toBe(false);
    expect(isWithinQuietHours({ at: new Date("2026-01-15T21:30:00Z"), settings: { ...berlinNights, quietEnd: "22:00" } })).toBe(false);
  });

  it("ends at the next local quietEnd, today or tomorrow", () => {
    // Before midnight: the end is tomorrow 07:00 Berlin = 06:00Z.
    expect(quietHoursEnd({ at: new Date("2026-01-15T21:30:00Z"), settings: berlinNights }).toISOString()).toBe("2026-01-16T06:00:00.000Z");
    // After midnight: the end is today 07:00 Berlin.
    expect(quietHoursEnd({ at: new Date("2026-01-16T02:00:00Z"), settings: berlinNights }).toISOString()).toBe("2026-01-16T06:00:00.000Z");
    // Outside the window the instant is returned unchanged.
    const outside = new Date("2026-01-15T12:00:00Z");
    expect(quietHoursEnd({ at: outside, settings: berlinNights })).toBe(outside);
  });

  it("follows DST: the same local end maps to a different UTC instant", () => {
    expect(quietHoursEnd({ at: new Date("2026-07-15T21:30:00Z"), settings: berlinNights }).toISOString()).toBe("2026-07-16T05:00:00.000Z");
  });
});

describe("boundaries", () => {
  it("hourly is the next full hour, strictly after now", () => {
    expect(nextHourBoundary({ at: new Date("2026-01-15T10:20:00Z") }).toISOString()).toBe("2026-01-15T11:00:00.000Z");
    expect(nextHourBoundary({ at: new Date("2026-01-15T11:00:00Z") }).toISOString()).toBe("2026-01-15T12:00:00.000Z");
  });

  it("daily is the next local dailyAt", () => {
    // 09:00 Berlin = 08:00Z. At 07:00Z it is still today, at 09:00Z tomorrow.
    expect(nextDailyBoundary({ at: new Date("2026-01-15T07:00:00Z"), timeZone: "Europe/Berlin", dailyAt: "09:00" }).toISOString()).toBe("2026-01-15T08:00:00.000Z");
    expect(nextDailyBoundary({ at: new Date("2026-01-15T09:00:00Z"), timeZone: "Europe/Berlin", dailyAt: "09:00" }).toISOString()).toBe("2026-01-16T08:00:00.000Z");
  });
});

describe("decideDelivery", () => {
  const instant = DEFAULT_CHANNEL_PREFS;
  const at = (iso: string) => new Date(iso);

  it("sends instantly outside quiet hours and with quiet hours off", () => {
    expect(decideDelivery({ now: at("2026-01-15T12:00:00Z"), importance: "info", quiet: berlinNights, channel: instant })).toEqual({ kind: "send" });
    expect(decideDelivery({ now: at("2026-01-15T21:30:00Z"), importance: "info", quiet: DEFAULT_QUIET_HOURS, channel: instant })).toEqual({ kind: "send" });
  });

  it("holds an instant channel inside quiet hours until they end", () => {
    const decision = decideDelivery({ now: at("2026-01-15T21:30:00Z"), importance: "warning", quiet: berlinNights, channel: instant });
    expect(decision).toEqual({ kind: "hold", heldBy: "quiet-hours", releaseAt: at("2026-01-16T06:00:00Z") });
  });

  it("lets critical bypass unless the user turned the bypass off", () => {
    const now = at("2026-01-15T21:30:00Z");
    expect(decideDelivery({ now, importance: "critical", quiet: berlinNights, channel: instant })).toEqual({ kind: "send" });
    const strict = { ...berlinNights, criticalBypass: false };
    expect(decideDelivery({ now, importance: "critical", quiet: strict, channel: instant }).kind).toBe("hold");
  });

  it("a channel that opts out of quiet hours is never held by them", () => {
    expect(decideDelivery({ now: at("2026-01-15T21:30:00Z"), importance: "info", quiet: berlinNights, channel: { ...instant, respectQuietHours: false } })).toEqual({ kind: "send" });
  });

  it("holds a periodic channel until its next boundary", () => {
    expect(decideDelivery({ now: at("2026-01-15T10:20:00Z"), importance: "info", quiet: DEFAULT_QUIET_HOURS, channel: { ...instant, mode: "hourly" } })).toEqual({ kind: "hold", heldBy: "hourly", releaseAt: at("2026-01-15T11:00:00Z") });
    expect(decideDelivery({ now: at("2026-01-15T10:20:00Z"), importance: "info", quiet: { ...DEFAULT_QUIET_HOURS, timeZone: "Europe/Berlin" }, channel: { ...instant, mode: "daily", dailyAt: "09:00" } })).toEqual({ kind: "hold", heldBy: "daily", releaseAt: at("2026-01-16T08:00:00Z") });
  });

  it("moves a periodic digest that would land inside quiet hours to their end", () => {
    // Daily at 23:00 Berlin is inside 22:00-07:00, so it goes out at 07:00.
    const decision = decideDelivery({ now: at("2026-01-15T12:00:00Z"), importance: "info", quiet: berlinNights, channel: { ...instant, mode: "daily", dailyAt: "23:00" } });
    expect(decision).toEqual({ kind: "hold", heldBy: "daily", releaseAt: at("2026-01-16T06:00:00Z") });
    // ...unless the channel opts out of quiet hours.
    const optOut = decideDelivery({ now: at("2026-01-15T12:00:00Z"), importance: "info", quiet: berlinNights, channel: { ...instant, mode: "daily", dailyAt: "23:00", respectQuietHours: false } });
    expect(optOut).toEqual({ kind: "hold", heldBy: "daily", releaseAt: at("2026-01-15T22:00:00Z") });
  });

  it("critical also bypasses a periodic digest", () => {
    expect(decideDelivery({ now: at("2026-01-15T10:20:00Z"), importance: "critical", quiet: DEFAULT_QUIET_HOURS, channel: { ...instant, mode: "hourly" } })).toEqual({ kind: "send" });
  });
});

describe("decideDelivery: page urgency matrix (guard)", () => {
  const NIGHT_AT = new Date("2026-03-02T03:00:00Z");
  const NOON_AT = new Date("2026-03-02T11:00:00Z");
  const modes = ["instant", "hourly", "daily"] as const;
  const importances = ["info", "warning", "critical"] as const;
  const bools = [true, false] as const;

  for (const mode of modes) {
    for (const at of [NIGHT_AT, NOON_AT]) {
      for (const criticalBypass of bools) {
        for (const quietHoursEnabled of bools) {
          for (const respectQuietHours of bools) {
            for (const importance of importances) {
              const quiet = {
                ...DEFAULT_QUIET_HOURS,
                timeZone: "Europe/Berlin",
                quietHoursEnabled,
                criticalBypass,
              };
              const channel = {
                ...DEFAULT_CHANNEL_PREFS,
                mode,
                respectQuietHours,
              };
              const label = `${mode} ${at.toISOString()} bypass=${criticalBypass} quiet=${quietHoursEnabled} respect=${respectQuietHours} ${importance}`;
              it(`page is always sent: ${label}`, () => {
                expect(
                  decideDelivery({ now: at, importance, urgency: "page", quiet, channel }),
                ).toEqual({ kind: "send" });
              });
              it(`non-page never bypasses beyond the existing rules: ${label}`, () => {
                const normal = decideDelivery({ now: at, importance, quiet, channel });
                const explicit = decideDelivery({ now: at, importance, urgency: "normal", quiet, channel });
                expect(explicit).toEqual(normal);
                // Without critical bypass, a periodic channel always holds.
                if (mode !== "instant" && !(importance === "critical" && criticalBypass)) {
                  expect(normal.kind).toBe("hold");
                }
                // Inside an honoured quiet window a non-bypassing message is held.
                if (
                  mode === "instant" &&
                  at === NIGHT_AT &&
                  quietHoursEnabled &&
                  respectQuietHours &&
                  !(importance === "critical" && criticalBypass)
                ) {
                  expect(normal.kind).toBe("hold");
                }
              });
            }
          }
        }
      }
    }
  }
});
