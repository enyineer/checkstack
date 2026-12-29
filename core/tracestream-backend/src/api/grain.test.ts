import { describe, it, expect } from "bun:test";
import { resolveGrain, MINUTE_TIER_MAX_MS } from "./grain";

describe("resolveGrain", () => {
  const base = new Date("2026-01-01T00:00:00Z");
  const plus = (ms: number) => new Date(base.getTime() + ms);
  const boundary = base;

  it("an explicit grain wins over the window width", () => {
    expect(
      resolveGrain({ from: base, to: plus(365 * 24 * 3_600_000), explicit: "minute", boundary }),
    ).toBe("minute");
    expect(resolveGrain({ from: base, to: plus(1000), explicit: "hour", boundary })).toBe("hour");
  });

  it("picks minute for a window at or below the 48h boundary", () => {
    expect(resolveGrain({ from: base, to: plus(3_600_000), boundary })).toBe("minute");
    expect(resolveGrain({ from: base, to: plus(MINUTE_TIER_MAX_MS), boundary })).toBe("minute");
  });

  it("falls back to hour just past the boundary", () => {
    expect(resolveGrain({ from: base, to: plus(MINUTE_TIER_MAX_MS + 1), boundary })).toBe("hour");
  });

  it("uses a 48h minute-tier boundary", () => {
    expect(MINUTE_TIER_MAX_MS).toBe(48 * 3_600_000);
  });

  it("answers in hours when the minutes of the window are gone", () => {
    const from = plus(-11 * 60_000);
    expect(resolveGrain({ from, to: base, explicit: "minute", boundary })).toBe("hour");
    expect(resolveGrain({ from, to: base, boundary })).toBe("hour");
  });

  it("keeps minutes for a window that starts moments before the boundary", () => {
    expect(resolveGrain({ from: plus(-5000), to: base, explicit: "minute", boundary })).toBe("minute");
  });
});
