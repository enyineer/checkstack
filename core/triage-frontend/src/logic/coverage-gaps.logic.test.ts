import { describe, expect, it } from "bun:test";
import { coverageGapsSummary } from "./coverage-gaps.logic";

describe("coverageGapsSummary", () => {
  it("joins the gaps with their counts", () => {
    expect(
      coverageGapsSummary({
        items: [
          { count: 2, label: "without owner" },
          { count: 1, label: "without checks" },
        ],
        partial: false,
      }),
    ).toBe("2 without owner · 1 without checks");
  });

  it("says when the answer may be missing a gap", () => {
    expect(
      coverageGapsSummary({ items: [{ count: 1200, label: "without owner" }], partial: true }),
    ).toBe("1,200 without owner · some could not be counted");
    expect(coverageGapsSummary({ items: [], partial: true })).toBe("some could not be counted");
  });
});
