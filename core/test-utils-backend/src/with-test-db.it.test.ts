/**
 * Integration test (real Postgres) for `withTestDb` itself: the schema is built
 * from a migrations folder, `pool` and every `openPool()` pool resolve the
 * throwaway schema, separate pools see each other's writes (the cross-pod
 * simulation the conformance tests rely on), and `dispose()` drops the schema.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Pool } from "pg";
import { isIntegrationEnabled, withTestDb, type TestDb } from "./with-test-db";

/** A one-migration Drizzle folder creating a single `widgets` table. */
function writeMigrationsFolder(): string {
  const folder = mkdtempSync(path.join(tmpdir(), "with-test-db-it-"));
  mkdirSync(path.join(folder, "meta"));
  writeFileSync(
    path.join(folder, "0000_init.sql"),
    `CREATE TABLE "widgets" ("id" text PRIMARY KEY NOT NULL, "name" text NOT NULL);`,
  );
  writeFileSync(
    path.join(folder, "meta", "_journal.json"),
    JSON.stringify({
      version: "7",
      dialect: "postgresql",
      entries: [
        { idx: 0, version: "7", when: 1_700_000_000_000, tag: "0000_init", breakpoints: true },
      ],
    }),
  );
  return folder;
}

describe.skipIf(!isIntegrationEnabled())("withTestDb (real Postgres)", () => {
  let migrationsFolder: string;
  let testDb: TestDb<Record<string, never>>;

  beforeAll(async () => {
    migrationsFolder = writeMigrationsFolder();
    testDb = await withTestDb({ schema: {}, migrationsFolder });
  });

  afterAll(() => {
    rmSync(migrationsFolder, { recursive: true, force: true });
  });

  it("migrates into the throwaway schema and binds the pool to it", async () => {
    const res = await testDb.pool.query<{ schema: string }>(
      `SELECT table_schema AS schema FROM information_schema.tables WHERE table_name = 'widgets'`,
    );
    expect(res.rows.map((row) => row.schema)).toContain(testDb.schema);
    await testDb.pool.query(`INSERT INTO widgets (id, name) VALUES ('w1', 'one')`);
  });

  it("openPool() opens an independent pool on the same schema", async () => {
    const podA = testDb.openPool();
    const podB = testDb.openPool({ max: 1 });
    expect(podA.pool).not.toBe(testDb.pool);
    expect(podA.pool).not.toBe(podB.pool);
    await podA.pool.query(`INSERT INTO widgets (id, name) VALUES ('w2', 'two')`);
    const res = await podB.pool.query<{ id: string }>(`SELECT id FROM widgets ORDER BY id`);
    expect(res.rows.map((row) => row.id)).toEqual(["w1", "w2"]);
  });

  it("dispose() closes every pool and drops the schema", async () => {
    const extra = testDb.openPool();
    await testDb.dispose();
    expect(extra.pool.ended).toBe(true);
    expect(testDb.pool.ended).toBe(true);
    const probe = new Pool({
      connectionString:
        process.env.CHECKSTACK_IT_PG_URL ??
        "postgres://checkstack:checkstack@localhost:5432/checkstack",
    });
    try {
      const res = await probe.query(
        `SELECT 1 FROM information_schema.schemata WHERE schema_name = $1`,
        [testDb.schema],
      );
      expect(res.rowCount).toBe(0);
    } finally {
      await probe.end();
    }
  });
});
