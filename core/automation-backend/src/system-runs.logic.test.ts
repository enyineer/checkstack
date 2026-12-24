import { describe, expect, it } from "bun:test";
import type { SystemAutomationRun } from "@checkstack/automation-common";
import { groupRunsByAutomation } from "./system-runs.logic";

function run(id: string, automationId: string, minute: number): SystemAutomationRun {
  return {
    id,
    automationId,
    triggerId: "t",
    triggerEventId: "e",
    contextKey: "sys-1",
    status: "success",
    failedSteps: 0,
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
