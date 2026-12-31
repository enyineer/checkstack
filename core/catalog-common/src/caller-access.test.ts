import { describe, expect, it } from "bun:test";
import {
  addedSystemIds,
  callerHasGlobalRule,
  filterCatalogIdsForCaller,
  findUnattachableSystems,
} from "./caller-access";

const ids = ["pub", "priv", "team"];

function makeAuth({
  anonymousRules = [] as string[],
  accessible = (_params: {
    objectType: string;
    action: string;
    hasGlobalAccess: boolean;
  }): string[] => [],
  privateIds = [] as string[],
  fail = false,
} = {}) {
  const calls: Array<{
    objectType: string;
    action: string;
    hasGlobalAccess: boolean;
  }> = [];
  return {
    calls,
    auth: {
      getAnonymousAccessRules: async () => {
        if (fail) throw new Error("down");
        return anonymousRules;
      },
      listAccessibleObjectIds: async (params: {
        objectType: string;
        objectIds: string[];
        action: "read" | "operate" | "manage";
        hasGlobalAccess: boolean;
      }) => {
        if (fail) throw new Error("down");
        calls.push({
          objectType: params.objectType,
          action: params.action,
          hasGlobalAccess: params.hasGlobalAccess,
        });
        return accessible(params).filter((id) => params.objectIds.includes(id));
      },
      filterPublicObjectIds: async (params: {
        objectType: string;
        objectIds: string[];
      }) => {
        if (fail) throw new Error("down");
        expect(params.objectType).toBe("catalog.system");
        return params.objectIds.filter((id) => !privateIds.includes(id));
      },
    },
  };
}

describe("filterCatalogIdsForCaller", () => {
  it("global system readers get the auth service verdict with hasGlobalAccess=true", async () => {
    const { auth, calls } = makeAuth({
      accessible: ({ hasGlobalAccess }) =>
        hasGlobalAccess ? ["pub", "team"] : ["team"],
    });
    const result = await filterCatalogIdsForCaller({
      user: { type: "user", id: "u", accessRules: ["catalog.system.read"] },
      auth,
      kind: "system",
      ids,
    });
    expect([...result].toSorted()).toEqual(["pub", "team"]);
    expect(calls).toEqual([
      { objectType: "catalog.system", action: "read", hasGlobalAccess: true },
    ]);
  });

  it("team grant holders without the global rule only get granted ids", async () => {
    const { auth, calls } = makeAuth({
      accessible: ({ hasGlobalAccess }) => (hasGlobalAccess ? ids : ["team"]),
    });
    const result = await filterCatalogIdsForCaller({
      user: { type: "application", id: "a", accessRules: [] },
      auth,
      kind: "group",
      ids,
    });
    expect([...result]).toEqual(["team"]);
    expect(calls[0]).toEqual({
      objectType: "catalog.group",
      action: "read",
      hasGlobalAccess: false,
    });
  });

  it("checks the manage rule when action is manage", async () => {
    const { auth, calls } = makeAuth({
      accessible: ({ hasGlobalAccess }) => (hasGlobalAccess ? ids : []),
    });
    const holder = await filterCatalogIdsForCaller({
      user: { type: "user", id: "u", accessRules: ["catalog.system.manage"] },
      auth,
      kind: "system",
      action: "manage",
      ids,
    });
    expect(holder.size).toBe(3);
    expect(calls[0]?.action).toBe("manage");

    const reader = await filterCatalogIdsForCaller({
      user: { type: "user", id: "u", accessRules: ["catalog.system.read"] },
      auth,
      kind: "system",
      action: "manage",
      ids,
    });
    expect(reader.size).toBe(0);
  });

  it("callers with neither rule nor grant get nothing", async () => {
    const { auth } = makeAuth();
    const result = await filterCatalogIdsForCaller({
      user: { type: "user", id: "u", accessRules: [] },
      auth,
      kind: "system",
      ids,
    });
    expect(result.size).toBe(0);
  });

  it("service callers get everything without an auth round-trip", async () => {
    const { auth, calls } = makeAuth({ fail: true });
    const result = await filterCatalogIdsForCaller({
      user: { type: "service" },
      auth,
      kind: "system",
      ids,
    });
    expect(result.size).toBe(3);
    expect(calls).toHaveLength(0);
  });

  it("anonymous callers follow the anonymous role", async () => {
    const yes = await filterCatalogIdsForCaller({
      user: undefined,
      auth: makeAuth({ anonymousRules: ["catalog.system.read"] }).auth,
      kind: "system",
      ids,
    });
    expect(yes.size).toBe(3);
    const no = await filterCatalogIdsForCaller({
      user: undefined,
      auth: makeAuth().auth,
      kind: "system",
      ids,
    });
    expect(no.size).toBe(0);
  });

  it("anonymous callers never see team-private objects", async () => {
    const result = await filterCatalogIdsForCaller({
      user: undefined,
      auth: makeAuth({
        anonymousRules: ["catalog.system.read"],
        privateIds: ["priv"],
      }).auth,
      kind: "system",
      ids,
    });
    expect([...result]).toEqual(["pub", "team"]);
  });

  it("throws when the auth service errors, never an empty answer", async () => {
    await expect(
      filterCatalogIdsForCaller({
        user: { type: "user", id: "u", accessRules: ["*"] },
        auth: makeAuth({ fail: true }).auth,
        kind: "system",
        ids,
      }),
    ).rejects.toThrow("down");
  });
});

