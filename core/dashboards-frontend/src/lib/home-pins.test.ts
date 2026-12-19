import { describe, expect, it } from "bun:test";
import { HOME_MAX_PINS } from "@checkstack/dashboards-common";
import { addPins, canAddPins, movePin, removePin } from "./home-pins";

describe("home pin edits", () => {
  it("appends new pins once, in the picked order", () => {
    expect(addPins({ ids: ["a"], add: ["b", "a", "c"] })).toEqual(["a", "b", "c"]);
  });

  it("never exceeds the cap", () => {
    const many = Array.from({ length: HOME_MAX_PINS + 3 }, (_, i) => `d${i}`);
    expect(addPins({ ids: [], add: many })).toHaveLength(HOME_MAX_PINS);
    expect(canAddPins({ ids: many.slice(0, HOME_MAX_PINS) })).toBe(false);
    expect(canAddPins({ ids: [] })).toBe(true);
  });

  it("removes one pin", () => {
    expect(removePin({ ids: ["a", "b", "c"], id: "b" })).toEqual(["a", "c"]);
  });

  it("moves a pin up and down, and not past the ends", () => {
    expect(movePin({ ids: ["a", "b", "c"], id: "c", delta: -1 })).toEqual(["a", "c", "b"]);
    expect(movePin({ ids: ["a", "b", "c"], id: "a", delta: 1 })).toEqual(["b", "a", "c"]);
    expect(movePin({ ids: ["a", "b"], id: "a", delta: -1 })).toEqual(["a", "b"]);
    expect(movePin({ ids: ["a", "b"], id: "b", delta: 1 })).toEqual(["a", "b"]);
    expect(movePin({ ids: ["a"], id: "x", delta: 1 })).toEqual(["a"]);
  });
});
