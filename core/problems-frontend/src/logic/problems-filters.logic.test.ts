import { describe, expect, it } from "bun:test";
import {
  parseProblemsFilters,
  problemsCountLabel,
  withProblemsFilters,
} from "./problems-filters.logic";

describe("problems filters in the URL", () => {
  it("defaults to the open view without filters", () => {
    expect(parseProblemsFilters({ searchParams: new URLSearchParams() })).toEqual({
      view: "active",
      systemId: undefined,
      kindId: undefined,
      search: undefined,
    });
  });

  it("round-trips view, system, kind and search", () => {
    const filters = { view: "closed" as const, systemId: "s1", kindId: "k1", search: "disk full" };
    const params = withProblemsFilters({ searchParams: new URLSearchParams(), filters });
    expect(params.toString()).toBe("state=closed&system=s1&kind=k1&q=disk+full");
    expect(parseProblemsFilters({ searchParams: params })).toEqual(filters);
  });

  it("removes defaults so a plain URL stays plain and keeps unrelated params", () => {
    const params = withProblemsFilters({
      searchParams: new URLSearchParams("state=all&system=s1&x=1"),
      filters: { view: "active", systemId: undefined, kindId: undefined, search: undefined },
    });
    expect(params.toString()).toBe("x=1");
  });

  it("words the count per view", () => {
    expect(problemsCountLabel({ total: 15, view: "active" })).toBe("15 open");
    expect(problemsCountLabel({ total: 3, view: "closed" })).toBe("3 closed");
    expect(problemsCountLabel({ total: 1, view: "all" })).toBe("1 problem");
    expect(problemsCountLabel({ total: 18, view: "all" })).toBe("18 problems");
  });
});
