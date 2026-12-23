import { ResourceInheritanceRegistry } from "@checkstack/backend-api/host";
import { describe, expect, it } from "bun:test";

import { defineResource } from "@checkstack/common";
import { RelationTupleStore } from "./relation-tuple-store";

/**
 * The store's inheritance-aware reads, over a scripted database. Each query the
 * store issues consumes the next queued result, so the tests also pin HOW MANY
 * queries a call makes: the decision for N children must stay a constant number
 * of set-based reads, never a read per child.
 */

type Rows = Array<Record<string, unknown>>;

function scriptedDb(results: Rows[]) {
  const queue = [...results];
  let queries = 0;
  const run = () => {
    queries += 1;
    return Promise.resolve(queue.shift() ?? []);
  };
  const chain = (): unknown => {
    const c: Record<string, unknown> = {
      where: () => c,
      innerJoin: () => c,
      groupBy: () => c,
      limit: () => c,
      then: (resolve: (v: Rows) => unknown, reject: (e: unknown) => unknown) =>
        run().then(resolve, reject),
    };
    return c;
  };
  const db = {
    select: () => ({ from: () => chain() }),
    selectDistinct: () => ({ from: () => chain() }),
  };
  return { db: db as never, queries: () => queries };
}

function registry({
  links,
  kind = "operational",
}: {
  links: Record<string, string[]>;
  kind?: "operational" | "configuration";
}) {
  const inheritance = new ResourceInheritanceRegistry();
  const calls = { parentsOf: 0, childrenOf: 0 };
  inheritance.register({
    owner: { pluginId: "incident" },
    edge: {
    childType: typeOf("incident", "incident"),
    parentType: "catalog.system",
    kind,
    parentsOf: async ({ childIds }) => {
      calls.parentsOf += 1;
      return new Map(
        childIds.filter((id) => links[id]).map((id) => [id, links[id]!]),
      );
    },
    childrenOf: async ({ parentIds }) => {
      calls.childrenOf += 1;
      const out = new Map<string, string[]>();
      for (const [child, parents] of Object.entries(links)) {
        for (const p of parents) {
          if (parentIds.includes(p)) out.set(p, [...(out.get(p) ?? []), child]);
        }
      }
      return out;
    },
    },
  });
  return { inheritance, calls };
}

const teamRow = (objectId: string, relation: string, subjectId = "t1") => ({
  objectId,
  relation,
  subjectType: "team",
  subjectId,
});
const privateRow = (objectId: string) => ({
  objectId,
  relation: "private",
  subjectType: "public",
  subjectId: "*",
});

/** A branded resource type for a test fixture (only `defineResource` mints one). */
const typeOf = (pluginId: string, noun: string) =>
  defineResource({
    plugin: { pluginId },
    id: noun,
    label: noun,
    labelPlural: `${noun}s`,
    levels: { read: { description: "read" }, manage: { description: "manage" } },
  }).type;

