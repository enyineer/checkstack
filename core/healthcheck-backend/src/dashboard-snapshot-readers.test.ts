import { describe, expect, it } from "bun:test";
import { filterReadableObjectIds, type RpcClient } from "@checkstack/backend-api";
import { healthCheckAccess, healthCheckResourceTypes } from "@checkstack/healthcheck-common";
import type { TriageCreatorIssueReader } from "@checkstack/triage-common";
import {
  healthMetricsSnapshotReader,
  healthStatusSnapshotReader,
} from "./dashboard-snapshot-readers";
import {
  createInheritanceWorld,
  PRIVATE_MARKER,
  stubRpcClient,
  teamRole,
} from "@checkstack/test-utils-backend";

const checkStatus = {
  configurationId: "c",
  configurationName: "API",
  status: "healthy",
  sliceCount: 1,
  failingSliceCount: 0,
};

/** The trusted service client: health only. Triage is NOT readable through it. */
function fakeRpc(): RpcClient {
  const clients = {
    healthcheck: {
      getBulkSystemHealthStatus: async () => ({
        statuses: { s1: { status: "healthy", checkStatuses: [checkStatus] } },
      }),
    },
    catalog: {
      getSystem: async () => ({ id: "s1", name: "Checkout API" }),
    },
  };
  return stubRpcClient({
    forPlugin: (api: { pluginId: string }) =>
      clients[api.pluginId as keyof typeof clients],
  });
}

/** An issue reader bound to a creator who may (or may not) read the incident source. */
function creatorReader({
  issueStatus,
  fails = false,
}: {
  issueStatus: "down" | null | "absent";
  fails?: boolean;
}): TriageCreatorIssueReader {
  return async () => {
    if (fails) throw new Error("triage unavailable");
    return issueStatus === "absent"
      ? []
      : ([
          {
            systemId: "s1",
            status: issueStatus,
            downstream: [],
            issues: [
              {
                kind: "incident",
                kindLabel: "Incident",
                kindReason: "Open incident",
                title: "Checkout outage",
                status: issueStatus,
              },
            ],
          },
        ] as never);
  };
}

type ReadArgs = Parameters<typeof healthStatusSnapshotReader.read>[0];

/**
 * The platform's real decision for a creator who holds the global status rule.
 * The private checks belong to a team the creator is not in.
 */
function gateHiding(...privateIds: string[]): ReadArgs["gate"] {
  const world = createInheritanceWorld({
    childType: healthCheckResourceTypes.configuration,
    kind: "operational",
  });
  world.setTeams({ userId: "creator", teamIds: [] });
  for (const childId of privateIds) {
    world.setChildTuples({
      childId,
      tuples: [PRIVATE_MARKER, teamRole({ teamId: "red", role: "viewer" })],
    });
  }
  return async ({ accessRule, resourceType, ids }) => {
    const readable = await filterReadableObjectIds({
      user: {
        type: "user",
        id: "creator",
        accessRules: [healthCheckAccess.status.qualifiedId],
      },
      auth: world.auth,
      objectType: resourceType ?? "",
      rule: accessRule,
      ids,
    });
    return ids.filter((id) => readable.has(id));
  };
}

const statusPanel = ({
  readIssues = async () => [],
  includeSystemRow = true,
  gate = gateHiding(),
}: {
  readIssues?: TriageCreatorIssueReader;
  includeSystemRow?: boolean;
  gate?: ReadArgs["gate"];
}) =>
  healthStatusSnapshotReader.read({
    query: { includeSystemRow },
    systemId: "s1",
    readIssues,
    gate,
    rpcClient: fakeRpc(),
  } as unknown as ReadArgs);

async function systemRow(readIssues: TriageCreatorIssueReader) {
  const result = await statusPanel({ readIssues });
  if (result.status !== "ok") throw new Error("restricted");
  const frame = result.frames[0];
  if (frame?.kind !== "table") throw new Error("no table");
  return frame.rows.map((row) => ({
    check: row.check,
    status: row.status,
    detail: row.detail,
  }));
}

const statusesOf = async (readIssues: TriageCreatorIssueReader) =>
  (await systemRow(readIssues)).map((row) => row.status);

describe("healthStatusSnapshotReader system row", () => {
  it("shows a system with healthy checks and an open major incident as down", async () => {
    expect(await statusesOf(creatorReader({ issueStatus: "down" }))).toEqual([
      "unhealthy",
      "healthy",
    ]);
  });

  it("keeps a minor-incident-only or issue-free system healthy", async () => {
    expect(await statusesOf(creatorReader({ issueStatus: null }))).toEqual([
      "healthy",
      "healthy",
    ]);
    expect(await statusesOf(creatorReader({ issueStatus: "absent" }))).toEqual([
      "healthy",
      "healthy",
    ]);
  });

  it("falls back to the checks' health when triage fails", async () => {
    expect(
      await statusesOf(creatorReader({ issueStatus: "down", fails: true })),
    ).toEqual(["healthy", "healthy"]);
  });

  it("labels the rolled-up row with the system name, not the bare word System", async () => {
    const [system] = await systemRow(creatorReader({ issueStatus: null }));
    expect(system?.check).toBe("Checkout API (overall)");
  });

  it("explains a verdict-driven status by the issue KIND only (the wall is anonymous)", async () => {
    const [system] = await systemRow(creatorReader({ issueStatus: "down" }));
    expect(system?.detail).toBe("Open incident");
    expect(system?.detail).not.toContain("Checkout outage");
  });
});

describe("healthStatusSnapshotReader is narrowed to the link creator", () => {
  // The same system and the same incident: what differs is only whether the
  // creator may read the incident source. `readIssues` is triage's per-principal
  // gate (see triage-backend `creator-issues.test.ts`); the reader must use it,
  // never the trusted service client, which sees every source.
  it("creator WITH access to the incident source: the system is down", async () => {
    expect(await statusesOf(creatorReader({ issueStatus: "down" }))).toEqual([
      "unhealthy",
      "healthy",
    ]);
  });

  it("creator WITHOUT access: the incident is invisible, the system reads from its checks", async () => {
    // Triage drops the ungranted source, so the creator's group list is empty.
    const withoutAccess = creatorReader({ issueStatus: "absent" });
    expect(await systemRow(withoutAccess)).toEqual([
      { check: "Checkout API (overall)", status: "healthy", detail: null },
      { check: expect.any(String), status: "healthy", detail: null },
    ]);
  });
});

describe("a check the link's creator cannot see", () => {
  it("is not on the status panel; the system row stays", async () => {
    const result = await statusPanel({ gate: gateHiding("c") });
    if (result.status !== "ok") throw new Error("restricted");
    expect(JSON.stringify(result.frames)).toContain("Checkout API (overall)");
    expect(JSON.stringify(result.frames)).not.toContain('"API"');
  });

  it("leaves a panel of only such checks restricted, not empty", async () => {
    expect(
      await statusPanel({ gate: gateHiding("c"), includeSystemRow: false }),
    ).toEqual({ status: "restricted" });
  });

  it("is not on the metrics panel", async () => {
    const result = await healthMetricsSnapshotReader.read({
      query: { metric: "latency", configurationId: "c" },
      systemId: "s1",
      timeRange: { from: new Date(0), to: new Date(1) },
      maxDataPoints: 10,
      gate: gateHiding("c"),
      rpcClient: stubRpcClient({
        forPlugin: () => ({
          getSystemConfigurations: async () => [{ id: "c", name: "API" }],
        }),
      }),
    } as unknown as Parameters<typeof healthMetricsSnapshotReader.read>[0]);
    expect(result).toEqual({ status: "restricted" });
  });
});
