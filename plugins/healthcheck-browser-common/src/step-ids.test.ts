import { describe, expect, it } from "bun:test";

import { generateStepId, slugify } from "./step-ids";
import { STEP_ID_REGEX } from "./steps";

describe("slugify", () => {
  it("normalizes text", () => {
    expect(slugify({ text: "  Sign in!  " })).toBe("sign_in");
    expect(slugify({ text: "Überprüfen & Zahlen" })).toBe("uberprufen_zahlen");
    expect(slugify({ text: "***" })).toBe("");
  });
});

describe("generateStepId", () => {
  it("makes unique valid ids", () => {
    const taken = new Set<string>();
    const a = generateStepId({ base: "click_sign_in", taken });
    const b = generateStepId({ base: "click_sign_in", taken });
    const c = generateStepId({ base: "click_sign_in", taken });
    expect([a, b, c]).toEqual(["click_sign_in", "click_sign_in_2", "click_sign_in_3"]);
  });

  it("repairs ids that are empty, numeric or too long", () => {
    const taken = new Set<string>();
    for (const base of ["", "123", "!!!", "x".repeat(200), "ünï"]) {
      const id = generateStepId({ base, taken });
      expect(STEP_ID_REGEX.test(id)).toBe(true);
    }
  });
});
