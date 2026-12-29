import { describe, expect, it, beforeEach } from "bun:test";
import { call, implement } from "@orpc/server";
import { z } from "zod";
import {
  autoAuthMiddleware,
  readScopeOf,
  type RpcContext,
} from "./rpc";
import { readScopeSql } from "./read-scope-sql";
import { createMockRpcContext } from "./internal-test-context";
import {
  defineResource,
  filterIdsByReadScope,
  proc,
  type ReadScope,
} from "@checkstack/common";
import { PgDialect } from "drizzle-orm/pg-core";
import { pgTable, text } from "drizzle-orm/pg-core";

// =============================================================================
// instanceAccess { by: "listFilter" } - the read scope handed to the handler
// =============================================================================
//
// The platform resolves the caller's grants into a `ReadScope` ONCE and the
// handler applies it to its own query. These tests pin the scope per principal
// kind (rlac.md rule 1): a global-rule holder, a team-grant holder, neither,
// an anonymous caller and a service, plus the "handler ignored the scope"
// guard and the SQL the scope renders to.

const widgetResource = defineResource({
  plugin: { pluginId: "test-plugin" },
  id: "system",
  label: "System",
  labelPlural: "Systems",
  levels: {
    read: { description: "View systems", isPublic: true },
    manage: { description: "Manage systems" },
  },
});

const contracts = {
  list: proc({
    userType: "public",
    ai: { exclude: "Test fixture." },
    operationType: "query",
    access: [widgetResource.rules.read],
    instanceAccess: { by: "listFilter" },
    docs: { summary: "List systems" },
  }).output(
    z.object({
      systems: z.array(z.object({ id: z.string(), name: z.string() })),
    }),
  ),
  plain: proc({
    userType: "authenticated",
    access: [],
    ai: { label: "Test tool", effect: "read", description: "Plain" },
  }).output(z.object({ message: z.string() })),
};

const IDS = ["a", "b", "c"];

