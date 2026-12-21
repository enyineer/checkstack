import { describe, expect, it } from "bun:test";
import {
  sloLandingLine,
  compareSloRows,
  countBreaching,
  sloRowView,
  type SloRowStatus,
} from "./sloIndex.logic";

const status = (over: Partial<SloRowStatus> = {}): SloRowStatus => ({
  isBreaching: false,
  hasOpenDowntime: false,
  errorBudgetRemainingPercent: 80,
  currentAvailability: 99.95,
  burnRate: 0.42,
  ...over,
});

describe("sloRowView", () => {
  it("maps a healthy SLO to up with its remaining budget", () => {
    expect(sloRowView({ status: status() })).toEqual({
      kind: "up",
      word: "On track",
      remainingPercent: 80,
      burnRateText: "0.4x",
    });
  });

  it("maps breaching to down and clamps a negative budget", () => {
    const view = sloRowView({
      status: status({ isBreaching: true, errorBudgetRemainingPercent: -12 }),
    });
    expect(view.kind).toBe("down");
    expect(view.word).toBe("Breaching");
    expect(view.remainingPercent).toBe(0);
  });

  it("reads as no data before the first availability", () => {
    const view = sloRowView({
      status: status({ currentAvailability: null, burnRate: null }),
    });
    expect(view).toMatchObject({
      kind: "nodata",
      word: "No data",
      remainingPercent: null,
      burnRateText: "-",
    });
  });
});

describe("compareSloRows", () => {
  it("sorts worst first, then by least budget, then by name", () => {
    const rows = [
      { view: sloRowView({ status: status() }), systemName: "b" },
      {
        view: sloRowView({ status: status({ isBreaching: true }) }),
        systemName: "z",
      },
      {
        view: sloRowView({ status: status({ errorBudgetRemainingPercent: 10 }) }),
        systemName: "c",
      },
      { view: sloRowView({ status: status() }), systemName: "a" },
    ];
    expect(
      rows.toSorted((a, b) => compareSloRows({ a, b })).map((r) => r.systemName),
    ).toEqual(["z", "c", "a", "b"]);
  });
});

describe("countBreaching", () => {
  it("counts breaching objectives", () => {
    expect(
      countBreaching({
        objectives: [
          { status: { isBreaching: true } },
          { status: { isBreaching: false } },
          { status: { isBreaching: true } },
        ],
      }),
    ).toBe(2);
  });
});


describe("sloLandingLine", () => {
  it("never reads as an all-clear when no SLO exists", () => {
    expect(sloLandingLine({ total: 0, breaching: 0 }).text).toBe("Not set up yet");
  });
  it("reports healthy and breaching states", () => {
    expect(sloLandingLine({ total: 2, breaching: 0 }).text).toBe("No SLOs breaching");
    expect(sloLandingLine({ total: 2, breaching: 1 }).text).toBe("1 SLO breaching");
  });
});
