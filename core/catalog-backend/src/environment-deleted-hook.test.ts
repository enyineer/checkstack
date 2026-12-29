import { describe, it, expect, mock } from "bun:test";
import { call } from "@orpc/server";
import { type Logger } from "@checkstack/common";
import { createMockRpcContext, createMockLogger, createMockSignalService, withTransactionMock } from "@checkstack/test-utils-backend";
import { createCatalogRouter } from "./router";
import { coreHooks } from "@checkstack/backend-api";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import type { CatalogCache } from "./cache";

const admin = {
  type: "user" as const,
  id: "admin",
  accessRules: ["*"],
  roles: ["admin"],
};

function makeRouter() {
  const db = withTransactionMock({
    select: mock(() => ({ from: () => ({ where: async () => [] }) })),
    delete: mock(() => ({
      where: mock(() => ({
        returning: mock(() => Promise.resolve([{ id: "env-1" }])),
      })),
    })),
  });
  const router = createCatalogRouter({
    database: db as never,
    notificationClient: {} as never,
    authClient: {} as never,
    pluginId: "catalog",
    cache: { scope: {} } as unknown as CatalogCache,
    logger: createMockLogger() as Logger,
    signalService: createMockSignalService(),
  });
  return { router, db };
}

describe("core.resource.deleted hook (environments)", () => {
  it("is emitted with the environment id when an environment is deleted", async () => {
    const emitHook = mock(() => Promise.resolve());
    const context = createMockRpcContext({ user: admin, emitHook });
    const { router, db } = makeRouter();
    const result = await call(
      router.deleteEnvironment,
      { environmentId: "env-1" },
      { context },
    );
    expect(result).toEqual({ success: true });
    expect(emitHook).toHaveBeenCalledWith({
      hook: coreHooks.resourceDeleted,
      payload: {
        resourceType: catalogResourceTypes.environment,
        ids: ["env-1"],
      },
      // Recorded through the transaction the delete ran in.
      tx: db,
    });
  });
});
