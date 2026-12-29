import { describe, expect, it } from "bun:test";
import { buildAttributionView, type AttributionEntry } from "./attribution.logic";

const view = ({
  attribution,
  allowedMinutes = 43,
  countsDependencies = true,
}: {
  attribution: AttributionEntry[];
  allowedMinutes?: number;
  countsDependencies?: boolean;
}) =>
  buildAttributionView({
    attribution,
    allowedMinutes,
    countsDependencies,
    systemNames: new Map([["db", "Orders DB"]]),
  });

const own = (minutes: number): AttributionEntry => ({ sourceType: "self", minutes });
const dependency = (minutes: number, systemId = "db"): AttributionEntry => ({
  sourceType: "upstream",
  systemId,
  minutes,
});

describe("buildAttributionView", () => {
  it("draws every part of an overspent SLO, in proportion", () => {
    const result = view({ attribution: [own(60), dependency(60)] });
    expect(result.ownPercent).toBe(50);
    expect(result.dependencyPercent).toBe(50);
    expect(result.leftPercent).toBe(0);
    // 43 of 120 minutes were allowed.
    expect(result.usedUpAtPercent).toBeCloseTo(35.83, 1);
    expect(result.balanceText).toBe("1 h 17 min more than allowed");
  });

  it("shows what is left while the SLO is on target", () => {
    const result = view({ attribution: [own(10)], allowedMinutes: 40 });
    expect(result).toMatchObject({
      ownPercent: 25,
      dependencyPercent: 0,
      leftPercent: 75,
      usedUpAtPercent: null,
      dependencyText: null,
      balanceText: "30 min left",
    });
  });

  it("leaves ignored dependency downtime out of the bar and says so", () => {
    const result = view({
      attribution: [own(10), dependency(60)],
      allowedMinutes: 40,
      countsDependencies: false,
    });
    expect(result.dependencyPercent).toBe(0);
    expect(result.ownPercent).toBe(25);
    expect(result.dependencyText).toBe("Dependencies: 1 h, does not count");
  });

  it("leaves only the dependencies that never count out of the bar", () => {
    const result = buildAttributionView({
      attribution: [own(10), dependency(20), dependency(40, "payments")],
      allowedMinutes: 60,
      countsDependencies: true,
      neverCounted: ["payments"],
      systemNames: new Map(),
    });
    expect(result.balanceText).toBe("30 min left");
    expect(result.dependencyPercent).toBeCloseTo(33.3, 1);
    expect(result.dependencyText).toBe("Dependencies: 1 h, 40 min of it does not count");
  });

  it("names the dependencies, the longest outage first, and never prints an id", () => {
    const result = view({ attribution: [dependency(5), dependency(20, "7e1c0c2a")] });
    expect(result.dependencies.map(({ name, text }) => [name, text])).toEqual([
      ["A dependency that was deleted or that you cannot see", "20 min"],
      ["Orders DB", "5 min"],
    ]);
  });

  it("an SLO that allows no downtime does not divide by zero", () => {
    expect(view({ attribution: [], allowedMinutes: 0 })).toMatchObject({
      ownPercent: 0,
      leftPercent: 0,
      usedUpAtPercent: null,
    });
  });
});
