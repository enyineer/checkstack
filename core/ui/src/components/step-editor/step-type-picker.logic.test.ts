import { describe, expect, it } from "bun:test";
import {
  displayOrderOf,
  groupStepTypeOptions,
  matchesStepTypeQuery,
  moveHighlight,
  settleHighlight,
} from "./step-type-picker.logic";

const options = [
  { id: "a", label: "Request", category: "HTTP", keywords: ["fetch", "curl"] },
  { id: "b", label: "Click", category: "Browser", description: "Click an element" },
  { id: "c", label: "Extract", category: "HTTP" },
];

describe("matchesStepTypeQuery", () => {
  it("matches label, description, category and keywords, ignoring case", () => {
    const [request, click] = options;
    expect(matchesStepTypeQuery({ option: request!, query: "REQ" })).toBe(true);
    expect(matchesStepTypeQuery({ option: request!, query: "curl" })).toBe(true);
    expect(matchesStepTypeQuery({ option: click!, query: "element" })).toBe(true);
    expect(matchesStepTypeQuery({ option: click!, query: "browser" })).toBe(true);
    expect(matchesStepTypeQuery({ option: click!, query: "nope" })).toBe(false);
  });

  it("treats a blank query as match-all", () => {
    expect(matchesStepTypeQuery({ option: options[0]!, query: "   " })).toBe(true);
  });
});

describe("grouping", () => {
  it("groups by category in order of first appearance", () => {
    expect(groupStepTypeOptions(options).map((g) => g.category)).toEqual([
      "HTTP",
      "Browser",
    ]);
    expect(displayOrderOf(options).map((o) => o.id)).toEqual(["a", "c", "b"]);
  });
});

describe("highlight", () => {
  const ids = ["a", "b", "c"];

  it("wraps in both directions", () => {
    expect(moveHighlight({ ids, current: "a", delta: 1 })).toBe("b");
    expect(moveHighlight({ ids, current: "c", delta: 1 })).toBe("a");
    expect(moveHighlight({ ids, current: "a", delta: -1 })).toBe("c");
  });

  it("starts from an end when nothing valid is highlighted", () => {
    expect(moveHighlight({ ids, current: undefined, delta: 1 })).toBe("a");
    expect(moveHighlight({ ids, current: "gone", delta: -1 })).toBe("c");
    expect(moveHighlight({ ids: [], current: undefined, delta: 1 })).toBeUndefined();
  });

  it("keeps a visible highlight and falls back to the first", () => {
    expect(settleHighlight({ ids, current: "b" })).toBe("b");
    expect(settleHighlight({ ids, current: "gone" })).toBe("a");
    expect(settleHighlight({ ids: [], current: "a" })).toBeUndefined();
  });
});
