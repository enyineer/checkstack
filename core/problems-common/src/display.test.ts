import { describe, expect, it } from "bun:test";
import { plainProblemSummary, problemOpenedVerb } from "./display";

describe("problemOpenedVerb", () => {
  it("says first seen for a backfilled problem and opened otherwise", () => {
    expect(problemOpenedVerb({ problem: { backfilled: true } })).toBe("first seen");
    expect(problemOpenedVerb({ problem: { backfilled: false } })).toBe("opened");
    expect(problemOpenedVerb({ problem: {} })).toBe("opened");
  });
});

describe("plainProblemSummary", () => {
  it("strips inline markdown a kind copied from its notification body", () => {
    expect(
      plainProblemSummary({
        summary: "**Payments** used up the error budget of `checkout` (__0%__ left).",
      }),
    ).toBe("Payments used up the error budget of checkout (0% left).");
  });

  it("leaves plain text and lone symbols alone", () => {
    expect(plainProblemSummary({ summary: "Status code should be 404, but was 200" })).toBe(
      "Status code should be 404, but was 200",
    );
    expect(plainProblemSummary({ summary: "a*b = 2 * 3" })).toBe("a*b = 2 * 3");
  });

  it("maps a missing or blank summary to null", () => {
    expect(plainProblemSummary({ summary: undefined })).toBeNull();
    expect(plainProblemSummary({ summary: null })).toBeNull();
    expect(plainProblemSummary({ summary: "  " })).toBeNull();
    expect(plainProblemSummary({ summary: " ** ** " })).toBeNull();
  });
});
