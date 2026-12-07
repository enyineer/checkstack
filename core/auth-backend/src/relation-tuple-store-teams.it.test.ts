/**
 * Integration tests for RelationTupleStore.listObjectsForTeams and
 * getObjectOwners against a REAL Postgres (the SQL WHERE clauses and the
 * team join, which mocked-DB unit tests cannot exercise). They back the triage
 * "My teams" Home scope and owner labels.
 *
 * Gated on CHECKSTACK_IT, like the other *.it.test.ts files here.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "./schema";
import { RelationTupleStore } from "./relation-tuple-store";

const PG_URL =
  process.env.CHECKSTACK_IT_PG_URL ??
  "postgres://postgres:postgres@localhost:5432/postgres";
const SCHEMA = "rts_it_objects_for_teams";
const TYPE = "catalog.system";

let admin: Pool;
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
    `INSERT INTO "${SCHEMA}".relation_tuple
       (object_type, object_id, relation, subject_type, subject_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [objectType, objectId, relation, subjectType, subjectId],
  );
}

describe.skipIf(!process.env.CHECKSTACK_IT)(
  "RelationTupleStore team scopes (shared Postgres)",
  () => {
    beforeAll(async () => {
      admin = new Pool({ connectionString: PG_URL });
      await admin.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
      await admin.query(`CREATE SCHEMA "${SCHEMA}"`);
      await admin.query(
        `CREATE TABLE "${SCHEMA}".relation_tuple (
          object_type text NOT NULL,
          object_id text NOT NULL,
          relation text NOT NULL,
          subject_type text NOT NULL,
          subject_id text NOT NULL,
          created_at timestamp NOT NULL DEFAULT now(),
          PRIMARY KEY (object_type, object_id, relation, subject_type, subject_id)
        )`,
      );
      await admin.query(
        `CREATE TABLE "${SCHEMA}".team (
          id text PRIMARY KEY,
          name text NOT NULL,
          description text,
          created_at timestamp NOT NULL DEFAULT now(),
          updated_at timestamp NOT NULL DEFAULT now()
        )`,
      );
      pool = new Pool({
        connectionString: PG_URL,
        options: `-c search_path=${SCHEMA}`,
      });
      const db = drizzle(pool, {
        schema,
      }) as unknown as SafeDatabase<typeof schema>;
      store = new RelationTupleStore(db);
    });

    afterAll(async () => {
      await pool?.end();
      await admin.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
      await admin.end();
    });

    beforeEach(async () => {
      await pool.query(`DELETE FROM "${SCHEMA}".relation_tuple`);
      await pool.query(`DELETE FROM "${SCHEMA}".team`);
      await pool.query(
        `INSERT INTO "${SCHEMA}".team (id, name) VALUES ('t1', 'Payments'), ('t2', 'Search')`,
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
        { objectId: "s1", teamId: "t1", teamName: "Payments" },
        { objectId: "s4", teamId: "t2", teamName: "Search" },
      ]);
    });
  },
);
