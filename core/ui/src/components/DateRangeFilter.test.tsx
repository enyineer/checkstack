import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { TIME_RANGE_PRESETS } from "@checkstack/common";
import {
  DateRangeFilter,
  DateRangePreset,
  detectPreset,
  getPresetRange,
  PRESETS,
} from "./DateRangeFilter";

afterEach(() => cleanup());

describe("DateRangeFilter", () => {
  it("offers the ranges of the top bar in the same words, plus Custom", () => {
    expect(PRESETS.map((preset) => preset.label)).toEqual([
      ...TIME_RANGE_PRESETS.map((preset) => preset.label),
      "Custom",
    ]);
  });

  it("recognizes every range it offers", () => {
    for (const { short } of TIME_RANGE_PRESETS) {
      expect(detectPreset(getPresetRange(short))).toBe(short);
    }
    for (const id of [DateRangePreset.Last24Hours, DateRangePreset.Last30Days]) {
      expect(detectPreset(getPresetRange(id))).toBe(id);
    }
  });

  it("does not call a range that ended in the past 'Last 7 days'", () => {
    const { startDate } = getPresetRange("7d");
    const endDate = new Date(startDate.getTime() + 24 * 60 * 60 * 1000);
    expect(detectPreset({ startDate, endDate })).toBe(DateRangePreset.Custom);
  });

  it("says the whole range, on a phone too", () => {
    const { getByRole } = render(
      <DateRangeFilter value={getPresetRange("24h")} onValueChange={() => {}} />,
    );
    expect(getByRole("combobox", { name: "Time range" }).textContent).toBe("Last 24 hours");
  });
});
