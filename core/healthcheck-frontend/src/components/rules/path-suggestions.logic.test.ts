import { describe, expect, it } from "bun:test";
import { filterPathSuggestions, sampleJson, suggestJsonPaths } from "./path-suggestions.logic";

describe("suggestJsonPaths", () => {
  it("lists paths seen in a JSON text sample, shallow first, with previews", () => {
    const paths = suggestJsonPaths({
      value: JSON.stringify({ status: "ok", data: { count: 3, "odd key": null } }),
    });
    expect(paths).toEqual([
      { path: "$.status", preview: '"ok"' },
      { path: "$.data", preview: "{2 keys}" },
      { path: "$.data.count", preview: "3" },
      { path: '$.data["odd key"]', preview: "null" },
    ]);
  });

  it("adds a [*] path for lists of objects and the first items", () => {
    const paths = suggestJsonPaths({ value: { items: [{ id: 1 }, { id: 2, extra: true }, { id: 3 }, { id: 4 }] } }).map(
      (suggestion) => suggestion.path,
    );
    expect(paths).toContain("$.items[*]");
    expect(paths).toContain("$.items[*].id");
    expect(paths).toContain("$.items[*].extra");
    expect(paths).toContain("$.items[2]");
    expect(paths).not.toContain("$.items[3]");
  });

  it("returns nothing for non-JSON samples and respects the limit", () => {
    expect(suggestJsonPaths({ value: "plain text" })).toEqual([]);
    expect(suggestJsonPaths({ value: 42 })).toEqual([]);
    expect(sampleJson("{bad")).toBeUndefined();
    const wide = Object.fromEntries(Array.from({ length: 500 }, (_, index) => [`k${index}`, index]));
    expect(suggestJsonPaths({ value: wide, limit: 50 })).toHaveLength(50);
  });
});

describe("filterPathSuggestions", () => {
  const suggestions = ["$.status", "$.data", "$.data.status", "$.items[*].status"].map((path) => ({ path, preview: "" }));

  it("ranks prefix matches before contains matches and hides the exact path", () => {
    expect(filterPathSuggestions({ suggestions, query: "$.data" }).map((s) => s.path)).toEqual(["$.data.status"]);
    expect(filterPathSuggestions({ suggestions, query: "STATUS" }).map((s) => s.path)).toEqual([
      "$.status",
      "$.data.status",
      "$.items[*].status",
    ]);
  });

  it("shows the first suggestions for an empty query", () => {
    expect(filterPathSuggestions({ suggestions, query: "", limit: 2 })).toHaveLength(2);
  });
});
