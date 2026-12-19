import { describe, expect, it } from "bun:test";
import { problemsTabState, systemProblemCountsInput } from "./problems-tab.logic";

describe("system Problems tab", () => {
  it("filters by the page's environment only when one is picked", () => {
    expect(systemProblemCountsInput({ systemId: "s1", environmentId: null })).toEqual({
      systemIds: ["s1"],
    });
    expect(systemProblemCountsInput({ systemId: "s1", environmentId: "prod" })).toEqual({
      systemIds: ["s1"],
      environmentId: "prod",
    });
  });

  it("is hidden with nothing open and badges every open problem in red", () => {
    expect(problemsTabState({ counts: undefined, loading: true })).toEqual({
      visible: false,
      count: 0,
      problemCount: 0,
      loading: true,
    });
    expect(
      problemsTabState({
        counts: { open: 1, recovering: 1, flapping: 1, total: 3 },
        loading: false,
      }),
    ).toEqual({ visible: true, count: 3, problemCount: 3, loading: false });
  });
});
