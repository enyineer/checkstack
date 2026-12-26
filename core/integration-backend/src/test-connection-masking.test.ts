import { describe, it, expect } from "bun:test";
import { call } from "@orpc/server";
import { type SafeDatabase } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { createIntegrationRouter } from "./router";
import type { IntegrationProviderRegistry } from "./provider-registry";
import type { ConnectionStore } from "@checkstack/integration-backend-api";
import type * as schema from "./schema";

/**
 * M4 — `testConnection` resolves the connection WITH credentials and runs
 * the provider's `testConnection`. A provider error that echoes the
 * credential must be masked before it is returned to the (manage-access)
 * browser. There is no run-scoped registry on this path, so the router
 * builds a per-call mask set from the resolved config's string leaves.
 */

const SECRET = "super-secret-token-abc123";

function fakeProviderRegistry({
  testConnection = async () => {
    throw new Error(`401 Unauthorized using Bearer ${SECRET} against demo`);
  },
}: {
  testConnection?: (params: { config: unknown }) => Promise<{
    ok: boolean;
    message: string;
    details?: string;
  }>;
} = {}): IntegrationProviderRegistry {
  return {
    register() {},
    getProviders: () => [],
    hasProvider: () => true,
    getProviderConnectionSchema: () => undefined,
    getProvider: (qualifiedId: string) =>
      qualifiedId === "demo.provider"
        ? {
            id: "provider",
            qualifiedId: "demo.provider",
            ownerPluginId: "demo",
            label: "Demo",
            // Echoes the resolved token in its error — the leak vector.
            testConnection,
          }
        : undefined,
  } as unknown as IntegrationProviderRegistry;
}

function fakeConnectionStore(): ConnectionStore {
  return {
    listConnections: async () => [],
    getConnection: async () => undefined,
    getConnectionWithCredentials: async () => ({
      id: "conn-1",
      providerId: "demo.provider",
      name: "Demo connection",
      // Resolved credentials live here.
      config: { apiToken: SECRET, baseUrl: "https://demo.example" },
      createdAt: new Date(),
      updatedAt: new Date(),
    }),
    createConnection: async () => {
      throw new Error("nope");
    },
    updateConnection: async () => {
      throw new Error("nope");
    },
    deleteConnection: async () => false,
    findConnectionProvider: async () => "demo.provider",
  } as unknown as ConnectionStore;
}

function buildRouter({
  providerRegistry = fakeProviderRegistry(),
}: { providerRegistry?: IntegrationProviderRegistry } = {}) {
  const noopLogger = {
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
  } as unknown as Parameters<typeof createIntegrationRouter>[0]["logger"];
  return createIntegrationRouter({
    listUsageContributors: () => [],
    db: {} as unknown as SafeDatabase<typeof schema>,
    providerRegistry,
    connectionStore: fakeConnectionStore(),
    logger: noopLogger,
  });
}

describe("M4 — testConnection masks provider errors that echo credentials", () => {
  it("redacts the resolved token in the returned error message", async () => {
    const router = buildRouter();
    const result = await call(
      router.testConnection,
      { id: "conn-1" },
      { context: createMockRpcContext() },
    );

    expect(result.ok).toBe(false);
    expect(result.message).not.toContain(SECRET);
    expect(result.message).toContain("****");
    expect(result.message).toBe(
      "401 Unauthorized using Bearer **** against demo",
    );
  });
});

describe("test-connection results use the canonical shape", () => {
  const context = createMockRpcContext();

  it("passes a provider outcome through and measures the duration", async () => {
    const router = buildRouter({
      providerRegistry: fakeProviderRegistry({
        testConnection: async ({ config }) => ({
          ok: false,
          message: "Rejected",
          details: JSON.stringify(Object.keys(config as object)),
        }),
      }),
    });
    const result = await call(
      router.testConnection,
      { id: "conn-1" },
      { context },
    );
    expect(result).toMatchObject({ ok: false, message: "Rejected" });
    expect(result.details).toBe('["apiToken","baseUrl"]');
    expect(typeof result.durationMs).toBe("number");
  });

  it("returns ok for a passing provider", async () => {
    const router = buildRouter({
      providerRegistry: fakeProviderRegistry({
        testConnection: async () => ({ ok: true, message: "Connected" }),
      }),
    });
    const result = await call(
      router.testConnection,
      { id: "conn-1" },
      { context },
    );
    expect(result).toMatchObject({ ok: true, message: "Connected" });
  });

  it("turns a thrown error of a draft config into a masked failed result", async () => {
    const router = buildRouter();
    const result = await call(
      router.testProviderConnection,
      { providerId: "demo.provider", config: { apiToken: SECRET } },
      { context },
    );
    expect(result.ok).toBe(false);
    expect(result.message).toBe(
      "401 Unauthorized using Bearer **** against demo",
    );
    expect(typeof result.durationMs).toBe("number");
  });

  it("answers an unknown provider with a failed result", async () => {
    const router = buildRouter();
    const result = await call(
      router.testProviderConnection,
      { providerId: "nope.provider", config: {} },
      { context },
    );
    expect(result).toEqual({ ok: false, message: "Provider not found" });
  });
});
