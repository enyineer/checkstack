import {
  testPluginMetadata,
  Versioned,
  configString,
  secret,
  type Logger,
} from "@checkstack/common";
/**
 * Typed connection access: `eraseIntegrationProvider` erases a provider at the
 * registry boundary (parsing raw config through the provider's schema), and
 * `ConnectionStore.getConnectionForProvider` hands provider plugins a config
 * typed from and parsed through their own versioned schema, never a cast.
 */
import { describe, expect, it, mock } from "bun:test";
import { z } from "zod";
import { type ConfigService } from "@checkstack/backend-api";
import { type ConnectionStore, ConnectionConfigInvalidError, type GetConnectionOptionsParams, type IntegrationProvider } from "@checkstack/integration-backend-api";
import { createConnectionStore } from "./connection-store";
import { createTestAdvisoryLock } from "./test-advisory-lock";
import { createIntegrationProviderRegistry } from "./provider-registry";
import { eraseIntegrationProvider } from "./erase-provider";

const logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  child: () => logger,
} as unknown as Logger;

const tokenSchema = z.object({
  baseUrl: configString({}).url().max(500).describe("Base URL"),
  token: secret({ id: "token" }).max(500).describe("API token"),
});

const tokenProvider: IntegrationProvider<z.infer<typeof tokenSchema>> = {
  id: "token",
  label: "Token",
  config: new Versioned({ version: 1, schema: tokenSchema }),
  testConnection: async ({ config }) => ({
    ok: true,
    message: `${config.baseUrl} ${config.token.length}`,
  }),
  getConnectionOptions: async ({ connectionId, getConnectionWithCredentials }) => {
    const connection = await getConnectionWithCredentials(connectionId);
    return connection
      ? [{ value: connection.config.baseUrl, label: connection.config.token }]
      : [];
  },
};

const otherSchema = z.object({ webhook: configString({}).max(500).describe("Webhook") });
const otherProvider: IntegrationProvider<z.infer<typeof otherSchema>> = {
  id: "other",
  label: "Other",
  config: new Versioned({ version: 1, schema: otherSchema }),
};

function createMemoryConfigService(): ConfigService {
  const storage = new Map<string, unknown>();
  return {
    get: mock(async ({ id }: { id: string }) => storage.get(id)),
    getRedacted: mock(async ({ id }: { id: string }) => storage.get(id)),
    set: mock(async ({ id, data }: { id: string; data: unknown }) => {
      storage.set(id, data);
    }),
    delete: mock(async ({ id }: { id: string }) => {
      storage.delete(id);
    }),
    list: mock(async () => [...storage.keys()]),
  } as unknown as ConfigService;
}

function setup() {
  const registry = createIntegrationProviderRegistry();
  registry.register(eraseIntegrationProvider(tokenProvider), testPluginMetadata({
    pluginId: "plug",
  }));
  registry.register(eraseIntegrationProvider(otherProvider), testPluginMetadata({
    pluginId: "plug",
  }));
  const store = createConnectionStore({
    configService: createMemoryConfigService(),
    advisoryLock: createTestAdvisoryLock(),
    providerRegistry: registry,
    logger,
  });
  return { registry, store };
}

