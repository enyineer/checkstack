import { describe, it, expect, mock } from "bun:test";
import { call } from "@orpc/server";
import { type Logger } from "@checkstack/backend-api";
import { createMockRpcContext, createMockLogger, createMockSignalService, withTransactionMock } from "@checkstack/test-utils-backend";
import { CATALOG_CHANGED } from "@checkstack/catalog-common";
import { coreHooks } from "@checkstack/backend-api";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { createCatalogRouter } from "./router";
import type { CatalogCache } from "./cache";

const passthroughCache: CatalogCache = {
  wrapEntities: (loader) => loader(),
  wrapSystems: (loader) => loader(),
  wrapGroups: (loader) => loader(),
  wrapSystem: (_systemId, loader) => loader(),
  wrapContacts: (_systemId, loader) => loader(),
  wrapLinks: (_systemId, loader) => loader(),
  invalidateTopology: async () => 0,
  invalidateContacts: async () => {},
  invalidateLinks: async () => {},
  scope: {} as CatalogCache["scope"],
};

const admin = {
  type: "user" as const,
  id: "admin",
  accessRules: ["*"],
  roles: ["admin"],
};

function makeRouter({ existingIds }: { existingIds: string[] }) {
  const updates: unknown[] = [];
  const db = withTransactionMock({
    select: mock(() => ({
      from: mock(() => ({
        where: mock(() => Promise.resolve(existingIds.map((id) => ({ id })))),
      })),
    })),
    update: mock(() => ({
      set: mock((set: unknown) => ({
        where: mock(() => {
          updates.push(set);
          return Object.assign(Promise.resolve(), {
            returning: () => Promise.resolve([]),
          });
        }),
      })),
    })),
  });
  const signalService = createMockSignalService();
  const router = createCatalogRouter({
    database: db as never,
    notificationClient: {} as never,
    authClient: {} as never,
    pluginId: "catalog",
    cache: passthroughCache,
    logger: createMockLogger() as Logger,
    signalService,
  });
  return { router, updates, signalService, db };
}

describe("Catalog Router - setDefaultEnvironment", () => {
  it("sets the default, returns it, and broadcasts catalog.changed", async () => {
    const { router, updates, signalService, db } = makeRouter({
      existingIds: ["env-1"],
    });
    const emitHook = mock(() => Promise.resolve());
    const context = createMockRpcContext({ user: admin, emitHook });
    const result = await call(
      router.setDefaultEnvironment,
      { environmentId: "env-1" },
      { context },
    );
    expect(result).toEqual({ defaultEnvironmentId: "env-1" });
    expect(emitHook).toHaveBeenCalledWith({
      hook: coreHooks.resourceUpdated,
      payload: {
        resourceType: catalogResourceTypes.environment,
        ids: ["env-1"],
        changedFields: ["isDefault"],
      },
      // Recorded through the transaction the flag flip ran in.
      tx: db,
    });
    expect(updates).toEqual([{ isDefault: false }, { isDefault: true }]);
    expect(signalService.wasSignalEmitted(CATALOG_CHANGED.id)).toBe(true);
  });

  it("clears the default with null", async () => {
    const { router, updates } = makeRouter({ existingIds: [] });
    const context = createMockRpcContext({ user: admin });
    const result = await call(
      router.setDefaultEnvironment,
      { environmentId: null },
      { context },
    );
    expect(result).toEqual({ defaultEnvironmentId: null });
    expect(updates).toEqual([{ isDefault: false }]);
  });

  it("404s an unknown environment without writing or signalling", async () => {
    const { router, updates, signalService } = makeRouter({ existingIds: [] });
    const context = createMockRpcContext({ user: admin });
    await expect(
      call(
        router.setDefaultEnvironment,
        { environmentId: "missing" },
        { context },
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(updates).toEqual([]);
    expect(signalService.wasSignalEmitted(CATALOG_CHANGED.id)).toBe(false);
  });
});
