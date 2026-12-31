import { describe, expect, it, beforeEach } from "bun:test";
import { foreignResourceType } from "@checkstack/common";
import { call, implement } from "@orpc/server";
import { z } from "zod";
import { ACCESS_IDS_PER_CALL } from "./access-id-batches";
import { autoAuthMiddleware, RpcContext } from "./rpc";
import { createMockRpcContext } from "./internal-test-context";
import { defineResource, proc } from "@checkstack/common";

// =============================================================================
// parent enforces the procedure's OWN rule
// =============================================================================
//
// "Incidents for system S" needs the incident rule AND access to S. A team's
// role on S extends to what is attached to S: a team that can read S may read
// S's incidents (read-level rule) without the global incident rule, and a team
// that can manage S may do manage-level things on S's data. Anonymous callers
// never hold team grants, so they need the rule in the Anonymous role.

const incidentAccess = defineResource({
  plugin: { pluginId: "test-plugin" },
  id: "incident", label: "Incident", labelPlural: "Incidents", levels: {
    read: { description: "View incidents" },
    manage: { description: "Manage incidents" },
  } }).rules;

const contracts = {
  readForSystem: proc({
    userType: "public",
    ai: { exclude: "Test fixture." },
    docs: { summary: "Test procedure" },
    operationType: "query",
    access: [incidentAccess.read],
    instanceAccess: { by: "parent", type: foreignResourceType({ qualified: "catalog.system" }), action: "read", idParam: "systemId" },
  })
    .input(z.object({ systemId: z.string() }))
    .output(z.object({ incidents: z.array(z.string()) })),

  manageForSystem: proc({
    userType: "authenticated",
    ai: { exclude: "Test fixture." },
    docs: { summary: "Test procedure" },
    operationType: "mutation",
    access: [incidentAccess.manage],
    instanceAccess: { by: "parent", type: foreignResourceType({ qualified: "catalog.system" }), action: "read", idParam: "systemId" },
  })
    .input(z.object({ systemId: z.string() }))
    .output(z.object({ ok: z.boolean() })),

  readForSystems: proc({
    userType: "public",
    ai: { exclude: "Test fixture." },
    docs: { summary: "Test procedure" },
    operationType: "query",
    access: [incidentAccess.read],
    instanceAccess: { by: "parent", type: foreignResourceType({ qualified: "catalog.system" }), idParam: "systemIds" },
  })
    .input(z.object({ systemIds: z.array(z.string()) }))
    .output(z.object({ ok: z.boolean() })),

  readRecord: proc({
    userType: "public",
    ai: { exclude: "Test fixture." },
    docs: { summary: "Test procedure" },
    operationType: "query",
    access: [incidentAccess.read],
    instanceAccess: { by: "parentRecord", type: foreignResourceType({ qualified: "catalog.system" }), key: "bySystem" },
  })
    .input(z.object({ systemIds: z.array(z.string()) }))
    .output(z.object({ bySystem: z.record(z.string(), z.array(z.string())) })),
};

type Grants = {
  /** Systems the caller holds a team grant on, by team action. */
  read?: string[];
  manage?: string[];
};

/** Fake auth honoring `hasGlobalAccess` and per-action team grants. */
function ctxFor({
  base,
  accessRules,
  grants = {},
  anonymousRules,
}: {
  base: RpcContext;
  accessRules?: string[];
  grants?: Grants;
  anonymousRules?: string[];
}): RpcContext {
  const allowed = ({
    action,
    id,
    hasGlobalAccess,
  }: {
    action: "read" | "operate" | "manage" | "share";
    id: string;
    hasGlobalAccess: boolean;
  }) =>
    hasGlobalAccess ||
    (grants.manage ?? []).includes(id) ||
    (action === "read" && (grants.read ?? []).includes(id));
  return {
    ...base,
    user:
      accessRules === undefined
        ? undefined
        : { type: "user" as const, id: "u1", accessRules },
    auth: {
      ...base.auth,
      getAnonymousAccessRules: () => Promise.resolve(anonymousRules ?? []),
      check: ({ objectId, action, hasGlobalAccess }) =>
        Promise.resolve({
          hasAccess: allowed({ action, id: objectId, hasGlobalAccess }),
        }),
      listAccessibleObjectIds: ({ objectIds, action, hasGlobalAccess }) =>
        Promise.resolve(
          objectIds.filter((id) => allowed({ action, id, hasGlobalAccess })),
        ),
      hasAnyTypeGrant: () =>
        Promise.resolve({
          hasGrant:
            (grants.read ?? []).length + (grants.manage ?? []).length > 0,
        }),
      filterPublicObjectIds: ({ objectIds }: { objectIds: string[] }) =>
        Promise.resolve(objectIds),
    },
  };
}

