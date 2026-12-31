import { describe, expect, it } from "bun:test";
import { logTimeParts } from "./log-time";

const now = new Date("2026-12-21T15:40:00Z");

describe("logTimeParts", () => {
  it("drops the year for the current year", () => {
    const parts = logTimeParts({
      ts: "2026-12-21T15:36:12Z",
      now,
      timeZone: "UTC",
    });
    expect(parts.date).toBe("Dec 21");
    expect(parts.time).toContain("36");
  });

  it("keeps the year for another year", () => {
    expect(
      logTimeParts({ ts: "2025-12-21T15:36:12Z", now, timeZone: "UTC" }).date,
    ).toContain("2025");
  });

  it("returns empty parts for an invalid timestamp", () => {
    expect(logTimeParts({ ts: "nope", now, timeZone: "UTC" })).toEqual({
      date: "",
      time: "",
    });
  });
});
