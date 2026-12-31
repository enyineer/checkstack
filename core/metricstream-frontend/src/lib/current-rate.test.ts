import { describe, expect, it } from "bun:test";
import { currentValuesPerMinute } from "./current-rate";

const now = Date.UTC(2026, 11, 16, 12, 0, 0);

describe("currentValuesPerMinute", () => {
  it("is the stored rate while data arrives", () => {
    const activity = { approxDatapointsPerMinute: 120, lastReceivedAt: new Date(now - 30_000) };
    expect(currentValuesPerMinute({ activity, now })).toBe(120);
  });

  it("is 0 for a stream that went quiet, not the last rate it had (DEF-10)", () => {
    const activity = { approxDatapointsPerMinute: 120, lastReceivedAt: new Date(now - 86_400_000) };
    expect(currentValuesPerMinute({ activity, now })).toBe(0);
    expect(currentValuesPerMinute({ activity: { ...activity, lastReceivedAt: null }, now })).toBe(0);
    expect(currentValuesPerMinute({ activity: undefined, now })).toBe(0);
  });
});
