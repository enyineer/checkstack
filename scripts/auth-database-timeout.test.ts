/**
 * The two questions every page asks before it shows anything, "what may I see?"
 * and "what do my teams manage?", answered 500 while the database was slow. They
 * read their own tables after the sign-in lookup, so the 503 of that lookup does
 * not cover them. The real auth router runs behind the real API route here, with
 * a database that times out.
 */
import { describe, expect, it } from "bun:test";
import path from "node:path";
import {
  createApiRouteHandler,
  registerApiRoute,
} from "../core/backend/src/plugin-manager/api-router.ts";
import { ServiceRegistry } from "../core/backend/src/services/service-registry.ts";
import { coreServices, type AuthService, type AuthUser } from "../core/backend-api/src/index.ts";
import { hostServices, type HostEventBus } from "../core/backend-api/src/host.ts";
import { createAuthRouter } from "../core/auth-backend/src/router.ts";
import { fixtureRegistry } from "../core/auth-backend/src/test-strategies.ts";
import { pluginMetadata } from "../core/auth-common/src/index.ts";
import { createMockRpcContext } from "../core/test-utils-backend/src/index.ts";

/** The server's own web framework: this folder has no dependency on it. */
type WebApp = Parameters<typeof registerApiRoute>[0];
const { Hono }: { Hono: new () => WebApp } = await import(
  Bun.resolveSync("hono", path.resolve(import.meta.dir, "../core/backend"))
);

type AuthDatabase = Parameters<typeof createAuthRouter>[0];

/** Every query fails the way node-postgres fails when no connection gets free. */
function timedOutDatabase(): { db: AuthDatabase; queries: () => number } {
  let queries = 0;
  const chain: Record<string, unknown> = new Proxy(
    {},
    {
      get: (_target, key) => {
        if (key !== "then") return () => chain;
        return (_resolve: unknown, reject: (error: Error) => void) => {
          queries++;
          reject(
            new Error("Failed query: select ...", {
              cause: new Error("timeout exceeded when trying to connect"),
            }),
          );
        };
      },
    },
  );
  return { db: chain as unknown as AuthDatabase, queries: () => queries };
}

const eventBus: HostEventBus = {
  subscribe: async () => async () => {},
  emit: async () => {},
  emitLocal: async () => {},
  shutdown: async () => {},
};

function serverFor({ user }: { user: AuthUser | undefined }) {
  const { db, queries } = timedOutDatabase();
  const context = createMockRpcContext();
  // The sign-in lookup itself succeeded: this is about the queries after it.
  const auth: AuthService = { ...context.auth, authenticate: async () => user };
  const registry = new ServiceRegistry();
  registry.register(coreServices.logger, context.logger);
  registry.register(coreServices.database, context.db);
  registry.register(coreServices.fetch, context.fetch);
  registry.register(coreServices.queueManager, context.queueManager);
  registry.register(coreServices.cacheManager, context.cacheManager);
  registry.register(hostServices.eventBus, eventBus);
  registry.register(coreServices.auth, auth);

  const router = createAuthRouter(
    db,
    fixtureRegistry({ strategies: [], ownerOf: {} }),
    async () => {},
    {
      get: async () => undefined,
      getMany: async () => new Map(),
      getRedacted: async () => undefined,
      set: async () => {},
      delete: async () => {},
      list: async () => [],
    },
    { getAccessRules: () => [] },
    () => undefined,
  );
  const app = new Hono();
  registerApiRoute(
    app,
    createApiRouteHandler({
      registry,
      pluginRpcRouters: new Map([[pluginMetadata.pluginId, router]]),
      pluginHttpHandlers: new Map(),
      pluginMetadataRegistry: new Map([[pluginMetadata.pluginId, pluginMetadata]]),
    }),
  );
  return { app, queries };
}

const signedIn: AuthUser = {
  type: "user",
  id: "u1",
  email: "ada@example.com",
  name: "Ada",
  accessRules: [],
  roles: [],
  teamIds: [],
};

describe("a slow database while a page asks what it may show", () => {
  for (const [who, user, procedure] of [
    ["a signed-in person", signedIn, "getMyAccessRules"],
    ["a guest", undefined, "getMyAccessRules"],
    ["a signed-in person", signedIn, "myManageableTypes"],
    ["a signed-in person", signedIn, "myAccessibleTypes"],
  ] as const) {
    it(`${procedure} answers 503 to ${who}, not 500`, async () => {
      const { app, queries } = serverFor({ user });
      const response = await app.request(`/api/${pluginMetadata.pluginId}/${procedure}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ json: procedure === "myAccessibleTypes" ? { action: "read" } : undefined }),
      });
      const body = await response.text();
      expect({ status: response.status, body }).toMatchObject({ status: 503 });
      expect(body).toContain("Try again in a moment");
      expect(body).not.toContain("select");
      expect(queries()).toBeGreaterThan(0);
    });
  }
});
