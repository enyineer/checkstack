import { describe, expect, it } from "bun:test";
import {
  emptyScopeText,
  scopeOptions,
  scopeSuffix,
} from "./scope.logic";

describe("scopeOptions", () => {
  it("lists all scopes in order while availability is unknown", () => {
    expect(
      scopeOptions({ availableScopes: undefined, current: undefined }).map(
        (o) => o.label,
      ),
    ).toEqual(["Starred", "My teams", "All"]);
  });

  it("offers only the scopes the instance resolves, plus the current one", () => {
    expect(
      scopeOptions({ availableScopes: ["teams", "all"], current: "all" }).map(
        (o) => o.value,
      ),
    ).toEqual(["teams", "all"]);
    expect(
      scopeOptions({ availableScopes: ["all"], current: "starred" }).map(
        (o) => o.value,
      ),
    ).toEqual(["starred", "all"]);
  });
});

describe("scopeSuffix", () => {
  it("names the scope except for All", () => {
    expect(scopeSuffix({ scope: "teams" })).toBe(" in My teams");
    expect(scopeSuffix({ scope: "starred" })).toBe(" in Starred");
    expect(scopeSuffix({ scope: "all" })).toBe("");
  });
});

describe("emptyScopeText", () => {
  it("explains an empty Starred and an empty My teams", () => {
    expect(emptyScopeText({ scope: "starred", healthyCount: 0 })).toContain("starred");
    expect(emptyScopeText({ scope: "teams", healthyCount: 0 })).toContain("My teams is empty");
  });

  it("says there are no systems yet for an empty All, never 'healthy'", () => {
    // Regression (UX critic M2): a fresh install said "All systems healthy".
    expect(emptyScopeText({ scope: "all", healthyCount: 0 })).toBe(
      "No systems yet. Add a system to start monitoring it.",
    );
  });

  it("says nothing for a scope that has systems or an unknown count", () => {
    expect(emptyScopeText({ scope: "teams", healthyCount: 3 })).toBeNull();
    expect(emptyScopeText({ scope: "all", healthyCount: null })).toBeNull();
  });
});
