import { describe, expect, it } from "bun:test";
import {
  NEUTRAL_STATUS,
  STATUS_RANK,
  STATUS_WORD,
  compareStatusWorstFirst,
  isProblemStatus,
  isStatusKind,
  statusKindSchema,
  worstStatus,
  type StatusKind,
} from "./status";

describe("status model", () => {
  it("ranks down > degraded > nodata > maintenance > paused > up (M15)", () => {
    const ordered = [...statusKindSchema.options].toSorted((a, b) =>
      compareStatusWorstFirst({ a, b }),
    );
    expect(ordered).toEqual([
      "down",
      "degraded",
      "nodata",
      "maintenance",
      "paused",
      "up",
    ]);
  });

  it("has a rank and a word for every kind", () => {
    for (const kind of statusKindSchema.options) {
      expect(typeof STATUS_RANK[kind]).toBe("number");
      expect(STATUS_WORD[kind].length).toBeGreaterThan(0);
    }
    expect(new Set(Object.values(STATUS_RANK)).size).toBe(
      statusKindSchema.options.length,
    );
  });

  const cases: Array<{
    statuses: Array<StatusKind | typeof NEUTRAL_STATUS | undefined>;
    expected: StatusKind | undefined;
  }> = [
    { statuses: [], expected: undefined },
    { statuses: [NEUTRAL_STATUS, undefined], expected: undefined },
    { statuses: ["up"], expected: "up" },
    { statuses: ["up", "degraded", "down"], expected: "down" },
    { statuses: ["degraded", "up"], expected: "degraded" },
    { statuses: ["maintenance", "nodata"], expected: "nodata" },
    { statuses: ["paused", "maintenance"], expected: "maintenance" },
    { statuses: ["up", "paused"], expected: "paused" },
    { statuses: [NEUTRAL_STATUS, "up"], expected: "up" },
  ];
  for (const { statuses, expected } of cases) {
    it(`worstStatus(${JSON.stringify(statuses)}) = ${expected}`, () => {
      expect(worstStatus({ statuses })).toBe(expected);
    });
  }

  it("accepts any iterable", () => {
    expect(worstStatus({ statuses: new Set<StatusKind>(["up", "down"]) })).toBe(
      "down",
    );
  });

  it("treats down, degraded and no data as problems", () => {
    expect(isProblemStatus("down")).toBe(true);
    expect(isProblemStatus("degraded")).toBe(true);
    expect(isProblemStatus("nodata")).toBe(true);
    expect(isProblemStatus("maintenance")).toBe(false);
    expect(isProblemStatus("paused")).toBe(false);
    expect(isProblemStatus("up")).toBe(false);
    expect(isProblemStatus(NEUTRAL_STATUS)).toBe(false);
    expect(isProblemStatus(undefined)).toBe(false);
  });

  it("narrows unknown values", () => {
    expect(isStatusKind("down")).toBe(true);
    expect(isStatusKind("unhealthy")).toBe(false);
    expect(isStatusKind(NEUTRAL_STATUS)).toBe(false);
  });
});
