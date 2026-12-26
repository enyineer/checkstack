/**
 * The team sync against a real Postgres (the IT lane, `CHECKSTACK_IT=1`): the
 * unique binding of a group to one team, the migration that de-duplicates what
 * earlier releases created, and concurrent applies from several pods, serialized
 * by the real advisory lock. The auth plugin is an in-memory fake (its team
 * table belongs to another plugin).
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createAdvisoryLockService } from "@checkstack/backend-api/host";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import type { BackstageGroupEntity } from "@checkstack/backstage-common";

import * as schema from "./schema";
import {
  applyTeamSync,
  previewTeamSync,
  type TeamSyncAuthPort,
  type TeamSyncCatalogPort,
  type TeamSyncLockPort,
} from "./team-sync";
import { createBackstageTeamSyncStore } from "./team-sync-store";

const GROUPS: BackstageGroupEntity[] = ["payments", "platform", "storefront"].map(
  (name) => ({
    kind: "Group",
    metadata: { name, namespace: "default", title: name[0]!.toUpperCase() + name.slice(1) },
    spec: { members: ["jane"] },
  }),
);

const catalog: TeamSyncCatalogPort = {
  async listGroups() {
    return GROUPS;
  },
  async resolveUserIds() {
    return new Map([["user:default/jane", "u-jane"]]);
  },
};

/** One shared "auth plugin": every pod talks to the same teams. */
function sharedAuth(): { auth: TeamSyncAuthPort; teams: Map<string, string> } {
  const teams = new Map<string, string>();
  const members = new Map<string, Set<string>>();
  let n = 0;
  const auth: TeamSyncAuthPort = {
    async listTeams() {
      return [...teams].map(([id, name]) => ({ id, name }));
    },
    async getTeamMembers(teamId) {
      return [...(members.get(teamId) ?? [])];
    },
    async createTeam({ name }) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      n += 1;
      const id = `team-${n}`;
      teams.set(id, name);
      members.set(id, new Set());
      return id;
    },
    async addUserToTeam({ teamId, userId }) {
      members.get(teamId)?.add(userId);
    },
    async removeUserFromTeam({ teamId, userId }) {
      members.get(teamId)?.delete(userId);
    },
  };
  return { auth, teams };
}

describe.skipIf(!isIntegrationEnabled())("team sync (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  beforeAll(async () => {
    testDb = await withTestDb({
      schema,
      migrationsFolder: path.resolve(import.meta.dir, "..", "drizzle"),
    });
  });
  afterAll(async () => {
    await testDb.dispose();
  });

  it("concurrent applies from several pods create each team exactly once", async () => {
    const { auth, teams } = sharedAuth();
    const pods = [0, 1, 2, 3].map(() => {
      const pool = testDb.openPool();
      const lockPool = testDb.openPool({ max: 4 });
      const advisory = createAdvisoryLockService(lockPool.pool);
      const lock: TeamSyncLockPort = {
        withLock: ({ key, fn }) => advisory.withXactLock({ key, fn }),
      };
      return { store: createBackstageTeamSyncStore({ db: pool.db }), lock };
    });
    const plans = await Promise.all(
      pods.map(({ store }) =>
        previewTeamSync({
          store,
          auth,
          catalog,
          providerId: "prov-concurrent",
          options: { createTeamPerGroup: true },
        }),
      ),
    );
    const applied = await Promise.allSettled(
      pods.map(({ store, lock }, index) =>
        applyTeamSync({
          previewId: plans[index]!.previewId,
          store,
          auth,
          catalog,
          lock,
          providerId: "prov-concurrent",
          loadOptions: async () => ({ createTeamPerGroup: true }),
        }),
      ),
    );
    // One wins, the others learn that their preview is out of date.
    expect(applied.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect([...teams.values()].toSorted()).toEqual(["Payments", "Platform", "Storefront"]);
    const rows = await pods[0]!.store.listManaged("prov-concurrent");
    expect(rows).toHaveLength(3);

    // A later run is a no-op for teams.
    const again = await previewTeamSync({
      store: pods[1]!.store,
      auth,
      catalog,
      providerId: "prov-concurrent",
      options: { createTeamPerGroup: true },
    });
    const result = await applyTeamSync({
      previewId: again.previewId,
      store: pods[1]!.store,
      auth,
      catalog,
      loadOptions: async () => ({ createTeamPerGroup: true }),
      lock: pods[1]!.lock,
      providerId: "prov-concurrent",
    });
    expect(result.created).toBe(0);
    expect(teams.size).toBe(3);
  });

  it("the database refuses a second team bound to one group", async () => {
    const insert = (teamId: string) =>
      testDb.pool.query(
        `INSERT INTO backstage_managed_teams (team_id, provider_id, group_ref, team_name) VALUES ($1, 'p-unique', 'group:default/x', 'X')`,
        [teamId],
      );
    await insert("a");
    await expect(insert("b")).rejects.toThrow();
  });

  it("the migration keeps the oldest binding per group and drops the redundant rows", async () => {
    const sqlText = readFileSync(
      path.resolve(import.meta.dir, "..", "drizzle", "0003_ambiguous_the_spike.sql"),
      "utf8",
    );
    const statements = sqlText
      .split("--> statement-breakpoint")
      .map((statement) => statement.trim())
      .filter(Boolean);
    const { pool } = testDb;
    await pool.query(`DROP INDEX backstage_managed_teams_group_unique`);
    await pool.query(`DELETE FROM backstage_managed_teams`);
    await pool.query(`DELETE FROM backstage_team_members`);
    await pool.query(`
      INSERT INTO backstage_managed_teams (team_id, provider_id, group_ref, team_name, managed_at) VALUES
        ('old', 'p-dup', 'group:default/platform', 'Platform', now() - interval '2 hours'),
        ('dup1', 'p-dup', 'group:default/platform', 'Platform', now() - interval '1 hour'),
        ('dup2', 'p-dup', 'group:default/platform', 'Platform', now()),
        ('other', 'p-dup', 'group:default/payments', 'Payments', now())`);
    await pool.query(
      `INSERT INTO backstage_team_members (team_id, user_id) VALUES ('old','u1'),('dup1','u1')`,
    );
    for (const statement of statements) await pool.query(statement);
    const remaining = await pool.query<{ team_id: string }>(
      `SELECT team_id FROM backstage_managed_teams ORDER BY team_id`,
    );
    expect(remaining.rows.map((row) => row.team_id)).toEqual(["old", "other"]);
    const members = await pool.query<{ team_id: string }>(
      `SELECT team_id FROM backstage_team_members`,
    );
    expect(members.rows.map((row) => row.team_id)).toEqual(["old"]);
  });
});
