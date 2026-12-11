import { describe, expect, it } from "bun:test";
import {
  checkRowKind,
  countFailingChecks,
  healthCheckTabFromSearch,
  rollupByCheck,
  type HealthMatrix,
  type HealthCheckTab,
} from "./healthChecksIndex.logic";

const ALL: ReadonlySet<HealthCheckTab> = new Set(["checks", "runs"]);

describe("healthCheckTabFromSearch", () => {
  it("reads ?tab=", () => {
    expect(
      healthCheckTabFromSearch({
        searchParams: new URLSearchParams("tab=runs"),
        fallback: "checks",
        visible: ALL,
      }),
    ).toBe("runs");
  });
  it("treats the removed configure tab as unknown", () => {
    expect(
      healthCheckTabFromSearch({
        searchParams: new URLSearchParams("tab=configure"),
        fallback: "checks",
        visible: ALL,
      }),
    ).toBe("checks");
  });
  it("uses the fallback without ?tab= or with an unknown tab", () => {
    expect(
      healthCheckTabFromSearch({
        searchParams: new URLSearchParams(""),
        fallback: "runs",
        visible: ALL,
      }),
    ).toBe("runs");
    expect(
      healthCheckTabFromSearch({
        searchParams: new URLSearchParams("tab=nope"),
        fallback: "checks",
        visible: ALL,
      }),
    ).toBe("checks");
  });
  it("falls back to checks for a tab the caller cannot see", () => {
    expect(
      healthCheckTabFromSearch({
        searchParams: new URLSearchParams("tab=runs"),
        fallback: "checks",
        visible: new Set(["checks"]),
      }),
    ).toBe("checks");
  });
});

const older = new Date("2026-01-01T00:00:00Z");
const newer = new Date("2026-01-02T00:00:00Z");

const matrix: HealthMatrix = {
  s1: {
    checkStatuses: [
      { configurationId: "c1", status: "healthy", lastRunAt: older },
      { configurationId: "c2", status: "unhealthy", lastRunAt: older },
    ],
    environments: {
      prod: {
        checkStatuses: [
          { configurationId: "c1", status: "degraded", lastRunAt: older },
        ],
      },
    },
  },
  s2: {
    checkStatuses: [
      { configurationId: "c1", status: "unhealthy", lastRunAt: newer },
      { configurationId: "c3", status: "unknown" },
    ],
    environments: {},
  },
};

describe("rollupByCheck", () => {
  it("takes the worst status across systems and counts them", () => {
    const rollups = rollupByCheck({ matrix, environmentId: undefined });
    expect(rollups.get("c1")).toEqual({
      kind: "down",
      systemCount: 2,
      lastRunAt: newer,
    });
    expect(rollups.get("c2")?.kind).toBe("down");
    expect(rollups.get("c3")?.kind).toBe("nodata");
  });
  it("reads only the selected environment's slice", () => {
    const rollups = rollupByCheck({ matrix, environmentId: "prod" });
    expect(rollups.get("c1")).toEqual({
      kind: "degraded",
      systemCount: 1,
      lastRunAt: older,
    });
    expect(rollups.has("c2")).toBe(false);
  });
});

describe("checkRowKind", () => {
  it("shows paused over any run status", () => {
    expect(
      checkRowKind({
        paused: true,
        rollup: { kind: "down", systemCount: 1 },
      }),
    ).toBe("paused");
  });
  it("shows no data without runs", () => {
    expect(checkRowKind({ paused: false, rollup: undefined })).toBe("nodata");
  });
  it("shows the rollup otherwise", () => {
    expect(
      checkRowKind({ paused: false, rollup: { kind: "up", systemCount: 1 } }),
    ).toBe("up");
  });
});

describe("countFailingChecks", () => {
  it("counts checks that are down, leaving paused ones out", () => {
    const rollups = rollupByCheck({ matrix, environmentId: undefined });
    expect(countFailingChecks({ rollups })).toBe(2);
    expect(countFailingChecks({ rollups, pausedIds: new Set(["c2"]) })).toBe(
      1,
    );
  });
});
