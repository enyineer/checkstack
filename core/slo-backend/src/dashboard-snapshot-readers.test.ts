import { describe, expect, it } from "bun:test";
import { filterReadableObjectIds } from "@checkstack/backend-api";
import type { DashboardSnapshotReadArgs } from "@checkstack/dashboards-backend-api";
import { sloAccess, sloResourceTypes, type SloObjectivesQuery } from "@checkstack/slo-common";
import { createInheritanceWorld, PRIVATE_MARKER, teamRole } from "@checkstack/test-utils-backend";
import { sloObjectivesSnapshotReader } from "./dashboard-snapshot-readers";

const item = {
  objective: { id: "obj-1", name: "Availability", target: 99.9, windowDays: 30 },
  status: { healthCheckConfigurationName: null },
};

/**
 * The platform's real decision for a creator who holds the global SLO rule.
 * Every objective outside `allowed` is private to a team the creator is not in.
 */
function gateFor(allowed: string[]): DashboardSnapshotReadArgs<SloObjectivesQuery>["gate"] {
  const rule = sloAccess.slo.read;
  const objectType = sloResourceTypes.slo;
  const world = createInheritanceWorld({ childType: objectType, kind: "operational" });
  world.setTeams({ userId: "creator", teamIds: [] });
  if (!allowed.includes("obj-1")) {
    world.setChildTuples({
      childId: "obj-1",
      tuples: [PRIVATE_MARKER, teamRole({ teamId: "red", role: "viewer" })],
    });
  }
  return async ({ accessRule, resourceType, ids }) => {
    const readable = await filterReadableObjectIds({
      user: {
        type: "user",
        id: "creator",
        accessRules: [rule.qualifiedId],
      },
      auth: world.auth,
      objectType: resourceType ?? objectType,
      rule: accessRule,
      ids,
    });
    return ids.filter((id) => readable.has(id));
  };
}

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
    gate: gateFor(allowed),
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
