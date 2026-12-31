import { describe, expect, test } from "bun:test";
import { bannerFactLine, type BannerFact } from "../system-hub/outageBanner.logic";
import { failingKindLabel, previewFacts, tabCountTitle } from "./systemPreview.logic";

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
    expect(failingKindLabel({ kind: "stream" })).toBe("Logs, metrics and traces");
  });
  test("a failing item is named once, in the linked list", () => {
    const facts: BannerFact[] = [
      { id: "since", label: "Down for", lead: "34 min", text: "since 13:48" },
      { id: "failing", label: "Failing", text: "Login from 2 of 3 locations" },
      { id: "response", label: "Incident", link: { text: "INC-1", href: "/i/1" }, text: "Login is down" },
    ];
    const kept = previewFacts({ facts, failing: [{ href: "/checks/login" }] });
    expect(kept.map((fact) => fact.id)).toEqual(["since", "response"]);
    expect(kept.map((fact) => bannerFactLine({ fact })).join(" ")).not.toContain("Login from");
    // An item of the list is not repeated as a fact either.
    expect(previewFacts({ facts, failing: [{ href: "/i/1" }] }).map((fact) => fact.id)).toEqual(["since"]);
  });
});
