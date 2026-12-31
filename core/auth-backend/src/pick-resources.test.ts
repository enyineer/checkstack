import { describe, expect, it } from "bun:test";

import {
  describeSelected,
  excludeFromPickScope,
  linkedChildIds,
  restrictPickScope,
  pickPage,
  pickRuleId,
  resolvePickScope,
  type PickScope,
} from "./pick-resources";

/**
 * Behavioral drift guard for the handler-enforced authorization of
 * `auth.pickResources` (see its `accessNote`): one case per principal kind.
 */

const RESOURCES = [
  { id: "a", name: "Alpha" },
  { id: "b", name: "Bravo" },
  { id: "c", name: "Charlie" },
  { id: "p", name: "Private" },
];

const search = async ({ query, limit }: { query: string; limit: number }) =>
  RESOURCES.filter((r) => r.name.toLowerCase().includes(query.toLowerCase())).slice(0, limit);
const resolveNames = async (ids: string[]) =>
  new Map(RESOURCES.filter((r) => ids.includes(r.id)).map((r) => [r.id, r.name]));

/** A tuple store stand-in: team "t1" holds a role on "b"; "p" is private. */
const readScope = async ({ hasGlobalAccess, userTeamIds }: { hasGlobalAccess: boolean; userTeamIds: string[] }) => {
  const granted = userTeamIds.includes("t1") ? ["b"] : [];
  return hasGlobalAccess
    ? { kind: "all" as const, except: ["p"].filter((id) => !granted.includes(id)) }
    : { kind: "ids" as const, ids: granted };
};

async function pageFor(scope: PickScope) {
  return pickPage({ scope, query: "", limit: 10, offset: 0, search, resolveNames });
}

describe("pickRuleId", () => {
  it("asks for the rule of the action, so a responder is not asked to manage", () => {
    // Regression: the picker of "Report incident" knew only read and manage, so
    // a team responder saw no system although the save accepts them.
    const args = { resourceType: "catalog.system", readAccessRuleId: undefined };
    expect(pickRuleId({ ...args, action: "read" })).toBe("catalog.system.read");
    expect(pickRuleId({ ...args, action: "operate" })).toBe("catalog.system.operate");
    expect(pickRuleId({ ...args, action: "manage" })).toBe("catalog.system.manage");
  });
});