describe("parentScope enforces the procedure's own rule", () => {
  let base: RpcContext;
  beforeEach(() => {
    base = createMockRpcContext();
  });

  const readProc = () =>
    implement(contracts.readForSystem)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => ({ incidents: ["i1"] }));
  const manageProc = () =>
    implement(contracts.manageForSystem)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => ({ ok: true }));

  it("denies a caller with system read but without the incident rule", async () => {
    const ctx = ctxFor({
      base,
      accessRules: ["catalog.system.read"],
    });
    await expect(
      call(readProc(), { systemId: "s1" }, { context: ctx }),
    ).rejects.toThrow("Missing access: test-plugin.incident.read");
  });

  it("allows a caller with the incident rule and system read", async () => {
    const ctx = ctxFor({
      base,
      accessRules: ["catalog.system.read", "test-plugin.incident.read"],
    });
    const result = await call(readProc(), { systemId: "s1" }, { context: ctx });
    expect(result.incidents).toEqual(["i1"]);
  });

  it("allows a higher-level global rule to imply the read rule", async () => {
    const ctx = ctxFor({
      base,
      accessRules: ["catalog.system.read", "test-plugin.incident.manage"],
    });
    await expect(
      call(readProc(), { systemId: "s1" }, { context: ctx }),
    ).resolves.toBeDefined();
  });

  it("still denies when the incident rule is held but the parent is not accessible", async () => {
    const ctx = ctxFor({ base, accessRules: ["test-plugin.incident.read"] });
    await expect(
      call(readProc(), { systemId: "s1" }, { context: ctx }),
    ).rejects.toThrow("Access denied to this item.");
  });

  it("allows a team viewer on the system to read without the global rule", async () => {
    const ctx = ctxFor({ base, accessRules: [], grants: { read: ["s1"] } });
    await expect(
      call(readProc(), { systemId: "s1" }, { context: ctx }),
    ).resolves.toBeDefined();
  });

  it("denies a team viewer on a DIFFERENT system", async () => {
    const ctx = ctxFor({ base, accessRules: [], grants: { read: ["s2"] } });
    await expect(
      call(readProc(), { systemId: "s1" }, { context: ctx }),
    ).rejects.toThrow("Missing access: test-plugin.incident.read");
  });

  it("denies a manage-level rule to a team viewer, allows a team manager", async () => {
    const viewer = ctxFor({ base, accessRules: [], grants: { read: ["s1"] } });
    await expect(
      call(manageProc(), { systemId: "s1" }, { context: viewer }),
    ).rejects.toThrow("Missing access: test-plugin.incident.manage");

    const manager = ctxFor({
      base,
      accessRules: [],
      grants: { manage: ["s1"] },
    });
    await expect(
      call(manageProc(), { systemId: "s1" }, { context: manager }),
    ).resolves.toEqual({ ok: true });
  });

  it("denies a global read-only holder a manage-level rule without a team manage grant", async () => {
    const ctx = ctxFor({
      base,
      accessRules: ["test-plugin.incident.read", "catalog.system.read"],
    });
    await expect(
      call(manageProc(), { systemId: "s1" }, { context: ctx }),
    ).rejects.toThrow("Missing access: test-plugin.incident.manage");
  });

  it("multi-parent: needs the team grant on EVERY parent when the rule is not global", async () => {
    const proc = implement(contracts.readForSystems)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => ({ ok: true }));
    const partial = ctxFor({ base, accessRules: [], grants: { read: ["s1"] } });
    await expect(
      call(proc, { systemIds: ["s1", "s2"] }, { context: partial }),
    ).rejects.toThrow("Missing access: test-plugin.incident.read");
    const full = ctxFor({
      base,
      accessRules: [],
      grants: { read: ["s1", "s2"] },
    });
    await expect(
      call(proc, { systemIds: ["s1", "s2"] }, { context: full }),
    ).resolves.toEqual({ ok: true });
  });

  it("anonymous needs the rule in the Anonymous role AND parent access", async () => {
    const withRule = ctxFor({
      base,
      anonymousRules: ["catalog.system.read", "test-plugin.incident.read"],
    });
    await expect(
      call(readProc(), { systemId: "s1" }, { context: withRule }),
    ).resolves.toBeDefined();

    const systemOnly = ctxFor({
      base,
      anonymousRules: ["catalog.system.read"],
    });
    await expect(
      call(readProc(), { systemId: "s1" }, { context: systemOnly }),
    ).rejects.toThrow("Missing access: test-plugin.incident.read");

    const ruleOnly = ctxFor({ base, anonymousRules: ["test-plugin.incident.read"] });
    await expect(
      call(readProc(), { systemId: "s1" }, { context: ruleOnly }),
    ).rejects.toThrow();
  });
});

