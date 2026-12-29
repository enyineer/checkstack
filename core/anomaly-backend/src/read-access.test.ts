import { describe, expect, it } from "bun:test";
import type { CatalogAccessAuth } from "@checkstack/catalog-common";
import {
  assertAnomalySystemReadable,
  resolveAnomalyRuleSystemScope,
  resolveAnomalySystemScope,
} from "./read-access";

/** Fake auth: `readable` are the system ids every non-global caller may read. */
function fakeAuth({
  anonymousRules = [],
  publicIds = [],
  readable = [],
  throws = false,
}: {
  anonymousRules?: string[];
  publicIds?: string[];
  readable?: string[];
  throws?: boolean;
} = {}): CatalogAccessAuth {
  return {
    getAnonymousAccessRules: async () => {
      if (throws) throw new Error("auth down");
      return anonymousRules;
    },
    filterPublicObjectIds: async ({ objectIds }) =>
      objectIds.filter((id) => publicIds.includes(id)),
    listAccessibleObjectIds: async ({ objectIds, hasGlobalAccess }) => {
      if (throws) throw new Error("auth down");
      return hasGlobalAccess
        ? objectIds.filter((id) => !PRIVATE.has(id))
        : objectIds.filter((id) => readable.includes(id));
    },
  };
}

// Team-private systems: hidden from global-rule holders who are not on a team.
const PRIVATE = new Set(["sys-private"]);

const globalReader = {
  type: "user" as const,
  id: "u1",
  accessRules: ["catalog.system.read"],
};
const teamOnly = { type: "user" as const, id: "u2", accessRules: [] };

describe("resolveAnomalySystemScope", () => {
  const all = async () => ["sys-a", "sys-b", "sys-private"];

  it("global reader: private systems are excluded from the unrestricted scope", async () => {
    expect(
      await resolveAnomalySystemScope({
        user: globalReader,
        auth: fakeAuth(),
        requested: undefined,
        listAllSystemIds: all,
      }),
    ).toEqual(["sys-a", "sys-b"]);
  });

  it("returns undefined (no restriction) when every system is readable", async () => {
    expect(
      await resolveAnomalySystemScope({
        user: globalReader,
        auth: fakeAuth(),
        requested: undefined,
        listAllSystemIds: async () => ["sys-a", "sys-b"],
      }),
    ).toBeUndefined();
  });

  it("team-only member: only systems their team grants cover", async () => {
    expect(
      await resolveAnomalySystemScope({
        user: teamOnly,
        auth: fakeAuth({ readable: ["sys-private"] }),
        requested: undefined,
        listAllSystemIds: all,
      }),
    ).toEqual(["sys-private"]);
  });

  it("intersects an explicit request with the readable set", async () => {
    expect(
      await resolveAnomalySystemScope({
        user: globalReader,
        auth: fakeAuth(),
        requested: ["sys-a", "sys-private"],
        listAllSystemIds: all,
      }),
    ).toEqual(["sys-a"]);
  });

  it("neither global rule nor grant: empty scope", async () => {
    expect(
      await resolveAnomalySystemScope({
        user: teamOnly,
        auth: fakeAuth(),
        requested: undefined,
        listAllSystemIds: all,
      }),
    ).toEqual([]);
  });

  it("anonymous: only public systems, and only when the anonymous role holds system read", async () => {
    expect(
      await resolveAnomalySystemScope({
        user: undefined,
        auth: fakeAuth({
          anonymousRules: ["catalog.system.read"],
          publicIds: ["sys-a"],
        }),
        requested: undefined,
        listAllSystemIds: all,
      }),
    ).toEqual(["sys-a"]);
    expect(
      await resolveAnomalySystemScope({
        user: undefined,
        auth: fakeAuth({ publicIds: ["sys-a"] }),
        requested: undefined,
        listAllSystemIds: all,
      }),
    ).toEqual([]);
  });

  it("service callers are trusted (no restriction)", async () => {
    expect(
      await resolveAnomalySystemScope({
        user: { type: "service" },
        auth: fakeAuth({ throws: true }),
        requested: undefined,
        listAllSystemIds: all,
      }),
    ).toBeUndefined();
  });

  it("throws when the auth service errors, never an empty answer", async () => {
    await expect(
      resolveAnomalySystemScope({
        user: globalReader,
        auth: fakeAuth({ throws: true }),
        requested: undefined,
        listAllSystemIds: all,
      }),
    ).rejects.toThrow();
  });
});

describe("assertAnomalySystemReadable", () => {
  it("allows a readable system", async () => {
    await assertAnomalySystemReadable({
      user: globalReader,
      auth: fakeAuth(),
      systemId: "sys-a",
    });
  });

  it("denies a team-private system to a non-member", async () => {
    await expect(
      assertAnomalySystemReadable({
        user: globalReader,
        auth: fakeAuth(),
        systemId: "sys-private",
      }),
    ).rejects.toThrow("Access denied");
  });

  it("allows a team member of the private system", async () => {
    await assertAnomalySystemReadable({
      user: teamOnly,
      auth: fakeAuth({ readable: ["sys-private"] }),
      systemId: "sys-private",
    });
  });
});

describe("resolveAnomalyRuleSystemScope (listAnomalyRules)", () => {
  const ids = ["sys-a", "sys-private"];

  it("global reader: private systems are excluded", async () => {
    const scope = await resolveAnomalyRuleSystemScope({
      user: globalReader,
      auth: fakeAuth(),
      systemIds: ids,
    });
    expect(scope && [...scope]).toEqual(["sys-a"]);
  });

  it("team-only member: exactly the granted systems", async () => {
    const scope = await resolveAnomalyRuleSystemScope({
      user: teamOnly,
      auth: fakeAuth({ readable: ["sys-private"] }),
      systemIds: ids,
    });
    expect(scope && [...scope]).toEqual(["sys-private"]);
  });

  it("neither rule nor grant: nothing", async () => {
    const scope = await resolveAnomalyRuleSystemScope({
      user: teamOnly,
      auth: fakeAuth(),
      systemIds: ids,
    });
    expect(scope && [...scope]).toEqual([]);
  });

  it("service: no restriction", async () => {
    expect(
      await resolveAnomalyRuleSystemScope({
        user: { type: "service" },
        auth: fakeAuth({ throws: true }),
        systemIds: ids,
      }),
    ).toBeUndefined();
  });

  it("throws when the auth service errors, never an empty answer", async () => {
    await expect(
      resolveAnomalyRuleSystemScope({
        user: globalReader,
        auth: fakeAuth({ throws: true }),
        systemIds: ids,
      }),
    ).rejects.toThrow();
  });
});
