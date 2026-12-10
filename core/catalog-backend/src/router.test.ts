import { describe, it, expect, mock } from "bun:test";
import { createCatalogRouter } from "./router";
import { createMockRpcContext } from "@checkstack/backend-api/test-utils";
import type { Logger } from "@checkstack/backend-api";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { call } from "@orpc/server";
import type { CatalogCache } from "./cache";

const passthroughCache: CatalogCache = {
  wrapEntities: (loader) => loader(),
  wrapSystems: (loader) => loader(),
  wrapGroups: (loader) => loader(),
  wrapSystem: (_systemId, loader) => loader(),
  wrapGroupsForSystem: (_systemId, loader) => loader(),
  wrapViews: (loader) => loader(),
  wrapContacts: (_systemId, loader) => loader(),
  wrapLinks: (_systemId, loader) => loader(),
  invalidateTopology: async () => 0,
  invalidateViews: async () => 0,
  invalidateContacts: async () => {},
  invalidateLinks: async () => {},
  scope: {} as CatalogCache["scope"],
};

describe("Catalog Router", () => {
  const mockUser = {
    type: "user" as const,
    id: "test-user",
    accessRules: ["*"],
    roles: ["admin"],
  };

  const mockDb = {
    select: mock(() => ({
      from: mock(() => ({
        where: mock(() => Promise.resolve([])),
      })),
    })),
  } as unknown;

  const mockNotificationClient = {
    createGroup: mock(() => Promise.resolve()),
    deleteGroup: mock(() => Promise.resolve()),
    notifyGroups: mock(() => Promise.resolve({ notifiedCount: 0 })),
  };

  const mockAuthClient = {
    getUserById: mock(() => Promise.resolve(null)),
  };

  const router = createCatalogRouter({
    database: mockDb as never,
    notificationClient: mockNotificationClient as never,
    authClient: mockAuthClient as never,
    pluginId: "test-catalog",
    cache: passthroughCache,
    logger: createMockLogger() as Logger,
  });

  it("throws CONFLICT when creating a system whose name already exists", async () => {
    // getSystemByName (the first/only select before the guard throws) finds a
    // system already using this name.
    (mockDb as { select: ReturnType<typeof mock> }).select.mockReturnValueOnce({
      from: () => ({
        where: () =>
          Promise.resolve([
            {
              id: "existing",
              name: "Payments",
              description: null,
              metadata: {},
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          ]),
      }),
    });
    const context = createMockRpcContext({ user: mockUser });

    let error;
    try {
      await call(router.createSystem, { name: "Payments" }, { context });
    } catch (e) {
      error = e;
    }
    expect(error).toBeDefined();
    expect((error as any).code).toBe("CONFLICT");
    expect((error as any).message).toContain("already exists");
  });

  it("throws CONFLICT when renaming a system to a name another system uses", async () => {
    // 1st select: getSystem(id) finds the system being renamed.
    // 2nd select: getSystemByName(newName) finds a DIFFERENT system.
    (mockDb as { select: ReturnType<typeof mock> }).select
      .mockReturnValueOnce({
        from: () => ({
          where: () =>
            Promise.resolve([
              {
                id: "sys-1",
                name: "Old",
                description: null,
                metadata: {},
                createdAt: new Date(),
                updatedAt: new Date(),
              },
            ]),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () =>
            Promise.resolve([
              {
                id: "other",
                name: "Taken",
                description: null,
                metadata: {},
                createdAt: new Date(),
                updatedAt: new Date(),
              },
            ]),
        }),
      });
    const context = createMockRpcContext({ user: mockUser });

    let error;
    try {
      await call(
        router.updateSystem,
        { id: "sys-1", data: { name: "Taken" } },
        { context },
      );
    } catch (e) {
      error = e;
    }
    expect(error).toBeDefined();
    expect((error as any).code).toBe("CONFLICT");
    expect((error as any).message).toContain("already exists");
  });

  it("maps a DB unique violation (concurrent create race) to CONFLICT", async () => {
    // The pre-insert name check finds no clash...
    (mockDb as { select: ReturnType<typeof mock> }).select.mockReturnValueOnce({
      from: () => ({ where: () => Promise.resolve([]) }),
    });
    // ...but the INSERT loses a race and the DB's unique index rejects it.
    (mockDb as { insert: ReturnType<typeof mock> }).insert = mock(() => ({
      values: () => ({
        returning: () => Promise.reject({ code: "23505" }),
      }),
    }));
    const context = createMockRpcContext({ user: mockUser });

    let error;
    try {
      await call(router.createSystem, { name: "Payments" }, { context });
    } catch (e) {
      error = e;
    }
    expect(error).toBeDefined();
    expect((error as any).code).toBe("CONFLICT");
    expect((error as any).message).toContain("already exists");
  });
});
