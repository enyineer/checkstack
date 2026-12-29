import { describe, expect, it } from "bun:test";
import type { DashboardSnapshotReadArgs } from "@checkstack/dashboards-backend-api";
import type { SloObjectivesQuery } from "@checkstack/slo-common";
import { sloObjectivesSnapshotReader } from "./dashboard-snapshot-readers";

const item = {
  objective: { id: "obj-1", name: "Availability", target: 99.9, windowDays: 30 },
  status: { healthCheckConfigurationName: null },
};

function args({
  mode,
  allowed,
  calls,
}: {
  mode: string;
  allowed: string[];
  calls: string[];
}): DashboardSnapshotReadArgs<SloObjectivesQuery> {
  const client = {
    getObjectivesForSystem: async () => {
      calls.push("getObjectivesForSystem");
      return [item];
    },
    getDailySnapshots: async () => {
      calls.push("getDailySnapshots");
      return { snapshots: [] };
    },
  };
  return {
    query: { mode, objectiveId: "" } as unknown as SloObjectivesQuery,
    systemId: "sys",
    timeRange: {
      from: new Date("2026-01-01T00:00:00Z"),
      to: new Date("2026-01-08T00:00:00Z"),
    },
    maxDataPoints: 300,
    readIssues: async () => [],
    gate: async ({ ids }) => ids.filter((id) => allowed.includes(id)),
    rpcClient: {
      forPlugin: () => client,
    } as unknown as DashboardSnapshotReadArgs<SloObjectivesQuery>["rpcClient"],
  };
}

describe("sloObjectivesSnapshotReader", () => {
  it("is restricted, and reads no history, when no objective is readable", async () => {
    const calls: string[] = [];
    const result = await sloObjectivesSnapshotReader.read(
      args({ mode: "budget", allowed: [], calls }),
    );
    expect(result).toEqual({ status: "restricted" });
    expect(calls).not.toContain("getDailySnapshots");
  });

  it("shows the current status of readable objectives only", async () => {
    const read = (allowed: string[]) =>
      sloObjectivesSnapshotReader.read(args({ mode: "status", allowed, calls: [] }));
    expect(await read([])).toEqual({ status: "restricted" });
    expect((await read(["obj-1"])).status).toBe("ok");
  });

  it("reads the history of a readable objective", async () => {
    const calls: string[] = [];
    const result = await sloObjectivesSnapshotReader.read(
      args({ mode: "budget", allowed: ["obj-1"], calls }),
    );
    expect(result.status).toBe("ok");
    expect(calls).toContain("getDailySnapshots");
  });
});
