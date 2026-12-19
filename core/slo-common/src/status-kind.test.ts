import { describe, expect, it } from "bun:test";
import { SLO_AT_RISK_BUDGET_PERCENT } from "./signals";
import {
  SLO_TIER_WORD,
  classifySloStatus,
  sloTierToKind,
  type SloStatusTier,
} from "./status-kind";

const healthy = {
  isBreaching: false,
  hasOpenDowntime: false,
  errorBudgetRemainingPercent: 80,
};

describe("classifySloStatus", () => {
  it("breaching wins over everything", () => {
    expect(
      classifySloStatus({
        isBreaching: true,
        hasOpenDowntime: true,
        errorBudgetRemainingPercent: 0,
      }),
    ).toBe("breaching");
  });

  it("open downtime is degraded", () => {
    expect(classifySloStatus({ ...healthy, hasOpenDowntime: true })).toBe(
      "degraded",
    );
  });

  it("at or under the threshold is at risk", () => {
    expect(
      classifySloStatus({
        ...healthy,
        errorBudgetRemainingPercent: SLO_AT_RISK_BUDGET_PERCENT,
      }),
    ).toBe("at-risk");
    expect(
      classifySloStatus({
        ...healthy,
        errorBudgetRemainingPercent: SLO_AT_RISK_BUDGET_PERCENT + 0.1,
      }),
    ).toBe("healthy");
  });
});

describe("sloTierToKind", () => {
  const expected: Record<SloStatusTier, string> = {
    healthy: "up",
    "at-risk": "degraded",
    degraded: "degraded",
    breaching: "down",
  };
  for (const [tier, kind] of Object.entries(expected)) {
    it(`${tier} -> ${kind}`, () => {
      expect(sloTierToKind({ tier: tier as SloStatusTier })).toBe(
        kind as ReturnType<typeof sloTierToKind>,
      );
      expect(SLO_TIER_WORD[tier as SloStatusTier].length).toBeGreaterThan(0);
    });
  }

  it("no availability yet is no data", () => {
    expect(sloTierToKind({ tier: "healthy", hasData: false })).toBe("nodata");
  });
});
