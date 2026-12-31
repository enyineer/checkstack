import { describe, expect, it } from "bun:test";
import { rememberNames, resolveRememberedSystems } from "./systemPicker.logic";

describe("rememberNames", () => {
  it("keeps earlier names and adds the new page's", () => {
    const first = rememberNames({
      known: new Map(),
      systems: [{ id: "a", name: "Alpha" }],
    });
    const next = rememberNames({ known: first, systems: [{ id: "b", name: "Beta" }] });
    expect([...next.entries()]).toEqual([
      ["a", "Alpha"],
      ["b", "Beta"],
    ]);
    expect(first.has("b")).toBe(false);
  });
});

describe("resolveRememberedSystems", () => {
  it("names the systems a search listed and shows the rest by id", () => {
    expect(
      resolveRememberedSystems({ ids: ["a", "z"], names: new Map([["a", "Alpha"]]) }),
    ).toEqual([
      { id: "a", name: "Alpha", accessible: true },
      { id: "z", name: null, accessible: true },
    ]);
  });
});
