import { describe, expect, it } from "bun:test";
import {
  landingStatLine,
  checkRowKind,
  countFailingChecks,
  failuresToExplain,
  systemsCell,
  type CheckRollup,
  failingSummaryText,
  summarizeFailing,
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
  it("takes the worst status across systems and names them, the worst first", () => {
    const rollups = rollupByCheck({ matrix, environmentId: undefined });
    expect(rollups.get("c1")).toEqual({
      kind: "down",
      systemIds: ["s2", "s1"],
      lastRunAt: newer,
    });
    expect(rollups.get("c2")?.kind).toBe("down");
    expect(rollups.get("c3")?.kind).toBe("nodata");
  });
  it("reads only the selected environment's slice", () => {
    const rollups = rollupByCheck({ matrix, environmentId: "prod" });
    expect(rollups.get("c1")).toEqual({
      kind: "degraded",
      systemIds: ["s1"],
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
        rollup: { kind: "down", systemIds: ["s1"] },
      }),
    ).toBe("paused");
  });
  it("shows no data without runs", () => {
    expect(checkRowKind({ paused: false, rollup: undefined })).toBe("nodata");
  });
  it("shows the rollup otherwise", () => {
    expect(
      checkRowKind({ paused: false, rollup: { kind: "up", systemIds: ["s1"] } }),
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

describe("summarizeFailing (the Monitors landing and the index agree)", () => {
  const entry = (configurationId: string, status: "healthy" | "unhealthy") => ({
    configurationId,
    status,
  });

  it("counts a system forced Down (incident) although none of its checks is down", () => {
    const summary = summarizeFailing({
      matrix: {
        "sys-1": {
          status: "unhealthy",
          checkStatuses: [entry("c1", "healthy")],
          environments: {},
        },
      },
      environmentId: undefined,
    });
    expect(summary).toEqual({ failingChecks: 0, systemsDownWithoutCheck: 1 });
    expect(failingSummaryText({ summary })).toBe("1 system down");
  });

  it("does not double count a system whose own check is down, and skips paused checks", () => {
    const matrix = {
      "sys-1": {
        status: "unhealthy" as const,
        checkStatuses: [entry("c1", "unhealthy")],
        environments: {},
      },
    };
    expect(summarizeFailing({ matrix, environmentId: undefined })).toEqual({
      failingChecks: 1,
      systemsDownWithoutCheck: 0,
    });
    // The only down check is paused: the system is still Down, now unexplained.
    expect(
      summarizeFailing({ matrix, environmentId: undefined, pausedIds: new Set(["c1"]) }),
    ).toEqual({ failingChecks: 0, systemsDownWithoutCheck: 1 });
  });

  it("says nothing when nothing fails", () => {
    expect(
      failingSummaryText({ summary: { failingChecks: 0, systemsDownWithoutCheck: 0 } }),
    ).toBeUndefined();
  });
});

describe("landingStatLine", () => {
  it("never reads as an all-clear when no health check exists", () => {
    const line = landingStatLine({ failingText: undefined, checkCount: 0, scopeOfRead: "all" });
    expect(line.text).toBe("Not set up yet");
    expect(line.text).not.toMatch(/failing/i);
  });
  it("says no checks failing once checks exist", () => {
    expect(landingStatLine({ failingText: undefined, checkCount: 3, scopeOfRead: "all" }).text).toBe("No checks failing");
  });
  it("reports failures first", () => {
    expect(landingStatLine({ failingText: "2 checks failing", checkCount: 3, scopeOfRead: "all" }).tone).toBe("down");
  });
});

describe("landingStatLine degraded", () => {
  it("counts degraded checks instead of reading all clear", () => {
    const line = landingStatLine({ failingText: undefined, degradedCount: 1, checkCount: 3, scopeOfRead: "all" });
    expect(line).toEqual({ text: "1 degraded", tone: "degraded" });
  });
  it("appends degraded to failing", () => {
    expect(
      landingStatLine({ failingText: "1 check failing", degradedCount: 2, checkCount: 3, scopeOfRead: "all" }).text,
    ).toBe("1 check failing, 2 degraded");
  });
});

describe("systemsCell", () => {
  const systemNames = new Map([["s1", "Shop"], ["s2", "Blog"]]);

  // BC-69: "1" named nothing.
  it("names the only system and links to it", () => {
    expect(systemsCell({ systemIds: ["s1"], systemNames })).toEqual({ text: "Shop", systemId: "s1" });
  });

  it("counts several, and never shows an id for one it cannot name", () => {
    expect(systemsCell({ systemIds: ["s1", "s2"], systemNames })).toEqual({ text: "2 systems" });
    expect(systemsCell({ systemIds: ["gone"], systemNames })).toEqual({ text: "1 system" });
    expect(systemsCell({ systemIds: [], systemNames })).toEqual({ text: "None" });
  });
});

describe("failuresToExplain", () => {
  it("asks for each failing check on its worst system, the worst first, paused ones left out", () => {
    const rollups = new Map<string, CheckRollup>([
      ["slow", { kind: "degraded", systemIds: ["s1"] }],
      ["down", { kind: "down", systemIds: ["s2", "s1"] }],
      ["fine", { kind: "up", systemIds: ["s1"] }],
      ["paused", { kind: "down", systemIds: ["s1"] }],
    ]);
    expect(failuresToExplain({ rollups, pausedIds: new Set(["paused"]) })).toEqual([
      { configurationId: "down", systemId: "s2" },
      { configurationId: "slow", systemId: "s1" },
    ]);
  });
});
