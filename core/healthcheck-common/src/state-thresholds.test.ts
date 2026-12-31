import { describe, expect, test } from "bun:test";
import {
  DEFAULT_STATE_THRESHOLDS,
  MAX_CONSECUTIVE_FAILURE_COUNT,
  evaluatedRunCount,
  resolveStateThresholds,
  stateThresholdProblems,
  type StateThresholds,
} from "./schemas";

const inARow = (degraded: number, unhealthy: number): StateThresholds => ({
  mode: "consecutive",
  degraded: { minFailureCount: degraded },
  unhealthy: { minFailureCount: unhealthy },
});
const inWindow = (windowSize: number, degraded: number, unhealthy: number): StateThresholds => ({
  mode: "window",
  windowSize,
  degraded: { minFailureCount: degraded },
  unhealthy: { minFailureCount: unhealthy },
});

describe("stateThresholdProblems", () => {
  test("accepts what can be reached", () => {
    expect(stateThresholdProblems({ thresholds: DEFAULT_STATE_THRESHOLDS })).toEqual([]);
    expect(stateThresholdProblems({ thresholds: inWindow(10, 3, 10) })).toEqual([]);
    expect(stateThresholdProblems({ thresholds: inARow(1, MAX_CONSECUTIVE_FAILURE_COUNT) })).toEqual([]);
  });

  test("names every count that cannot", () => {
    expect(stateThresholdProblems({ thresholds: inWindow(5, 6, 7) }).map(({ path }) => path)).toEqual([
      ["degraded", "minFailureCount"],
      ["unhealthy", "minFailureCount"],
    ]);
    expect(
      stateThresholdProblems({ thresholds: inARow(1, MAX_CONSECUTIVE_FAILURE_COUNT + 1) }),
    ).toHaveLength(1);
  });
});

describe("resolveStateThresholds", () => {
  test("takes the assignment's own, then the check type's, then the platform's", () => {
    const own = inARow(3, 4);
    const ofType = inARow(1, 1);
    expect(resolveStateThresholds({ stored: own, strategyDefault: ofType })).toEqual(own);
    expect(resolveStateThresholds({ stored: null, strategyDefault: ofType })).toEqual(ofType);
    expect(resolveStateThresholds({ stored: undefined, strategyDefault: undefined })).toEqual(
      DEFAULT_STATE_THRESHOLDS,
    );
  });

  test("lowers a stored count that could never be reached", () => {
    expect(resolveStateThresholds({ stored: inWindow(5, 2, 9), strategyDefault: undefined })).toEqual(
      inWindow(5, 2, 5),
    );
  });
});

test("evaluatedRunCount covers the highest count in a row", () => {
  expect(evaluatedRunCount({ thresholds: DEFAULT_STATE_THRESHOLDS })).toBe(100);
  expect(evaluatedRunCount({ thresholds: inARow(150, 400) })).toBe(400);
  expect(evaluatedRunCount({ thresholds: inARow(400, 150) })).toBe(400);
  expect(evaluatedRunCount({ thresholds: inWindow(50, 2, 5) })).toBe(100);
});
