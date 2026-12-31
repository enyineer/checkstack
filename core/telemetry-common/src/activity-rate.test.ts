import { describe, expect, it } from "bun:test";
import { currentRatePerMinute } from "./activity-rate";

const now = Date.parse("2026-12-21T12:00:00Z");

describe("currentRatePerMinute", () => {
  it("keeps the stored rate while data is arriving", () => {
    expect(
      currentRatePerMinute({
        rate: 500,
        lastReceivedAt: new Date(now - 30_000),
        now,
      }),
    ).toBe(500);
  });

  it("is 0 once the stream has been silent for a while", () => {
    expect(
      currentRatePerMinute({
        rate: 124_440,
        lastReceivedAt: new Date(now - 39 * 60_000),
        now,
      }),
    ).toBe(0);
  });

  it("is 0 for a stream that never received anything", () => {
    expect(currentRatePerMinute({ rate: 10, lastReceivedAt: null, now })).toBe(0);
    expect(currentRatePerMinute({ rate: undefined, lastReceivedAt: new Date(now), now })).toBe(0);
  });
});