describe("addedSystemIds", () => {
  it("returns only ids not previously attached", () => {
    expect(addedSystemIds({ previous: ["a", "b"], next: ["b", "c", "c"] })).toEqual(["c"]);
    expect(addedSystemIds({ previous: ["a"], next: undefined })).toEqual([]);
  });
});

describe("findUnattachableSystems (update-time create.parent gate)", () => {
  // `managed` = systems the caller manages via team grant; `globalPub` =
  // systems a global system-manage holder may manage (not team-private).
  const auth = ({
    managed = [] as string[],
    globalPub = [] as string[],
  }) => ({
    getAnonymousAccessRules: async () => [],
    filterPublicObjectIds: async ({ objectIds }: { objectIds: string[] }) =>
      objectIds,
    listAccessibleObjectIds: async ({
      objectIds,
      hasGlobalAccess,
      action,
    }: {
      objectIds: string[];
      hasGlobalAccess: boolean;
      action: "read" | "operate" | "manage";
    }) => {
      expect(action).toBe("manage");
      return objectIds.filter(
        (id) => managed.includes(id) || (hasGlobalAccess && globalPub.includes(id)),
      );
    },
  });
  const teamUser = { type: "user" as const, id: "t", accessRules: [] };

  it("global override holder (e.g. global incident manager) is never restricted", async () => {
    expect(
      await findUnattachableSystems({
        user: { type: "user", id: "g", accessRules: ["incident.incident.manage"] },
        auth: auth({}),
        previousSystemIds: ["a"],
        nextSystemIds: ["a", "x"],
        hasGlobalOverride: true,
      }),
    ).toEqual([]);
  });

  it("global system manager may attach non-private systems", async () => {
    expect(
      await findUnattachableSystems({
        user: { type: "user", id: "s", accessRules: ["catalog.system.manage"] },
        auth: auth({ globalPub: ["x"] }),
        previousSystemIds: [],
        nextSystemIds: ["x"],
        hasGlobalOverride: false,
      }),
    ).toEqual([]);
  });

  it("team grant holder may attach systems they manage", async () => {
    expect(
      await findUnattachableSystems({
        user: teamUser,
        auth: auth({ managed: ["x"] }),
        previousSystemIds: ["a"],
        nextSystemIds: ["a", "x"],
        hasGlobalOverride: false,
      }),
    ).toEqual([]);
  });

  it("caller with neither is refused for each newly added system", async () => {
    expect(
      await findUnattachableSystems({
        user: teamUser,
        auth: auth({ managed: ["x"] }),
        previousSystemIds: ["a"],
        nextSystemIds: ["a", "x", "y", "z"],
        hasGlobalOverride: false,
      }),
    ).toEqual(["y", "z"]);
  });

  it("unchanged or removed systems need no check", async () => {
    expect(
      await findUnattachableSystems({
        user: teamUser,
        auth: auth({}),
        previousSystemIds: ["a", "b"],
        nextSystemIds: ["a"],
        hasGlobalOverride: false,
      }),
    ).toEqual([]);
  });

  it("service callers are trusted", async () => {
    expect(
      await findUnattachableSystems({
        user: { type: "service" },
        auth: auth({}),
        previousSystemIds: [],
        nextSystemIds: ["x"],
        hasGlobalOverride: false,
      }),
    ).toEqual([]);
  });
});

describe("callerHasGlobalRule", () => {
  it("covers rule, wildcard, service, anonymous, and neither", () => {
    const rule = "incident.incident.manage";
    expect(callerHasGlobalRule({ user: { type: "user", id: "u", accessRules: [rule] }, qualifiedRuleId: rule })).toBe(true);
    expect(callerHasGlobalRule({ user: { type: "application", id: "a", accessRules: ["*"] }, qualifiedRuleId: rule })).toBe(true);
    expect(callerHasGlobalRule({ user: { type: "service" }, qualifiedRuleId: rule })).toBe(true);
    expect(callerHasGlobalRule({ user: undefined, qualifiedRuleId: rule })).toBe(false);
    expect(callerHasGlobalRule({ user: { type: "user", id: "u", accessRules: [] }, qualifiedRuleId: rule })).toBe(false);
  });
});
