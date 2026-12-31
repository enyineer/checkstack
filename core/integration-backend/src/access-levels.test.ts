import { testPluginMetadata } from "@checkstack/common";
import { describe, it, expect } from "bun:test";
import { call } from "@orpc/server";
import { type SafeDatabase } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { createIntegrationRouter } from "./router";
import type { IntegrationProviderRegistry } from "./provider-registry";
import type { ConnectionStore } from "@checkstack/integration-backend-api";
import type * as schema from "./schema";

/**
 * Read / operate / manage on integrations. A viewer sees the providers and the
 * saved connections (the config preview is redacted by the store, so no secret
 * reaches a reader), an operator may also test a saved connection, and only a
 * manager may change one.
 */

const provider = {
  id: "provider",
  qualifiedId: "demo.provider",
  ownerPluginId: "demo",
  label: "Demo",
  config: { schema: {}, version: 1 },
  testConnection: async () => ({ ok: true, message: "ok" }),
};

const registry = {
  register() {},
  getProviders: () => [provider],
  hasProvider: () => true,
  getProviderConnectionSchema: () => ({ type: "object" }),
  getProvider: (qualifiedId: string) =>
    qualifiedId === "demo.provider" ? provider : undefined,
} as unknown as IntegrationProviderRegistry;

const redactedConnection = {
  id: "conn-1",
  providerId: "demo.provider",
  name: "Demo connection",
  configPreview: { baseUrl: "https://demo.example" },
  storedSecretFields: [],
  createdAt: new Date(),
  updatedAt: new Date(),
};

const store = {
  listConnections: async () => [redactedConnection],
  getConnection: async () => redactedConnection,
  getConnectionWithCredentials: async () => ({
    id: "conn-1",
    providerId: "demo.provider",
    name: "Demo connection",
    config: { apiToken: "secret", baseUrl: "https://demo.example" },
    createdAt: new Date(),
    updatedAt: new Date(),
  }),
  createConnection: async () => ({ ...redactedConnection, id: "new" }),
  findConnectionProvider: async () => "demo.provider",
} as unknown as ConnectionStore;

const router = createIntegrationRouter({
    listUsageContributors: () => [],
  db: {} as unknown as SafeDatabase<typeof schema>,
  providerRegistry: registry,
  connectionStore: store,
  logger: {
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
  } as unknown as Parameters<typeof createIntegrationRouter>[0]["logger"],
});

function contextWith(accessRules: string[]) {
  return createMockRpcContext({
    user: { type: "user", id: "user-1", accessRules },
    pluginMetadata: testPluginMetadata({ pluginId: "integration" }),
  });
}

const viewer = ["integration.integration.read"];
const operator = ["integration.integration.operate"];
const manager = ["integration.integration.manage"];

describe("integration read level", () => {
  it("lets a viewer list providers, list connections and open one", async () => {
    const context = contextWith(viewer);
    expect(await call(router.listProviders, undefined, { context })).toHaveLength(1);
    const connections = await call(
      router.listConnections,
      { providerId: "demo.provider" },
      { context },
    );
    expect(connections).toEqual([redactedConnection]);
    expect(JSON.stringify(connections)).not.toContain("secret");
    expect(
      (await call(router.getConnection, { id: "conn-1" }, { context })).id,
    ).toBe("conn-1");
  });

  it("denies a caller with no integration rule", async () => {
    const context = contextWith([]);
    await expect(
      call(router.listConnections, { providerId: "demo.provider" }, { context }),
    ).rejects.toThrow(/FORBIDDEN|Missing access/i);
  });

  it("does not let a viewer test or change a connection", async () => {
    const context = contextWith(viewer);
    await expect(
      call(router.testConnection, { id: "conn-1" }, { context }),
    ).rejects.toThrow(/FORBIDDEN|Missing access/i);
    await expect(
      call(
        router.createConnection,
        { providerId: "demo.provider", name: "x", config: {} },
        { context },
      ),
    ).rejects.toThrow(/FORBIDDEN|Missing access/i);
  });
});

describe("integration operate level", () => {
  it("lets an operator test a saved connection but not change one", async () => {
    const context = contextWith(operator);
    const result = await call(router.testConnection, { id: "conn-1" }, { context });
    expect(result.ok).toBe(true);
    await expect(
      call(
        router.createConnection,
        { providerId: "demo.provider", name: "x", config: {} },
        { context },
      ),
    ).rejects.toThrow(/FORBIDDEN|Missing access/i);
  });

  it("a failed test reads as a sentence, with the system code under details", async () => {
    const working = provider.testConnection;
    provider.testConnection = () =>
      Promise.reject(new Error("getaddrinfo ENOTFOUND jira.example.com"));
    try {
      const result = await call(
        router.testConnection,
        { id: "conn-1" },
        { context: contextWith(operator) },
      );
      expect(result).toMatchObject({
        ok: false,
        message: 'Could not resolve host "jira.example.com".',
        details: "getaddrinfo ENOTFOUND jira.example.com",
      });
    } finally {
      provider.testConnection = working;
    }
  });

  it("lets a manager do everything a viewer and operator can (implication)", async () => {
    const context = contextWith(manager);
    await call(router.listConnections, { providerId: "demo.provider" }, { context });
    const result = await call(router.testConnection, { id: "conn-1" }, { context });
    expect(result.ok).toBe(true);
  });
});
