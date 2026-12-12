import { describe, expect, it } from "bun:test";
import {
  describeTimeRange,
  isRelativeTimeRange,
  pickGrain,
  resolveTimeExpression,
  resolveTimeRange,
  zoomOutTimeRange,
} from "./time-range";
import { TimeExpressionSchema } from "./time-range";

const now = new Date("2026-06-01T12:00:00.000Z");

describe("resolveTimeExpression", () => {
  it("resolves now and relative offsets", () => {
    expect(resolveTimeExpression({ expr: "now", now }).toISOString()).toBe(
      "2026-06-01T12:00:00.000Z",
    );
    expect(resolveTimeExpression({ expr: "now-6h", now }).toISOString()).toBe(
      "2026-06-01T06:00:00.000Z",
    );
    expect(resolveTimeExpression({ expr: "now-2d", now }).toISOString()).toBe(
      "2026-05-30T12:00:00.000Z",
    );
    expect(resolveTimeExpression({ expr: "now-30s", now }).toISOString()).toBe(
      "2026-06-01T11:59:30.000Z",
    );
  });

  it("resolves ISO timestamps and falls back to now for garbage", () => {
    expect(
      resolveTimeExpression({ expr: "2026-01-01T00:00:00Z", now }).toISOString(),
    ).toBe("2026-01-01T00:00:00.000Z");
    expect(resolveTimeExpression({ expr: "yesterday", now }).getTime()).toBe(
      now.getTime(),
    );
  });
});

describe("resolveTimeRange", () => {
  it("swaps inverted ranges", () => {
    const r = resolveTimeRange({ range: { from: "now", to: "now-1h" }, now });
    expect(r.from.getTime()).toBeLessThan(r.to.getTime());
  });
});

describe("TimeExpressionSchema", () => {
  it("accepts relative + ISO, rejects free text", () => {
    expect(TimeExpressionSchema.safeParse("now-15m").success).toBe(true);
    expect(TimeExpressionSchema.safeParse("2026-01-01T00:00:00Z").success).toBe(true);
    expect(TimeExpressionSchema.safeParse("now-15x").success).toBe(false);
    expect(TimeExpressionSchema.safeParse("soon").success).toBe(false);
  });
});

describe("helpers", () => {
  it("describes presets and ad-hoc relative ranges", () => {
    expect(describeTimeRange({ range: { from: "now-6h", to: "now" } })).toBe(
      "Last 6 hours",
    );
    expect(describeTimeRange({ range: { from: "now-3h", to: "now" } })).toBe(
      "Last 3 hours",
    );
    expect(describeTimeRange({ range: { from: "now-1m", to: "now" } })).toBe(
      "Last 1 minute",
    );
  });

  it("detects relative ranges", () => {
    expect(isRelativeTimeRange({ range: { from: "now-1h", to: "now" } })).toBe(true);
    expect(
      isRelativeTimeRange({
        range: { from: "2026-01-01T00:00:00Z", to: "2026-01-02T00:00:00Z" },
      }),
    ).toBe(false);
  });

  it("picks minute grain for short spans and hour grain for long ones", () => {
    const short = resolveTimeRange({ range: { from: "now-6h", to: "now" }, now });
    const long = resolveTimeRange({ range: { from: "now-7d", to: "now" }, now });
    expect(pickGrain({ range: short })).toBe("minute");
    expect(pickGrain({ range: long })).toBe("hour");
  });

  it("zooms out around the center", () => {
    const r = zoomOutTimeRange({
      range: {
        from: new Date("2026-06-01T10:00:00Z"),
        to: new Date("2026-06-01T12:00:00Z"),
      },
    });
    expect(r).toEqual({
      from: "2026-06-01T09:00:00.000Z",
      to: "2026-06-01T13:00:00.000Z",
    });
  });
});
