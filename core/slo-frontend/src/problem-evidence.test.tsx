import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, renderProblemEvidence } from "@checkstack/test-utils-frontend";
import { sloBreachEvidence } from "./problem-evidence";

afterEach(() => cleanup());

describe("sloBreachEvidence", () => {
  it("renders the stored evidence", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: sloBreachEvidence,
      evidence: {"systemName": "Payments API", "target": 99.9, "windowDays": 30, "budgetRemainingPercent": -2.5, "availability": 99.8234, "evaluatedAt": "2026-03-01T12:00:00.000Z"},
    });
    expect(empty).toBe(false);
    expect(text).toContain("Payments API");
    expect(text).toContain("Availability");
    expect(text).toContain("99.823%");
    expect(text).toContain("99.9%");
    expect(text).toContain("30");
  });

  it("renders the optional and nullable fields' fallbacks (evidence from before availability was recorded)", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: sloBreachEvidence,
      evidence: {"systemName": "Payments API", "target": 99.9, "windowDays": 30, "budgetRemainingPercent": -2.5, "evaluatedAt": "2026-03-01T12:00:00.000Z"},
    });
    expect(empty).toBe(false);
    expect(text).toContain("Payments API");
    expect(text).not.toContain("Availability");
  });

  it("renders nothing for evidence that no longer matches the kind", () => {
    const { empty } = renderProblemEvidence({
      renderer: sloBreachEvidence,
      evidence: { unrelated: true },
    });
    expect(empty).toBe(true);
  });
});
