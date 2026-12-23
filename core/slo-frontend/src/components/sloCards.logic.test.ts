import { describe, expect, it } from "bun:test";
import {
  buildSloCards,
  formatTimeToEmpty,
  sloNote,
  type SloCardInput,
} from "./sloCards.logic";

function item(
  overrides: Partial<SloCardInput["status"]> & { id?: string; target?: number } = {},
): SloCardInput {
  const { id = "o1", target = 99.9, ...status } = overrides;
  return {
    objective: { id, target, windowDays: 30 },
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
      "~4 days",
    );
    expect(formatTimeToEmpty({ remainingPercent: 10, windowDays: 30, burnRate: 3 })).toBe(
      "~1 day",
    );
    expect(formatTimeToEmpty({ remainingPercent: 5, windowDays: 30, burnRate: 30 })).toBe(
      "~1 hour",
    );
    expect(formatTimeToEmpty({ remainingPercent: 5, windowDays: 30, burnRate: 10 })).toBe(
      "~4 hours",
    );
  });
});

describe("sloNote", () => {
  it("spells out the burn and the time to empty when burning too fast", () => {
    expect(sloNote({ remainingPercent: 31, burnRate: 2.4, windowDays: 30 })).toBe(
      "31% of budget left · burning 2.4× too fast · empty in ~4 days",
    );
  });
  it("says steady at or under pace", () => {
    expect(sloNote({ remainingPercent: 64, burnRate: 0.8, windowDays: 30 })).toBe(
      "64% of budget left · steady",
    );
    expect(sloNote({ remainingPercent: 64, burnRate: 1, windowDays: 30 })).toBe(
      "64% of budget left · steady",
    );
  });
  it("handles no burn rate, an empty budget and no data", () => {
    expect(sloNote({ remainingPercent: 40, burnRate: null, windowDays: 30 })).toBe(
      "40% of budget left",
    );
    expect(sloNote({ remainingPercent: 0, burnRate: 5, windowDays: 30 })).toBe(
      "Error budget used up",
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
      name: "Availability",
      targetLabel: "target 99.9% over 30 days",
      status: "down",
      value: "99.82",
      remainingPercent: 31,
      note: "31% of budget left · burning 2.4× too fast · empty in ~4 days",
    });
  });

  it("names a check-bound objective after the check", () => {
    const [card] = buildSloCards({
      items: [item({ healthCheckConfigurationName: "https /health" })],
    });
    expect(card?.name).toBe("https /health");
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
