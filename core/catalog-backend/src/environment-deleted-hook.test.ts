import { describe, it, expect, mock } from "bun:test";
import { call } from "@orpc/server";
import { type Logger } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/backend-api/test-utils";
import {
  createMockLogger,
  createMockSignalService,
  withTransactionMock,
} from "@checkstack/test-utils-backend";
import { createCatalogRouter } from "./router";
import { catalogHooks } from "./hooks";
import type { CatalogCache } from "./cache";

const admin = {
  type: "user" as const,
  id: "admin",
  accessRules: ["*"],
  roles: ["admin"],
};

function makeRouter() {
  const db = withTransactionMock({
    delete: mock(() => ({ where: mock(() => Promise.resolve()) })),
  });
  return createCatalogRouter({
    database: db as never,
    notificationClient: {} as never,
    authClient: {} as never,
    gitOpsClient: { getProvenance: mock(() => Promise.resolve(null)) } as never,
    pluginId: "catalog",
    cache: { scope: {} } as unknown as CatalogCache,
    logger: createMockLogger() as Logger,
    signalService: createMockSignalService(),
  });
}

describe("catalog.environment.removed hook", () => {
  it("is emitted with the environment id when an environment is deleted", async () => {
    const emitHook = mock(() => Promise.resolve());
    const context = createMockRpcContext({ user: admin, emitHook });
    const result = await call(
      makeRouter().deleteEnvironment,
      { environmentId: "env-1" },
      { context },
    );
    expect(result).toEqual({ success: true });
    expect(emitHook).toHaveBeenCalledWith(catalogHooks.environmentDeleted, {
      environmentId: "env-1",
    });
  });
});
