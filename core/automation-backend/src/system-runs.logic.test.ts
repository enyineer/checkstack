import { describe, expect, it } from "bun:test";
import type { SystemAutomationRun } from "@checkstack/automation-common";
import {
  collectReadableSystemRuns,
  groupRunsByAutomation,
} from "./system-runs.logic";

function run(id: string, automationId: string, minute: number): SystemAutomationRun {
  return {
    id,
    automationId,
    triggerId: "t",
    triggerEventId: "e",
    contextKey: "sys-1",
    status: "success",
    startedAt: new Date(Date.UTC(2026, 0, 1, 0, minute)),
  };
}

/** Newest first, like the SQL query. */
const SOURCE = [
  run("r6", "a-private", 6),
  run("r5", "a-team", 5),
  run("r4", "a-private", 4),
  run("r3", "a-team", 3),
  run("r2", "a-other", 2),
  run("r1", "a-team", 1),
];

function fetcher(rows: SystemAutomationRun[]) {
  const calls: Array<{ offset: number; size: number }> = [];
  return {
    calls,
    fetchBatch: async ({ offset, size }: { offset: number; size: number }) => {
      calls.push({ offset, size });
      return rows.slice(offset, offset + size);
    },
  };
}

describe("collectReadableSystemRuns", () => {
  it("returns every run up to limit when no filter applies (global reader / service)", async () => {
    const { fetchBatch } = fetcher(SOURCE);
    const runs = await collectReadableSystemRuns({ limit: 4, fetchBatch });
    expect(runs.map((r) => r.id)).toEqual(["r6", "r5", "r4", "r3"]);
  });

  it("a team-scoped caller only gets runs of automations they can read, and the limit counts readable runs", async () => {
    const { fetchBatch } = fetcher(SOURCE);
    const asked: string[][] = [];
    const runs = await collectReadableSystemRuns({
      limit: 3,
      fetchBatch,
      filterReadableAutomationIds: async ({ ids }) => {
        asked.push(ids);
        return ids.filter((id) => id === "a-team");
      },
    });
    expect(runs.map((r) => r.id)).toEqual(["r5", "r3", "r1"]);
    // One batch, one filter call with the distinct automation ids.
    expect(asked).toEqual([["a-private", "a-team", "a-other"]]);
  });

  it("a caller who can read no automation gets nothing", async () => {
    const { fetchBatch } = fetcher(SOURCE);
    const runs = await collectReadableSystemRuns({
      limit: 10,
      fetchBatch,
      filterReadableAutomationIds: async () => [],
    });
    expect(runs).toEqual([]);
  });

  it("keeps scanning past unreadable batches and stops at maxScanned", async () => {
    const many = Array.from({ length: 120 }, (_, i) =>
      run(`p${i}`, i < 100 ? "a-private" : "a-team", 200 - i),
    );
    const { fetchBatch, calls } = fetcher(many);
    const runs = await collectReadableSystemRuns({
      limit: 5,
      fetchBatch,
      filterReadableAutomationIds: async ({ ids }) =>
        ids.filter((id) => id === "a-team"),
    });
    expect(runs).toHaveLength(5);
    expect(calls.length).toBeGreaterThan(1);

    const capped = fetcher(many);
    const none = await collectReadableSystemRuns({
      limit: 5,
      fetchBatch: capped.fetchBatch,
      filterReadableAutomationIds: async ({ ids }) =>
        ids.filter((id) => id === "a-team"),
      maxScanned: 60,
    });
    expect(none).toEqual([]);
  });
});

describe("groupRunsByAutomation", () => {
  it("groups by automation in newest-run order and drops unknown automations", () => {
    const grouped = groupRunsByAutomation({
      runs: SOURCE,
      automations: [
        { id: "a-team", name: "Team", enabled: true },
        { id: "a-private", name: "Private", enabled: false },
      ],
    });
    expect(grouped.automations.map((a) => a.id)).toEqual([
      "a-private",
      "a-team",
    ]);
    expect(grouped.automations[1].runs.map((r) => r.id)).toEqual([
      "r5",
      "r3",
      "r1",
    ]);
    expect(grouped.automations[0].enabled).toBe(false);
  });
});
