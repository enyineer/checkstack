import { describe, expect, it } from "bun:test";
import type { TriageGroup } from "@checkstack/triage-common";
import {
  CORE_WIDGET_WALL_NOTES,
  buildSystemHealthFrame,
  systemHealthWidgetReader,
} from "./core-widget-readers";
import type { DashboardWidgetSnapshotReadArgs } from "./snapshots";

function group(overrides: Partial<TriageGroup>): TriageGroup {
  return {
    systemId: "s1",
    systemName: "Checkout",
    systemHref: null,
    ownerTeam: null,
    status: "down",
    worstSeverity: "critical",
    since: null,
    issues: [
      {
        title: "SECRET-ISSUE-TITLE from a log source",
        detail: "SECRET-ISSUE-DETAIL",
      } as unknown as TriageGroup["issues"][number],
    ],
    foldedTotal: 1,
    downstreamSystemIds: [],
    acknowledgement: null,
    snoozedUntil: null,
    fingerprint: "x",
    ...overrides,
  } as TriageGroup;
}

describe("buildSystemHealthFrame", () => {
  it("shows an all-clear row when nothing needs attention", () => {
    const { title, frame } = buildSystemHealthFrame({ groups: [], systemCount: 12 });
    expect(title).toBe("System health");
    expect(frame.rows).toEqual([
      { system: "All 12 systems", status: "up", issues: 0 },
    ]);
  });

  it("lists the systems that need attention with counts only", () => {
    const { title, frame } = buildSystemHealthFrame({
      groups: [group({}), group({ systemId: "s2", systemName: "Billing", status: null })],
      systemCount: 5,
    });
    expect(title).toBe("System health: 2 of 5 need attention");
    expect(frame.rows).toEqual([
      { system: "Checkout", status: "down", issues: 1 },
      { system: "Billing", status: "nodata", issues: 1 },
    ]);
    expect(JSON.stringify(frame)).not.toContain("SECRET");
  });
});

describe("systemHealthWidgetReader", () => {
  function args({
    readable,
    calls,
  }: {
    readable: string[];
    calls: string[][];
  }): DashboardWidgetSnapshotReadArgs {
    const clients = {
      getEntities: async () => ({
        systems: [{ id: "s1" }, { id: "s2" }, { id: "s-hidden" }],
        groups: [],
      }),
      getIssues: async ({ systemIds }: { systemIds: string[] }) => {
        calls.push(systemIds);
        return {
          groups: [
            group({ systemId: "s1" }),
            // A trusted read may answer systems the creator cannot read.
            group({ systemId: "s-hidden", systemName: "Hidden payroll" }),
          ],
        };
      },
    };
    return {
      widgetId: "dashboard.system-health",
      timeRange: { from: new Date(0), to: new Date(1) },
      readableSystemIds: async (ids) => ids.filter((id) => readable.includes(id)),
      gate: async ({ ids }) => [...ids],
      rpcClient: {
        forPlugin: () => clients,
      } as unknown as DashboardWidgetSnapshotReadArgs["rpcClient"],
    };
  }

  it("serves only the systems the creator may read", async () => {
    const calls: string[][] = [];
    const result = await systemHealthWidgetReader.read(
      args({ readable: ["s1", "s2"], calls }),
    );
    if (result.status !== "ok") throw new Error("expected ok");
    expect(calls).toEqual([["s1", "s2"]]);
    expect(result.title).toBe("System health: 1 of 2 need attention");
    expect(JSON.stringify(result)).not.toContain("Hidden payroll");
  });

  it("reads no issues when the creator can read no system", async () => {
    const calls: string[][] = [];
    const result = await systemHealthWidgetReader.read(
      args({ readable: [], calls }),
    );
    if (result.status !== "ok") throw new Error("expected ok");
    expect(calls).toEqual([]);
    expect(JSON.stringify(result)).not.toContain("Hidden payroll");
  });
});

describe("CORE_WIDGET_WALL_NOTES", () => {
  it("explains the two core widgets without a wall form", () => {
    expect(Object.keys(CORE_WIDGET_WALL_NOTES).toSorted()).toEqual([
      "dashboard.recent-activity",
      "dashboard.welcome",
    ]);
  });
});
