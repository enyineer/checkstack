import { describe, it, expect } from "bun:test";
import { Versioned } from "@checkstack/common";
import { call } from "@orpc/server";
import { z } from "zod";
import type { SafeDatabase } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { createIntegrationRouter } from "./router";
import type { IntegrationProviderRegistry } from "./provider-registry";
import type { ConnectionStore } from "@checkstack/integration-backend-api";
import { ConnectionNotFoundError } from "./connection-store";
import type * as schema from "./schema";

const connectionConfig = new Versioned({
  version: 1,
  schema: z.object({ baseUrl: z.string().url() }),
});

function build({
  updateConnection,
  existing = true,
}: {
  updateConnection: ConnectionStore["updateConnection"];
  existing?: boolean;
}) {
  const registry = {
    getProvider: () => ({ qualifiedId: "demo.provider", config: connectionConfig }),
  } as unknown as IntegrationProviderRegistry;
  const store = {
    getConnectionWithCredentials: async () =>
      existing
        ? {
            id: "c1",
            providerId: "demo.provider",
            name: "n",
            config: { baseUrl: "https://a.test" },
            createdAt: new Date(),
            updatedAt: new Date(),
          }
        : undefined,
    getConnection: async () => ({ configPreview: {} }),
    updateConnection,
  } as unknown as ConnectionStore;
  const noop = () => {};
  return createIntegrationRouter({
    listUsageContributors: () => [],
    db: {} as unknown as SafeDatabase<typeof schema>,
    providerRegistry: registry,
    connectionStore: store,
    logger: { debug: noop, info: noop, warn: noop, error: noop } as never,
  });
}

const ok: ConnectionStore["updateConnection"] = async () =>
  ({
    id: "c1",
    providerId: "demo.provider",
    name: "n",
    config: {},
    createdAt: new Date(),
    updatedAt: new Date(),
  }) as never;

describe("updateConnection error mapping", () => {
  it("maps an unknown connection to NOT_FOUND", async () => {
    const router = build({ updateConnection: ok, existing: false });
    await expect(
      call(
        router.updateConnection,
        { id: "c1", updates: { config: { baseUrl: "https://b.test" } } },
        { context: createMockRpcContext() },
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("maps a store not-found to NOT_FOUND", async () => {
    const router = build({
      updateConnection: async () => {
        throw new ConnectionNotFoundError("c1");
      },
    });
    await expect(
      call(
        router.updateConnection,
        { id: "c1", updates: { name: "x" } },
        { context: createMockRpcContext() },
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("maps an invalid merged config to BAD_REQUEST", async () => {
    const router = build({ updateConnection: ok });
    await expect(
      call(
        router.updateConnection,
        { id: "c1", updates: { config: { baseUrl: "nope" } } },
        { context: createMockRpcContext() },
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("does not disguise an unexpected failure as NOT_FOUND", async () => {
    const router = build({
      updateConnection: async () => {
        throw new Error("db down");
      },
    });
    const err = await call(
      router.updateConnection,
      { id: "c1", updates: { name: "x" } },
      { context: createMockRpcContext() },
    ).catch((e: unknown) => e);
    expect((err as { code?: string }).code).not.toBe("NOT_FOUND");
  });
});
