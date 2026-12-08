import { describe, expect, it } from "bun:test";
import { mergePaletteResults } from "./palette-results.logic";

const sources = { slot: ["recent"], pages: ["page"], backend: ["entity"] };

describe("mergePaletteResults", () => {
  it("leads with the slot rows (Recent) while the query is empty", () => {
    expect(mergePaletteResults({ query: "", ...sources })).toEqual([
      "recent",
      "page",
      "entity",
    ]);
    expect(mergePaletteResults({ query: "   ", ...sources })).toEqual([
      "recent",
      "page",
      "entity",
    ]);
  });

  it("puts pages first once the user types", () => {
    expect(mergePaletteResults({ query: "che", ...sources })).toEqual([
      "page",
      "recent",
      "entity",
    ]);
  });
});
