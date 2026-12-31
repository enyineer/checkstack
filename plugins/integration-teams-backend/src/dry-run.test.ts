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

function ctx({
  providerId,
  storedSecretFields = ["webhookUrl"],
}: {
  providerId: string;
  storedSecretFields?: string[];
}) {
  const store = {
    getConnection: mock(async (id: string) =>
      id === "conn-1"
        ? {
            id,
            providerId,
            name: "Main",
            config: {},
            storedSecretFields,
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
  it("reports the request, hides the URL, makes no call or write", async () => {
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    try {
      const result = await post.dryRun!({
        ...ctx({ providerId: TEAMS_PROVIDER_QUALIFIED_ID }),
        config: {
          connectionId: "conn-1",
          title: "T",
          body: "hello",
        },
      });
      expect(result.ok).toBe(true);
      expect(result.dryRun?.summary).toContain("Nothing was sent");
      const payload = result.dryRun?.payload as { method: string; url: string };
      expect(payload.method).toBe("POST");
      expect(payload.url).toBe("<workflow URL of the connection>");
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
          title: "T",
          body: "hello",
        },
        connectionId: "nope",
      },
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("This Teams connection no longer exists.");
  });

  it("reports a connection that has no workflow URL yet", async () => {
    const result = await post.dryRun!({
      ...ctx({ providerId: TEAMS_PROVIDER_QUALIFIED_ID, storedSecretFields: [] }),
      config: { connectionId: "conn-1", body: "hello" },
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("has no workflow URL");
  });

  it("reports a connection of the wrong provider", async () => {
    const result = await post.dryRun!({
      ...ctx({ providerId: "other.provider" }),
      config: {
        connectionId: "conn-1",
        title: "T",
        body: "hello",
      },
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("not a");
  });
});
