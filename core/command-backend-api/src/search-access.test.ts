import { describe, expect, it } from "bun:test";
import { createFilterAccessibleIds } from "./search-access";

const pluginMetadata = { pluginId: "catalog" };
const rule = {
  qualifiedId: "catalog.system.read",
  resource: "system",
  level: "read" as const,
};
const ids = ["public-1", "private-1", "team-1"];

function fakeAuth({
  anonymousRules = [] as string[],
  // ids the auth service reports accessible for (hasGlobalAccess) => ids
  accessible = (_hasGlobal: boolean): string[] => [],
  privateIds = [] as string[],
  fail = false,
} = {}) {
  const calls: Array<{ objectType: string; hasGlobalAccess: boolean }> = [];
  return {
    calls,
    auth: {
      getAnonymousAccessRules: async () => {
        if (fail) throw new Error("boom");
        return anonymousRules;
      },
      listAccessibleObjectIds: async (params: {
        objectType: string;
        objectIds: string[];
        hasGlobalAccess: boolean;
      }) => {
        if (fail) throw new Error("boom");
        calls.push({
          objectType: params.objectType,
          hasGlobalAccess: params.hasGlobalAccess,
        });
        return accessible(params.hasGlobalAccess).filter((id) =>
          params.objectIds.includes(id),
        );
      },
      filterPublicObjectIds: async (params: {
        objectType: string;
        objectIds: string[];
      }) => {
        if (fail) throw new Error("boom");
        return params.objectIds.filter((id) => !privateIds.includes(id));
      },
    },
  };
}

describe("createFilterAccessibleIds", () => {
  it("global rule holder: defers to the auth service with hasGlobalAccess (team-private objects stay hidden)", async () => {
    const { auth, calls } = fakeAuth({
      accessible: (g) => (g ? ["public-1", "team-1"] : ["team-1"]),
    });
    const filter = createFilterAccessibleIds({
      user: { type: "user", id: "u1", accessRules: ["catalog.system.read"] },
      auth,
    });
    const result = await filter({ pluginMetadata, rule, ids });
    expect([...result].toSorted()).toEqual(["public-1", "team-1"]);
    expect(calls).toEqual([
      { objectType: "catalog.system", hasGlobalAccess: true },
    ]);
  });

  it("team grant holder without the global rule: only granted ids", async () => {
    const { auth, calls } = fakeAuth({
      accessible: (g) => (g ? ids : ["team-1"]),
    });
    const filter = createFilterAccessibleIds({
      user: { type: "application", id: "a1", name: "app", accessRules: [] },
      auth,
    });
    expect([...(await filter({ pluginMetadata, rule, ids }))]).toEqual([
      "team-1",
    ]);
    expect(calls[0]?.hasGlobalAccess).toBe(false);
  });

  it("neither global rule nor grant: nothing", async () => {
    const { auth } = fakeAuth({ accessible: (g) => (g ? ids : []) });
    const filter = createFilterAccessibleIds({
      user: { type: "user", id: "u2", accessRules: ["other.rule"] },
      auth,
    });
    expect((await filter({ pluginMetadata, rule, ids })).size).toBe(0);
  });

  it("service caller: everything", async () => {
    const { auth, calls } = fakeAuth();
    const filter = createFilterAccessibleIds({
      user: { type: "service", pluginId: "x" },
      auth,
    });
    expect((await filter({ pluginMetadata, rule, ids })).size).toBe(3);
    expect(calls).toHaveLength(0);
  });

  it("anonymous caller: everything only when the anonymous role holds the rule", async () => {
    const allowed = createFilterAccessibleIds({
      user: undefined,
      auth: fakeAuth({ anonymousRules: ["catalog.system.read"] }).auth,
    });
    expect((await allowed({ pluginMetadata, rule, ids })).size).toBe(3);

    const denied = createFilterAccessibleIds({
      user: undefined,
      auth: fakeAuth({ anonymousRules: [] }).auth,
    });
    expect((await denied({ pluginMetadata, rule, ids })).size).toBe(0);
  });

  it("anonymous caller: team-private entities stay hidden even with the rule", async () => {
    const filter = createFilterAccessibleIds({
      user: undefined,
      auth: fakeAuth({
        anonymousRules: ["catalog.system.read"],
        privateIds: ["private-1"],
      }).auth,
    });
    expect([...(await filter({ pluginMetadata, rule, ids }))]).toEqual([
      "public-1",
      "team-1",
    ]);
  });

  it("throws when the auth service errors, never an empty answer", async () => {
    const filter = createFilterAccessibleIds({
      user: { type: "user", id: "u1", accessRules: ["*"] },
      auth: fakeAuth({ fail: true }).auth,
    });
    await expect(filter({ pluginMetadata, rule, ids })).rejects.toThrow("boom");
  });

  it("signed-in caller: a manage grant satisfies a read rule (hasGlobalAccess)", async () => {
    const { auth, calls } = fakeAuth({ accessible: () => ["public-1"] });
    const filter = createFilterAccessibleIds({
      user: { type: "user", id: "u1", accessRules: ["catalog.system.manage"] },
      auth,
    });
    await filter({ pluginMetadata, rule, ids });
    expect(calls[0]?.hasGlobalAccess).toBe(true);
  });
});
