import { hostServices, type HostEventBus } from "@checkstack/backend-api/host";
import { afterAll, describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { z } from "zod";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { proc, testPluginMetadata } from "@checkstack/common";
import {
  coreServices,
  legacyRename,
  implementContract,
  type AuthService,
  type RpcContext,
} from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { ServiceRegistry } from "../services/service-registry";
import { ObservableContractMap } from "../services/contract-registry";
import {
  createApiRouteHandler,
  createRestRouteHandler,
  registerApiRoute,
  registerRestRoute,
} from "./api-router";
import { registerVersionedRouter } from "./versioned-router";
import { clearPluginLegacyApi, setPluginLegacyApi } from "./legacy-api-dispatch";
import { generateOpenApiSpec } from "../openapi-router";
import { classifyPublicHostRequest } from "../public-host/routing";

/**
 * Routing for per-plugin contract versions, on BOTH wire formats:
 * `/api/<plugin>/v<N>/...` (oRPC RPC) and `/rest/<plugin>/v<N>/...` (REST),
 * with the unversioned paths as a permanent alias of v1.
 *
 * The key property under test is that a plugin author does NOTHING per version
 * beyond registering a router (or declaring `apiVersion`): both endpoints, the
 * OpenAPI document and the public-host rules pick the version up on their own.
 */

function buildContract({ deprecated }: { deprecated?: boolean } = {}) {
  return {
    whoami: proc({
      operationType: "query",
      userType: "public",
      docs: { summary: "Test procedure" },
      ai: { exclude: "Test fixture." },
      access: [],
      ...(deprecated
        ? { deprecated: { since: "1.2.0", removeIn: "v2", use: "multi.whoamiNext" } }
        : {}),
    }).output(z.object({ version: z.number() })),
  };
}

function buildRouter({ version }: { version: number }) {
  const contract = buildContract();
  const os = implementContract(contract);
  return os.router({ whoami: os.whoami.handler(async () => ({ version })) });
}

const noopEventBus: HostEventBus = {
  subscribe: async () => async () => {},
  emit: async () => {},
  emitLocal: async () => {},
  shutdown: async () => {},
};

const anonymousAuth: AuthService = {
  async authenticate() {
    return undefined;
  },
  async getAnonymousAccessRules() {
    return [];
  },
  async check() {
    return { hasAccess: false };
  },
  async listAccessibleObjectIds({ objectIds }) {
    return objectIds;
  },
  async resolveReadScope() {
    return { kind: "all" as const, except: [] };
  },
  async filterPublicObjectIds({ objectIds }) {
    return objectIds;
  },
  async hasAnyTypeGrant() {
    return { hasGrant: false };
  },
  async hasCreateCapability() {
    return { hasCapability: false };
  },
  async authorizeCreate() {
    return { ownerTeamId: null, isPrivate: false };
  },
  async deleteObjectRelations() {},
  async setOwner() {
    return;
  },
};

function buildRegistry(): ServiceRegistry {
  const stub = createMockRpcContext();
  const registry = new ServiceRegistry();
  registry.register(coreServices.logger, stub.logger);
  registry.register(coreServices.database, stub.db);
  registry.register(coreServices.fetch, stub.fetch);
  registry.register(coreServices.queueManager, stub.queueManager);
  registry.register(coreServices.cacheManager, stub.cacheManager);
  registry.register(hostServices.eventBus, noopEventBus);
  registry.register(coreServices.auth, anonymousAuth);
  return registry;
}

// The ONLY per-plugin wiring: the registration call every plugin already makes.
const routers = new Map<string, unknown>();
const contracts = new ObservableContractMap();
const metadataRegistry = new Map([
  ["multi", testPluginMetadata({ pluginId: "multi" })],
  ["solo", testPluginMetadata({ pluginId: "solo" })],
]);
// `multi` serves v1 and v2 side by side (one router per version).
registerVersionedRouter({
  routers,
  contracts,
  metadata: testPluginMetadata({ pluginId: "multi" }),
  router: buildRouter({ version: 1 }),
  contract: buildContract({ deprecated: true }),
  version: 1,
});
registerVersionedRouter({
  routers,
  contracts,
  metadata: testPluginMetadata({ pluginId: "multi" }),
  router: buildRouter({ version: 2 }),
  contract: buildContract(),
  version: 2,
});
// `solo` declares nothing: it is v1 at the platform default.
registerVersionedRouter({
  routers,
  contracts,
  metadata: testPluginMetadata({ pluginId: "solo" }),
  router: buildRouter({ version: 1 }),
  contract: buildContract(),
});

let flagWrites = 0;
const flagContract = {
  setFlag: proc({
    operationType: "mutation",
    userType: "public",
    docs: { summary: "Test procedure" },
    ai: { exclude: "Test fixture." },
    access: [],
  })
    .input(z.object({}))
    .output(z.object({ on: z.boolean() })),
  getFlag: proc({
    operationType: "query",
    userType: "public",
    docs: { summary: "Test procedure" },
    ai: { exclude: "Test fixture." },
    access: [],
  })
    .input(z.object({}))
    .output(z.object({ on: z.boolean() })),
};
const flagOs = implementContract(flagContract);
metadataRegistry.set("flags", testPluginMetadata({ pluginId: "flags" }));
registerVersionedRouter({
  routers,
  contracts,
  metadata: testPluginMetadata({ pluginId: "flags" }),
  router: flagOs.router({
    setFlag: flagOs.setFlag.handler(async () => {
      flagWrites += 1;
      return { on: true };
    }),
    getFlag: flagOs.getFlag.handler(async () => ({ on: true })),
  }),
  contract: flagContract,
});
setPluginLegacyApi({
  pluginId: "flags",
  legacyApi: {
    writeFlag: legacyRename({ to: "setFlag" }),
    readFlag: legacyRename({ to: "getFlag" }),
  },
});

const app = new Hono();
registerApiRoute(
  app,
  createApiRouteHandler({
    registry: buildRegistry(),
    pluginRpcRouters: routers,
    pluginHttpHandlers: new Map(),
    pluginMetadataRegistry: metadataRegistry,
  }),
);
registerRestRoute(
  app,
  createRestRouteHandler({
    registry: buildRegistry(),
    pluginRpcRouters: routers,
    pluginMetadataRegistry: metadataRegistry,
  }),
);

const listening = Bun.serve({ port: 0, fetch: app.fetch });
const baseUrl = `http://localhost:${listening.port}`;

afterAll(() => {
  listening.stop(true);
  clearPluginLegacyApi({ pluginId: "flags" });
});

function rpcClient(base: string) {
  return createORPCClient(new RPCLink({ url: `${baseUrl}${base}` })) as {
    whoami: () => Promise<{ version: number }>;
  };
}

describe("a GET, which a link on any site can start", () => {
  const input = encodeURIComponent(JSON.stringify({ json: {} }));

  test("never reaches a mutation, under its current or its 0.x name", async () => {
    for (const prefix of ["/api", "/rest"]) {
      for (const path of ["flags/v1/setFlag", "flags/setFlag", "flags/writeFlag"]) {
        const response = await fetch(`${baseUrl}${prefix}/${path}?data=${input}`, {
          headers: { "sec-fetch-site": "cross-site" },
        });
        expect([404, 405]).toContain(response.status);
      }
    }
    expect(flagWrites).toBe(0);

    const post = await fetch(`${baseUrl}/api/flags/writeFlag`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ json: {} }),
    });
    expect(post.status).toBe(200);
    expect(flagWrites).toBe(1);
  });

  test("still serves a query under its 0.x name", async () => {
    const response = await fetch(`${baseUrl}/api/flags/readFlag?data=${input}`);
    expect(await response.json()).toEqual({ json: { on: true } });
  });
});

