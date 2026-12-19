import { describe, expect, it } from "bun:test";
import { commitNumber, numberToDraft } from "./NumberInput.logic";

describe("commitNumber", () => {
  it("commits a typed number", () => {
    expect(commitNumber({ draft: "42", current: 1 })).toEqual({ kind: "commit", value: 42 });
  });

  it("accepts a decimal comma", () => {
    expect(commitNumber({ draft: "1,5", current: 1 })).toEqual({ kind: "commit", value: 1.5 });
  });

  it("clamps to min and max", () => {
    expect(commitNumber({ draft: "0", current: 5, min: 1 })).toEqual({ kind: "commit", value: 1 });
    expect(commitNumber({ draft: "900", current: 5, max: 500 })).toEqual({ kind: "commit", value: 500 });
  });

  it("rounds integer fields", () => {
    expect(commitNumber({ draft: "2.6", current: 1, integer: true })).toEqual({ kind: "commit", value: 3 });
  });

  it("clears an optional field when blank", () => {
    expect(commitNumber({ draft: "  ", current: 5, optional: true })).toEqual({
      kind: "commit",
      value: undefined,
    });
  });

  it("reverts a required field left blank", () => {
    expect(commitNumber({ draft: "", current: 5 })).toEqual({ kind: "revert" });
  });

  it("reverts text that is not a number", () => {
    expect(commitNumber({ draft: "abc", current: 5 })).toEqual({ kind: "revert" });
  });
});

describe("numberToDraft", () => {
  it("shows nothing for an unset value", () => {
    expect(numberToDraft(undefined)).toBe("");
    expect(numberToDraft(3)).toBe("3");
  });
});
