/**
 * Rolling upgrade, against a REAL Postgres: a browser of the previous release
 * asks `myManageableTypes` / `myAccessibleTypes`, a browser of this release asks
 * `myTeamGrantTypes`, and both may be served by the same database during the
 * same minute. They must never disagree about what a team may do, or the same
 * person sees a page in one tab and not in the other.
 *
 * Gated on CHECKSTACK_IT, like the other *.it.test.ts files here.
 */
import { ResourceInheritanceRegistry } from "@checkstack/backend-api/host";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import type { ResourceType } from "@checkstack/common";
import type { Pool } from "pg";
import * as schema from "./schema";
import { RelationTupleStore } from "./relation-tuple-store";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const SYSTEM = "catalog.system";
const INCIDENT = "incident.incident";
const CHECK = "healthcheck.configuration";
const ANNOUNCEMENT = "announcement.announcement";

let testDb: TestDb<typeof schema>;
let pool: Pool;
let store: RelationTupleStore;

async function grant({
  objectType,
  objectId,
  relation,
  teamId,
}: {
  objectType: string;
  objectId: string;
  relation: string;
  teamId: string;
}): Promise<void> {
  await pool.query(
    `INSERT INTO relation_tuple (object_type, object_id, relation, subject_type, subject_id)
     VALUES ($1, $2, $3, 'team', $4)`,
    [objectType, objectId, relation, teamId],
  );
}

const sorted = (values: string[]) => values.toSorted();

describe.skipIf(!isIntegrationEnabled())("myTeamGrantTypes next to the older answers", () => {
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    pool = testDb.pool;
    const inheritance = new ResourceInheritanceRegistry();
    inheritance.register({
      owner: { pluginId: "incident" },
      edge: {
        childType: INCIDENT as ResourceType,
        parentType: SYSTEM as ResourceType,
        kind: "operational",
        parentsOf: async () => new Map(),
        childrenOf: async () => new Map(),
      },
    });
    store = new RelationTupleStore(testDb.db, inheritance);
  });
  afterAll(async () => testDb?.dispose());
  beforeEach(async () => {
    await pool.query("DELETE FROM relation_tuple");
    await pool.query("DELETE FROM team");
    await pool.query("INSERT INTO team (id, name) VALUES ('t1', 'Payments'), ('t2', 'Search')");
  });

  it("answers every level for the caller's teams only, from the same rows", async () => {
    await grant({ objectType: SYSTEM, objectId: "s1", relation: "viewer", teamId: "t1" });
    await grant({ objectType: CHECK, objectId: "c1", relation: "responder", teamId: "t1" });
    await grant({ objectType: ANNOUNCEMENT, objectId: "a1", relation: "owner", teamId: "t1" });
    await grant({ objectType: CHECK, objectId: "*", relation: "creator", teamId: "t1" });
    // Another team's grants are nobody else's.
    await grant({ objectType: "slo.objective", objectId: "o1", relation: "owner", teamId: "t2" });

    const answer = await store.grantTypesOfTeams({ userTeamIds: ["t1"] });

    // A viewer reads, a responder also operates, an owner also manages; a
    // viewer on a system reaches the incidents that inherit from it.
    expect(sorted(answer.read)).toEqual(sorted([SYSTEM, INCIDENT, CHECK, ANNOUNCEMENT]));
    expect(sorted(answer.operate)).toEqual(sorted([CHECK, ANNOUNCEMENT]));
    expect(answer.manage).toEqual([ANNOUNCEMENT]);
    // The type-wide creator grant is a create capability, never a read.
    expect(answer.create).toEqual([CHECK]);
  });

  it("a person in no team (or a team with no grants) has none", async () => {
    await grant({ objectType: SYSTEM, objectId: "s1", relation: "owner", teamId: "t2" });
    expect(await store.grantTypesOfTeams({ userTeamIds: [] })).toEqual({
      read: [],
      operate: [],
      manage: [],
      create: [],
    });
    expect((await store.grantTypesOfTeams({ userTeamIds: ["t1"] })).read).toEqual([]);
  });

  it("agrees with what a browser of the previous release is told", async () => {
    await grant({ objectType: SYSTEM, objectId: "s1", relation: "editor", teamId: "t1" });
    await grant({ objectType: CHECK, objectId: "c1", relation: "viewer", teamId: "t1" });
    await grant({ objectType: ANNOUNCEMENT, objectId: "*", relation: "creator", teamId: "t1" });
    await grant({ objectType: "slo.objective", objectId: "o1", relation: "responder", teamId: "t1" });
    const teams = ["t1"];

    const next = await store.grantTypesOfTeams({ userTeamIds: teams });

    // `myManageableTypes` (the previous release's navigation gate): the types a
    // team may manage or create.
    expect(sorted(await store.manageableTypesForTeams({ userTeamIds: teams }))).toEqual(
      sorted([...new Set([...next.manage, ...next.create])]),
    );
    // `myAccessibleTypes` (its level-aware gate): roles on objects only.
    for (const action of ["read", "operate", "manage"] as const) {
      expect(
        sorted(
          await store.manageableTypesForTeams({
            userTeamIds: teams,
            action,
            objectGrantsOnly: true,
          }),
        ),
      ).toEqual(sorted(next[action]));
    }
  });
});