describe("/api (oRPC wire protocol)", () => {
  test("serves each version at /api/<plugin>/v<N>", async () => {
    expect(await rpcClient("/api/multi/v1").whoami()).toEqual({ version: 1 });
    expect(await rpcClient("/api/multi/v2").whoami()).toEqual({ version: 2 });
  });

  test("the unversioned path is a permanent alias of v1", async () => {
    const root = createORPCClient(
      new RPCLink({ url: `${baseUrl}/api` }),
    ) as { multi: { whoami: () => Promise<{ version: number }> } };
    expect(await root.multi.whoami()).toEqual({ version: 1 });
  });

  test("a plugin that declares nothing is v1", async () => {
    expect(await rpcClient("/api/solo/v1").whoami()).toEqual({ version: 1 });
  });

  test("an unknown version is a clear 404", async () => {
    const response = await fetch(`${baseUrl}/api/multi/v9/whoami`, {
      method: "POST",
    });
    expect(response.status).toBe(404);
    const body = (await response.json()) as { error: string; code: string };
    expect(body.code).toBe("UNKNOWN_API_VERSION");
    expect(body.error).toContain("does not serve API version v9");
    expect(body.error).toContain("v1, v2");
  });
});

describe("/rest (REST / OpenAPI shape)", () => {
  test("serves each version at /rest/<plugin>/v<N>", async () => {
    for (const version of [1, 2]) {
      const response = await fetch(`${baseUrl}/rest/multi/v${version}/whoami`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ version });
    }
  });

  test("the unversioned path is a permanent alias of v1", async () => {
    const response = await fetch(`${baseUrl}/rest/multi/whoami`);
    expect(await response.json()).toEqual({ version: 1 });
  });

  test("an unknown version is a clear 404", async () => {
    const response = await fetch(`${baseUrl}/rest/multi/v7/whoami`);
    expect(response.status).toBe(404);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("UNKNOWN_API_VERSION");
  });

  test("an unknown plugin stays a plain 404", async () => {
    const response = await fetch(`${baseUrl}/rest/nope/v1/whoami`);
    expect(response.status).toBe(404);
  });
});

