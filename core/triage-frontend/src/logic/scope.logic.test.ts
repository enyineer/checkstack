import { describe, expect, it } from "bun:test";
import { emptyScopeText, scopeOptions, scopeSuffix } from "./scope.logic";

const starred = { id: "navigation.starred", label: "Starred", order: 10 };
const teams = { id: "catalog.teams", label: "My teams", order: 20 };
const all = { id: "all", label: "All", order: 1000 };

describe("scopeOptions", () => {
  it("lists the scopes the server resolved, labeled by their contributors", () => {
    expect(
      scopeOptions({ availableScopes: [starred, teams, all], current: "all" }),
    ).toEqual([
      { value: "navigation.starred", label: "Starred" },
      { value: "catalog.teams", label: "My teams" },
      { value: "all", label: "All" },
    ]);
  });

  it("shows nothing before the first answer, except the current scope", () => {
    expect(scopeOptions({ availableScopes: undefined, current: undefined })).toEqual([]);
    expect(
      scopeOptions({ availableScopes: undefined, current: "catalog.teams" }).map((o) => o.value),
    ).toEqual(["catalog.teams"]);
  });

  it("keeps the current scope even when the instance no longer offers it", () => {
    expect(
      scopeOptions({ availableScopes: [all], current: "navigation.starred" }).map((o) => o.value),
    ).toEqual(["navigation.starred", "all"]);
  });
});

describe("scopeSuffix", () => {
  it("names the scope except for All", () => {
    expect(scopeSuffix({ scope: { id: "catalog.teams", label: "My teams" } })).toBe(" in My teams");
    expect(scopeSuffix({ scope: { id: "all", label: "All" } })).toBe("");
  });
});

describe("emptyScopeText", () => {
  it("uses the scope provider's own words for an empty scope", () => {
    expect(
      emptyScopeText({ scope: { emptyText: "You have not starred any systems yet." }, healthyCount: 0 }),
    ).toBe("You have not starred any systems yet.");
  });

  it("says there are no systems yet for a scope with no words, never 'healthy'", () => {
    // Regression (UX critic M2): a fresh install said "All systems healthy".
    expect(emptyScopeText({ scope: {}, healthyCount: 0 })).toBe(
      "No systems yet. Create a system to start monitoring it.",
    );
  });

  it("says nothing for a scope that has systems or an unknown count", () => {
    expect(emptyScopeText({ scope: { emptyText: "x" }, healthyCount: 3 })).toBeNull();
    expect(emptyScopeText({ scope: {}, healthyCount: null })).toBeNull();
  });
});
