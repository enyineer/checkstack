/**
 * Integration tests for the inheritance-aware RelationTupleStore reads against
 * a REAL Postgres: the actual SQL (the OR over a type's own relations and its
 * parent's, the concrete-object `typeLevel` flag, the privacy-marker + team
 * tuple fetch) which the scripted-db unit tests cannot exercise.
 *
 * Gated on CHECKSTACK_IT, like the other *.it.test.ts here.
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
import type { Pool } from "pg";

import { defineResource } from "@checkstack/common";
import * as schema from "./schema";
import { RelationTupleStore } from "./relation-tuple-store";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

const SYSTEM = "catalog.system";
const INCIDENT = defineResource({
  plugin: { pluginId: "incident" },
  id: "incident",
  label: "Incident",
  labelPlural: "Incidents",
  levels: { read: { description: "read" }, manage: { description: "manage" } },
}).type;
const TEAM = "team-1";

let testDb: TestDb<typeof schema>;
let pool: Pool;
let store: RelationTupleStore;

/** incident -> systems. */
const LINKS: Record<string, string[]> = {
  "inc-s1": ["S1"],
  "inc-s1-s2": ["S1", "S2"],
  "inc-s2": ["S2"],
};

async function tuple({
  type,
  id,
  relation,
  subjectType = "team",
  subjectId = TEAM,
}: {
  type: string;
  id: string;
  relation: string;
  subjectType?: string;
  subjectId?: string;
}) {
  await pool.query(
    `INSERT INTO relation_tuple
       (object_type, object_id, relation, subject_type, subject_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [type, id, relation, subjectType, subjectId],
  );
}

describe.skipIf(!isIntegrationEnabled())(
  "RelationTupleStore inheritance (shared Postgres)",
  () => {
    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      pool = testDb.pool;
      const db = testDb.db;
      const inheritance = new ResourceInheritanceRegistry();
      inheritance.register({
        owner: { pluginId: "incident" },
        edge: {
        childType: INCIDENT,
        parentType: SYSTEM,
        kind: "operational",
        parentsOf: async ({ childIds }) =>
          new Map(
            childIds.filter((i) => LINKS[i]).map((i) => [i, LINKS[i]!]),
          ),
        childrenOf: async ({ parentIds }) => {
          const out = new Map<string, string[]>();
          for (const [child, parents] of Object.entries(LINKS)) {
            for (const p of parents) {
              if (parentIds.includes(p)) out.set(p, [...(out.get(p) ?? []), child]);
            }
          }
          return out;
        },
        },
      });
      store = new RelationTupleStore(db, inheritance);
    });

    afterAll(async () => {
      await testDb?.dispose();
    });

    beforeEach(async () => {
      await pool.query(`TRUNCATE relation_tuple`);
    });

    it("a Responder on S1 operates the incidents linked to S1, not S2-only ones", async () => {
      await tuple({ type: SYSTEM, id: "S1", relation: "responder" });
      const ids = await store.listAccessibleObjectIds({
        objectType: INCIDENT,
        candidateIds: Object.keys(LINKS),
        userTeamIds: [TEAM],
        action: "operate",
        hasGlobalAccess: false,
      });
      expect(ids.toSorted()).toEqual(["inc-s1", "inc-s1-s2"]);
    });

    it("a Responder cannot manage; an Editor can (any linked system)", async () => {
      await tuple({ type: SYSTEM, id: "S1", relation: "responder" });
      expect(
        await store.check({
          objectType: INCIDENT,
          objectId: "inc-s1-s2",
          userTeamIds: [TEAM],
          action: "manage",
          hasGlobalAccess: false,
        }),
      ).toBe(false);
      await tuple({ type: SYSTEM, id: "S2", relation: "editor" });
      expect(
        await store.check({
          objectType: INCIDENT,
          objectId: "inc-s1-s2",
          userTeamIds: [TEAM],
          action: "manage",
          hasGlobalAccess: false,
        }),
      ).toBe(true);
    });

    it("a private system hides its incidents from a global holder; its team still reads them", async () => {
      await tuple({
        type: SYSTEM,
        id: "S2",
        relation: "private",
        subjectType: "public",
        subjectId: "*",
      });
      await tuple({ type: SYSTEM, id: "S2", relation: "viewer" });
      expect(
        await store.listAccessibleObjectIds({
          objectType: INCIDENT,
          candidateIds: Object.keys(LINKS),
          userTeamIds: [],
          action: "read",
          hasGlobalAccess: true,
        }),
      ).toEqual(["inc-s1", "inc-s1-s2"]);
      expect(
        (
          await store.listAccessibleObjectIds({
            objectType: INCIDENT,
            candidateIds: Object.keys(LINKS),
            userTeamIds: [TEAM],
            action: "read",
            hasGlobalAccess: true,
          })
        ).toSorted(),
      ).toEqual(["inc-s1", "inc-s1-s2", "inc-s2"]);
      expect(await store.listPrivateObjectIds({ objectType: INCIDENT })).toEqual([
        "inc-s2",
      ]);
    });

    it("hasAnyTypeGrant: a role on any system reaches the incident type at that level", async () => {
      await tuple({ type: SYSTEM, id: "S1", relation: "responder" });
      const base = { objectType: INCIDENT, userTeamIds: [TEAM] };
      expect(await store.hasAnyTypeGrant({ ...base, action: "read" })).toBe(true);
      expect(await store.hasAnyTypeGrant({ ...base, action: "operate" })).toBe(true);
      expect(await store.hasAnyTypeGrant({ ...base, action: "manage" })).toBe(false);
    });

    it("manageableTypesForTeams: operate on a system opens the incident type", async () => {
      await tuple({ type: SYSTEM, id: "S1", relation: "responder" });
      expect(
        (
          await store.manageableTypesForTeams({
            userTeamIds: [TEAM],
            action: "operate",
          })
        ).toSorted(),
      ).toEqual([SYSTEM, INCIDENT]);
      expect(
        await store.manageableTypesForTeams({
          userTeamIds: [TEAM],
          action: "manage",
        }),
      ).toEqual([]);
    });

    it("a type-wide creator grant on systems opens no incident type", async () => {
      await tuple({ type: SYSTEM, id: "*", relation: "creator" });
      expect(
        await store.manageableTypesForTeams({
          userTeamIds: [TEAM],
          action: "manage",
        }),
      ).toEqual([SYSTEM]);
    });

    it("listObjectsForTeams adds inherited children", async () => {
      await tuple({ type: SYSTEM, id: "S1", relation: "viewer" });
      await tuple({ type: INCIDENT, id: "inc-direct", relation: "viewer" });
      const ids = await store.listObjectsForTeams({
        objectType: INCIDENT,
        teamIds: [TEAM],
        relations: ["viewer", "responder", "editor", "owner"],
        inheritedAction: "read",
      });
      expect(ids.toSorted()).toEqual(["inc-direct", "inc-s1", "inc-s1-s2"]);
    });

    it("making a team owner demotes the previous owner to editor", async () => {
      await store.setTeamRelation({
        objectType: SYSTEM,
        objectId: "S1",
        teamId: "team-a",
        relation: "owner",
      });
      await store.setTeamRelation({
        objectType: SYSTEM,
        objectId: "S1",
        teamId: "team-b",
        relation: "owner",
      });
      const rel = await store.listObjectRelations({
        objectType: SYSTEM,
        objectId: "S1",
      });
      const byTeam = Object.fromEntries(rel.teams.map((t) => [t.teamId, t.relation]));
      expect(byTeam).toEqual({ "team-a": "editor", "team-b": "owner" });
    });
  },
);
