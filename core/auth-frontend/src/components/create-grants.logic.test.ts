import { describe, expect, it } from "bun:test";
import { createGrantChanges } from "./create-grants.logic";

describe("createGrantChanges", () => {
  it("sends only what differs from what is stored", () => {
    expect(createGrantChanges({ stored: ["a", "b"], allowed: new Set(["b", "c"]) })).toEqual([
      { objectType: "a", allowed: false },
      { objectType: "c", allowed: true },
    ]);
    expect(createGrantChanges({ stored: ["a"], allowed: new Set(["a"]) })).toEqual([]);
  });
});
