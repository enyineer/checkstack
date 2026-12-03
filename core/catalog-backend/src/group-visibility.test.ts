import { describe, expect, it } from "bun:test";
import {
  canReadGroup,
  scopeGroupMembers,
  scopeGroupsForCaller,
} from "./group-visibility";

function makeAuth({
  granted = {} as Record<string, string[]>,
  pub = {} as Record<string, string[]>,
  anonymousRules = [] as string[],
  /** Team-private ids per type (hidden from anonymous callers). */
  priv = {} as Record<string, string[]>,
} = {}) {
  return {
    getAnonymousAccessRules: async () => anonymousRules,
    filterPublicObjectIds: async ({
      objectType,
      objectIds,
    }: {
      objectType: string;
      objectIds: string[];
    }) => objectIds.filter((id) => !(priv[objectType] ?? []).includes(id)),
    listAccessibleObjectIds: async ({
      objectType,
      objectIds,
      hasGlobalAccess,
    }: {
      objectType: string;
      objectIds: string[];
      hasGlobalAccess: boolean;
    }) =>
      objectIds.filter(
        (id) =>
          (granted[objectType] ?? []).includes(id) ||
          (hasGlobalAccess && (pub[objectType] ?? []).includes(id)),
      ),
  };
}

const groups = [
  { id: "g1", systemIds: ["s-pub", "s-priv"] },
  { id: "g2", systemIds: ["s-pub"] },
];
const pub = {
  "catalog.system": ["s-pub"],
  "catalog.group": ["g-pub"],
};
const globalReader = {
  type: "user" as const,
  id: "g",
  accessRules: ["catalog.system.read", "catalog.group.read"],
};
const teamUser = { type: "user" as const, id: "t", accessRules: [] };

describe("scopeGroupMembers", () => {
  it("keeps fully visible groups untouched and counts hidden members", () => {
    const [g1, g2] = scopeGroupMembers({
      groups,
      readable: new Set(["s-pub"]),
    });
    expect(g1).toEqual({ id: "g1", systemIds: ["s-pub"], hiddenSystemCount: 1 });
    expect(g2).toBe(groups[1]!);
  });
});

describe("scopeGroupsForCaller", () => {
  it("global reader does not see team-private member systems", async () => {
    const result = await scopeGroupsForCaller({
      user: globalReader,
      auth: makeAuth({ pub }),
      groups,
    });
    expect(result.map((g) => g.systemIds)).toEqual([["s-pub"], ["s-pub"]]);
  });

  it("team grant holder sees granted private members", async () => {
    const result = await scopeGroupsForCaller({
      user: teamUser,
      auth: makeAuth({ pub, granted: { "catalog.system": ["s-priv"] } }),
      groups,
    });
    expect(result.map((g) => g.systemIds)).toEqual([["s-priv"], []]);
  });

  it("caller with neither sees no member ids", async () => {
    const result = await scopeGroupsForCaller({
      user: teamUser,
      auth: makeAuth({ pub }),
      groups,
    });
    expect(result.map((g) => g.hiddenSystemCount)).toEqual([2, 1]);
  });

  it("service sees everything", async () => {
    const result = await scopeGroupsForCaller({
      user: { type: "service" },
      auth: makeAuth(),
      groups,
    });
    expect(result).toBe(groups);
  });

  it("anonymous follows the anonymous role", async () => {
    const result = await scopeGroupsForCaller({
      user: undefined,
      auth: makeAuth({ anonymousRules: ["catalog.system.read"] }),
      groups,
    });
    expect(result.map((g) => g.systemIds)).toEqual(groups.map((g) => g.systemIds));
  });

  it("anonymous never sees team-private member systems", async () => {
    const result = await scopeGroupsForCaller({
      user: undefined,
      auth: makeAuth({
        anonymousRules: ["catalog.system.read"],
        priv: { "catalog.system": ["s-priv"] },
      }),
      groups,
    });
    expect(result[0]).toEqual({
      id: "g1",
      systemIds: ["s-pub"],
      hiddenSystemCount: 1,
    });
    expect(result[1]).toBe(groups[1]);
  });
});

describe("canReadGroup (addSystemToGroup gate)", () => {
  it("global reader may use a globally readable group", async () => {
    expect(
      await canReadGroup({ user: globalReader, auth: makeAuth({ pub }), groupId: "g-pub" }),
    ).toBe(true);
  });
  it("global reader may not use a team-private group", async () => {
    expect(
      await canReadGroup({ user: globalReader, auth: makeAuth({ pub }), groupId: "g-priv" }),
    ).toBe(false);
  });
  it("team grant holder may use their private group", async () => {
    expect(
      await canReadGroup({
        user: teamUser,
        auth: makeAuth({ granted: { "catalog.group": ["g-priv"] } }),
        groupId: "g-priv",
      }),
    ).toBe(true);
  });
  it("caller with neither is refused; service is trusted", async () => {
    expect(
      await canReadGroup({ user: teamUser, auth: makeAuth({ pub }), groupId: "g-pub" }),
    ).toBe(false);
    expect(
      await canReadGroup({ user: { type: "service" }, auth: makeAuth(), groupId: "g-priv" }),
    ).toBe(true);
  });
});
