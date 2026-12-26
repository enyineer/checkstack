import { describe, expect, it } from "bun:test";
import type { SystemAutomationRuns } from "@checkstack/automation-common";
import {
  automationsTabState,
  RUNS_PER_AUTOMATION,
  summarizeSystemRuns,
  systemRunsQueryInput,
} from "./system-hub.logic";

type Automation = SystemAutomationRuns["automations"][number];

function run(
  id: string,
  startedAt: string,
  status: Automation["runs"][number]["status"] = "success",
  failedSteps = status === "failed" ? 1 : 0,
): Automation["runs"][number] {
  return {
    id,
    automationId: "a",
    triggerId: "t",
    triggerEventId: "healthcheck.system_degraded",
    contextKey: "sys-1",
    status,
    failedSteps,
    startedAt: new Date(startedAt),
  };
}

function automation(
  id: string,
  runs: Automation["runs"],
  overrides: Partial<Automation> = {},
): Automation {
  return { id, name: id, enabled: true, runs, ...overrides };
}

describe("systemRunsQueryInput", () => {
  it("is stable for one system so the probe and the body share a key", () => {
    expect(systemRunsQueryInput({ systemId: "s1" })).toEqual({
      systemId: "s1",
      limit: 50,
    });
  });
});

describe("summarizeSystemRuns", () => {
  it("is empty without runs and skips automations that have none", () => {
    expect(summarizeSystemRuns({ automations: undefined })).toEqual([]);
    expect(
      summarizeSystemRuns({ automations: [automation("a", [])] }),
    ).toEqual([]);
  });

  it("orders automations by their newest run and runs newest first", () => {
    const groups = summarizeSystemRuns({
      automations: [
        automation("older", [run("r1", "2026-12-08T10:00:00Z")]),
        automation("newer", [
          run("r2", "2026-12-08T11:00:00Z"),
          run("r3", "2026-12-08T12:00:00Z", "failed"),
        ]),
      ],
    });
    expect(groups.map((g) => g.id)).toEqual(["newer", "older"]);
    expect(groups[0]?.recentRuns.map((r) => r.id)).toEqual(["r3", "r2"]);
    expect(groups[0]?.lastStatus).toBe("failed");
    expect(groups[0]?.failedCount).toBe(1);
  });

  it("caps the runs per automation and counts the rest", () => {
    const runs = Array.from({ length: RUNS_PER_AUTOMATION + 3 }, (_, i) =>
      run(`r${i}`, `2026-12-08T${String(10 + i).padStart(2, "0")}:00:00Z`),
    );
    const [group] = summarizeSystemRuns({ automations: [automation("a", runs)] });
    expect(group?.recentRuns).toHaveLength(RUNS_PER_AUTOMATION);
    expect(group?.hiddenRunCount).toBe(3);
  });
});

describe("automationsTabState", () => {
  it("hides the tab when no automation acted on the system", () => {
    expect(automationsTabState({ automations: [], loading: false })).toEqual({
      visible: false,
      count: 0,
      problemCount: 0,
      loading: false,
    });
  });

  it("counts automations and the ones whose newest run failed", () => {
    const state = automationsTabState({
      automations: [
        automation("ok", [
          run("r1", "2026-12-08T10:00:00Z", "failed"),
          run("r2", "2026-12-08T11:00:00Z", "success"),
        ]),
        automation("bad", [run("r3", "2026-12-08T12:00:00Z", "failed")]),
      ],
      loading: false,
    });
    expect(state).toEqual({
      visible: true,
      count: 2,
      problemCount: 1,
      loading: false,
    });
  });

  it("counts a newest run that went on after a failed step", () => {
    const state = automationsTabState({
      automations: [automation("a", [run("r1", "2026-12-08T10:00:00Z", "success", 1)])],
      loading: false,
    });
    expect(state.problemCount).toBe(1);
  });

  it("passes the loading flag through", () => {
    expect(automationsTabState({ automations: undefined, loading: true })).toEqual({
      visible: false,
      count: 0,
      problemCount: 0,
      loading: true,
    });
  });
});
