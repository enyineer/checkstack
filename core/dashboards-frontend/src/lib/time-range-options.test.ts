import { describe, expect, it } from "bun:test";
import { TIME_RANGE_PRESETS } from "@checkstack/dashboards-common";
import {
  parseTimeRangeKey,
  timeRangeKey,
  timeRangeOptions,
} from "./time-range-options";

describe("timeRangeKey", () => {
  it("round-trips relative and absolute ranges", () => {
    for (const range of [
      { from: "now-6h", to: "now" },
      { from: "now-3d", to: "now-1d" },
      { from: "2026-01-01T00:00:00.000Z", to: "2026-01-02T12:30:00.000Z" },
    ]) {
      expect(parseTimeRangeKey({ key: timeRangeKey({ range }) })).toEqual(range);
    }
  });

  it("falls back to the default range for a malformed key", () => {
    for (const key of [
      "now-6h|now",
      "",
      "{}",
      "[1,2]",
      JSON.stringify({ from: "a|b", to: "now" }),
    ]) {
      expect(parseTimeRangeKey({ key })).toEqual({ from: "now-6h", to: "now" });
    }
  });
});

describe("timeRangeOptions", () => {
  it("lists only the presets when the current range is one", () => {
    const options = timeRangeOptions({ current: TIME_RANGE_PRESETS[0].range });
    expect(options).toHaveLength(TIME_RANGE_PRESETS.length);
  });

  it("puts a custom range first so it stays selectable", () => {
    const custom = { from: "now-3d", to: "now-1d" };
    const [first, ...rest] = timeRangeOptions({ current: custom });
    expect(first).toEqual({ id: timeRangeKey({ range: custom }), label: "now-3d → now-1d" });
    expect(parseTimeRangeKey({ key: first.id })).toEqual(custom);
    expect(rest).toHaveLength(TIME_RANGE_PRESETS.length);
  });
});