describe("parentScope recordKey applies the own rule per record", () => {
  let base: RpcContext;
  beforeEach(() => {
    base = createMockRpcContext();
  });

  const recordProc = () =>
    implement(contracts.readRecord)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(({ input }) => ({
        bySystem: Object.fromEntries(input.systemIds.map((id) => [id, ["i"]])),
      }));

  it("global rule holder: keeps the parents they can read", async () => {
    const ctx = ctxFor({
      base,
      accessRules: ["test-plugin.incident.read"],
      grants: { read: ["s1"] },
    });
    const result = await call(
      recordProc(),
      { systemIds: ["s1", "s2"] },
      { context: ctx },
    );
    expect(Object.keys(result.bySystem)).toEqual(["s1"]);
  });

  it("team viewer without the global rule: keeps only parents they hold a grant on", async () => {
    const ctx = ctxFor({ base, accessRules: [], grants: { read: ["s1"] } });
    const result = await call(
      recordProc(),
      { systemIds: ["s1", "s2"] },
      { context: ctx },
    );
    expect(Object.keys(result.bySystem)).toEqual(["s1"]);
  });

  it("team viewer without the global rule: an EMPTY result is empty, not forbidden", async () => {
    // A system with no records in range (no maintenance windows this week).
    const emptyProc = implement(contracts.readRecord)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => ({ bySystem: {} }));
    const ctx = ctxFor({ base, accessRules: [], grants: { read: ["s1"] } });
    const result = await call(emptyProc, { systemIds: ["s1"] }, { context: ctx });
    expect(result.bySystem).toEqual({});
  });

  it("system read without the incident rule and no team grant: forbidden", async () => {
    const ctx = ctxFor({
      base,
      accessRules: ["catalog.system.read"],
    });
    await expect(
      call(recordProc(), { systemIds: ["s1"] }, { context: ctx }),
    ).rejects.toThrow("Missing access: test-plugin.incident.read");
  });

  it("anonymous without the rule gets no records, with the rule gets public parents", async () => {
    const without = ctxFor({
      base,
      anonymousRules: ["catalog.system.read"],
    });
    const none = await call(
      recordProc(),
      { systemIds: ["s1"] },
      { context: without },
    );
    expect(none.bySystem).toEqual({});

    const withRule = ctxFor({
      base,
      anonymousRules: ["catalog.system.read", "test-plugin.incident.read"],
    });
    const some = await call(
      recordProc(),
      { systemIds: ["s1"] },
      { context: withRule },
    );
    expect(Object.keys(some.bySystem)).toEqual(["s1"]);
  });
});

describe("a request naming many parents", () => {
  const create = proc({
    userType: "authenticated",
    ai: { exclude: "Test fixture." },
    docs: { summary: "Test procedure" },
    operationType: "mutation",
    access: [incidentAccess.manage],
    instanceAccess: {
      by: "create",
      parent: { type: foreignResourceType({ qualified: "catalog.system" }), idParam: "systemIds" },
    },
  })
    .input(z.object({ systemIds: z.array(z.string()) }))
    .output(z.object({ id: z.string() }));

  /** Counts the auth calls one request makes; `denied` systems are refused. */
  function counting({ denied = [] }: { denied?: string[] } = {}) {
    const base = createMockRpcContext();
    const calls = { check: 0, batches: [] as number[] };
    const context: RpcContext = {
      ...base,
      user: { type: "user", id: "u1", accessRules: ["test-plugin.incident.read"] },
      auth: {
        ...base.auth,
        check: async ({ objectId }) => {
          calls.check++;
          return { hasAccess: !denied.includes(objectId) };
        },
        listAccessibleObjectIds: async ({ objectIds }) => {
          calls.batches.push(objectIds.length);
          return objectIds.filter((id) => !denied.includes(id));
        },
        authorizeCreate: async ({ alreadyAuthorized }) => {
          if (!alreadyAuthorized) throw new Error("not authorized");
          return { ownerTeamId: null, isPrivate: false };
        },
      },
    };
    return { context, calls };
  }
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `s${i}`);
  const readMany = implement(contracts.readForSystems)
    .$context<RpcContext>()
    .use(autoAuthMiddleware)
    .handler(() => ({ ok: true }));
  const createMany = implement(create)
    .$context<RpcContext>()
    .use(autoAuthMiddleware)
    .handler(() => ({ id: "i1" }));

  it("asks about each parent once, in batches, for a read and for a create", async () => {
    const systemIds = [...ids(1200), ...ids(1200)];
    for (const run of [
      (context: RpcContext) => call(readMany, { systemIds }, { context }),
      (context: RpcContext) => call(createMany, { systemIds }, { context }),
    ]) {
      const { context, calls } = counting();
      await run(context);
      expect(calls.check).toBe(0);
      expect(calls.batches).toEqual([ACCESS_IDS_PER_CALL, ACCESS_IDS_PER_CALL, 200]);
    }
  });

  it("stops at the first batch with a parent the caller may not use", async () => {
    const { context, calls } = counting({ denied: ["s3"] });
    await expect(
      call(readMany, { systemIds: ids(1200) }, { context }),
    ).rejects.toMatchObject({ data: { resource: "catalog.system", resourceId: "s3" } });
    expect(calls.batches).toEqual([ACCESS_IDS_PER_CALL]);
  });

  it("refuses an unbounded list before asking anything", async () => {
    const { context, calls } = counting();
    await expect(
      call(createMany, { systemIds: ids(10_001) }, { context }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(calls).toEqual({ check: 0, batches: [] });
  });

  it("a record read fails when access could not be checked", async () => {
    const { context } = counting();
    context.auth = {
      ...context.auth,
      listAccessibleObjectIds: () => Promise.reject(new Error("down")),
    };
    const record = implement(contracts.readRecord)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => ({ bySystem: { s1: ["i1"] } }));
    await expect(
      call(record, { systemIds: ["s1"] }, { context }),
    ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
  });
});
