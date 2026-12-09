import { describe, expect, it } from "bun:test";
import type { CatalogAccessAuth } from "./caller-access";
import {
  canSeeBySystemVisibility,
  filterIdsBySystemVisibility,
} from "./system-visibility";

// sys-private is hidden from global-rule holders who are not on a granted team.
const PRIVATE = new Set(["sys-private"]);

function fakeAuth({
  teamSystems = [],
  throws = false,
}: { teamSystems?: string[]; throws?: boolean } = {}): CatalogAccessAuth {
  return {
    getAnonymousAccessRules: async () => ["catalog.system.read"],
    filterPublicObjectIds: async ({ objectIds }) =>
      objectIds.filter((id) => !PRIVATE.has(id)),
    listAccessibleObjectIds: async ({ objectIds, hasGlobalAccess }) => {
      if (throws) throw new Error("auth down");
      return objectIds.filter(
        (id) =>
          teamSystems.includes(id) || (hasGlobalAccess && !PRIVATE.has(id)),
      );
    },
  };
}

const links = new Map<string, string[]>([
  ["inc-private", ["sys-private"]],
  ["inc-public", ["sys-a"]],
  ["inc-mixed", ["sys-private", "sys-a"]],
  // "inc-unlinked" has no systems.
]);
const loadSystemIds = async (ids: string[]) =>
  new Map(ids.filter((id) => links.has(id)).map((id) => [id, links.get(id)!]));

const ids = ["inc-private", "inc-public", "inc-mixed", "inc-unlinked"];
const globalReader = {
  type: "user" as const,
  id: "u1",
  accessRules: ["catalog.system.read"],
};

describe("filterIdsBySystemVisibility", () => {
  it("hides objects attached only to a private system from a non-member", async () => {
    const visible = await filterIdsBySystemVisibility({
      user: globalReader,
      auth: fakeAuth(),
      ids,
      loadSystemIds,
    });
    expect([...visible].sort()).toEqual(
      ["inc-mixed", "inc-public", "inc-unlinked"].sort(),
    );
  });

  it("shows a multi-system object when ANY linked system is readable", async () => {
    expect(
      await canSeeBySystemVisibility({
        user: globalReader,
        auth: fakeAuth(),
        id: "inc-mixed",
        loadSystemIds,
      }),
    ).toBe(true);
  });

  it("a member of the private system's team sees its objects", async () => {
    const visible = await filterIdsBySystemVisibility({
      user: { type: "user", id: "u2", accessRules: [] },
      auth: fakeAuth({ teamSystems: ["sys-private"] }),
      ids,
      loadSystemIds,
    });
    expect(visible.has("inc-private")).toBe(true);
    expect(visible.has("inc-public")).toBe(false);
    // Unlinked objects inherit nothing and stay governed by their own rules.
    expect(visible.has("inc-unlinked")).toBe(true);
  });

  it("anonymous callers never see private-system objects", async () => {
    const visible = await filterIdsBySystemVisibility({
      user: undefined,
      auth: fakeAuth(),
      ids,
      loadSystemIds,
    });
    expect(visible.has("inc-private")).toBe(false);
    expect(visible.has("inc-public")).toBe(true);
  });

  it("services are trusted and never load links", async () => {
    const visible = await filterIdsBySystemVisibility({
      user: { type: "service" },
      auth: fakeAuth({ throws: true }),
      ids,
      loadSystemIds: async () => {
        throw new Error("must not load");
      },
    });
    expect(visible.size).toBe(4);
  });

  it("fails closed on an auth error (only unlinked objects remain)", async () => {
    const visible = await filterIdsBySystemVisibility({
      user: globalReader,
      auth: fakeAuth({ throws: true }),
      ids,
      loadSystemIds,
    });
    expect([...visible]).toEqual(["inc-unlinked"]);
  });
});