describe("pickResources authorization", () => {
  it("a service sees every resource", async () => {
    const scope = await resolvePickScope({ principal: { kind: "service" }, readScope });
    expect((await pageFor(scope)).items.map((r) => r.id)).toEqual(["a", "b", "c", "p"]);
  });

  it("a global rule holder sees everything except private resources", async () => {
    const scope = await resolvePickScope({
      principal: { kind: "member", hasGlobalRule: true, teamIds: [] },
      readScope,
    });
    expect((await pageFor(scope)).items.map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("a team-grant holder sees only the granted resources", async () => {
    const scope = await resolvePickScope({
      principal: { kind: "member", hasGlobalRule: false, teamIds: ["t1"] },
      readScope,
    });
    expect((await pageFor(scope)).items.map((r) => r.id)).toEqual(["b"]);
  });

  it("a member with neither a rule nor a grant sees nothing (and the store is not asked)", async () => {
    let asked = false;
    const scope = await resolvePickScope({
      principal: { kind: "member", hasGlobalRule: false, teamIds: [] },
      readScope: async (args) => {
        asked = true;
        return readScope(args);
      },
    });
    expect(asked).toBe(false);
    expect((await pageFor(scope)).items).toEqual([]);
  });

  it("an anonymous caller sees nothing", async () => {
    const scope = await resolvePickScope({ principal: { kind: "anonymous" }, readScope });
    expect((await pageFor(scope)).items).toEqual([]);
  });

  it("derives the global rule from the action", () => {
    expect(pickRuleId({ resourceType: "catalog.system", action: "read", readAccessRuleId: undefined })).toBe(
      "catalog.system.read",
    );
    expect(
      pickRuleId({ resourceType: "healthcheck.healthcheck", action: "read", readAccessRuleId: "healthcheck.status.read" }),
    ).toBe("healthcheck.status.read");
    expect(pickRuleId({ resourceType: "catalog.system", action: "manage", readAccessRuleId: "x" })).toBe(
      "catalog.system.manage",
    );
  });
});

describe("pickPage", () => {
  it("pages after filtering, sorted by name", async () => {
    const scope: PickScope = { kind: "all", except: new Set(["a"]) };
    const first = await pickPage({ scope, query: "", limit: 2, offset: 0, search, resolveNames });
    expect(first).toEqual({ items: [{ id: "b", name: "Bravo" }, { id: "c", name: "Charlie" }], hasMore: true });
    const second = await pickPage({ scope, query: "", limit: 2, offset: 2, search, resolveNames });
    expect(second).toEqual({ items: [{ id: "p", name: "Private" }], hasMore: false });
  });

  it("shows every resource exactly once over all pages, in whatever order they are stored", async () => {
    const stored = Array.from({ length: 1200 }, (_, i) => {
      const n = (i * 7919) % 1200;
      return { id: `id-${n}`, name: `System ${Math.floor(n / 2)}` };
    });
    const seen: string[] = [];
    for (let more = true; more; ) {
      const page = await pickPage({
        scope: { kind: "all", except: new Set(["id-7"]) },
        query: "",
        limit: 20,
        offset: seen.length,
        search: async ({ limit }) => stored.slice(0, limit),
        resolveNames,
      });
      seen.push(...page.items.map((item) => item.id));
      more = page.hasMore;
    }
    expect(seen).toHaveLength(1199);
    expect(new Set(seen).size).toBe(1199);
  });

  it("matches an ids scope by name", async () => {
    const page = await pickPage({
      scope: { kind: "ids", ids: new Set(["b", "c"]) },
      query: "char",
      limit: 10,
      offset: 0,
      search,
      resolveNames,
    });
    expect(page.items).toEqual([{ id: "c", name: "Charlie" }]);
  });
});

describe("excludeFromPickScope", () => {
  it("drops excluded ids from an all scope before paging, so the page stays full", async () => {
    const scope = excludeFromPickScope({
      scope: { kind: "all", except: new Set(["p"]) },
      excludeIds: ["a"],
    });
    const page = await pickPage({ scope, query: "", limit: 2, offset: 0, search, resolveNames });
    expect(page).toEqual({ items: [{ id: "b", name: "Bravo" }, { id: "c", name: "Charlie" }], hasMore: false });
  });

  it("drops excluded ids from an ids scope and never widens it", async () => {
    const scope = excludeFromPickScope({
      scope: { kind: "ids", ids: new Set(["b", "c"]) },
      excludeIds: ["c", "a"],
    });
    expect((await pageFor(scope)).items.map((r) => r.id)).toEqual(["b"]);
  });

  it("keeps the scope as is without exclusions", () => {
    const scope: PickScope = { kind: "all", except: new Set() };
    expect(excludeFromPickScope({ scope, excludeIds: [] })).toBe(scope);
  });
});

describe("describeSelected", () => {
  const names = new Map([
    ["a", "Alpha"],
    ["b", "Bravo"],
  ]);

  it("keeps a selection outside the scope, flagged, and hides names the caller cannot read", () => {
    const pickScope: PickScope = { kind: "ids", ids: new Set(["b"]) };
    const read: PickScope = { kind: "ids", ids: new Set(["a", "b"]) };
    expect(describeSelected({ ids: ["a", "b", "gone"], pickScope, readScope: read, names })).toEqual([
      { id: "a", name: "Alpha", accessible: false },
      { id: "b", name: "Bravo", accessible: true },
      { id: "gone", name: null, accessible: false },
    ]);
    const blind: PickScope = { kind: "ids", ids: new Set() };
    expect(describeSelected({ ids: ["a"], pickScope: blind, readScope: blind, names })).toEqual([
      { id: "a", name: null, accessible: false },
    ]);
  });
});

describe("searching within a parent (x-resource.within)", () => {
  const childrenOf = async ({ parentIds }: { parentIds: string[] }) =>
    new Map(
      parentIds.map((id) => [id, id === "sys-1" ? ["hc-1", "hc-2"] : id === "sys-2" ? ["hc-3"] : []]),
    );

  it("collects the children linked to the parents, none without an edge or a parent", async () => {
    expect(await linkedChildIds({ parentIds: ["sys-1", "sys-2"], childrenOf })).toEqual(
      new Set(["hc-1", "hc-2", "hc-3"]),
    );
    expect(await linkedChildIds({ parentIds: [], childrenOf })).toEqual(new Set());
    expect(await linkedChildIds({ parentIds: ["sys-1"], childrenOf: undefined })).toEqual(new Set());
  });

  it("offers only linked resources the caller may still pick", async () => {
    const linkedIds = await linkedChildIds({ parentIds: ["sys-1"], childrenOf });
    // A global reader: every linked check.
    expect(
      restrictPickScope({ scope: { kind: "all", except: new Set() }, linkedIds }),
    ).toEqual({ kind: "ids", ids: new Set(["hc-1", "hc-2"]) });
    // A private check without a team role stays hidden.
    expect(
      restrictPickScope({ scope: { kind: "all", except: new Set(["hc-2"]) }, linkedIds }),
    ).toEqual({ kind: "ids", ids: new Set(["hc-1"]) });
    // A team-scoped caller: the intersection with their grants.
    expect(
      restrictPickScope({ scope: { kind: "ids", ids: new Set(["hc-2", "hc-3"]) }, linkedIds }),
    ).toEqual({ kind: "ids", ids: new Set(["hc-2"]) });
    // The page and the selection follow the narrowed scope.
    const names = new Map([
      ["hc-1", "Alpha"],
      ["hc-2", "Bravo"],
      ["hc-3", "Charlie"],
    ]);
    const scope = restrictPickScope({ scope: { kind: "all", except: new Set() }, linkedIds });
    const page = await pickPage({
      scope,
      query: "",
      limit: 20,
      offset: 0,
      search: async () => [],
      resolveNames: async (ids) => new Map(ids.map((id) => [id, names.get(id) ?? id])),
    });
    expect(page.items.map((item) => item.id)).toEqual(["hc-1", "hc-2"]);
    expect(
      describeSelected({ ids: ["hc-3"], pickScope: scope, readScope: { kind: "all", except: new Set() }, names }),
    ).toEqual([{ id: "hc-3", name: "Charlie", accessible: false }]);
  });
});
