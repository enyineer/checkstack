import { describe, expect, test } from "bun:test";

import { THIN_SPACE, tightenSpaces } from "./spacing";

describe("tightenSpaces", () => {
  test("narrows the gap between a number and its unit", () => {
    expect(tightenSpaces("6 s")).toBe(`6${THIN_SPACE}s`);
    expect(tightenSpaces("2 h 5 min")).toBe(
      `2${THIN_SPACE}h${THIN_SPACE}5${THIN_SPACE}min`,
    );
  });

  test("handles the narrow no-break space Intl puts before AM/PM", () => {
    expect(tightenSpaces("04:21 PM")).toBe(`04:21${THIN_SPACE}PM`);
    expect(tightenSpaces("04:21 PM")).toBe(`04:21${THIN_SPACE}PM`);
  });

  test("leaves text without spaces untouched", () => {
    expect(tightenSpaces("14:22:05")).toBe("14:22:05");
  });
});
