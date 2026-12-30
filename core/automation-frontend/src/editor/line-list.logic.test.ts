import { describe, expect, it } from "bun:test";
import { lineListText, linesOf } from "./line-list.logic";

describe("a list edited as lines", () => {
  it("keeps the line break that starts the next entry", () => {
    const draft = "sys-1\n";
    expect(linesOf({ text: draft })).toEqual(["sys-1"]);
    expect(lineListText({ draft, lines: linesOf({ text: draft }) })).toBe(draft);
  });

  it("shows the list when it changed from outside", () => {
    expect(lineListText({ draft: "sys-1\n", lines: ["sys-2"] })).toBe("sys-2");
    expect(lineListText({ draft: undefined, lines: ["a", "b"] })).toBe("a\nb");
  });
});
