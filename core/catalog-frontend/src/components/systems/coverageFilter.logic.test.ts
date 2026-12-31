import { describe, expect, it } from "bun:test";
import {
  coverageGapCopy,
  filterSystemsByIds,
  parseCoverageFilter,
  withoutCoverageFilter,
} from "./coverageFilter.logic";

describe("parseCoverageFilter", () => {
  it("reads the gap, scope and environment from the link Home builds", () => {
    expect(
      parseCoverageFilter({
        params: new URLSearchParams("coverage=catalog.no-owner&scope=catalog.teams&environment=prod"),
      }),
    ).toEqual({ gapId: "catalog.no-owner", scope: "catalog.teams", environmentId: "prod" });
  });

  it("has no filter without a coverage param", () => {
    expect(parseCoverageFilter({ params: new URLSearchParams("view=grouped") })).toBeUndefined();
    expect(parseCoverageFilter({ params: new URLSearchParams("coverage=") })).toBeUndefined();
  });

  it("ignores an empty scope instead of guessing one (the server resolves any other id)", () => {
    expect(parseCoverageFilter({ params: new URLSearchParams("coverage=healthcheck.no-checks&scope=") })).toEqual({
      gapId: "healthcheck.no-checks",
      scope: undefined,
      environmentId: undefined,
    });
  });
});

describe("withoutCoverageFilter", () => {
  it("removes the filter with its scope and environment and keeps the rest", () => {
    const next = withoutCoverageFilter({
      params: new URLSearchParams("coverage=catalog.no-owner&scope=all&environment=e1&view=grouped&preview=s1"),
    });
    expect(next.toString()).toBe("view=grouped&preview=s1");
  });

  it("does not mutate its input", () => {
    const params = new URLSearchParams("coverage=catalog.no-owner");
    withoutCoverageFilter({ params });
    expect(params.get("coverage")).toBe("catalog.no-owner");
  });
});

describe("coverageGapCopy", () => {
  it("words the three platform gaps with a chip and a fix", () => {
    expect(coverageGapCopy({ gapId: "catalog.no-owner" }).chip).toBe("Without owning team");
    expect(coverageGapCopy({ gapId: "catalog.no-owner" }).explanation).toContain("Access tab");
    expect(coverageGapCopy({ gapId: "healthcheck.no-checks" }).chip).toBe("Without checks");
    expect(coverageGapCopy({ gapId: "healthcheck.no-checks" }).explanation).toContain("Checks tab");
    expect(coverageGapCopy({ gapId: "notification.no-alert-route" }).chip).toBe("Without alert route");
  });

  it("falls back to a label made from the id for a gap another plugin contributes", () => {
    const copy = coverageGapCopy({ gapId: "no-runbook" });
    expect(copy.chip).toBe("No runbook");
    expect(copy.explanation.length).toBeGreaterThan(0);
  });
});

describe("filterSystemsByIds", () => {
  it("keeps exactly the listed systems, in their order", () => {
    const systems = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(filterSystemsByIds({ systems, ids: ["c", "a", "zzz"] })).toEqual([{ id: "a" }, { id: "c" }]);
  });

  it("an empty list keeps nothing", () => {
    expect(filterSystemsByIds({ systems: [{ id: "a" }], ids: [] })).toEqual([]);
  });
});
