import { describe, expect, test } from "bun:test";
import {
  bucketAvgLatencyMs,
  bucketHealthyPercent,
  bucketsToStacked,
  countHealthy,
  pausedToKind,
  checkStatusWord,
  runStatusWord,
  statusToKind,
} from "./healthcheckDisplay.logic";

describe("bucketsToStacked", () => {
  test("maps status counts onto the stacked-timeline tones with ms bounds", () => {
    const stacked = bucketsToStacked({
      buckets: [
        {
          bucketStart: "2026-07-01T00:00:00.000Z",
          bucketEnd: "2026-07-01T01:00:00.000Z",
          healthyCount: 58,
          degradedCount: 3,
          unhealthyCount: 1,
        },
      ],
    });
    expect(stacked).toEqual([
      {
        start: Date.parse("2026-07-01T00:00:00.000Z"),
        end: Date.parse("2026-07-01T01:00:00.000Z"),
        counts: { success: 58, warning: 3, danger: 1 },
      },
    ]);
  });

  test("empty input yields empty output", () => {
    expect(bucketsToStacked({ buckets: [] })).toEqual([]);
  });
});

describe("statusToKind", () => {
  test("maps the triad: healthy=up, degraded=degraded, unhealthy=down", () => {
    expect(statusToKind({ status: "healthy" })).toBe("up");
    expect(statusToKind({ status: "degraded" })).toBe("degraded");
    expect(statusToKind({ status: "unhealthy" })).toBe("down");
  });
});

describe("status words", () => {
  test("a check's status reads like every status (Up / Degraded / Down)", () => {
    expect(checkStatusWord({ status: "healthy" })).toBe("Up");
    expect(checkStatusWord({ status: "degraded" })).toBe("Degraded");
    expect(checkStatusWord({ status: "unhealthy" })).toBe("Down");
  });

  // Regression (UX re-check M1): one run read "Unhealthy" in the Runs list,
  // "Failed" on its detail and "Down" on the check page.
  test("a run reads as a verdict (Passed / Degraded / Failed)", () => {
    expect(runStatusWord({ status: "healthy" })).toBe("Passed");
    expect(runStatusWord({ status: "degraded" })).toBe("Degraded");
    expect(runStatusWord({ status: "unhealthy" })).toBe("Failed");
  });
});

describe("pausedToKind", () => {
  test("active is up, paused is nodata", () => {
    expect(pausedToKind({ paused: false })).toBe("up");
    expect(pausedToKind({ paused: true })).toBe("nodata");
  });
});

describe("countHealthy", () => {
  test("counts only healthy entries", () => {
    expect(
      countHealthy({ history: ["healthy", "degraded", "healthy", "unhealthy"] }),
    ).toBe(2);
  });

  test("empty history is zero", () => {
    expect(countHealthy({ history: [] })).toBe(0);
  });
});

describe("bucketHealthyPercent", () => {
  test("null when there are no runs at all", () => {
    expect(bucketHealthyPercent({ buckets: [] })).toBeNull();
    expect(
      bucketHealthyPercent({ buckets: [{ healthyCount: 0, runCount: 0 }] }),
    ).toBeNull();
  });

  test("ratio of healthy runs over total runs, rounded", () => {
    expect(
      bucketHealthyPercent({
        buckets: [
          { healthyCount: 9, runCount: 10 },
          { healthyCount: 0, runCount: 0 },
        ],
      }),
    ).toBe(90);
  });

  test("rounds to the nearest whole percent", () => {
    expect(
      bucketHealthyPercent({
        buckets: [{ healthyCount: 1, runCount: 3 }],
      }),
    ).toBe(33);
  });

  test("all healthy is 100", () => {
    expect(
      bucketHealthyPercent({
        buckets: [
          { healthyCount: 5, runCount: 5 },
          { healthyCount: 7, runCount: 7 },
        ],
      }),
    ).toBe(100);
  });
});

describe("bucketAvgLatencyMs", () => {
  test("null when no bucket carries a latency", () => {
    expect(bucketAvgLatencyMs({ buckets: [] })).toBeNull();
    expect(
      bucketAvgLatencyMs({ buckets: [{ healthyCount: 1, runCount: 1 }] }),
    ).toBeNull();
  });

  test("weights each bucket's average by its run count", () => {
    expect(
      bucketAvgLatencyMs({
        buckets: [
          { healthyCount: 1, runCount: 1, avgLatencyMs: 100 },
          { healthyCount: 3, runCount: 3, avgLatencyMs: 200 },
        ],
      }),
    ).toBe(175);
  });

  test("buckets without a latency are skipped", () => {
    expect(
      bucketAvgLatencyMs({
        buckets: [
          { healthyCount: 1, runCount: 1, avgLatencyMs: 50 },
          { healthyCount: 0, runCount: 0 },
        ],
      }),
    ).toBe(50);
  });
});