describe("listFilter read scope (context.readScope)", () => {
  let mockContext: RpcContext;

  beforeEach(() => {
    mockContext = createMockRpcContext();
  });

  /** A handler that applies the scope in memory, like a service-backed list. */
  const build = () => {
    const seen: { scope?: ReadScope } = {};
    const procedure = implement(contracts.list)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(({ context }) => {
        const scope = readScopeOf({ context });
        seen.scope = scope;
        return {
          systems: filterIdsByReadScope({ scope, ids: IDS }).map((id) => ({
            id,
            name: id,
          })),
        };
      });
    return { procedure, seen };
  };

  const withScope = ({
    scope,
    user,
  }: {
    scope: ReadScope;
    user: RpcContext["user"];
  }): RpcContext => ({
    ...mockContext,
    user,
    auth: {
      ...mockContext.auth,
      resolveReadScope: () => Promise.resolve(scope),
    },
  });

  it("global-rule holder: sees everything except private objects without a grant", async () => {
    const { procedure, seen } = build();
    const result = await call(procedure, undefined, {
      context: withScope({
        scope: { kind: "all", except: ["b"] },
        user: {
          type: "user",
          id: "u1",
          accessRules: ["test-plugin.system.read"],
        },
      }),
    });
    expect(seen.scope).toEqual({ kind: "all", except: ["b"] });
    expect(result.systems.map((s) => s.id)).toEqual(["a", "c"]);
  });

  it("team-grant holder: sees exactly the granted objects", async () => {
    const { procedure } = build();
    const result = await call(procedure, undefined, {
      context: withScope({
        scope: { kind: "ids", ids: ["b"] },
        user: { type: "user", id: "u1", accessRules: [] },
      }),
    });
    expect(result.systems.map((s) => s.id)).toEqual(["b"]);
  });

  it("neither a rule nor a grant: a categorical 403, not a silent empty list", async () => {
    const { procedure } = build();
    const base = withScope({
      scope: { kind: "ids", ids: [] },
      user: { type: "user", id: "u1", accessRules: [] },
    });
    const ctx: RpcContext = {
      ...base,
      auth: {
        ...base.auth,
        hasAnyTypeGrant: () => Promise.resolve({ hasGrant: false }),
      },
    };
    await expect(call(procedure, undefined, { context: ctx })).rejects.toThrow();
  });

  it("service caller: unrestricted scope without asking auth", async () => {
    const { procedure, seen } = build();
    const ctx: RpcContext = {
      ...mockContext,
      user: { type: "service", pluginId: "other-plugin" },
      auth: {
        ...mockContext.auth,
        resolveReadScope: () => Promise.reject(new Error("must not be called")),
      },
    };
    const result = await call(procedure, undefined, { context: ctx });
    expect(seen.scope).toEqual({ kind: "all", except: [] });
    expect(result.systems.map((s) => s.id)).toEqual(IDS);
  });

  it("anonymous with the global rule: auth resolves the non-private scope", async () => {
    const { procedure } = build();
    const ctx: RpcContext = {
      ...mockContext,
      user: undefined,
      auth: {
        ...mockContext.auth,
        getAnonymousAccessRules: () =>
          Promise.resolve(["test-plugin.system.read"]),
        resolveReadScope: () =>
          Promise.resolve({ kind: "all" as const, except: ["b"] }),
      },
    };
    const result = await call(procedure, undefined, { context: ctx });
    expect(result.systems.map((s) => s.id)).toEqual(["a", "c"]);
  });

  it("anonymous without the global rule: nothing", async () => {
    const { procedure } = build();
    const ctx: RpcContext = { ...mockContext, user: undefined };
    const result = await call(procedure, undefined, { context: ctx });
    expect(result.systems).toEqual([]);
  });

  it("fails, instead of answering an empty list, when the scope cannot be resolved", async () => {
    const { procedure } = build();
    const base = withScope({
      scope: { kind: "all", except: [] },
      user: {
        type: "user",
        id: "u1",
        accessRules: ["test-plugin.system.read"],
      },
    });
    const ctx: RpcContext = {
      ...base,
      auth: {
        ...base.auth,
        resolveReadScope: () => Promise.reject(new Error("s2s down")),
      },
    };
    await expect(
      call(procedure, undefined, { context: ctx }),
    ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
  });

  it("a handler that never reads its scope fails the request instead of leaking", async () => {
    const lazy = implement(contracts.list)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => ({ systems: IDS.map((id) => ({ id, name: id })) }));
    await expect(
      call(lazy, undefined, { context: mockContext }),
    ).rejects.toThrow();
  });

  it("is absent for procedures that are not listFilter", async () => {
    let hasScope: boolean | undefined;
    const other = implement(contracts.plain)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(({ context }) => {
        hasScope = context.readScope !== undefined;
        return { message: "ok" };
      });
    await call(other, undefined, { context: mockContext });
    expect(hasScope).toBe(false);
  });
});

describe("readScopeSql", () => {
  const table = pgTable("things", { id: text("id").primaryKey() });
  const render = (scope: ReadScope) => {
    const predicate = readScopeSql({ scope, column: table.id });
    if (!predicate) return undefined;
    return new PgDialect().sqlToQuery(predicate);
  };

  it("an unrestricted scope adds no predicate", () => {
    expect(render({ kind: "all", except: [] })).toBeUndefined();
  });

  it("an all-except scope excludes the private ids", () => {
    const q = render({ kind: "all", except: ["x", "y"] });
    expect(q?.sql).toContain("not in");
    expect(q?.params).toEqual(["x", "y"]);
  });

  it("an ids scope restricts to the granted ids", () => {
    const q = render({ kind: "ids", ids: ["a"] });
    expect(q?.sql).toContain("in");
    expect(q?.params).toEqual(["a"]);
  });

  it("an empty ids scope matches nothing", () => {
    expect(render({ kind: "ids", ids: [] })?.sql).toBe("false");
  });
});