describe("ConnectionStore.getConnectionForProvider", () => {
  it("returns the config parsed through the provider's schema", async () => {
    const { store } = setup();
    const created = await store.createConnection({
      providerId: "plug.token",
      name: "Prod",
      config: { baseUrl: "https://example.test", token: "t0k" },
    });

    const connection = await store.getConnectionForProvider({
      provider: tokenProvider,
      connectionId: created.id,
    });

    expect(connection?.config).toEqual({
      baseUrl: "https://example.test",
      token: "t0k",
    });
    expect(connection?.providerId).toBe("plug.token");
  });

  it("treats a connection of another provider as not found", async () => {
    const { store } = setup();
    const created = await store.createConnection({
      providerId: "plug.other",
      name: "Other",
      config: { webhook: "x" },
    });

    expect(
      await store.getConnectionForProvider({
        provider: tokenProvider,
        connectionId: created.id,
      }),
    ).toBeUndefined();
  });

  it("returns undefined for an unknown connection id", async () => {
    const { store } = setup();
    expect(
      await store.getConnectionForProvider({
        provider: tokenProvider,
        connectionId: "missing",
      }),
    ).toBeUndefined();
  });

  it("throws for a definition that was never registered", async () => {
    const { store } = setup();
    await expect(
      store.getConnectionForProvider({
        provider: { ...tokenProvider },
        connectionId: "any",
      }),
    ).rejects.toThrow(/not registered/);
  });

  it("throws a typed error when the stored config no longer matches", async () => {
    const { store } = setup();
    const created = await store.createConnection({
      providerId: "plug.token",
      name: "Broken",
      // Written around the schema (the in-memory config service does not
      // validate), standing in for a stored row that drifted.
      config: { baseUrl: "https://example.test" },
    });

    await expect(
      store.getConnectionForProvider({
        provider: tokenProvider,
        connectionId: created.id,
      }),
    ).rejects.toBeInstanceOf(ConnectionConfigInvalidError);
  });

  it("reads through getConnectionWithCredentials so a wrapping proxy sees it", async () => {
    const { store } = setup();
    const created = await store.createConnection({
      providerId: "plug.token",
      name: "Prod",
      config: { baseUrl: "https://example.test", token: "t0k" },
    });
    // The automation run wraps the store like this to register credential
    // values for log masking.
    const seen: string[] = [];
    const wrapped = new Proxy(store, {
      get(target, prop, receiver) {
        if (prop === "getConnectionWithCredentials") {
          return async (id: string) => {
            seen.push(id);
            return target.getConnectionWithCredentials(id);
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    }) satisfies ConnectionStore;

    await wrapped.getConnectionForProvider({
      provider: tokenProvider,
      connectionId: created.id,
    });
    expect(seen).toEqual([created.id]);
  });
});

describe("eraseIntegrationProvider", () => {
  it("parses a submitted config before the typed testConnection runs", async () => {
    const erased = eraseIntegrationProvider(tokenProvider);
    expect(
      await erased.testConnection?.({
        config: { baseUrl: "https://example.test", token: "abc" },
      }),
    ).toEqual({ ok: true, message: "https://example.test 3" });
    await expect(
      erased.testConnection?.({ config: { baseUrl: "https://example.test" } }),
    ).rejects.toBeInstanceOf(ConnectionConfigInvalidError);
  });

  it("never echoes config values in the parse error", async () => {
    const erased = eraseIntegrationProvider(tokenProvider);
    const error = await erased
      .testConnection?.({ config: { baseUrl: "not a url", token: 42 } })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ConnectionConfigInvalidError);
    expect(String(error)).not.toContain("not a url");
  });

  it("hands option resolvers only parsed connections of their own provider", async () => {
    const erased = eraseIntegrationProvider(tokenProvider);
    const connections = {
      mine: {
        id: "mine",
        providerId: "plug.token",
        name: "Mine",
        config: { baseUrl: "https://example.test", token: "t" },
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      foreign: {
        id: "foreign",
        providerId: "plug.other",
        name: "Foreign",
        config: { webhook: "x" },
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    };
    const resolve = (connectionId: "mine" | "foreign") =>
      erased.getConnectionOptions?.({
        connectionId,
        resolverName: "any",
        context: {},
        logger,
        providerId: "plug.token",
        getConnectionWithCredentials: async (id) =>
          id === "mine" || id === "foreign" ? connections[id] : undefined,
      });

    expect(await resolve("mine")).toEqual([
      { value: "https://example.test", label: "t" },
    ]);
    expect(await resolve("foreign")).toEqual([]);
  });
});

// ─── Type-level guarantees (checked by `bun run typecheck`) ─────────────────

describe("typed connection config (compile-time)", () => {
  it("rejects shapes that do not match the provider's schema", () => {
    const typeChecks = async (store: ConnectionStore) => {
      const connection = await store.getConnectionForProvider({
        provider: tokenProvider,
        connectionId: "c",
      });
      // The config is typed from the schema: known fields read fine ...
      const token: string | undefined = connection?.config.token;
      // @ts-expect-error ... and a field the schema does not declare is a compile error.
      void connection?.config.apiKey;
      return token;
    };

    eraseIntegrationProvider({
      id: "mismatch",
      label: "Mismatch",
      config: new Versioned({ version: 1, schema: tokenSchema }),
      // @ts-expect-error testConnection must take the schema's shape, not a hand-written one.
      testConnection: async ({ config }: { config: { apiKey: number } }) => ({
        ok: config.apiKey > 0,
        message: "checked",
      }),
    });

    const untyped = async (params: GetConnectionOptionsParams) => {
      const connection = await params.getConnectionWithCredentials("c");
      // @ts-expect-error an un-parameterized params type yields `unknown` config.
      return connection?.config.token;
    };

    expect(typeof typeChecks).toBe("function");
    expect(typeof untyped).toBe("function");
  });
});
