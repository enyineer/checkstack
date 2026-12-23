import { describe, expect, it } from "bun:test";
import { allClearWording, coverageNote, isCompleteCoverage } from "./coverage";

const complete = { inaccessibleSources: [], failedSources: [] };

describe("coverage", () => {
  it("is complete only when no source is hidden or failed", () => {
    expect(isCompleteCoverage({ data: complete })).toBe(true);
    expect(
      isCompleteCoverage({ data: { inaccessibleSources: ["slo"], failedSources: [] } }),
    ).toBe(false);
    expect(
      isCompleteCoverage({ data: { inaccessibleSources: [], failedSources: ["slo"] } }),
    ).toBe(false);
  });

  it("names the unchecked sources by label, else humanized", () => {
    expect(coverageNote({ data: complete })).toBeNull();
    expect(
      coverageNote({
        data: {
          inaccessibleSources: ["log-stream"],
          failedSources: ["slo"],
          sourceLabels: { slo: "SLOs" },
        },
      }),
    ).toBe(
      "Not checked (not visible to you: Log stream; could not be read: SLOs). Problems there are not shown.",
    );
  });

  it("says All clear only for a complete, unfiltered result", () => {
    expect(allClearWording({ systemsCount: 3, complete: true, scope: "all" }).badge).toBe(
      "All clear",
    );
    expect(
      allClearWording({ systemsCount: 3, complete: true, scope: "visible" }),
    ).toEqual({
      badge: "No problems found",
      sentence: "All 3 systems you can see are healthy.",
    });
    expect(
      allClearWording({ systemsCount: 3, complete: false, scope: "all" }).badge,
    ).toBe("No problems found");
    expect(
      allClearWording({ systemsCount: null, complete: true, scope: "all" }).sentence,
    ).toBe("No problems found for the systems in the sources that were checked.");
  });
});
