/**
 * Integration test (real Postgres) for the provider-id migration (0004).
 *
 * Schedule provider ids became plugin-qualified (`<pluginId>.<id>`):
 * `native` -> `oncall.native`, `goalert` -> `oncall-goalert.goalert`. The id is
 * stored on every schedule and on every external-user mapping, so "data never
 * breaks" is verified on a POPULATED database: the chain up to 0003 is applied,
 * real rows are written the way the previous release wrote them, and only then
 * 0004 and 0005 run. A fresh database (no rows) must also migrate.
 *
 * Gated behind CHECKSTACK_IT=1 like every `*.it.test.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { NATIVE_SCHEDULE_PROVIDER_ID } from "@checkstack/oncall-common";

const here = dirname(fileURLToPath(import.meta.url));
const folder = resolve(here, "..", "drizzle");

/** The statements of one migration file, as the migrator would run them. */
function statementsOf({ file }: { file: string }): string[] {
  return readFileSync(resolve(folder, file), "utf8")
    .replaceAll('"public".', "")
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
}

/**
 * A copy of the migrations folder whose journal stops after `lastTag`: the
 * database as the PREVIOUS release left it, to be upgraded by the rest.
 */
function folderUpTo({ lastTag }: { lastTag: string }): {
  path: string;
  dispose: () => void;
} {
  const path = mkdtempSync(resolve(tmpdir(), "oncall-mig-"));
  cpSync(folder, path, { recursive: true });
  const journalPath = resolve(path, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
    entries: Array<{ tag: string }>;
  };
  const last = journal.entries.findIndex((entry) => entry.tag === lastTag);
  journal.entries = journal.entries.slice(0, last + 1);
  writeFileSync(journalPath, JSON.stringify(journal));
  return {
    path,
    dispose: () => rmSync(path, { recursive: true, force: true }),
  };
}

const AFTER = ["0004_light_slyde.sql", "0005_shocking_rictor.sql"];

describe.skipIf(!isIntegrationEnabled())("provider id migration (0004)", () => {
  let previous: ReturnType<typeof folderUpTo>;
  let populated: TestDb<Record<string, never>>;

  const applyAfter = async ({ db }: { db: TestDb<Record<string, never>> }) => {
    for (const file of AFTER) {
      for (const statement of statementsOf({ file }))
        await db.pool.query(statement);
    }
  };

  beforeAll(async () => {
    previous = folderUpTo({ lastTag: "0003_swift_nekra" });
    populated = await withTestDb({
      schema: {},
      migrationsFolder: previous.path,
    });
  });

  afterAll(async () => {
    await populated?.dispose();
    previous?.dispose();
  });

  it("rewrites stored provider ids on a populated database and leaves unknown ids alone", async () => {
    const { pool } = populated;
    await pool.query(`
      INSERT INTO schedules (id, name, time_zone, provider_id) VALUES
        ('s-native-1', 'Platform', 'UTC', 'native'),
        ('s-native-2', 'Data', 'UTC', 'native'),
        ('s-goalert', 'Mirror', 'UTC', 'goalert'),
        ('s-third-party', 'Other', 'UTC', 'pagerduty')
    `);
    await pool.query(`
      INSERT INTO external_user_mappings (id, provider_id, connection_ref, external_id, user_id) VALUES
        ('m1', 'goalert', 'conn-1', 'g-1', 'user-1'),
        ('m2', 'pagerduty', 'conn-2', 'p-1', 'user-2')
    `);
    const defaulted = await pool.query(
      `INSERT INTO schedules (id, name, time_zone) VALUES ('s-default-old', 'Old default', 'UTC') RETURNING provider_id`,
    );
    expect(defaulted.rows[0].provider_id).toBe("native");

    await applyAfter({ db: populated });

    const schedules = await pool.query<{ id: string; provider_id: string }>(
      `SELECT id, provider_id FROM schedules ORDER BY id`,
    );
    expect(
      Object.fromEntries(schedules.rows.map((r) => [r.id, r.provider_id])),
    ).toEqual({
      "s-default-old": "oncall.native",
      "s-goalert": "oncall-goalert.goalert",
      "s-native-1": "oncall.native",
      "s-native-2": "oncall.native",
      // No known owner plugin: left as stored.
      "s-third-party": "pagerduty",
    });
    const mappings = await pool.query<{ id: string; provider_id: string }>(
      `SELECT id, provider_id FROM external_user_mappings ORDER BY id`,
    );
    expect(mappings.rows).toEqual([
      { id: "m1", provider_id: "oncall-goalert.goalert" },
      { id: "m2", provider_id: "pagerduty" },
    ]);

    // A schedule created after the migration defaults to the qualified native id.
    const created = await pool.query(
      `INSERT INTO schedules (id, name, time_zone) VALUES ('s-new', 'New', 'UTC') RETURNING provider_id`,
    );
    expect(created.rows[0].provider_id).toBe(NATIVE_SCHEDULE_PROVIDER_ID);
    // The new attachment columns exist and start empty.
    const columns = await pool.query(
      `SELECT external_priority, external_escalation_target FROM attachments LIMIT 1`,
    );
    expect(columns.rows).toEqual([]);
  });

  it("is safe to apply on rows that are already qualified (the updates are keyed on the old ids)", async () => {
    const { pool } = populated;
    // Running the data statements again changes nothing: rows hold new ids.
    for (const statement of statementsOf({ file: AFTER[0]! }).filter((s) =>
      s.startsWith("UPDATE"),
    )) {
      await pool.query(statement);
    }
    const rows = await pool.query<{ provider_id: string }>(
      `SELECT provider_id FROM schedules WHERE id = 's-native-1'`,
    );
    expect(rows.rows[0]?.provider_id).toBe("oncall.native");
  });

  it("migrates a fresh database (no rows) with the full chain and creates the paging sync tables", async () => {
    const fresh = await withTestDb({ schema: {}, migrationsFolder: folder });
    try {
      const tables = await fresh.pool.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() ORDER BY table_name`,
      );
      expect(tables.rows.map((r) => r.table_name)).toEqual(
        expect.arrayContaining([
          "page_external_links",
          "page_sync_outbox",
          "paging_sync_targets",
        ]),
      );
    } finally {
      await fresh.dispose();
    }
  });

  it("the schema default and the oncall-common constant agree", () => {
    expect(NATIVE_SCHEDULE_PROVIDER_ID).toBe("oncall.native");
    expect(readFileSync(resolve(folder, AFTER[0]!), "utf8")).toContain(
      `SET DEFAULT '${NATIVE_SCHEDULE_PROVIDER_ID}'`,
    );
  });
});
