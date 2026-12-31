import { describe, expect, it } from "bun:test";
import { buildLevelOptions, isImpliedLevel } from "./UsageLevelCards";

describe("usage level cards", () => {
  const options = buildLevelOptions({ includeOff: true });
  const byLevel = (level: string) => options.find((option) => option.level === level);

  it("marks the lower levels a choice includes, never the choice or higher ones", () => {
    // Regression (UX critic M4): "Feature usage includes basic" left Basic
    // looking unchosen, so nobody could tell what they agreed to share.
    const usage = byLevel("usage");
    const implied = options
      .filter((option) => isImpliedLevel({ option, selected: usage }))
      .map((option) => option.level);
    expect(implied).toEqual(["basic"]);
  });

  it("implies nothing for Off, Basic or no choice", () => {
    for (const level of ["off", "basic"]) {
      const selected = byLevel(level);
      expect(options.filter((option) => isImpliedLevel({ option, selected }))).toEqual([]);
    }
    expect(options.filter((option) => isImpliedLevel({ option, selected: undefined }))).toEqual(
      [],
    );
  });

  it("Errors includes both lower levels", () => {
    const errors = byLevel("errors");
    expect(
      options.filter((option) => isImpliedLevel({ option, selected: errors })).map((o) => o.level),
    ).toEqual(["basic", "usage"]);
  });
});
