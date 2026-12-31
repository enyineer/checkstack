/**
 * Integration test (real Postgres) of the home-dashboard -> Home pins
 * migration (0003 copies, 0004 drops `home_dashboards`). Runs the chain up to
 * 0002 into a throwaway schema, seeds saved home choices the way the old code
 * wrote them, then applies the rest and checks every choice became a pin.
 * Gated behind `CHECKSTACK_IT=1`; see `core/test-utils-backend/src/with-test-db.ts`.
 */
import { afterAll, describe, expect, it } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { DashboardService } from "./service";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

const JournalSchema = z.object({
  entries: z.array(z.object({ tag: z.string() }).passthrough()),
}).passthrough();

/** A copy of the migrations folder holding only the chain up to `lastTag`. */
function migrationsUpTo({ lastTag }: { lastTag: string }): string {
  const dir = mkdtempSync(join(tmpdir(), "dashboards-migrations-"));
  cpSync(migrationsFolder, dir, { recursive: true });
  const journalPath = join(dir, "meta", "_journal.json");
  const journal = JournalSchema.parse(JSON.parse(readFileSync(journalPath, "utf8")));
  const end = journal.entries.findIndex((e) => e.tag === lastTag);
  if (end === -1) throw new Error(`no migration ${lastTag}`);
  writeFileSync(
    journalPath,
    JSON.stringify({ ...journal, entries: journal.entries.slice(0, end + 1) }),
  );
  return dir;
}

describe.skipIf(!isIntegrationEnabled())("Home pins migration (real Postgres)", () => {
  const cleanups: Array<() => Promise<void> | void> = [];
  afterAll(async () => {
    for (const cleanup of cleanups.toReversed()) await cleanup();
  });

  it("applies on a fresh database", async () => {
    const testDb = await withTestDb({ schema, migrationsFolder });
    cleanups.push(() => testDb.dispose());
    const service = new DashboardService(testDb.db);
    expect(await service.getHomePins({ userId: "u1" })).toEqual({
      userList: null,
      globalIds: [],
    });
    const tables = await testDb.pool.query(
      "SELECT to_regclass('home_dashboards') AS old_table",
    );
    expect(tables.rows[0]?.old_table).toBeNull();
  });

  it("turns every saved home choice into a first pin on a populated database", async () => {
    const partial = migrationsUpTo({ lastTag: "0002_flat_hex" });
    cleanups.push(() => rmSync(partial, { recursive: true, force: true }));
    const before: TestDb<typeof schema> = await withTestDb({
      schema,
      migrationsFolder: partial,
    });
    // Seed the way the old code stored choices: a global and two user rows.
    await before.pool.query(
      `INSERT INTO dashboards (id, title, settings) VALUES
         ('org', 'Org', '{}'::jsonb), ('mine', 'Mine', '{}'::jsonb)`,
    );
    await before.pool.query(
      `INSERT INTO home_dashboards (scope, dashboard_id) VALUES
         ('global', 'org'), ('user:u1', 'mine'), ('user:u2', 'org')`,
    );
    await before.pool.end();

    const after = await withTestDb({
      schema,
      migrationsFolder,
      schemaName: before.schema,
    });
    cleanups.push(() => after.dispose());
    const service = new DashboardService(after.db);

    expect(await service.getHomePins({ userId: "u1" })).toEqual({
      userList: ["mine"],
      globalIds: ["org"],
    });
    expect(await service.getHomePins({ userId: "u2" })).toEqual({
      userList: ["org"],
      globalIds: ["org"],
    });
    // A user who never chose follows the organization default.
    expect(await service.getHomePins({ userId: "u3" })).toEqual({
      userList: null,
      globalIds: ["org"],
    });
    const markers = await after.pool.query(
      "SELECT scope FROM home_pin_lists ORDER BY scope",
    );
    expect(markers.rows.map((r: { scope: string }) => r.scope)).toEqual([
      "user:u1",
      "user:u2",
    ]);
  });
});

describe.skipIf(!isIntegrationEnabled())("DashboardService Home pins (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  afterAll(async () => {
    await testDb?.dispose();
  });

  it("stores ordered lists, tells an empty own list from none, and cleans up", async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    const service = new DashboardService(testDb.db);
    await testDb.pool.query(
      `INSERT INTO dashboards (id, title, settings) VALUES
         ('a', 'A', '{}'::jsonb), ('b', 'B', '{}'::jsonb), ('c', 'C', '{}'::jsonb)`,
    );

    expect(await service.setHomePins({ scope: "global", dashboardIds: ["c", "a"] })).toEqual({
      missingIds: [],
    });
    expect(await service.setHomePins({ scope: "user:u1", dashboardIds: ["b", "a", "b"] })).toEqual({
      missingIds: [],
    });
    expect(await service.getHomePins({ userId: "u1" })).toEqual({
      userList: ["b", "a"],
      globalIds: ["c", "a"],
    });

    // Unknown ids write nothing.
    expect(await service.setHomePins({ scope: "user:u1", dashboardIds: ["x"] })).toEqual({
      missingIds: ["x"],
    });
    expect((await service.getHomePins({ userId: "u1" })).userList).toEqual(["b", "a"]);

    // Unpinning everything keeps an (empty) own list.
    await service.setHomePins({ scope: "user:u1", dashboardIds: [] });
    expect((await service.getHomePins({ userId: "u1" })).userList).toEqual([]);

    // Reset goes back to the default; deleting a dashboard drops its pins.
    await service.setHomePins({ scope: "user:u2", dashboardIds: ["a"] });
    await service.resetHomePins({ scope: "user:u1" });
    expect((await service.getHomePins({ userId: "u1" })).userList).toBeNull();
    await service.delete({ id: "a" });
    expect(await service.getHomePins({ userId: "u2" })).toEqual({
      userList: [],
      globalIds: ["c"],
    });

    // A deleted user's pins go with them.
    await service.deleteHomePinsForUser({ userId: "u2" });
    expect((await service.getHomePins({ userId: "u2" })).userList).toBeNull();
  });
});
