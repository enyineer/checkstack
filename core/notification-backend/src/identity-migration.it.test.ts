/**
 * Integration test (real Postgres) of the personal identity migration
 * (0016_even_penance) on top of the team channel migration (0015). Runs the
 * chain on a fresh schema, and on a schema already at 0015 holding team
 * channel data, then checks the identity tables work and nothing was lost.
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
import { createIdentityStore } from "./identity-store";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");

const JournalSchema = z
  .object({ entries: z.array(z.object({ tag: z.string() }).passthrough()) })
  .passthrough();

/** A copy of the migrations folder holding only the chain up to `lastTag`. */
function migrationsUpTo({ lastTag }: { lastTag: string }): string {
  const dir = mkdtempSync(join(tmpdir(), "notification-migrations-"));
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

const NOW = new Date("2026-12-01T10:00:00Z");

async function expectIdentityTablesWork(testDb: TestDb<typeof schema>) {
  const store = createIdentityStore({ db: testDb.db });
  await store.upsert({
    row: {
      userId: "u1",
      strategyQualifiedId: "notification-backstage.backstage",
      status: "active",
      address: { entityRef: "user:default/jane" },
      addressKey: "user:default/jane",
      source: "code",
      matchedBy: null,
      displayName: null,
      reason: null,
      vouched: false,
      snoozedUntil: null,
      promptedAt: null,
      verifiedAt: NOW,
    },
    now: NOW,
  });
  const active = await store.listActive({
    strategyId: "notification-backstage.backstage",
    userIds: ["u1"],
  });
  expect(active.map((row) => row.address)).toEqual([{ entityRef: "user:default/jane" }]);
  const signIns = await testDb.pool.query(
    "SELECT to_regclass('notification_identity_sign_ins') AS t",
  );
  expect(signIns.rows[0]?.t).not.toBeNull();
}

describe.skipIf(!isIntegrationEnabled())("personal identity migration (real Postgres)", () => {
  const cleanups: Array<() => Promise<void> | void> = [];
  afterAll(async () => {
    for (const cleanup of cleanups.toReversed()) await cleanup();
  });

  it("applies the full chain on a fresh database", async () => {
    const testDb = await withTestDb({ schema, migrationsFolder });
    cleanups.push(() => testDb.dispose());
    await expectIdentityTablesWork(testDb);
    const teamTables = await testDb.pool.query(
      "SELECT to_regclass('notification_team_channels') AS t",
    );
    expect(teamTables.rows[0]?.t).not.toBeNull();
  });

  it("applies on a database at the team channel migration and keeps its data", async () => {
    const partial = migrationsUpTo({ lastTag: "0015_pale_lenny_balinger" });
    cleanups.push(() => rmSync(partial, { recursive: true, force: true }));
    const before = await withTestDb({ schema, migrationsFolder: partial });
    await before.pool.query(
      `INSERT INTO notification_team_channels (team_id, strategy_qualified_id, name, address, created_by)
       VALUES ('t1', 'notification-slack.slack', '#payments', '{"version":1,"data":{}}'::jsonb, 'u1')`,
    );
    const missing = await before.pool.query(
      "SELECT to_regclass('notification_personal_identities') AS t",
    );
    expect(missing.rows[0]?.t).toBeNull();
    await before.pool.end();

    const after = await withTestDb({
      schema,
      migrationsFolder,
      schemaName: before.schema,
    });
    cleanups.push(() => after.dispose());
    await expectIdentityTablesWork(after);
    const channels = await after.pool.query(
      "SELECT team_id, name FROM notification_team_channels",
    );
    expect(channels.rows).toEqual([{ team_id: "t1", name: "#payments" }]);
  });

  it("pauses all but one of two active identities of an address, then keeps it unique", async () => {
    const partial = migrationsUpTo({ lastTag: "0023_flat_arclight" });
    cleanups.push(() => rmSync(partial, { recursive: true, force: true }));
    const before = await withTestDb({ schema, migrationsFolder: partial });
    for (const [user, verified] of [
      ["old", "2025-01-01"],
      ["new", "2026-01-01"],
    ]) {
      await before.pool.query(
        `INSERT INTO notification_personal_identities
           (user_id, strategy_qualified_id, status, address, address_key, source, verified_at)
         VALUES ($1, 'c.c', 'active', '{}'::jsonb, 'jane', 'code', $2)`,
        [user, verified],
      );
    }
    await before.pool.end();

    const after = await withTestDb({ schema, migrationsFolder, schemaName: before.schema });
    cleanups.push(() => after.dispose());
    const store = createIdentityStore({ db: after.db });
    const read = async (userId: string) => (await store.get({ userId, strategyId: "c.c" }))!;
    expect(await read("new")).toMatchObject({ status: "active" });
    const paused = await read("old");
    expect(paused).toMatchObject({ status: "paused", reason: "reconfirm" });

    const activate = { status: "active" as const };
    // Another person holds the address.
    expect(await store.patch({ userId: "old", strategyId: "c.c", set: activate, now: NOW })).toBe(false);
    // The row moved on since it was read.
    const stale = { userId: "old", strategyId: "c.c", set: { reason: null }, now: NOW };
    expect(await store.patch({ ...stale, unchangedSince: new Date(0) })).toBe(false);
    expect(await store.patch({ ...stale, unchangedSince: paused.updatedAt })).toBe(true);
    const row = { ...(await read("old")), status: "active" as const };
    expect(await store.upsert({ row, now: NOW })).toBe(false);
    expect(await store.upsert({ row: { ...row, status: "suggested" }, now: NOW, unchangedSince: new Date(0) })).toBe(false);
  });
});
