import { describe, expect, it } from "bun:test";
import type { RpcClient } from "@checkstack/backend-api";
import { healthStatusSnapshotReader } from "./dashboard-snapshot-readers";

const checkStatus = {
  configurationId: "c",
  configurationName: "API",
  status: "healthy",
  sliceCount: 1,
  failingSliceCount: 0,
};

function fakeRpc({
  issueStatus,
  triageFails = false,
}: {
  issueStatus: "down" | null | "absent";
  triageFails?: boolean;
}): RpcClient {
  const clients = {
    healthcheck: {
      getBulkSystemHealthStatus: async () => ({
        statuses: { s1: { status: "healthy", checkStatuses: [checkStatus] } },
      }),
    },
    triage: {
      getIssues: async () => {
        if (triageFails) throw new Error("triage unavailable");
        return {
          groups:
            issueStatus === "absent" ? [] : [{ systemId: "s1", status: issueStatus }],
        };
      },
    },
  };
  return {
    forPlugin: (api: { pluginId: string }) =>
      clients[api.pluginId as keyof typeof clients],
  } as unknown as RpcClient;
}

async function systemRowStatus(rpcClient: RpcClient) {
  const result = await healthStatusSnapshotReader.read({
    query: { includeSystemRow: true },
    systemId: "s1",
    rpcClient,
  } as Parameters<typeof healthStatusSnapshotReader.read>[0]);
  if (result.status !== "ok") throw new Error("restricted");
  const frame = result.frames[0];
  if (frame?.kind !== "table") throw new Error("no table");
  return frame.rows.map((row) => row.status);
}

describe("healthStatusSnapshotReader system row", () => {
  it("shows a system with healthy checks and an open major incident as down", async () => {
    expect(await systemRowStatus(fakeRpc({ issueStatus: "down" }))).toEqual([
      "unhealthy",
      "healthy",
    ]);
  });

  it("keeps a minor-incident-only or issue-free system healthy", async () => {
    expect(await systemRowStatus(fakeRpc({ issueStatus: null }))).toEqual([
      "healthy",
      "healthy",
    ]);
    expect(await systemRowStatus(fakeRpc({ issueStatus: "absent" }))).toEqual([
      "healthy",
      "healthy",
    ]);
  });

  it("falls back to the checks' health when triage fails", async () => {
    expect(
      await systemRowStatus(fakeRpc({ issueStatus: "down", triageFails: true })),
    ).toEqual(["healthy", "healthy"]);
  });
});
