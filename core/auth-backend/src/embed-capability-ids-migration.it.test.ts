/**
 * Integration test (real Postgres) of `drizzle/0025_embed_capability_ids.sql`:
 * a role keeps its embed access when the capability ids change.
 * Gated behind `CHECKSTACK_IT=1`; see `core/test-utils-backend/src/with-test-db.ts`.
 */
import { afterAll, describe, expect, it } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { isIntegrationEnabled, withTestDb } from "@checkstack/test-utils-backend";
import * as schema from "./schema";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

const JournalSchema = z
  .object({ entries: z.array(z.object({ tag: z.string() }).passthrough()) })
  .passthrough();

/** A copy of the migrations folder holding only the chain up to `lastTag`. */
function migrationsUpTo({ lastTag }: { lastTag: string }): string {
  const dir = mkdtempSync(join(tmpdir(), "auth-migrations-"));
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

describe.skipIf(!isIntegrationEnabled())("embed capability ids migration (real Postgres)", () => {
  const cleanups: Array<() => Promise<void> | void> = [];
  afterAll(async () => {
    for (const cleanup of cleanups.toReversed()) await cleanup();
  });

  it("moves added and removed capabilities to the declared ids", async () => {
    const partial = migrationsUpTo({ lastTag: "0024_dusty_shiver_man" });
    cleanups.push(() => rmSync(partial, { recursive: true, force: true }));
    const before = await withTestDb({ schema, migrationsFolder: partial });
    await before.pool.query("INSERT INTO role (id, name) VALUES ('r1', 'One'), ('r2', 'Two')");
    await before.pool.query(
      `INSERT INTO role_capability (role_id, capability_id, effect) VALUES
         ('r1', 'embed.widgetView', 'add'),
         ('r1', 'embed.widgetManage', 'add'),
         ('r2', 'embed.widgetManage', 'remove'),
         ('r2', 'catalog.view', 'add')`,
    );
    await before.pool.end();

    const after = await withTestDb({ schema, migrationsFolder, schemaName: before.schema });
    cleanups.push(() => after.dispose());
    const { rows } = await after.pool.query(
      "SELECT role_id || ' ' || effect || ' ' || capability_id AS row FROM role_capability ORDER BY 1",
    );
    expect(rows.map(({ row }) => row)).toEqual([
      "r1 add embed.manage",
      "r1 add embed.view",
      "r2 add catalog.view",
      "r2 remove embed.manage",
    ]);
  });
});
