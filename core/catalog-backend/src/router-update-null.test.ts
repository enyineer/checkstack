import { describe, it, expect, mock } from "bun:test";
import { call } from "@orpc/server";
import { type Logger } from "@checkstack/backend-api";
import {
  createMockRpcContext,
  createMockLogger,
  withTransactionMock,
} from "@checkstack/test-utils-backend";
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

const now = new Date();
const systemRow = {
  id: "sys-1",
  name: "Payments",
  description: "old description",
  metadata: { a: 1 },
  // Environment-shaped extras so the same row satisfies EnvironmentSchema.
  isDefault: false,
  // Membership-row shape: the environment read maps `systemId` out of its join rows.
  systemId: "sys-1",
  createdAt: now,
  updatedAt: now,
};
const groupRow = {
  id: "grp-1",
  name: "Core",
  metadata: { a: 1 },
  createdAt: now,
  updatedAt: now,
  sortOrder: 0,
  systemIds: [],
};

/** Router over a recording fake db: every `update(...).set(x)` payload is captured. */
function makeRouter() {
  const sets: Record<string, unknown>[] = [];
  const db = withTransactionMock({
    select: mock(() => ({
      from: mock(() => ({
        where: mock(() => Promise.resolve([systemRow])),
        // getGroups() reads the whole table, ordered.
        orderBy: mock(() => Promise.resolve([groupRow])),
        then: (resolve: (v: unknown) => void) => resolve([groupRow]),
      })),
    })),
    update: mock(() => ({
      set: mock((set: Record<string, unknown>) => {
        sets.push(set);
        return {
          where: mock(() => ({
            returning: mock(() =>
              Promise.resolve([
                {
                  ...systemRow,
                  ...groupRow,
                  // A real UPDATE only touches the keys it is given.
                  ...Object.fromEntries(
                    Object.entries(set).filter(([, v]) => v !== undefined),
                  ),
                },
              ]),
            ),
            then: (resolve: (v: unknown) => void) => resolve(undefined),
          })),
        };
      }),
    })),
  });
  const router = createCatalogRouter({
    database: db as never,
    notificationClient: {
      updateGroup: async () => {},
      createGroup: async () => {},
    } as never,
    authClient: {} as never,
    pluginId: "catalog",
    cache: passthroughCache,
    logger: createMockLogger() as Logger,
  });
  return { router, sets };
}

describe("catalog update procedures: null clears, undefined leaves unchanged", () => {
  it("updateSystem: description null clears the description", async () => {
    const { router, sets } = makeRouter();
    await call(
      router.updateSystem,
      { id: "sys-1", data: { description: null } },
      { context: createMockRpcContext({ user: admin }) },
    );
    const set = sets.find((s) => "description" in s);
    expect(set).toBeDefined();
    expect(set!.description).toBeNull();
  });

  it("updateSystem: metadata null clears the custom fields", async () => {
    const { router, sets } = makeRouter();
    await call(
      router.updateSystem,
      { id: "sys-1", data: { metadata: null } },
      { context: createMockRpcContext({ user: admin }) },
    );
    const set = sets.find((s) => "metadata" in s);
    expect(set).toBeDefined();
    expect(set!.metadata).toEqual({});
  });

  it("updateSystem: omitted fields stay untouched", async () => {
    const { router, sets } = makeRouter();
    await call(
      router.updateSystem,
      { id: "sys-1", data: { name: "Renamed" } },
      { context: createMockRpcContext({ user: admin }) },
    );
    const set = sets.find((s) => "name" in s);
    expect(set).toBeDefined();
    expect("description" in set!).toBe(false);
    expect("metadata" in set!).toBe(false);
  });

  it("updateGroup: metadata null clears the metadata", async () => {
    const { router, sets } = makeRouter();
    await call(
      router.updateGroup,
      { id: "grp-1", data: { metadata: null } },
      { context: createMockRpcContext({ user: admin }) },
    );
    const set = sets.find((s) => "metadata" in s);
    expect(set).toBeDefined();
    expect(set!.metadata).toEqual({});
  });

  it("updateEnvironment: description null clears the description", async () => {
    const { router, sets } = makeRouter();
    await call(
      router.updateEnvironment,
      { environmentId: "env-1", data: { description: null } },
      { context: createMockRpcContext({ user: admin }) },
    );
    const set = sets.find((s) => "description" in s);
    expect(set).toBeDefined();
    expect(set!.description).toBeNull();
  });

  it("updateEnvironment: metadata null clears the custom fields", async () => {
    const { router, sets } = makeRouter();
    await call(
      router.updateEnvironment,
      { environmentId: "env-1", data: { metadata: null } },
      { context: createMockRpcContext({ user: admin }) },
    );
    const set = sets.find((s) => "metadata" in s);
    expect(set).toBeDefined();
    expect(set!.metadata).toEqual({});
  });

  it("updateEnvironment: omitted fields stay untouched", async () => {
    const { router, sets } = makeRouter();
    await call(
      router.updateEnvironment,
      { environmentId: "env-1", data: { name: "Renamed" } },
      { context: createMockRpcContext({ user: admin }) },
    );
    const set = sets.find((s) => "name" in s);
    expect(set).toBeDefined();
    expect("description" in set!).toBe(false);
    expect("metadata" in set!).toBe(false);
  });
});
