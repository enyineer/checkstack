import { describe, expect, it } from "bun:test";
import { removeAccessEffect, roleChangeEffect } from "./access-questions.logic";

describe("what a question about a team's access says", () => {
  it.each([
    [{ memberCount: 5, own: false }, "Its 5 members can no longer change it."],
    [{ memberCount: 1, own: false }, "Its 1 member can no longer change it."],
    [{ memberCount: undefined, own: false }, "Its members can no longer change it."],
    [
      { memberCount: 5, own: true, attached: true },
      "Its 5 members can no longer change it or what is attached to it. You will lose access too.",
    ],
  ])("names who loses what (%#)", (input, expected) => {
    expect(removeAccessEffect(input)).toBe(expected);
  });

  it.each([
    ["viewer", "Its 2 members can then see checkout-api, but not change it."],
    ["responder", "Its 2 members can then act on checkout-api, but not change it."],
    ["editor", "Its 2 members can then change checkout-api, but not share it with other teams."],
    ["owner", "Its 2 members can then change checkout-api and share it with other teams."],
  ])("says what %s means", (role, expected) => {
    expect(
      roleChangeEffect({ thing: "checkout-api", role, memberCount: 2, locksMeOut: false }),
    ).toBe(expected);
  });

  it("warns before you lock yourself out", () => {
    expect(
      roleChangeEffect({ thing: "this system", role: "viewer", memberCount: 2, locksMeOut: true }),
    ).toContain("you cannot undo it yourself");
  });
});
