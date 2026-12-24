import { describe, expect, it } from "bun:test";
import { formatClockTime, formatDateTime } from "@checkstack/ui";
import {
  SNOOZE_PRESETS,
  snoozePresetLabel,
  snoozeUntil,
  snoozedUntilText,
} from "./snooze.logic";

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
      const ms = snoozeUntil({ preset, now }).getTime() - now.getTime();
      expect(ms).toBeGreaterThan(0);
      expect(ms).toBeLessThanOrEqual(7 * 24 * 3_600_000);
    }
  });
});

describe("snoozedUntilText", () => {
  const now = at(8, 14, 30);

  // Whatever clock the machine uses, the text must be the shared formatters'.
  it("says today's time, tomorrow, or the date, in the viewer's own clock", () => {
    const today = at(8, 18, 5);
    const tomorrow = at(9, 9);
    const later = at(12, 9);
    expect(snoozedUntilText({ until: today, now })).toBe(
      `Hidden until ${formatClockTime({ value: today })}`,
    );
    expect(snoozedUntilText({ until: tomorrow, now })).toBe(
      `Hidden until tomorrow, ${formatClockTime({ value: tomorrow })}`,
    );
    expect(snoozedUntilText({ until: later, now })).toBe(
      `Hidden until ${formatDateTime(later)}`,
    );
  });

  it("names the morning choice with its time", () => {
    expect(snoozePresetLabel({ preset: "tomorrow", now })).toBe(
      `Until tomorrow, ${formatClockTime({ value: at(9, 9) })}`,
    );
  });
});
