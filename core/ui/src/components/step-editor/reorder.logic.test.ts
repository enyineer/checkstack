import { describe, expect, it } from "bun:test";
import {
  dragAnnouncement,
  moveAnnouncement,
  moveAvailability,
  moveItem,
} from "./reorder.logic";

describe("moveItem", () => {
  it("moves an item and does not mutate the input", () => {
    const items = ["a", "b", "c", "d"];
    expect(moveItem({ items, from: 2, to: 0 })).toEqual(["c", "a", "b", "d"]);
    expect(moveItem({ items, from: 0, to: 3 })).toEqual(["b", "c", "d", "a"]);
    expect(items).toEqual(["a", "b", "c", "d"]);
  });

  it("clamps the target and ignores an out-of-range source", () => {
    expect(moveItem({ items: ["a", "b"], from: 0, to: 9 })).toEqual(["b", "a"]);
    expect(moveItem({ items: ["a", "b"], from: 1, to: -4 })).toEqual(["b", "a"]);
    expect(moveItem({ items: ["a", "b"], from: 5, to: 0 })).toEqual(["a", "b"]);
  });
});

describe("moveAvailability", () => {
  it("disables up on the first and down on the last step", () => {
    expect(moveAvailability({ index: 0, count: 3 })).toEqual({
      canMoveUp: false,
      canMoveDown: true,
    });
    expect(moveAvailability({ index: 2, count: 3 })).toEqual({
      canMoveUp: true,
      canMoveDown: false,
    });
    expect(moveAvailability({ index: 0, count: 1 })).toEqual({
      canMoveUp: false,
      canMoveDown: false,
    });
  });
});

describe("announcements", () => {
  it("announces a move with 1-based positions", () => {
    expect(moveAnnouncement({ from: 2, to: 1, count: 5 })).toBe(
      "Step 3 moved to position 2 of 5.",
    );
    expect(moveAnnouncement({ noun: "Check", label: "Log in", from: 0, to: 1, count: 2 })).toBe(
      "Check 1 (Log in) moved to position 2 of 2.",
    );
  });

  it("announces a drag from pickup to drop", () => {
    expect(dragAnnouncement({ kind: "start", index: 0, count: 3 })).toContain(
      "Picked up Step 1 of 3",
    );
    expect(dragAnnouncement({ kind: "over", index: 0, overIndex: 2, count: 3 })).toBe(
      "Step 1 is over position 3 of 3.",
    );
    expect(dragAnnouncement({ kind: "drop", index: 0, overIndex: 2, count: 3 })).toBe(
      "Step 1 moved to position 3 of 3.",
    );
    expect(dragAnnouncement({ kind: "drop", index: 1, overIndex: 1, count: 3 })).toBe(
      "Step 2 dropped at position 2 of 3.",
    );
    expect(dragAnnouncement({ kind: "cancel", index: 1, count: 3 })).toContain(
      "back at position 2 of 3",
    );
  });
});
