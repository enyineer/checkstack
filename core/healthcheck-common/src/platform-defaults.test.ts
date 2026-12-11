import { describe, expect, it } from "bun:test";
import { builtInHealthCheckDefaults, describeRetention } from "./platform-defaults";

describe("describeRetention", () => {
  it("names each tier in days", () => {
    expect(
      describeRetention({
        retention: { rawRetentionDays: 1, hourlyRetentionDays: 30, dailyRetentionDays: 365 },
      }),
    ).toBe("Every run for 1 day, hourly summaries for 30 days, daily summaries for 365 days");
  });
});

describe("builtInHealthCheckDefaults", () => {
  it("states the built-in thresholds (2/5) and retention (7/30/365) and where to change them", () => {
    // Regression: the editor referred to these platform defaults, but no page
    // showed or explained them.
    const lines = builtInHealthCheckDefaults();
    expect(lines.map((line) => [line.id, line.value])).toEqual([
      ["thresholds", "Degraded after 2 failed runs in a row; Unhealthy after 5"],
      ["retention", "Every run for 7 days, hourly summaries for 30 days, daily summaries for 365 days"],
    ]);
    for (const line of lines) expect(line.whereToChange).toContain("check editor");
  });
});
