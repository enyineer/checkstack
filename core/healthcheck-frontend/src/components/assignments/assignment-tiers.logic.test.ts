import { describe, expect, it } from "bun:test";
import { clampRetention, describeRunCount } from "./assignment-editor.logic";

describe("clampRetention", () => {
  const base = { rawRetentionDays: 7, hourlyRetentionDays: 30, dailyRetentionDays: 365 };

  it("lifts the later tiers when an earlier one passes them", () => {
    expect(clampRetention({ value: base, field: "rawRetentionDays", days: 30 })).toEqual({
      rawRetentionDays: 30,
      hourlyRetentionDays: 31,
      dailyRetentionDays: 365,
    });
  });

  it("lowers the earlier tiers when a later one drops below them", () => {
    expect(
      clampRetention({
        value: { rawRetentionDays: 20, hourlyRetentionDays: 60, dailyRetentionDays: 365 },
        field: "dailyRetentionDays",
        days: 30,
      }),
    ).toEqual({ rawRetentionDays: 20, hourlyRetentionDays: 29, dailyRetentionDays: 30 });
    expect(clampRetention({ value: base, field: "hourlyRetentionDays", days: 7 })).toEqual({
      rawRetentionDays: 6,
      hourlyRetentionDays: 7,
      dailyRetentionDays: 365,
    });
  });

  it("keeps each tier inside its schema bounds", () => {
    expect(clampRetention({ value: base, field: "rawRetentionDays", days: 99 }).rawRetentionDays).toBe(30);
    expect(clampRetention({ value: base, field: "dailyRetentionDays", days: 5000 }).dailyRetentionDays).toBe(1095);
    // Hourly summaries are kept at most 90 days (the old editor offered 365, which the server rejects).
    expect(clampRetention({ value: base, field: "hourlyRetentionDays", days: 365 }).hourlyRetentionDays).toBe(90);
  });
});

describe("describeRunCount", () => {
  it("shows a count with the derived time", () => {
    expect(describeRunCount({ runs: 3, intervalSeconds: 60, mode: "consecutive" })).toBe(
      "3 failed runs in a row, about 3 min",
    );
    expect(describeRunCount({ runs: 1, intervalSeconds: 30, mode: "consecutive" })).toBe(
      "1 failed run in a row, about 30 s",
    );
    expect(describeRunCount({ runs: 5, intervalSeconds: 3600, mode: "consecutive" })).toBe(
      "5 failed runs in a row, about 5 h",
    );
    expect(describeRunCount({ runs: 3, intervalSeconds: 60, mode: "window", windowSize: 10 })).toBe(
      "3 failed runs out of the last 10",
    );
  });
});
