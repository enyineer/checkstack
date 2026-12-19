/**
 * Integration tests for RelationTupleStore.listObjectsForTeams and
 * getObjectOwners against a REAL Postgres (the SQL WHERE clauses and the
 * team join, which mocked-DB unit tests cannot exercise). They back the triage
 * "My teams" Home scope and owner labels.
 *
 * Gated on CHECKSTACK_IT, like the other *.it.test.ts files here.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import type { Pool } from "pg";
import * as schema from "./schema";
import { RelationTupleStore } from "./relation-tuple-store";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);
const TYPE = "catalog.system";

let testDb: TestDb<typeof schema>;
let pool: Pool;
let store: RelationTupleStore;

async function insertTuple([objectId, relation, subjectType, subjectId, objectType = TYPE]: [
  string,
  string,
  string,
  string,
  string?,
]): Promise<void> {
  await pool.query(
    `INSERT INTO relation_tuple
       (object_type, object_id, relation, subject_type, subject_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [objectType, objectId, relation, subjectType, subjectId],
  );
}

describe.skipIf(!isIntegrationEnabled())(
  "RelationTupleStore team scopes (shared Postgres)",
  () => {
    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      pool = testDb.pool;
      store = new RelationTupleStore(testDb.db);
    });

    afterAll(async () => {
      await testDb?.dispose();
    });

    beforeEach(async () => {
      await pool.query(`DELETE FROM relation_tuple`);
      await pool.query(`DELETE FROM team`);
      await pool.query(
        `INSERT INTO team (id, name) VALUES ('t1', 'Payments'), ('t2', 'Search')`,
      );
      await insertTuple(["s1", "owner", "team", "t1"]);
      await insertTuple(["s2", "editor", "team", "t1"]);
      await insertTuple(["s3", "viewer", "team", "t1"]);
      await insertTuple(["s4", "owner", "team", "t2"]);
      await insertTuple(["*", "creator", "team", "t1"]);
      await insertTuple(["s5", "private", "public", "*"]);
      await insertTuple(["c1", "owner", "team", "t1", "healthcheck.healthcheck"]);
    });

    it("lists the objects a team holds the given relations on", async () => {
      const ids = await store.listObjectsForTeams({
        objectType: TYPE,
        teamIds: ["t1"],
        relations: ["owner", "editor"],
      });
      expect(ids.toSorted()).toEqual(["s1", "s2"]);
    });

    it("never returns the type-level row, other types or other teams", async () => {
      const ids = await store.listObjectsForTeams({
        objectType: TYPE,
        teamIds: ["t1", "t2"],
        relations: ["owner", "editor", "viewer"],
      });
      expect(ids.toSorted()).toEqual(["s1", "s2", "s3", "s4"]);
      expect(
        await store.listObjectsForTeams({
          objectType: TYPE,
          teamIds: [],
          relations: ["owner"],
        }),
      ).toEqual([]);
    });

    it("returns the owning team with its name", async () => {
      const owners = await store.getObjectOwners({
        objectType: TYPE,
        objectIds: ["s1", "s2", "s4", "missing"],
      });
      expect(
        owners.toSorted((a, b) => a.objectId.localeCompare(b.objectId)),
      ).toEqual([
        { objectId: "s1", teamId: "t1", teamName: "Payments", relation: "owner" },
        { objectId: "s4", teamId: "t2", teamName: "Search", relation: "owner" },
      ]);
    });
  },
);
