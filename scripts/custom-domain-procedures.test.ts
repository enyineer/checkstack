/**
 * Guard: what works on a status page works on its custom domain.
 *
 * "Subscribe" answered 404 on every custom domain, because the list of allowed
 * procedures was written by hand and lacked it. This runs the REAL host
 * middleware (classifier included) in front of the REAL API router with the REAL
 * contract, for every procedure, and checks that the public bundle calls none
 * that a custom domain refuses.
 */
import { afterAll, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { buildVersionedApiPath } from "../core/common/src/api-version";
import {
  coreServices,
  implementContract,
  type AuthService,
} from "../core/backend-api/src/index";
import { hostServices } from "../core/backend-api/src/host";
import { registerVersionedRouter } from "../core/backend/src/plugin-manager/versioned-router";
import { createPublicHostTestApp } from "../core/backend/src/public-host/test-support";
import { ObservableContractMap } from "../core/backend/src/services/contract-registry";
import { ServiceRegistry } from "../core/backend/src/services/service-registry";
import { buildPublicHostApiPaths } from "../core/status-page-backend/src/public-api-paths";
import {
  pluginMetadata,
  statusPageAccess,
  statusPageContract,
} from "../core/status-page-common/src/index";
import { createMockRpcContext } from "../core/test-utils-backend/src/index";

const ROOT = path.join(import.meta.dir, "..");
const DOMAIN = "status.acme.example";

/** An anonymous visitor with the rule every visitor has. */
const visitor = {
  authenticate: async () => undefined,
  getAnonymousAccessRules: async () => [`${pluginMetadata.pluginId}.${statusPageAccess.published.id}`, statusPageAccess.published.id],
  hasAnyTypeGrant: async () => ({ hasGrant: false }),
  check: async () => ({ hasAccess: false }),
  listAccessibleObjectIds: async () => [],
} as unknown as AuthService;

const reached: string[] = [];

function buildApp() {
  const stub = createMockRpcContext();
  const registry = new ServiceRegistry();
  registry.register(coreServices.logger, stub.logger);
  registry.register(coreServices.database, stub.db);
  registry.register(coreServices.fetch, stub.fetch);
  registry.register(coreServices.queueManager, stub.queueManager);
  registry.register(coreServices.cacheManager, stub.cacheManager);
  registry.register(hostServices.eventBus, {
    emit: async () => {},
  } as never);
  registry.register(coreServices.auth, visitor);

  const os = implementContract(statusPageContract) as unknown as Record<
    string,
    { handler: (fn: () => Promise<unknown>) => unknown }
  >;
  const router = Object.fromEntries(
    Object.keys(statusPageContract).map((name) => [
      name,
      os[name].handler(async () => {
        reached.push(name);
        return undefined;
      }),
    ]),
  );
  const routers = new Map<string, unknown>();
  registerVersionedRouter({
    routers,
    contracts: new ObservableContractMap(),
    metadata: pluginMetadata,
    router,
    contract: statusPageContract,
  });

  return createPublicHostTestApp({
    primaryHost: "checkstack.acme.example",
    resolve: (host) =>
      host === DOMAIN
        ? {
            pluginId: pluginMetadata.pluginId,
            bootstrap: {},
            allowedApiPaths: buildPublicHostApiPaths({ pluginId: pluginMetadata.pluginId }),
          }
        : null,
    api: {
      registry,
      pluginRpcRouters: routers,
      pluginHttpHandlers: new Map(),
      pluginMetadataRegistry: new Map([[pluginMetadata.pluginId, pluginMetadata]]),
    },
  });
}

const server = Bun.serve({ port: 0, fetch: buildApp().fetch });
afterAll(() => void server.stop(true));

const statusOf = async (name: string): Promise<number> => {
  const url = `http://localhost:${server.port}${buildVersionedApiPath({
    prefix: "/api",
    pluginId: pluginMetadata.pluginId,
    version: 1,
  })}/${name}`;
  const response = await fetch(url, {
    method: "POST",
    headers: { host: DOMAIN, "content-type": "application/json" },
    body: JSON.stringify({ json: {} }),
  });
  return response.status;
};

const isPublic = (name: string) =>
  statusPageContract[name as keyof typeof statusPageContract]["~orpc"].meta.userType === "public";

describe("a status page on its custom domain", () => {
  for (const name of Object.keys(statusPageContract)) {
    it(`${isPublic(name) ? "serves" : "refuses"} ${name}`, async () => {
      const status = await statusOf(name);
      if (isPublic(name)) {
        // The empty input is refused by the PROCEDURE (400) or it runs: either
        // way the request got through the host lockdown to the router.
        expect([200, 400]).toContain(status);
      } else {
        expect(status).toBe(404);
        expect(reached).not.toContain(name);
      }
    });
  }

  it("lets the public bundle call every procedure it uses", () => {
    const sources = [
      "core/status-page-frontend/src/pages/Public*.tsx",
      "core/status-page-frontend/src/components/public/**/*.{ts,tsx}",
      "core/status-page-frontend/src/public-kit/**/*.{ts,tsx}",
      "core/status-page-frontend/src/public-extensions/**/*.{ts,tsx}",
      "{core,plugins}/*-frontend/src/status-page/**/*.{ts,tsx}",
    ].flatMap((pattern) => [...new Glob(pattern).scanSync(ROOT)]);
    const called = new Set<string>();
    for (const file of sources) {
      if (/\.(test|stories)\./.test(file)) continue;
      const source = readFileSync(path.join(ROOT, file), "utf8");
      for (const match of source.matchAll(
        /\.\s*(\w+)\s*\.\s*use(?:Gated|Suspense|Infinite)?(?:Query|Mutation)\s*\(/g,
      )) {
        called.add(match[1]);
      }
    }
    expect(called).toContain("subscribeToStatusPage");
    expect(called).toContain("verifyStatusPageSubscription");
    expect(called).toContain("getPublishedStatusPage");
    const refused = [...called].filter(
      (name) => !(name in statusPageContract) || !isPublic(name),
    );
    expect(refused).toEqual([]);
  });
});
