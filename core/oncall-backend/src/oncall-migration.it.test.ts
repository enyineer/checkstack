/**
 * Integration test (real Postgres) for the on-call data migration.
 *
 * Until on-call existed, the catalog treated a user contact whose label matched
 * "on call" as the system's on-call person. The first oncall migration turns
 * those contacts into a native schedule, a one-level escalation policy and a
 * system attachment. "Data never breaks": this verifies it on a POPULATED
 * database, with the catalog's REAL migrations applied to the `plugin_catalog`
 * schema the migration reads, then the oncall chain on top; and on a FRESH
 * database (no catalog table at all), where it must be a no-op.
 *
 * The catalog schema name is fixed (`plugin_catalog`), so each test database is
 * its own throwaway Postgres database and never touches a shared one.
 *
 * Gated behind CHECKSTACK_IT=1 like every `*.it.test.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import {
  computeScheduleSegments,
  segmentsToShifts,
  shiftsAt,
} from "@checkstack/oncall-common";
import * as schema from "./schema";
import { OncallService } from "./service";

const here = dirname(fileURLToPath(import.meta.url));
const oncallMigrations = resolve(here, "..", "drizzle");
const catalogMigrations = resolve(
  here,
  "..",
  "..",
  "catalog-backend",
  "drizzle",
);

const baseUrl =
  process.env.CHECKSTACK_IT_PG_URL ??
  "postgres://checkstack:checkstack@localhost:5432/checkstack";

function urlFor({ database }: { database: string }): string {
  const url = new URL(baseUrl);
  url.pathname = `/${database}`;
  return url.toString();
}

describe.skipIf(!isIntegrationEnabled())("on-call data migration", () => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const populatedDb = `oncall_mig_pop_${suffix}`;
  const freshDb = `oncall_mig_fresh_${suffix}`;
  /** Any connection on the base database: CREATE / DROP DATABASE run through it. */
  let admin: TestDb<typeof schema>;
  let catalog: TestDb<Record<string, never>>;
  let populated: TestDb<typeof schema>;
  let fresh: TestDb<typeof schema>;

  beforeAll(async () => {
    admin = await withTestDb({ schema, migrationsFolder: oncallMigrations });
    await admin.pool.query(`CREATE DATABASE "${populatedDb}"`);
    await admin.pool.query(`CREATE DATABASE "${freshDb}"`);

    // The catalog as it is today, with real data, BEFORE oncall's chain runs.
    catalog = await withTestDb({
      schema: {},
      migrationsFolder: catalogMigrations,
      connectionString: urlFor({ database: populatedDb }),
      schemaName: "plugin_catalog",
    });
    await catalog.pool.query(`
      INSERT INTO systems (id, name) VALUES
        ('sys-checkout', 'checkout'),
        ('sys-search', 'search'),
        ('sys-edge', 'edge'),
        ('sys-ledger', 'ledger')
    `);
    await catalog.pool.query(`
      INSERT INTO system_contacts (id, system_id, type, user_id, email, label, created_at) VALUES
        ('c1', 'sys-checkout', 'user', 'user-1', NULL, 'On-Call', '2026-01-01T10:00:00Z'),
        ('c2', 'sys-checkout', 'user', 'user-2', NULL, 'Primary on call', '2026-01-01T11:00:00Z'),
        ('c3', 'sys-checkout', 'user', 'user-3', NULL, 'Team Lead', '2026-01-01T12:00:00Z'),
        ('c4', 'sys-checkout', 'mailbox', NULL, 'oncall@example.test', 'on call', '2026-01-01T13:00:00Z'),
        ('c5', 'sys-search', 'user', 'user-1', NULL, 'oncall', '2026-01-02T10:00:00Z'),
        ('c6', 'sys-edge', 'user', 'user-4', NULL, 'Team Lead', '2026-01-03T10:00:00Z'),
        ('c7', 'sys-ledger', 'user', 'user-5', NULL, NULL, '2026-01-04T10:00:00Z')
    `);

    populated = await withTestDb({
      schema,
      migrationsFolder: oncallMigrations,
      connectionString: urlFor({ database: populatedDb }),
    });
    fresh = await withTestDb({
      schema,
      migrationsFolder: oncallMigrations,
      connectionString: urlFor({ database: freshDb }),
    });
  });

  afterAll(async () => {
    await populated?.dispose();
    await catalog?.dispose();
    await fresh?.dispose();
    await admin?.pool.query(
      `DROP DATABASE IF EXISTS "${populatedDb}" WITH (FORCE)`,
    );
    await admin?.pool.query(
      `DROP DATABASE IF EXISTS "${freshDb}" WITH (FORCE)`,
    );
    await admin?.dispose();
  });

  it("creates one native schedule per system that had an on-call user contact", async () => {
    const { rows } = await populated.pool.query<{
      name: string;
      provider_id: string;
      time_zone: string;
    }>(`SELECT name, provider_id, time_zone FROM schedules ORDER BY name`);
    expect(rows).toEqual([
      {
        name: "checkout on-call",
        provider_id: "oncall.native",
        time_zone: "UTC",
      },
      {
        name: "search on-call",
        provider_id: "oncall.native",
        time_zone: "UTC",
      },
    ]);
  });

  it("puts exactly the labelled USER contacts into one always-on layer, in contact order", async () => {
    const { rows } = await populated.pool.query<{
      schedule: string;
      simultaneous: boolean;
      user_id: string;
      position: number;
    }>(`
      SELECT s.name AS schedule, l.simultaneous, p.user_id, p.position
      FROM schedules s
      JOIN schedule_layers l ON l.schedule_id = s.id
      JOIN layer_participants p ON p.layer_id = l.id
      ORDER BY s.name, p.position
    `);
    expect(rows.map((r) => `${r.schedule}:${r.position}:${r.user_id}`)).toEqual(
      [
        "checkout on-call:0:user-1",
        "checkout on-call:1:user-2",
        "search on-call:0:user-1",
      ],
    );
    // The label made EVERY labelled contact on call at once.
    expect(rows.every((r) => r.simultaneous)).toBe(true);
    const layers = await populated.pool.query(`SELECT 1 FROM schedule_layers`);
    expect(layers.rowCount).toBe(2);
  });

  it("adds a one-level policy and attaches both to the system", async () => {
    const { rows } = await populated.pool.query<{
      target_id: string;
      policy: string;
      levels: number;
      timeout: number;
      kind: string;
      schedule_name: string;
    }>(`
      SELECT a.target_id, p.name AS policy, count(DISTINCT lv.id)::int AS levels,
             max(lv.timeout_minutes) AS timeout, t.kind, s.name AS schedule_name
      FROM attachments a
      JOIN schedules s ON s.id = a.schedule_id
      JOIN escalation_policies p ON p.id = a.policy_id
      JOIN escalation_levels lv ON lv.policy_id = p.id
      JOIN escalation_level_targets t ON t.level_id = lv.id AND t.target_id = s.id
      WHERE a.target_kind = 'system'
      GROUP BY a.target_id, p.name, t.kind, s.name
      ORDER BY a.target_id
    `);
    expect(rows).toEqual([
      {
        target_id: "sys-checkout",
        policy: "checkout escalation",
        levels: 1,
        timeout: 15,
        kind: "schedule",
        schedule_name: "checkout on-call",
      },
      {
        target_id: "sys-search",
        policy: "search escalation",
        levels: 1,
        timeout: 15,
        kind: "schedule",
        schedule_name: "search on-call",
      },
    ]);
  });

  it("leaves the systems without an on-call contact alone and the source contacts untouched", async () => {
    const attached = await populated.pool.query(
      `SELECT target_id FROM attachments WHERE target_id IN ('sys-edge', 'sys-ledger')`,
    );
    expect(attached.rowCount).toBe(0);
    const contacts = await catalog.pool.query(
      `SELECT count(*)::int AS n FROM system_contacts`,
    );
    expect(contacts.rows[0].n).toBe(7);
  });

  it("the migrated schedule resolves to the same people the label named", async () => {
    const service = new OncallService(populated.db);
    const rows = await service.listAttachmentsForTargets({
      targets: [{ kind: "system", id: "sys-checkout" }],
    });
    expect(rows).toHaveLength(1);
    const at = new Date("2026-06-15T12:00:00Z");
    const to = new Date(at.getTime() + 3_600_000);
    const data = (
      await service.loadNativeData({
        schedules: [{ id: rows[0]!.scheduleId, timeZone: "UTC" }],
        from: at,
        to,
      })
    ).get(rows[0]!.scheduleId);
    const { final } = computeScheduleSegments({
      layers: data!.layers,
      overrides: data!.overrides,
      timeZone: "UTC",
      from: at,
      to,
    });
    const onCall = shiftsAt({
      shifts: segmentsToShifts({ segments: final }),
      at,
    })
      .map((s) => s.userId)
      .toSorted();
    expect(onCall).toEqual(["user-1", "user-2"]);
  });

  it("is a no-op on a fresh database that has no catalog tables", async () => {
    const { rows } = await fresh.pool.query<{ n: number }>(`
      SELECT (SELECT count(*) FROM schedules)::int
           + (SELECT count(*) FROM attachments)::int
           + (SELECT count(*) FROM escalation_policies)::int AS n
    `);
    expect(rows[0]!.n).toBe(0);
  });
});
