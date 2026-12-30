/**
 * What roles and teams were granted on a plugin survives its rename, against a
 * real Postgres. Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { carryOverRenamedPluginAccess } from "./renamed-plugins";
import * as schema from "./schema";

// Real migrations on a busy machine take longer than the default 5 s.
setDefaultTimeout(60_000);

const migrationsFolder = resolve(import.meta.dir, "..", "drizzle");

describe.skipIf(!isIntegrationEnabled())("access of a renamed plugin (Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  const query = async (sql: string) => (await testDb.pool.query(sql)).rows as Record<string, unknown>[];

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    await testDb.pool.query(`
      INSERT INTO role (id, name) VALUES ('ops', 'Ops'), ('guests', 'Guests') ON CONFLICT DO NOTHING;
      INSERT INTO access_rule (id, description) VALUES
        ('old-widgets.widget.manage', 'Manage'), ('old-widgets.widget.read', 'Read'),
        ('new-widgets.widget.read', 'Read'), ('old-widgets-extra.thing.read', 'Another plugin');
      INSERT INTO role_access_rule (role_id, access_rule_id) VALUES
        ('ops', 'old-widgets.widget.manage'), ('ops', 'old-widgets.widget.read'),
        ('ops', 'new-widgets.widget.read'), ('ops', 'old-widgets-extra.thing.read');
      INSERT INTO disabled_public_default_access_rule (access_rule_id, disabled_at)
        VALUES ('old-widgets.widget.read', now());
      INSERT INTO role_capability (role_id, capability_id, effect) VALUES
        ('ops', 'old-widgets.edit', 'add'), ('guests', 'old-widgets.view', 'remove');
      INSERT INTO relation_tuple (object_type, object_id, relation, subject_type, subject_id) VALUES
        ('old-widgets.widget', 'w1', 'owner', 'team', 'team-1'),
        ('old-widgets.widget', 'w2', 'owner', 'team', 'team-1'),
        ('new-widgets.widget', 'w2', 'owner', 'team', 'team-2'),
        ('old-widgets.widget', '*', 'creator', 'team', 'team-1');`);
  });
  afterAll(async () => testDb?.dispose());

  it("keeps the note that a grant was replaced, so it is not handed out again", async () => {
    await testDb.pool.query(`
      INSERT INTO access_rule (id, description) VALUES ('old-gears.gear.read', 'Read');
      INSERT INTO role_access_rule (role_id, access_rule_id, superseded)
        VALUES ('guests', 'old-gears.gear.read', true);`);
    await carryOverRenamedPluginAccess({
      database: testDb.db,
      renamed: [{ pluginId: "new-gears", previousPluginIds: ["old-gears"] }],
      logger: { info: () => {} },
    });
    expect(
      await query(
        "SELECT access_rule_id AS id, superseded FROM role_access_rule WHERE role_id = 'guests' AND access_rule_id LIKE '%gear%'",
      ),
    ).toEqual([{ id: "new-gears.gear.read", superseded: true }]);
  });

  it("moves rules, capabilities, disabled defaults and team grants, once", async () => {
    const lines: string[] = [];
    const run = () =>
      carryOverRenamedPluginAccess({
        database: testDb.db,
        renamed: [{ pluginId: "new-widgets", previousPluginIds: ["old-widgets"] }],
        logger: { info: (message) => void lines.push(message) },
      });
    expect(await run()).toBeGreaterThan(0);

    expect(
      (await query("SELECT access_rule_id AS id FROM role_access_rule WHERE role_id = 'ops' ORDER BY 1")).map((row) => row.id),
    ).toEqual([
      "new-widgets.widget.manage",
      "new-widgets.widget.read",
      // Another plugin whose id merely starts the same.
      "old-widgets-extra.thing.read",
    ]);
    expect(await query("SELECT access_rule_id FROM disabled_public_default_access_rule WHERE access_rule_id LIKE '%widgets.%'")).toEqual([
      { access_rule_id: "new-widgets.widget.read" },
    ]);
    expect(
      await query("SELECT role_id, capability_id, effect FROM role_capability WHERE capability_id LIKE '%widgets%' ORDER BY 1"),
    ).toEqual([
      { role_id: "guests", capability_id: "new-widgets.view", effect: "remove" },
      { role_id: "ops", capability_id: "new-widgets.edit", effect: "add" },
    ]);
    expect(
      await query("SELECT object_type, object_id, subject_id FROM relation_tuple ORDER BY 1, 2, 3"),
    ).toEqual([
      { object_type: "new-widgets.widget", object_id: "*", subject_id: "team-1" },
      { object_type: "new-widgets.widget", object_id: "w1", subject_id: "team-1" },
      { object_type: "new-widgets.widget", object_id: "w2", subject_id: "team-2" },
      // An object has ONE owning team: the grant that has no place is not lost.
      { object_type: "old-widgets.widget", object_id: "w2", subject_id: "team-1" },
    ]);

    lines.length = 0;
    expect(await run()).toBe(0);
    expect(lines).toEqual([]);
  });
});
