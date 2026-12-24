import { describe, expect, it } from "bun:test";
import {
  buildSloCards,
  formatTimeToEmpty,
  sloNote,
  type SloCardInput,
} from "./sloCards.logic";

function item(
  overrides: Partial<SloCardInput["status"]> & {
    id?: string;
    target?: number;
    healthCheckConfigurationId?: string | null;
  } = {},
): SloCardInput {
  const { id = "o1", target = 99.9, healthCheckConfigurationId = null, ...status } = overrides;
  return {
    objective: { id, target, windowDays: 30, healthCheckConfigurationId },
    status: {
      currentAvailability: 99.82,
      errorBudgetRemainingPercent: 31,
      burnRate: 2.4,
      isBreaching: false,
      hasOpenDowntime: false,
      healthCheckConfigurationName: null,
      ...status,
    },
  };
}

describe("formatTimeToEmpty", () => {
  it("lasts remaining x window / burn rate", () => {
    // 31% of 30 days at 2.4x = 3.875 days.
    expect(formatTimeToEmpty({ remainingPercent: 31, windowDays: 30, burnRate: 2.4 })).toBe(
      "4 days",
    );
    expect(formatTimeToEmpty({ remainingPercent: 10, windowDays: 30, burnRate: 3 })).toBe(
      "1 day",
    );
    expect(formatTimeToEmpty({ remainingPercent: 5, windowDays: 30, burnRate: 30 })).toBe(
      "1 hour",
    );
    expect(formatTimeToEmpty({ remainingPercent: 5, windowDays: 30, burnRate: 10 })).toBe(
      "4 hours",
    );
  });
});

describe("sloNote", () => {
  it("spells out the burn and the time to empty when burning too fast", () => {
    expect(sloNote({ remainingPercent: 31, burnRate: 2.4, windowDays: 30 })).toBe(
      "31% of the allowed downtime left, used 2.4 times too fast, all used up in about 4 days",
    );
  });
  it("says nothing about a pace that is fine", () => {
    expect(sloNote({ remainingPercent: 64, burnRate: 0.8, windowDays: 30 })).toBe(
      "64% of the allowed downtime left",
    );
    expect(sloNote({ remainingPercent: 64, burnRate: 1, windowDays: 30 })).toBe(
      "64% of the allowed downtime left",
    );
  });
  it("handles no burn rate, an empty budget and no data", () => {
    expect(sloNote({ remainingPercent: 40, burnRate: null, windowDays: 30 })).toBe(
      "40% of the allowed downtime left",
    );
    expect(sloNote({ remainingPercent: 0, burnRate: 5, windowDays: 30 })).toBe(
      "The allowed downtime is used up",
    );
    expect(sloNote({ remainingPercent: null, burnRate: null, windowDays: 30 })).toBe(
      "No data yet",
    );
  });
});

describe("buildSloCards", () => {
  it("builds the mockup card: big value, ruler share, status and note", () => {
    const [card] = buildSloCards({ items: [item({ isBreaching: true })] });
    expect(card).toEqual({
      id: "o1",
      name: "Overall availability",
      targetLabel: "target 99.9% over 30 days",
      // On a system a missed SLO is Degraded, never Down.
      status: "degraded",
      value: "99.82",
      remainingPercent: 31,
      note: "31% of the allowed downtime left, used 2.4 times too fast, all used up in about 4 days",
    });
  });

  it("names a check-bound objective after the check", () => {
    const [card] = buildSloCards({
      items: [item({
          healthCheckConfigurationId: "c1",
          healthCheckConfigurationName: "https /health",
        })],
    });
    expect(card?.name).toBe("https /health");
  });

  it("a check whose name is not known is one check, not the whole system", () => {
    const [card] = buildSloCards({ items: [item({ healthCheckConfigurationId: "c1" })] });
    expect(card?.name).toBe("One health check");
  });

  it("sorts a missed SLO before one at risk although both are Degraded", () => {
    const cards = buildSloCards({
      items: [
        item({ id: "risk", errorBudgetRemainingPercent: 10 }),
        item({ id: "missed", isBreaching: true, errorBudgetRemainingPercent: 0 }),
      ],
    });
    expect(cards.map((card) => [card.id, card.status])).toEqual([
      ["missed", "degraded"],
      ["risk", "degraded"],
    ]);
  });

  it("reads no availability as no data with an empty ruler", () => {
    const [card] = buildSloCards({
      items: [item({ currentAvailability: null, burnRate: null })],
    });
    expect(card?.status).toBe("nodata");
    expect(card?.value).toBeNull();
    expect(card?.remainingPercent).toBeNull();
    expect(card?.note).toBe("No data yet");
  });

  it("clamps the ruler and sorts the worst status first", () => {
    const cards = buildSloCards({
      items: [
        item({ id: "ok", errorBudgetRemainingPercent: 140, burnRate: 0.5 }),
        item({ id: "bad", isBreaching: true, errorBudgetRemainingPercent: -20 }),
      ],
    });
    expect(cards.map((card) => card.id)).toEqual(["bad", "ok"]);
    expect(cards[0]?.remainingPercent).toBe(0);
    expect(cards[1]?.remainingPercent).toBe(100);
    expect(cards[1]?.status).toBe("up");
  });
});
