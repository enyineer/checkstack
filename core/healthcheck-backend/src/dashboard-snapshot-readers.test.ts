import { describe, expect, it } from "bun:test";
import type { RpcClient } from "@checkstack/backend-api";
import type { TriageCreatorIssueReader } from "@checkstack/triage-common";
import { healthStatusSnapshotReader } from "./dashboard-snapshot-readers";
import { stubRpcClient } from "@checkstack/test-utils-backend";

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

async function systemRow(readIssues: TriageCreatorIssueReader) {
  const result = await healthStatusSnapshotReader.read({
    query: { includeSystemRow: true },
    systemId: "s1",
    readIssues,
    rpcClient: fakeRpc(),
  } as unknown as Parameters<typeof healthStatusSnapshotReader.read>[0]);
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
