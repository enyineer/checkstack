import { describe, expect, it } from "bun:test";
import { defineAccessRule } from "@checkstack/common";
import {
  filterReadableObjectIds,
  keepReadableObjects,
  keepReadableObjectsByKey,
} from "./readable-object-ids";

const rule = defineAccessRule({ plugin: { pluginId: "incident" }, label: "Incident", labelPlural: "Incidents", resource: "incident", level: "read", description: "View incidents" });
const OBJECT_TYPE = "incident.incident";

/**
 * Fake auth: `private` ids are team-private; a global holder reads all but
 * the private ones it holds no grant on; `granted` are team grants.
 */
function fakeAuth({
  privateIds = ["priv"],
  granted = [] as string[],
  anonymousRules = [] as string[],
  throws = false,
} = {}) {
  return {
    getAnonymousAccessRules: async () => {
      if (throws) throw new Error("auth down");
      return anonymousRules;
    },
    filterPublicObjectIds: async ({ objectIds }: { objectIds: string[] }) =>
      objectIds.filter((id) => !privateIds.includes(id)),
    listAccessibleObjectIds: async ({
      objectIds,
      hasGlobalAccess,
    }: {
      objectIds: string[];
      hasGlobalAccess: boolean;
    }) => {
      if (throws) throw new Error("auth down");
      return objectIds.filter(
        (id) =>
          granted.includes(id) ||
          (hasGlobalAccess && !privateIds.includes(id)),
      );
    },
  };
}

const ids = ["pub", "priv"];

describe("filterReadableObjectIds (per principal kind)", () => {
  it("global-rule holder: everything except private objects", async () => {
    const result = await filterReadableObjectIds({
      user: { type: "user", id: "u", accessRules: [rule.qualifiedId] },
      auth: fakeAuth(),
      objectType: OBJECT_TYPE,
      rule,
      ids,
    });
    expect([...result]).toEqual(["pub"]);
  });

  it("team-grant holder: the private object it is granted", async () => {
    const result = await filterReadableObjectIds({
      user: { type: "user", id: "u", accessRules: [] },
      auth: fakeAuth({ granted: ["priv"] }),
      objectType: OBJECT_TYPE,
      rule,
      ids,
    });
    expect([...result]).toEqual(["priv"]);
  });

  it("neither rule nor grant: nothing", async () => {
    const result = await filterReadableObjectIds({
      user: { type: "application", id: "app", accessRules: [] },
      auth: fakeAuth(),
      objectType: OBJECT_TYPE,
      rule,
      ids,
    });
    expect(result.size).toBe(0);
  });

  it("anonymous: needs the rule in the anonymous role, never sees private", async () => {
    const withRule = await filterReadableObjectIds({
      user: undefined,
      auth: fakeAuth({ anonymousRules: [rule.qualifiedId] }),
      objectType: OBJECT_TYPE,
      rule,
      ids,
    });
    expect([...withRule]).toEqual(["pub"]);
    const withoutRule = await filterReadableObjectIds({
      user: undefined,
      auth: fakeAuth(),
      objectType: OBJECT_TYPE,
      rule,
      ids,
    });
    expect(withoutRule.size).toBe(0);
  });

  it("service: trusted", async () => {
    const result = await filterReadableObjectIds({
      user: { type: "service" },
      auth: fakeAuth({ throws: true }),
      objectType: OBJECT_TYPE,
      rule,
      ids,
    });
    expect([...result].toSorted()).toEqual(["priv", "pub"]);
  });

  it("throws when the auth service errors, never an empty answer", async () => {
    await expect(
      filterReadableObjectIds({
        user: { type: "user", id: "u", accessRules: [rule.qualifiedId] },
        auth: fakeAuth({ throws: true }),
        objectType: OBJECT_TYPE,
        rule,
        ids,
      }),
    ).rejects.toThrow();
  });

  it("batches large id sets into chunks of 500", async () => {
    const calls: number[] = [];
    const auth = {
      ...fakeAuth({ privateIds: [] }),
      listAccessibleObjectIds: async ({ objectIds }: { objectIds: string[] }) => {
        calls.push(objectIds.length);
        return objectIds;
      },
    };
    const many = Array.from({ length: 1201 }, (_, i) => `id-${i}`);
    const result = await filterReadableObjectIds({
      user: { type: "user", id: "u", accessRules: [rule.qualifiedId] },
      auth,
      objectType: OBJECT_TYPE,
      rule,
      ids: many,
    });
    expect(result.size).toBe(1201);
    expect(calls).toEqual([500, 500, 201]);
  });
});

describe("keepReadableObjects / keepReadableObjectsByKey", () => {
  it("drops unreadable objects from every group with one check", async () => {
    const grouped = await keepReadableObjectsByKey({
      user: { type: "user", id: "u", accessRules: [rule.qualifiedId] },
      auth: fakeAuth(),
      objectType: OBJECT_TYPE,
      rule,
      itemsByKey: {
        s1: [{ id: "pub" }, { id: "priv" }],
        s2: [{ id: "priv" }],
      },
    });
    expect(grouped).toEqual({ s1: [{ id: "pub" }], s2: [] });
    const flat = await keepReadableObjects({
      user: undefined,
      auth: fakeAuth(),
      objectType: OBJECT_TYPE,
      rule,
      items: [{ id: "pub" }],
    });
    expect(flat).toEqual([]);
  });
});
