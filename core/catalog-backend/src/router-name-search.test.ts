import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import { createMockRpcContext } from "@checkstack/backend-api/test-utils";
import type { Logger } from "@checkstack/backend-api";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { createCatalogRouter } from "./router";
import type { CatalogCache } from "./cache";

const base = {
  description: null,
  metadata: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};
const systems = [
  { ...base, id: "s1", name: "Alpha" },
  { ...base, id: "s2", name: "Alpine" },
  { ...base, id: "s3", name: "Alps" },
];

function makeRouter() {
  let cachedLoads = 0;
  const cache: CatalogCache = {
    wrapEntities: (loader) => loader(),
    wrapSystems: (loader) => {
      cachedLoads += 1;
      return loader();
    },
    wrapGroups: (loader) => loader(),
    wrapSystem: (_id, loader) => loader(),
    wrapGroupsForSystem: (_id, loader) => loader(),
    wrapViews: (loader) => loader(),
    wrapContacts: (_id, loader) => loader(),
    wrapLinks: (_id, loader) => loader(),
    invalidateTopology: async () => 0,
    invalidateViews: async () => 0,
    invalidateContacts: async () => {},
    invalidateLinks: async () => {},
    scope: {} as CatalogCache["scope"],
  };
  // select().from(systems) is awaitable and also chains where().orderBy()
  // (and .limit(), which the service now applies in SQL after the scope).
  const database = {
    select: mock(() => ({
      from: mock(() =>
        Object.assign(Promise.resolve(systems), {
          where: () => ({
            orderBy: () =>
              Object.assign(Promise.resolve(systems), {
                limit: (n: number) => Promise.resolve(systems.slice(0, n)),
              }),
          }),
        }),
      ),
    })),
  };
  const router = createCatalogRouter({
    database: database as never,
    notificationClient: {} as never,
    authClient: {} as never,
    gitOpsClient: {} as never,
    pluginId: "test-catalog",
    cache,
    logger: createMockLogger() as Logger,
  });
  return { router, cachedLoads: () => cachedLoads };
}

describe("catalog listSystems name search", () => {
  // Services are trusted: every system counts as readable.
  const context = createMockRpcContext({
    user: { type: "service" as const, pluginId: "test" },
  });

  it("serves no-input calls from the shared cache (unchanged path)", async () => {
    const { router, cachedLoads } = makeRouter();
    const result = await call(router.listSystems, undefined, { context });
    expect(result.systems).toHaveLength(3);
    expect(cachedLoads()).toBe(1);
  });

  it("bypasses the cache for a name search and applies the limit in the query", async () => {
    const { router, cachedLoads } = makeRouter();
    const result = await call(
      router.listSystems,
      { query: "alp", limit: 2 },
      { context },
    );
    expect(result.systems.map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(cachedLoads()).toBe(0);
  });

  it("returns every match when only a query is given", async () => {
    const { router } = makeRouter();
    const result = await call(
      router.listSystems,
      { query: "alp" },
      { context },
    );
    expect(result.systems).toHaveLength(3);
  });
});
