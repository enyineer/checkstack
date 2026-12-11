import { describe, expect, it } from "bun:test";
import type { HealthMatrix } from "../pages/healthChecksIndex.logic";
import { checkStatusRows, checkStatusSummary } from "./check-status.logic";

const at = new Date("2026-12-11T10:00:00Z");
const matrix: HealthMatrix = {
  shop: {
    checkStatuses: [
      { configurationId: "c1", status: "unhealthy", lastRunAt: at },
      { configurationId: "other", status: "healthy", lastRunAt: at },
    ],
    environments: {
      prod: { checkStatuses: [{ configurationId: "c1", status: "unhealthy", lastRunAt: at }] },
      stage: { checkStatuses: [{ configurationId: "c1", status: "healthy", lastRunAt: at }] },
    },
  },
  blog: { checkStatuses: [{ configurationId: "c1", status: "healthy", lastRunAt: at }], environments: {} },
};
const systems = [
  { id: "shop", name: "Shop" },
  { id: "blog", name: "Blog" },
  { id: "new", name: "New" },
];
const environmentNames = new Map([
  ["prod", "Production"],
  ["stage", "Staging"],
]);

describe("checkStatusRows", () => {
  // Regression (final UX critique H3): a saved check showed no status at all.
  it("gives each assigned system this check's status, last run and environments", () => {
    const rows = checkStatusRows({ configurationId: "c1", systems, matrix, environmentNames, paused: false });
    expect(rows.map((row) => [row.systemName, row.kind, row.lastRunAt])).toEqual([
      ["Shop", "down", at],
      ["Blog", "up", at],
      ["New", "nodata", undefined],
    ]);
    expect(rows[0]?.environments).toEqual([
      { id: "prod", name: "Production", kind: "down" },
      { id: "stage", name: "Staging", kind: "up" },
    ]);
  });

  it("reads paused for a paused check", () => {
    const rows = checkStatusRows({ configurationId: "c1", systems, matrix, environmentNames, paused: true });
    expect(rows[0]?.kind).toBe("paused");
  });
});

describe("checkStatusSummary", () => {
  const rows = checkStatusRows({ configurationId: "c1", systems, matrix, environmentNames, paused: false });

  it("names how many systems fail", () => {
    expect(checkStatusSummary({ rows, paused: false })).toBe("Failing on 1 of 3 systems.");
  });

  it("says it is waiting right after Save and start", () => {
    const fresh = checkStatusRows({ configurationId: "c1", systems: [{ id: "new", name: "New" }], matrix, environmentNames, paused: false });
    expect(checkStatusSummary({ rows: fresh, paused: false })).toBe(
      "Waiting for the first run. This page updates when it lands.",
    );
  });

  it("covers passing, partial, paused and unassigned", () => {
    const blog = checkStatusRows({ configurationId: "c1", systems: [systems[1]!], matrix, environmentNames, paused: false });
    expect(checkStatusSummary({ rows: blog, paused: false })).toBe("Passing on its system.");
    const partial = checkStatusRows({ configurationId: "c1", systems: [systems[1]!, systems[2]!], matrix, environmentNames, paused: false });
    expect(checkStatusSummary({ rows: partial, paused: false })).toBe(
      "Passing on 1 of 2 systems; the others have not run yet.",
    );
    expect(checkStatusSummary({ rows, paused: true })).toBe("Paused on every system.");
    expect(checkStatusSummary({ rows: [], paused: false })).toBe("Not running: assign a system to start it.");
  });
});
