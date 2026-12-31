/**
 * The 0004 migration against a real Postgres (the IT lane, `CHECKSTACK_IT=1`): it
 * deletes the EMPTY duplicate teams the old automatic team sync left behind, on a
 * database that already holds teams, and is a no-op on a fresh one.
 *
 * The teams belong to the auth plugin and the referencing rows to the
 * notification, voice and oncall plugins, whose schemas do not exist in a
 * backstage-only test database. The test creates throwaway stand-ins with the
 * columns the migration reads and replays the migration's SQL with the
 * `plugin_<id>` schema names pointed at them (the same replay the 0003 test uses).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";

import * as schema from "./schema";

const MIGRATION = readFileSync(
  path.resolve(import.meta.dir, "..", "drizzle", "0004_dedupe_synced_teams.sql"),
  "utf8",
);
const PLUGINS = ["auth", "notification", "voice", "oncall"] as const;

describe.skipIf(!isIntegrationEnabled())("synced team dedupe migration (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const schemaOf = (plugin: (typeof PLUGINS)[number]) => `it_dd_${suffix}_${plugin}`;

  beforeAll(async () => {
    testDb = await withTestDb({
      schema,
      migrationsFolder: path.resolve(import.meta.dir, "..", "drizzle"),
    });
  });
  afterAll(async () => {
    for (const plugin of PLUGINS) {
      await testDb.pool.query(`DROP SCHEMA IF EXISTS "${schemaOf(plugin)}" CASCADE`);
    }
    await testDb.dispose();
  });

  async function createOtherPluginTables() {
    const a = schemaOf("auth");
    const q = (sql: string) => testDb.pool.query(sql);
    for (const plugin of PLUGINS) await q(`CREATE SCHEMA IF NOT EXISTS "${schemaOf(plugin)}"`);
    await q(`CREATE TABLE "${a}".team (id text PRIMARY KEY, name text NOT NULL, created_at timestamp NOT NULL DEFAULT now())`);
    for (const table of ["user_team", "application_team", "team_manager"]) {
      await q(`CREATE TABLE "${a}"."${table}" (team_id text NOT NULL, ref text)`);
    }
    await q(`CREATE TABLE "${a}".relation_tuple (object_type text, object_id text, relation text, subject_type text, subject_id text)`);
    await q(`CREATE TABLE "${schemaOf("notification")}".notification_team_channels (team_id text NOT NULL)`);
    await q(`CREATE TABLE "${schemaOf("notification")}".notification_team_follows (team_id text NOT NULL)`);
    await q(`CREATE TABLE "${schemaOf("voice")}".call_flows (team_id text)`);
    await q(`CREATE TABLE "${schemaOf("oncall")}".escalation_level_targets (kind text, target_id text)`);
  }

  beforeEach(async () => {
    await testDb.pool.query(`DELETE FROM backstage_managed_teams`);
    await testDb.pool.query(`DELETE FROM backstage_team_members`);
    await createOtherPluginTables();
  });
  afterEach(async () => {
    for (const plugin of PLUGINS) {
      await testDb.pool.query(`DROP SCHEMA IF EXISTS "${schemaOf(plugin)}" CASCADE`);
    }
  });

  /** Replay the migration with the plugin schemas pointed at the stand-ins; returns its notices. */
  async function runMigration({ absent = false }: { absent?: boolean } = {}): Promise<string[]> {
    let sql = MIGRATION;
    for (const plugin of PLUGINS) {
      sql = sql.replaceAll(`"plugin_${plugin}"`, `"${absent ? `it_missing_${suffix}_${plugin}` : schemaOf(plugin)}"`);
    }
    const notices: string[] = [];
    const client = await testDb.pool.connect();
    client.on("notice", (message) => {
      if (message.message) notices.push(message.message);
    });
    try {
      for (const statement of sql.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean)) {
        await client.query(statement);
      }
    } finally {
      client.release();
    }
    return notices;
  }

  const insertTeam = ({ id, name, ageHours }: { id: string; name: string; ageHours: number }) =>
    testDb.pool.query(
      `INSERT INTO "${schemaOf("auth")}".team (id, name, created_at) VALUES ($1, $2, now() - ($3 || ' hours')::interval)`,
      [id, name, String(ageHours)],
    );
  const teamIds = async () =>
    (await testDb.pool.query<{ id: string }>(`SELECT id FROM "${schemaOf("auth")}".team ORDER BY id`)).rows.map(
      (row) => row.id,
    );
  const manage = ({ teamId, name, groupRef }: { teamId: string; name: string; groupRef: string }) =>
    testDb.pool.query(
      `INSERT INTO backstage_managed_teams (team_id, provider_id, group_ref, team_name) VALUES ($1, 'prov', $2, $3)`,
      [teamId, groupRef, name],
    );

  it("keeps the oldest of three same-name synced teams and deletes the empty ones, repointing the binding", async () => {
    await insertTeam({ id: "pay-1", name: "Payments", ageHours: 30 });
    await insertTeam({ id: "pay-2", name: "payments ", ageHours: 20 });
    await insertTeam({ id: "pay-3", name: "PAYMENTS", ageHours: 10 });
    await manage({ teamId: "pay-3", name: "Payments", groupRef: "group:default/payments" });
    await testDb.pool.query(`INSERT INTO backstage_team_members (team_id, user_id) VALUES ('pay-3', 'u1')`);
    await testDb.pool.query(`INSERT INTO "${schemaOf("auth")}".user_team (team_id, ref) VALUES ('pay-1', 'u9')`);

    await runMigration();

    expect(await teamIds()).toEqual(["pay-1"]);
    const bound = await testDb.pool.query<{ team_id: string; group_ref: string }>(
      `SELECT team_id, group_ref FROM backstage_managed_teams`,
    );
    expect(bound.rows).toEqual([{ team_id: "pay-1", group_ref: "group:default/payments" }]);
    expect((await testDb.pool.query(`SELECT 1 FROM backstage_team_members`)).rowCount).toBe(0);
  });

  it("keeps a duplicate that is still in use and says why", async () => {
    await insertTeam({ id: "p-1", name: "Platform", ageHours: 50 });
    await insertTeam({ id: "p-member", name: "Platform", ageHours: 40 });
    await insertTeam({ id: "p-grant", name: "Platform", ageHours: 39 });
    await insertTeam({ id: "p-channel", name: "Platform", ageHours: 38 });
    await insertTeam({ id: "p-flow", name: "Platform", ageHours: 37 });
    await insertTeam({ id: "p-empty", name: "Platform", ageHours: 36 });
    await manage({ teamId: "p-1", name: "Platform", groupRef: "group:default/platform" });
    await testDb.pool.query(`INSERT INTO "${schemaOf("auth")}".user_team (team_id, ref) VALUES ('p-member', 'u1')`);
    await testDb.pool.query(
      `INSERT INTO "${schemaOf("auth")}".relation_tuple VALUES ('catalog.system', 's1', 'owner', 'team', 'p-grant')`,
    );
    await testDb.pool.query(`INSERT INTO "${schemaOf("notification")}".notification_team_channels VALUES ('p-channel')`);
    await testDb.pool.query(`INSERT INTO "${schemaOf("voice")}".call_flows VALUES ('p-flow')`);

    const notices = await runMigration();

    expect(await teamIds()).toEqual(["p-1", "p-channel", "p-flow", "p-grant", "p-member"]);
    for (const id of ["p-member", "p-grant", "p-channel", "p-flow"]) {
      expect(notices.some((notice) => notice.includes("kept duplicate") && notice.includes(id))).toBe(true);
    }
  });

  it("keeps a team an escalation level targets and a team that manages or owns something", async () => {
    await insertTeam({ id: "o-1", name: "Ops", ageHours: 9 });
    await insertTeam({ id: "o-target", name: "Ops", ageHours: 8 });
    await insertTeam({ id: "o-manager", name: "Ops", ageHours: 7 });
    await manage({ teamId: "o-1", name: "Ops", groupRef: "group:default/ops" });
    await testDb.pool.query(`INSERT INTO "${schemaOf("oncall")}".escalation_level_targets VALUES ('team', 'o-target')`);
    await testDb.pool.query(`INSERT INTO "${schemaOf("auth")}".team_manager (team_id, ref) VALUES ('o-manager', 'u1')`);
    await runMigration();
    expect(await teamIds()).toEqual(["o-1", "o-manager", "o-target"]);
  });

  it("leaves a team whose name no synced team owns, even with duplicates", async () => {
    await insertTeam({ id: "s-1", name: "Sales", ageHours: 20 });
    await insertTeam({ id: "s-2", name: "sales", ageHours: 10 });
    await insertTeam({ id: "x-1", name: "Payments", ageHours: 20 });
    await manage({ teamId: "x-1", name: "Payments", groupRef: "group:default/payments" });
    await runMigration();
    expect(await teamIds()).toEqual(["s-1", "s-2", "x-1"]);
  });

  it("keeps the binding of a team that is the oldest, and is idempotent on a second run", async () => {
    await insertTeam({ id: "k-1", name: "Core", ageHours: 5 });
    await insertTeam({ id: "k-2", name: "Core", ageHours: 4 });
    await manage({ teamId: "k-1", name: "Core", groupRef: "group:default/core" });
    await runMigration();
    await runMigration();
    expect(await teamIds()).toEqual(["k-1"]);
    expect(
      (await testDb.pool.query(`SELECT team_id FROM backstage_managed_teams`)).rows,
    ).toEqual([{ team_id: "k-1" }]);
  });

  it("is a no-op where the other plugins' tables do not exist (a fresh database)", async () => {
    await manage({ teamId: "f-1", name: "Fresh", groupRef: "group:default/fresh" });
    await testDb.pool.query(`INSERT INTO backstage_team_members (team_id, user_id) VALUES ('f-1', 'u1')`);
    const notices = await runMigration({ absent: true });
    expect(notices).toEqual([]);
    expect((await testDb.pool.query(`SELECT 1 FROM backstage_managed_teams`)).rowCount).toBe(1);
    expect((await testDb.pool.query(`SELECT 1 FROM backstage_team_members`)).rowCount).toBe(1);
  });
});
