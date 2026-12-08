import { describe, expect, test } from "bun:test";
import { nextRunsLimit } from "./all-runs.logic";

describe("nextRunsLimit", () => {
  test("offers more while runs are hidden", () => {
    expect(nextRunsLimit({ limit: 50, total: 120 })).toBe(100);
  });

  test("stops once every run is shown", () => {
    expect(nextRunsLimit({ limit: 50, total: 50 })).toBeUndefined();
    expect(nextRunsLimit({ limit: 50, total: 3 })).toBeUndefined();
  });

  test("never asks for more than listRuns allows", () => {
    expect(nextRunsLimit({ limit: 180, total: 1000 })).toBe(200);
    expect(nextRunsLimit({ limit: 200, total: 1000 })).toBeUndefined();
  });
});
