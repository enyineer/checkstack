import { describe, expect, it } from "bun:test";
import type { TriageGroup } from "@checkstack/triage-common";
import {
  CORE_WIDGET_WALL_NOTES,
  buildSystemHealthFrame,
  systemHealthWidgetReader,
} from "./core-widget-readers";
import type { DashboardWidgetSnapshotReadArgs } from "@checkstack/dashboards-backend-api";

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
      downstream: [],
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

  it("labels its count column with the Problems glossary, never 'Issues'", () => {
    const { frame } = buildSystemHealthFrame({ groups: [group({})], systemCount: 1 });
    if (frame.kind !== "table") throw new Error("expected a table frame");
    const labels = frame.columns.map((column) => column.label);
    expect(labels).toEqual(["System", "Status", "Problems"]);
    expect(labels.filter((label) => /\bissues?\b/i.test(label))).toEqual([]);
  });
});

describe("systemHealthWidgetReader", () => {
  /**
   * `sources` models triage's per-source gate: a creator WITHOUT access to the
   * `incident` source gets no groups from it, exactly like `readIssues`.
   */
  function args({
    readable,
    creatorSources,
    calls,
  }: {
    readable: string[];
    creatorSources: string[];
    calls: string[][];
  }): DashboardWidgetSnapshotReadArgs {
    const clients = {
      getEntities: async () => ({
        systems: [{ id: "s1" }, { id: "s2" }, { id: "s-hidden" }],
        groups: [],
      }),
      // The TRUSTED read: it would see every source. The reader must not use it.
      getIssues: async () => {
        throw new Error("the trusted triage read must not be used");
      },
    };
    return {
      widgetId: "dashboard.system-health",
      timeRange: { from: new Date(0), to: new Date(1) },
      readableSystemIds: async (ids) => ids.filter((id) => readable.includes(id)),
      gate: async ({ ids }) => [...ids],
      readIssues: async ({ systemIds }) => {
        calls.push([...systemIds]);
        const all = [
          group({ systemId: "s1" }),
          group({ systemId: "s-hidden", systemName: "Hidden payroll" }),
        ];
        return creatorSources.includes("incident") ? all : [];
      },
      rpcClient: {
        forPlugin: () => clients,
      } as unknown as DashboardWidgetSnapshotReadArgs["rpcClient"],
    };
  }

  it("shows a creator who may read the source its systems with issues, readable systems only", async () => {
    const calls: string[][] = [];
    const result = await systemHealthWidgetReader.read(
      args({ readable: ["s1", "s2"], creatorSources: ["incident"], calls }),
    );
    if (result.status !== "ok") throw new Error("expected ok");
    expect(calls).toEqual([["s1", "s2"]]);
    expect(result.title).toBe("System health: 1 of 2 need attention");
    expect(JSON.stringify(result)).not.toContain("Hidden payroll");
  });

  it("shows all clear for a creator who may not read the source of the issue", async () => {
    const calls: string[][] = [];
    const result = await systemHealthWidgetReader.read(
      args({ readable: ["s1", "s2"], creatorSources: [], calls }),
    );
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.title).toBe("System health");
    const [frame] = result.frames;
    if (frame?.kind !== "table") throw new Error("expected a table");
    expect(frame.rows).toEqual([{ system: "All 2 systems", status: "up", issues: 0 }]);
  });

  it("reads no issues when the creator can read no system", async () => {
    const calls: string[][] = [];
    const result = await systemHealthWidgetReader.read(
      args({ readable: [], creatorSources: ["incident"], calls }),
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
