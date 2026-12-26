/**
 * Story persistence against a REAL Postgres: a kind's story survives the
 * report transaction (open, latest, close), and the story migration applies
 * to a database that ALREADY holds problems rows (data never breaks): the old
 * rows keep every column and read back with a default story.
 *
 * Gated on CHECKSTACK_IT like the other `*.it.test.ts` files.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import { fixtureHealthKind } from "@checkstack/problems-common/testing";
import { toStoredText, defineMessages } from "@checkstack/common";
import * as schema from "./schema";
import { createProblemsTestEnv, problemsMigrationsFolder } from "./testing";
import { effectiveStory } from "./store";

const msgs = defineMessages({
  plugin: { pluginId: "demo" },
  messages: { stopped: "{count} checks stopped", symptom: "stopped" },
});
const journalOf = (folder: string) =>
  JSON.parse(readFileSync(join(folder, "meta", "_journal.json"), "utf8")) as {
    entries: Array<{ idx: number; tag: string }>;
  };

describe.skipIf(!isIntegrationEnabled())("problem story (Postgres)", () => {
  const dbs: TestDb<typeof schema>[] = [];
  afterAll(async () => {
    for (const db of dbs) await db.dispose();
  });

  it("stores the story at open, as latest and at close, with the trend", async () => {
    const testDb = await withTestDb({ schema, migrationsFolder: problemsMigrationsFolder });
    dbs.push(testDb);
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = createProblemsTestEnv({ db: testDb.db, now });
    const { kinds } = env.extensionPointsFor({ pluginId: "fakehealth" });
    const handle = kinds.register({ kind: fixtureHealthKind });
    const story = (failing: string[], ok: string[] = []) => ({
      headline: toStoredText({ ref: msgs.stopped, params: { count: failing.length } }),
      findings: [
        {
          id: "g",
          symptom: toStoredText({ ref: msgs.symptom }),
          items: [
            ...failing.map((id) => ({ id, label: { key: "demo.i", default: id }, state: "failing" as const, facts: [] })),
            ...ok.map((id) => ({ id, label: { key: "demo.i", default: id }, state: "ok" as const, facts: [] })),
          ],
        },
      ],
      links: [],
    });
    const key = { systemId: "sys-1", environmentId: "env-1" };
    await handle.report({
      key,
      condition: "bad",
      severity: "error",
      title: "Checkout failing",
      evidence: { failingChecks: ["a"] },
      story: story(["a"]),
      observedAt: now.value,
    });
    now.value = new Date(now.value.getTime() + 60_000);
    await handle.report({
      key,
      condition: "bad",
      severity: "error",
      title: "Checkout failing",
      evidence: { failingChecks: ["a", "b", "c"] },
      story: story(["a", "b", "c"]),
      observedAt: now.value,
    });
    let [row] = (await testDb.pool.query("SELECT * FROM problems")).rows;
    expect(row.story_at_open.findings[0].items).toHaveLength(1);
    expect(row.story_latest.findings[0].items).toHaveLength(3);
    expect(row.story_latest.trend).toBe("worse");
    expect(row.story_at_close).toBeNull();

    now.value = new Date(now.value.getTime() + 60_000);
    await handle.report({
      key,
      condition: "clear",
      severity: "error",
      title: "Checkout failing",
      evidence: { failingChecks: [] },
      story: story([], ["a", "b", "c"]),
      observedAt: now.value,
    });
    await env.advance(10 * 60_000);
    [row] = (await testDb.pool.query("SELECT * FROM problems")).rows;
    expect(row.state).toBe("closed");
    expect(row.story_at_close.trend).toBe("better");
    expect(row.story_at_open.findings[0].items).toHaveLength(1);
  });

  it("applies the story migration to a database that already holds problems rows", async () => {
    // A copy of the migrations up to (not including) the story migration.
    const full = journalOf(problemsMigrationsFolder);
    const storyTag = full.entries.find((entry) => entry.tag.includes("talented_bucky"))!.tag;
    const before = mkdtempSync(join(tmpdir(), "problems-before-story-"));
    cpSync(problemsMigrationsFolder, before, { recursive: true });
    const journal = JSON.parse(readFileSync(join(before, "meta", "_journal.json"), "utf8"));
    journal.entries = journal.entries.filter((entry: { tag: string }) => entry.tag !== storyTag);
    writeFileSync(join(before, "meta", "_journal.json"), JSON.stringify(journal));

    const testDb = await withTestDb({ schema, migrationsFolder: before });
    dbs.push(testDb);
    const hasStoryColumn = async () =>
      (
        await testDb.pool.query(
          "SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'problems' AND column_name = 'story_latest'",
        )
      ).rowCount;
    expect(await hasStoryColumn()).toBe(0);
    await testDb.pool.query(
      `INSERT INTO problems (kind_id, dedupe_key, key, gate_id, state, severity, title, summary, opened_at, last_bad_at,
         recovery_ms, evidence_at_open, evidence_latest, observed_at)
       VALUES ('gone.kind', 'k', '{}', 'g', 'open', 'error', 'Metric stream failing', '4 metrics stopped',
         now(), now(), 120000, '{"x":1}', '{"x":2}', now())`,
    );

    // The story migration, exactly as shipped, on the populated table.
    const sqlText = readFileSync(join(problemsMigrationsFolder, `${storyTag}.sql`), "utf8");
    for (const statement of sqlText.split("--> statement-breakpoint")) {
      if (statement.trim().length > 0) await testDb.pool.query(statement);
    }
    expect(await hasStoryColumn()).toBe(1);
    const [row] = (await testDb.pool.query("SELECT * FROM problems")).rows;
    expect(row.title).toBe("Metric stream failing");
    expect(row.evidence_latest).toEqual({ x: 2 });
    expect(row.story_latest).toBeNull();
    // Old rows read back with a default story built from title + summary.
    const read = (await testDb.db.select().from(schema.problems))[0]!;
    const story = effectiveStory({ row: read });
    expect(story.headline.default).toBe("4 metrics stopped");
    expect(story.findings).toEqual([]);
  });
});
