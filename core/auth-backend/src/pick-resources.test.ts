import { describe, expect, it } from "bun:test";

import {
  PICK_FETCH_CAP,
  describeSelected,
  excludeFromPickScope,
  pickPage,
  pickRuleId,
  resolvePickScope,
  type PickScope,
} from "./pick-resources";

/**
 * Behavioural drift guard for the handler-enforced authorization of
 * `auth.pickResources` (see its `accessNote`): one case per principal kind.
 */

const RESOURCES = [
  { id: "a", name: "Alpha" },
  { id: "b", name: "Bravo" },
  { id: "c", name: "Charlie" },
  { id: "p", name: "Private" },
];

const search = async (query: string, limit: number) =>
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

  it("matches an ids scope by name and never asks for more than the cap", async () => {
    const limits: number[] = [];
    await pickPage({
      scope: { kind: "all", except: new Set() },
      query: "",
      limit: 50,
      offset: 1000,
      search: async (query, limit) => {
        limits.push(limit);
        return search(query, limit);
      },
      resolveNames,
    });
    expect(limits).toEqual([PICK_FETCH_CAP]);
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