describe("RelationTupleStore with an inheritance edge", () => {
  it("check: a Responder on the system operates the child it has no grant on", async () => {
    const { inheritance } = registry({ links: { "inc-1": ["S1"] } });
    // query 1: the child's tuples; query 2: the parent's tuples.
    const { db } = scriptedDb([[], [teamRow("S1", "responder")]]);
    const store = new RelationTupleStore(db, inheritance);
    expect(
      await store.check({
        objectType: "incident.incident",
        objectId: "inc-1",
        userTeamIds: ["t1"],
        action: "operate",
        hasGlobalAccess: false,
      }),
    ).toBe(true);
  });

  it("check: the same Responder cannot manage it", async () => {
    const { inheritance } = registry({ links: { "inc-1": ["S1"] } });
    const { db } = scriptedDb([[], [teamRow("S1", "responder")]]);
    const store = new RelationTupleStore(db, inheritance);
    expect(
      await store.check({
        objectType: "incident.incident",
        objectId: "inc-1",
        userTeamIds: ["t1"],
        action: "manage",
        hasGlobalAccess: false,
      }),
    ).toBe(false);
  });

  it("check: a private system closes the child to a global holder", async () => {
    const { inheritance } = registry({ links: { "inc-1": ["S1"] } });
    const { db } = scriptedDb([[], [privateRow("S1")]]);
    const store = new RelationTupleStore(db, inheritance);
    expect(
      await store.check({
        objectType: "incident.incident",
        objectId: "inc-1",
        userTeamIds: [],
        action: "read",
        hasGlobalAccess: true,
      }),
    ).toBe(false);
  });

  it("check: a child with no link is decided by its own tuples only", async () => {
    const { inheritance } = registry({ links: {} });
    const { db, queries } = scriptedDb([[teamRow("inc-1", "viewer")]]);
    const store = new RelationTupleStore(db, inheritance);
    expect(
      await store.check({
        objectType: "incident.incident",
        objectId: "inc-1",
        userTeamIds: ["t1"],
        action: "read",
        hasGlobalAccess: false,
      }),
    ).toBe(true);
    // No link => no parent read.
    expect(queries()).toBe(1);
  });

  it("listAccessibleObjectIds: N children cost two reads and one parentsOf", async () => {
    const links: Record<string, string[]> = {};
    for (let i = 0; i < 50; i += 1) links[`inc-${i}`] = [i % 2 === 0 ? "S1" : "S2"];
    const { inheritance, calls } = registry({ links });
    const { db, queries } = scriptedDb([
      [],
      [teamRow("S1", "responder")],
    ]);
    const store = new RelationTupleStore(db, inheritance);
    const ids = Object.keys(links);
    const allowed = await store.listAccessibleObjectIds({
      objectType: "incident.incident",
      candidateIds: ids,
      userTeamIds: ["t1"],
      action: "operate",
      hasGlobalAccess: false,
    });
    expect(allowed).toHaveLength(25);
    expect(allowed.every((id) => Number(id.split("-")[1]) % 2 === 0)).toBe(true);
    expect(queries()).toBe(2);
    expect(calls.parentsOf).toBe(1);
  });

  it("listAccessibleObjectIds: skips every read when nothing can grant", async () => {
    const { inheritance, calls } = registry({ links: { "inc-1": ["S1"] } });
    const { db, queries } = scriptedDb([]);
    const store = new RelationTupleStore(db, inheritance);
    expect(
      await store.listAccessibleObjectIds({
        objectType: "incident.incident",
        candidateIds: ["inc-1"],
        userTeamIds: [],
        action: "read",
        hasGlobalAccess: false,
      }),
    ).toEqual([]);
    expect(queries()).toBe(0);
    expect(calls.parentsOf).toBe(0);
  });

  it("listObjectsForTeams: adds children reached through the teams' systems", async () => {
    const { inheritance, calls } = registry({
      links: { "inc-1": ["S1"], "inc-2": ["S2"], "inc-3": ["S1", "S2"] },
    });
    // direct grants on incidents; then the systems the team holds a role on.
    const { db } = scriptedDb([[{ objectId: "inc-9" }], [{ objectId: "S1" }]]);
    const store = new RelationTupleStore(db, inheritance);
    const ids = await store.listObjectsForTeams({
      objectType: "incident.incident",
      teamIds: ["t1"],
      relations: ["viewer", "responder", "editor", "owner"],
      inheritedAction: "read",
    });
    expect(ids.toSorted()).toEqual(["inc-1", "inc-3", "inc-9"]);
    expect(calls.childrenOf).toBe(1);
  });

  it("listObjectsForTeams: a configuration child needs every system covered to write", async () => {
    const { inheritance } = registry({
      kind: "configuration",
      links: { "inc-1": ["S1"], "inc-3": ["S1", "S2"] },
    });
    const { db } = scriptedDb([[], [{ objectId: "S1" }]]);
    const store = new RelationTupleStore(db, inheritance);
    const ids = await store.listObjectsForTeams({
      objectType: "incident.incident",
      teamIds: ["t1"],
      relations: ["editor", "owner"],
      inheritedAction: "manage",
    });
    expect(ids).toEqual(["inc-1"]);
  });

  it("listObjectsForTeams without inheritedAction returns direct grants only", async () => {
    const { inheritance, calls } = registry({ links: { "inc-1": ["S1"] } });
    const { db } = scriptedDb([[{ objectId: "inc-9" }]]);
    const store = new RelationTupleStore(db, inheritance);
    expect(
      await store.listObjectsForTeams({
        objectType: "incident.incident",
        teamIds: ["t1"],
        relations: ["viewer"],
      }),
    ).toEqual(["inc-9"]);
    expect(calls.childrenOf).toBe(0);
  });

  it("listPrivateObjectIds: includes children whose every system is private", async () => {
    const { inheritance } = registry({
      links: { "inc-1": ["S1"], "inc-2": ["S1", "S2"], "inc-3": ["S3"] },
    });
    // incident markers (own), then the private systems.
    const { db } = scriptedDb([[{ objectId: "inc-own" }], [{ objectId: "S1" }]]);
    const store = new RelationTupleStore(db, inheritance);
    const ids = await store.listPrivateObjectIds({ objectType: "incident.incident" });
    // inc-2 also hangs off the public S2, so it is not private.
    expect(ids.toSorted()).toEqual(["inc-1", "inc-own"]);
  });

  it("listPrivateObjectIds: no private system means no extra reads", async () => {
    const { inheritance, calls } = registry({ links: { "inc-1": ["S1"] } });
    const { db } = scriptedDb([[{ objectId: "inc-own" }], []]);
    const store = new RelationTupleStore(db, inheritance);
    expect(
      await store.listPrivateObjectIds({ objectType: "incident.incident" }),
    ).toEqual(["inc-own"]);
    expect(calls.childrenOf).toBe(0);
  });

  it("hasAnyTypeGrant: ONE query covers the type's own grants and the parent's", async () => {
    const { inheritance } = registry({ links: {} });
    const { db, queries } = scriptedDb([[{ objectId: "S1" }]]);
    const store = new RelationTupleStore(db, inheritance);
    expect(
      await store.hasAnyTypeGrant({
        objectType: "incident.incident",
        userTeamIds: ["t1"],
        action: "operate",
      }),
    ).toBe(true);
    expect(queries()).toBe(1);
  });

  it("hasAnyTypeGrant: no teams, no query", async () => {
    const { inheritance } = registry({ links: {} });
    const { db, queries } = scriptedDb([]);
    const store = new RelationTupleStore(db, inheritance);
    expect(
      await store.hasAnyTypeGrant({
        objectType: "incident.incident",
        userTeamIds: [],
        action: "read",
      }),
    ).toBe(false);
    expect(queries()).toBe(0);
  });

  it("manageableTypesForTeams: a role on a system makes its child types reachable", async () => {
    const { inheritance } = registry({ links: {} });
    const { db } = scriptedDb([
      [{ objectType: "catalog.system", typeLevel: true }],
    ]);
    const store = new RelationTupleStore(db, inheritance);
    const types = await store.manageableTypesForTeams({
      userTeamIds: ["t1"],
      action: "operate",
    });
    expect(types.toSorted()).toEqual(["catalog.system", "incident.incident"]);
  });

  it("manageableTypesForTeams: a type-wide creator grant on systems reaches no child", async () => {
    const { inheritance } = registry({ links: {} });
    const { db } = scriptedDb([
      [{ objectType: "catalog.system", typeLevel: false }],
    ]);
    const store = new RelationTupleStore(db, inheritance);
    expect(
      await store.manageableTypesForTeams({ userTeamIds: ["t1"], action: "manage" }),
    ).toEqual(["catalog.system"]);
  });
  it("listInheritedCoverage: counts distinct children across the team's systems, one childrenOf per edge", async () => {
    const { inheritance, calls } = registry({
      links: { "inc-1": ["S1"], "inc-2": ["S2"], "inc-3": ["S1", "S2"] },
    });
    const { db, queries } = scriptedDb([[{ objectId: "S1" }, { objectId: "S2" }]]);
    const store = new RelationTupleStore(db, inheritance);
    expect(await store.listInheritedCoverage({ teamId: "t1" })).toEqual({
      parentTypes: ["catalog.system"],
      covers: [{ resourceType: "incident.incident", count: 3 }],
    });
    expect(queries()).toBe(1);
    expect(calls.childrenOf).toBe(1);
  });

  it("listInheritedCoverage: a team with no system role covers nothing and skips childrenOf", async () => {
    const { inheritance, calls } = registry({ links: { "inc-1": ["S1"] } });
    const { db } = scriptedDb([[]]);
    const store = new RelationTupleStore(db, inheritance);
    expect(await store.listInheritedCoverage({ teamId: "t1" })).toEqual({
      parentTypes: ["catalog.system"],
      covers: [],
    });
    expect(calls.childrenOf).toBe(0);
  });
});
