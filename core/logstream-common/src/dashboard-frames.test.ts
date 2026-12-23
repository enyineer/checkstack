import { describe, expect, test } from "bun:test";
import { patternVolumeSummaryFrame } from "./dashboard-frames";

describe("patternVolumeSummaryFrame", () => {
  test("says how many patterns are left out", () => {
    const points = ["a", "b", "c"].map((patternId) => ({
      bucketStart: new Date(0),
      patternId,
      count: 1,
    }));
    expect(patternVolumeSummaryFrame({ points, top: 2 }).notice).toBe("2 of 3 patterns shown.");
    expect(patternVolumeSummaryFrame({ points }).notice).toBeUndefined();
  });
});
