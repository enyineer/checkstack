import { describe, expect, it } from "bun:test";
import { SNOOZE_PRESETS, snoozeUntil, snoozedUntilText } from "./snooze.logic";

// Local-time fixtures: built from calendar fields so the test passes in any TZ.
const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 11, day, hour, minute, 0, 0);

describe("snoozeUntil", () => {
  const now = at(8, 14, 30);

  it("adds 1, 4 and 24 hours", () => {
    expect(snoozeUntil({ preset: "1h", now }).getTime() - now.getTime()).toBe(
      3_600_000,
    );
    expect(snoozeUntil({ preset: "4h", now }).getTime() - now.getTime()).toBe(
      4 * 3_600_000,
    );
    expect(snoozeUntil({ preset: "24h", now }).getTime() - now.getTime()).toBe(
      24 * 3_600_000,
    );
  });

  it("ends 'tomorrow' at 09:00 local time on the next calendar day", () => {
    expect(snoozeUntil({ preset: "tomorrow", now })).toEqual(at(9, 9));
    // Just after midnight it is still the NEXT day, not the same morning.
    expect(snoozeUntil({ preset: "tomorrow", now: at(9, 0, 5) })).toEqual(
      at(10, 9),
    );
  });

  it("rolls over month ends", () => {
    const lastDay = new Date(2026, 11, 31, 22, 0);
    expect(snoozeUntil({ preset: "tomorrow", now: lastDay })).toEqual(
      new Date(2027, 0, 1, 9, 0),
    );
  });

  it("keeps every preset within the backend's 7-day cap", () => {
    for (const preset of SNOOZE_PRESETS) {
      const ms = snoozeUntil({ preset: preset.id, now }).getTime() - now.getTime();
      expect(ms).toBeGreaterThan(0);
      expect(ms).toBeLessThanOrEqual(7 * 24 * 3_600_000);
    }
  });
});

describe("snoozedUntilText", () => {
  const now = at(8, 14, 30);

  it("says today's clock time, tomorrow, or the date", () => {
    expect(snoozedUntilText({ until: at(8, 18, 5), now })).toBe(
      "Snoozed until 18:05",
    );
    expect(snoozedUntilText({ until: at(9, 9), now })).toBe(
      "Snoozed until tomorrow 09:00",
    );
    expect(snoozedUntilText({ until: at(12, 9), now })).toBe(
      "Snoozed until 12 Dec 09:00",
    );
  });
});