describe("a new version needs no extra code", () => {
  test("registering a v3 router makes it live on /api, /rest and OpenAPI", async () => {
    registerVersionedRouter({
      routers,
      contracts,
      metadata: testPluginMetadata({ pluginId: "multi" }),
      router: buildRouter({ version: 3 }),
      contract: buildContract(),
      version: 3,
    });
    expect(await rpcClient("/api/multi/v3").whoami()).toEqual({ version: 3 });
    const rest = await fetch(`${baseUrl}/rest/multi/v3/whoami`);
    expect(await rest.json()).toEqual({ version: 3 });

    const spec = (await generateOpenApiSpec({
      pluginManager: { getAllVersionedContracts: () => contracts.getAllVersions() },
      baseUrl,
    })) as { paths: Record<string, unknown> };
    expect(Object.keys(spec.paths)).toContain("/rest/multi/v3/whoami");
  });

  test("declaring apiVersion on the plugin metadata is enough", async () => {
    // No explicit `version`: it comes from the metadata.
    registerVersionedRouter({
      routers,
      contracts,
      metadata: { pluginId: "solo", apiVersion: 2 },
      router: buildRouter({ version: 2 }),
      contract: buildContract(),
    });
    expect(await rpcClient("/api/solo/v2").whoami()).toEqual({ version: 2 });
    const rest = await fetch(`${baseUrl}/rest/solo/v2/whoami`);
    expect(await rest.json()).toEqual({ version: 2 });
    // The contract registry (AI/MCP) tracks the current (highest) version.
    expect(contracts.getCurrentVersion({ pluginId: "solo" })).toBe(2);
  });
});

describe("OpenAPI", () => {
  test("emits one operation per version with the version segment and deprecated flag", async () => {
    const spec = (await generateOpenApiSpec({
      pluginManager: { getAllVersionedContracts: () => contracts.getAllVersions() },
      baseUrl,
    })) as {
      paths: Record<
        string,
        Record<
          string,
          {
            operationId?: string;
            deprecated?: boolean;
            description?: string;
            "x-checkstack-api-version"?: number;
          }
        >
      >;
    };
    const v1 = spec.paths["/rest/multi/v1/whoami"]?.get;
    const v2 = spec.paths["/rest/multi/v2/whoami"]?.get;
    expect(v1?.["x-checkstack-api-version"]).toBe(1);
    expect(v1?.operationId).toBe("multi.whoami");
    expect(v1?.deprecated).toBe(true);
    expect(v1?.description).toContain("Deprecated since 1.2.0");
    expect(v1?.description).toContain("multi.whoamiNext");
    expect(v2?.operationId).toBe("multi.v2.whoami");
    expect(v2?.deprecated).toBeUndefined();
  });
});

describe("public-host routing still holds for versioned paths", () => {
  const allowedApiPaths = ["/api/statuspage/getPublishedStatusPage"];

  test("an allow-listed procedure is reachable at every version", () => {
    for (const path of [
      "/api/statuspage/getPublishedStatusPage",
      "/api/statuspage/v1/getPublishedStatusPage",
      "/api/statuspage/v2/getPublishedStatusPage",
    ]) {
      expect(classifyPublicHostRequest({ path, allowedApiPaths })).toBe(
        "api-allowed",
      );
    }
  });

  test("anything else under /api stays blocked, versioned or not", () => {
    for (const path of [
      "/api/statuspage/v1/createStatusPage",
      "/api/catalog/v1/listSystems",
      "/api/catalog/v2/listSystems",
    ]) {
      expect(classifyPublicHostRequest({ path, allowedApiPaths })).toBe(
        "api-blocked",
      );
    }
  });

  test("all of /rest stays blocked at every version", () => {
    for (const path of [
      "/rest/statuspage/getPublishedStatusPage",
      "/rest/statuspage/v1/getPublishedStatusPage",
    ]) {
      expect(classifyPublicHostRequest({ path, allowedApiPaths })).toBe(
        "rest-blocked",
      );
    }
  });
});
