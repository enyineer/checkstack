import { describe, expect, it, beforeEach } from "bun:test";
import { call, implement } from "@orpc/server";
import { z } from "zod";
import { autoAuthMiddleware, RpcContext } from "./rpc";
import { createMockRpcContext } from "./test-utils";
import { defineResource, proc } from "@checkstack/common";

// =============================================================================
// listKey PRE-HANDLER HOOK (context.listAccess) - optimization only
// =============================================================================
//
// The hook must return EXACTLY what the post-filter would keep, and the
// post-filter must still drop unreadable items even if a handler ignores it.

const contracts = {
  list: proc({
    userType: "public",
    operationType: "query",
    access: [
      defineResource({ pluginId: "test-plugin" }, "system", { label: "System", levels: {
          read: { description: "View systems", isPublic: true },
          manage: { description: "Manage systems" },
        } }).rules.read,
    ],
    instanceAccess: { listKey: "systems" },
  }).output(
    z.object({
      systems: z.array(z.object({ id: z.string(), name: z.string() })),
    }),
  ),
  plain: proc({
    userType: "authenticated",
    operationType: "query",
    access: [],
  }).output(z.object({ message: z.string() })),
};

describe("listKey pre-handler hook (context.listAccess)", () => {
  let mockContext: RpcContext;

  beforeEach(() => {
    mockContext = createMockRpcContext();
  });

  const IDS = ["a", "b", "c"];

  /** Handler that records the hook verdict and returns every row it is given. */
  const build = ({ useHook }: { useHook: boolean }) => {
    const seen: { hook?: string[]; hasHook?: boolean } = {};
    const procedure = implement(contracts.list)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(async ({ context }) => {
        const hook = context.listAccess?.systems;
        seen.hasHook = hook !== undefined;
        if (useHook && hook) {
          seen.hook = await hook.filterReadableIds({ ids: IDS });
        }
        return { systems: IDS.map((id) => ({ id, name: id })) };
      });
    return { procedure, seen };
  };

  const teamCtx = ({ readable }: { readable: string[] }): RpcContext => ({
    ...mockContext,
    user: { type: "user" as const, id: "u1", accessRules: [] },
    auth: {
      ...mockContext.auth,
      listAccessibleObjectIds: ({ objectIds }) =>
        Promise.resolve(objectIds.filter((id) => readable.includes(id))),
    },
  });

  it("is exposed for listKey procedures and absent otherwise", async () => {
    const { procedure, seen } = build({ useHook: false });
    await call(procedure, undefined, { context: mockContext });
    expect(seen.hasHook).toBe(true);

    let otherHasHook: boolean | undefined;
    const other = implement(contracts.plain)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(({ context }) => {
        otherHasHook = context.listAccess !== undefined;
        return { message: "ok" };
      });
    await call(other, undefined, { context: mockContext });
    expect(otherHasHook).toBe(false);
  });

  it("global holder: hook returns all ids, matching the post-filter", async () => {
    const { procedure, seen } = build({ useHook: true });
    const result = await call(procedure, undefined, { context: mockContext });
    expect(seen.hook).toEqual(IDS);
    expect(result.systems.map((s) => s.id)).toEqual(seen.hook ?? []);
  });

  it("team-grant holder: hook returns exactly the granted ids, matching the post-filter", async () => {
    const { procedure, seen } = build({ useHook: true });
    const result = await call(procedure, undefined, {
      context: teamCtx({ readable: ["b"] }),
    });
    expect(seen.hook).toEqual(["b"]);
    expect(result.systems.map((s) => s.id)).toEqual(seen.hook ?? []);
  });

  it("no access: hook returns nothing (fail closed on S2S error)", async () => {
    const { procedure, seen } = build({ useHook: true });
    const base = teamCtx({ readable: [] });
    const ctx: RpcContext = {
      ...base,
      auth: {
        ...base.auth,
        listAccessibleObjectIds: () => Promise.reject(new Error("s2s down")),
      },
    };
    const result = await call(procedure, undefined, { context: ctx });
    expect(seen.hook).toEqual([]);
    expect(result.systems).toEqual([]);
  });

  it("anonymous: hook hides private ids and matches the post-filter", async () => {
    const { procedure, seen } = build({ useHook: true });
    const ctx: RpcContext = {
      ...mockContext,
      user: undefined,
      auth: {
        ...mockContext.auth,
        getAnonymousAccessRules: () =>
          Promise.resolve(["test-plugin.system.read"]),
        filterPublicObjectIds: ({ objectIds }) =>
          Promise.resolve(objectIds.filter((id) => id !== "b")),
      },
    };
    const result = await call(procedure, undefined, { context: ctx });
    expect(seen.hook).toEqual(["a", "c"]);
    expect(result.systems.map((s) => s.id)).toEqual(["a", "c"]);
  });

  it("anonymous without the global rule: hook returns nothing", async () => {
    const { procedure, seen } = build({ useHook: true });
    const ctx: RpcContext = { ...mockContext, user: undefined };
    const result = await call(procedure, undefined, { context: ctx });
    expect(seen.hook).toEqual([]);
    expect(result.systems).toEqual([]);
  });

  it("post-filter still removes unreadable items when the handler ignores the hook", async () => {
    const { procedure, seen } = build({ useHook: false });
    const result = await call(procedure, undefined, {
      context: teamCtx({ readable: ["a", "c"] }),
    });
    expect(seen.hook).toBeUndefined();
    expect(result.systems.map((s) => s.id)).toEqual(["a", "c"]);
  });
});
