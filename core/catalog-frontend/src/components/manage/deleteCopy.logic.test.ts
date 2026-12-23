import { describe, expect, test } from "bun:test";
import { groupDeleteLoses } from "./deleteCopy.logic";

describe("groupDeleteLoses", () => {
  test("says the systems stay", () => {
    expect(groupDeleteLoses({ systemCount: 2 })).toBe(
      "Its 2 systems stay, they just leave this group.",
    );
    expect(groupDeleteLoses({ systemCount: 1 })).toBe(
      "Its 1 system stays, it just leaves this group.",
    );
  });
  test("says that an empty group holds nothing", () => {
    expect(groupDeleteLoses({ systemCount: 0 })).toBe("No system is in it.");
  });
});
