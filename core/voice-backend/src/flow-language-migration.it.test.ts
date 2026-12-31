/**
 * Integration test (real Postgres) of migration `0014`: call flows gain a
 * language. Existing flows stay English and their texts are untouched, and a
 * new installation's default flow is English. Gated behind `CHECKSTACK_IT=1`.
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
import { defaultCallFlowGraph, FlowGraphSchema } from "@checkstack/voice-common";
import * as schema from "./schema";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const JournalSchema = z
  .object({ entries: z.array(z.object({ idx: z.number(), tag: z.string() }).passthrough()) })
  .passthrough();
const journal = JournalSchema.parse(
  JSON.parse(readFileSync(join(migrationsFolder, "meta", "_journal.json"), "utf8")),
);
const index = journal.entries.findIndex((entry) => entry.tag.startsWith("0014_"));

const tempFolders: string[] = [];
const databases: TestDb<typeof schema>[] = [];

/** The migrations up to the one before 0014. */
function folderBefore(): string {
  const dir = mkdtempSync(join(tmpdir(), "voice-flow-language-"));
  tempFolders.push(dir);
  cpSync(migrationsFolder, dir, { recursive: true });
  writeFileSync(
    join(dir, "meta", "_journal.json"),
    JSON.stringify({ ...journal, entries: journal.entries.slice(0, index) }),
  );
  return dir;
}

const rows = async (db: TestDb<typeof schema>) => {
  const result = await db.pool.query<{ id: string; language: string; graph: unknown }>(
    `SELECT id, language, graph FROM call_flows ORDER BY id`,
  );
  return result.rows.map((row) => ({ ...row, graph: FlowGraphSchema.parse(row.graph) }));
};

describe.skipIf(!isIntegrationEnabled())("migration 0014: the language of a call flow", () => {
  afterAll(async () => {
    for (const db of databases) await db.dispose();
    for (const dir of tempFolders) rmSync(dir, { recursive: true, force: true });
  });

  it("a new installation's default flow is English and says what it said before", async () => {
    const db = await withTestDb({ schema, migrationsFolder });
    databases.push(db);
    const [row] = await rows(db);
    expect(row?.language).toBe("en");
    expect(row?.graph).toEqual(defaultCallFlowGraph());
  });

  it("existing flows, edited or not, stay English with their texts unchanged", async () => {
    const schemaName = `it_voice_language_${crypto.randomUUID().replaceAll("-", "")}`;
    const before = await withTestDb({ schema, migrationsFolder: folderBefore(), schemaName });
    databases.push(before);
    const edited = defaultCallFlowGraph();
    await before.pool.query(
      `INSERT INTO call_flows (id, name, team_id, is_default, graph) VALUES ($1, $2, $3, false, $4::jsonb)`,
      ["edited", "Edited", "team-1", JSON.stringify(edited)],
    );
    const stored = await before.pool.query(`SELECT id, graph FROM call_flows ORDER BY id`);
    const after = await withTestDb({ schema, migrationsFolder, schemaName });
    databases.push(after);
    const upgraded = await rows(after);
    expect(upgraded.map((row) => row.language)).toEqual(upgraded.map(() => "en"));
    expect(upgraded.map((row) => [row.id, row.graph])).toEqual(
      stored.rows.map((row) => [row.id, FlowGraphSchema.parse(row.graph)]),
    );
  });
});
