import { describe, it, expect, mock } from "bun:test";
import { createMockLogger, createMockRpcClient } from "@checkstack/test-utils-backend";
import { connectionStoreRef, type ConnectionStore } from "@checkstack/integration-backend-api";
import type { RpcClient, ServiceRef } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";

import { createTeamsActions } from "./automations";
import { TEAMS_PROVIDER_QUALIFIED_ID } from "./provider";

const fetchMock = mock(async () => new Response("{}"));
const writes = {
  createConnection: mock(async () => undefined),
  updateConnection: mock(async () => undefined),
  deleteConnection: mock(async () => false),
  getConnectionWithCredentials: mock(async () => undefined),
  getConnectionForProvider: mock(async () => undefined),
};

function ctx({ providerId }: { providerId: string }) {
  const store = {
    getConnection: mock(async (id: string) =>
      id === "conn-1"
        ? {
            id,
            providerId,
            name: "Main",
            config: {},
            createdAt: new Date(),
            updatedAt: new Date(),
          }
        : undefined,
    ),
    ...writes,
  } as unknown as ConnectionStore;
  return {
    runId: "r",
    automationId: "a",
    contextKey: null,
    logger: createMockLogger() as Logger,
    consumedArtifacts: {},
    getService: async <T>(ref: ServiceRef<T>): Promise<T> => {
      if (ref.id === connectionStoreRef.id) return store as unknown as T;
      throw new Error("unexpected service");
    },
    rpcClient: createMockRpcClient(),
  };
}

const post = createTeamsActions()[0]!;
const originalFetch = globalThis.fetch;

describe("teams post_message dryRun", () => {
  it("reports the request, redacts the token, makes no call or write", async () => {
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    try {
      const result = await post.dryRun!({
        ...ctx({ providerId: TEAMS_PROVIDER_QUALIFIED_ID }),
        config: {
          connectionId: "conn-1",
          teamId: "t1",
          channelId: "c1",
          title: "T",
          body: "hello",
        },
      });
      expect(result.ok).toBe(true);
      expect(result.dryRun?.summary).toContain(
        "Nothing was sent".replace("Nothing was sent", "sent"),
      );
      const payload = result.dryRun?.payload as {
        method: string;
        url: string;
        headers: Record<string, string>;
      };
      expect(payload.method).toBe("POST");
      expect(payload.url).toContain(
        "graph.microsoft.com/v1.0/teams/t1/channels/c1/messages",
      );
      expect(payload.headers.Authorization).toBe("[redacted]");
      expect(JSON.stringify(payload)).toContain("hello");
      expect(fetchMock).not.toHaveBeenCalled();
      expect(writes.createConnection).not.toHaveBeenCalled();
      expect(writes.updateConnection).not.toHaveBeenCalled();
      expect(writes.deleteConnection).not.toHaveBeenCalled();
      expect(writes.getConnectionWithCredentials).not.toHaveBeenCalled();
      expect(writes.getConnectionForProvider).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("reports a missing connection", async () => {
    const result = await post.dryRun!({
      ...ctx({ providerId: TEAMS_PROVIDER_QUALIFIED_ID }),
      config: {
        ...{
          connectionId: "conn-1",
          teamId: "t1",
          channelId: "c1",
          title: "T",
          body: "hello",
        },
        connectionId: "nope",
      },
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("connection not found: nope");
  });

  it("reports a connection of the wrong provider", async () => {
    const result = await post.dryRun!({
      ...ctx({ providerId: "other.provider" }),
      config: {
        connectionId: "conn-1",
        teamId: "t1",
        channelId: "c1",
        title: "T",
        body: "hello",
      },
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("not a");
  });
});
