import { describe, expect, test } from "bun:test";
import { groupDeleteDescription } from "./deleteCopy.logic";

describe("groupDeleteDescription", () => {
  test("says the systems stay", () => {
    expect(groupDeleteDescription({ name: "Payments", systemCount: 2 })).toBe(
      'Delete "Payments"? Its 2 systems stay, they just leave this group. This cannot be undone.',
    );
  });
  test("an empty group has nothing to explain", () => {
    expect(groupDeleteDescription({ name: "Empty", systemCount: 0 })).toBe(
      'Delete "Empty"? This cannot be undone.',
    );
  });
});
