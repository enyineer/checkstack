import { describe, expect, test } from "bun:test";
import { failingKindLabel, tabCountTitle } from "./systemPreview.logic";

describe("systemPreview.logic", () => {
  test("a count with problems says how many need attention", () => {
    expect(tabCountTitle({ total: 2, problems: 1 })).toBe("1 of 2 need attention");
  });
  test("a clean count reads as a total", () => {
    expect(tabCountTitle({ total: 1, problems: 0 })).toBe("1 in total");
    expect(tabCountTitle({ total: 4, problems: 0 })).toBe("4 in total");
  });
  test("every failing kind has a readable prefix", () => {
    expect(failingKindLabel({ kind: "slo" })).toBe("SLO");
    expect(failingKindLabel({ kind: "stream" })).toBe("Signal");
  });
});
