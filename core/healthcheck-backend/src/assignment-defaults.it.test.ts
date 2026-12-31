/**
 * Integration test (real Postgres) of check-level assignment defaults:
 *
 * - MIGRATION `0027_little_sinister_six` on an ALREADY-POPULATED database
 *   (migrated to 0026 first): an existing assignment inherits exactly the
 *   settings whose stored value already meant "the platform default"; every
 *   other stored value stays an explicit override and no effective value
 *   changes.
 * - SERVICE: associate / create-and-assign inherit what they do not name,
 *   explicit values override, a defaults change rewrites only inheriting
 *   rows (and reports them), a retention reset returns to the default.
 *
 * Gated behind `CHECKSTACK_IT=1`; see `core/test-utils-backend/src/with-test-db.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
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
import { HealthCheckService } from "./service";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");

const JournalSchema = z.object({
  entries: z.array(z.object({ idx: z.number(), tag: z.string() }).passthrough()),
}).passthrough();

const journal = JournalSchema.parse(
  JSON.parse(readFileSync(join(migrationsFolder, "meta", "_journal.json"), "utf8")),
);
const PREVIOUS_TAG = "0026_abnormal_tag";
const MIGRATION_TAG = "0027_little_sinister_six";

/** A copy of the migrations folder whose journal ends at `lastTag`. */
function folderUpTo(lastTag: string): string {
  const dir = mkdtempSync(join(tmpdir(), "hc-defaults-"));
  cpSync(migrationsFolder, dir, { recursive: true });
  const cut = journal.entries.findIndex((entry) => entry.tag === lastTag);
  if (cut === -1) throw new Error(`no migration ${lastTag}`);
  writeFileSync(
    join(dir, "meta", "_journal.json"),
    JSON.stringify({ ...journal, entries: journal.entries.slice(0, cut + 1) }, null, 2),
  );
  return dir;
}

const CONFIG_ID = "00000000-0000-4000-8000-0000000000d1";
const thresholds = {
  version: 2,
  data: { mode: "consecutive", degraded: { minFailureCount: 1 }, unhealthy: { minFailureCount: 3 } },
};

function newService(db: TestDb<typeof schema>["db"]) {
  return new HealthCheckService(
    db,
    { getStrategy: () => undefined } as never,
    { getCollector: () => undefined } as never,
  );
}

describe.skipIf(!isIntegrationEnabled())("check-level assignment defaults (real Postgres)", () => {
  describe(`migration ${MIGRATION_TAG} on a populated database`, () => {
    let previous: TestDb<typeof schema>;
    let current: TestDb<typeof schema>;
    let partialFolder: string;
    const schemaName = `it_hc_defaults_${crypto.randomUUID().replaceAll("-", "")}`;
    const before = new Map<string, Record<string, unknown>>();

    beforeAll(async () => {
      expect(journal.entries.map((entry) => entry.tag)).toContain(MIGRATION_TAG);
      partialFolder = folderUpTo(PREVIOUS_TAG);
      previous = await withTestDb({ schema, migrationsFolder: partialFolder, schemaName });
      await previous.pool.query(
        `INSERT INTO health_check_configurations (id, name, strategy_id, config, interval_seconds)
         VALUES ($1, 'API', 'healthcheck-http.http', '{}'::jsonb, 60)`,
        [CONFIG_ID],
      );
      // sys-default: every value is the platform default.
      await previous.pool.query(
        `INSERT INTO system_health_checks (system_id, configuration_id) VALUES ('sys-default', $1)`,
        [CONFIG_ID],
      );
      // sys-custom: every value is an explicit choice.
      await previous.pool.query(
        `INSERT INTO system_health_checks
           (system_id, configuration_id, state_thresholds, recovery_seconds, retention_config,
            satellite_ids, environment_ids, include_local, notification_policy)
         VALUES ('sys-custom', $1, $2::jsonb, 900,
            '{"rawRetentionDays":3,"hourlyRetentionDays":14,"dailyRetentionDays":90}'::jsonb,
            '["sat-a"]'::jsonb, '[]'::jsonb, false, '{"suppressDeEscalations":true}'::jsonb)`,
        [CONFIG_ID, JSON.stringify(thresholds)],
      );
      // sys-mixed: empty satellites but the core is off (an override), no
      // satellites + core on would inherit; JSON null thresholds inherit.
      await previous.pool.query(
        `INSERT INTO system_health_checks
           (system_id, configuration_id, state_thresholds, satellite_ids, include_local, environment_ids)
         VALUES ('sys-mixed', $1, 'null'::jsonb, '[]'::jsonb, false, '["env-1"]'::jsonb)`,
        [CONFIG_ID],
      );
      // sys-nosat: an empty satellite list with the core on is the default.
      await previous.pool.query(
        `INSERT INTO system_health_checks (system_id, configuration_id, satellite_ids, recovery_seconds)
         VALUES ('sys-nosat', $1, '[]'::jsonb, 120)`,
        [CONFIG_ID],
      );
      const { rows } = await previous.pool.query<Record<string, unknown>>(
        `SELECT * FROM system_health_checks ORDER BY system_id`,
      );
      for (const row of rows) before.set(String(row.system_id), row);
      // Migrate the SAME schema with the full folder: only the new migrations run.
      current = await withTestDb({ schema, migrationsFolder, schemaName });
    });

    afterAll(async () => {
      await current?.dispose();
      await previous?.pool.end();
      if (partialFolder) rmSync(partialFolder, { recursive: true, force: true });
    });

    /** 0032 stores thresholds in the form the previous release reads: same rules, version 1. */
    function storedAsV1(row: Record<string, unknown>): Record<string, unknown> {
      const stored = z
        .object({ version: z.literal(2), data: z.looseObject({ mode: z.string() }) })
        .safeParse(row.state_thresholds);
      if (!stored.success) return row;
      const { data } = stored.data;
      const healthy = data.mode === "consecutive" ? { healthy: { minSuccessCount: 1 } } : {};
      return { ...row, state_thresholds: { version: 1, data: { ...data, ...healthy } } };
    }

    async function inherited(systemId: string): Promise<unknown> {
      const { rows } = await current.pool.query<{ inherited_fields: unknown }>(
        `SELECT inherited_fields FROM system_health_checks WHERE system_id = $1`,
        [systemId],
      );
      return rows[0]?.inherited_fields;
    }

    it("an all-default assignment inherits every setting", async () => {
      expect(await inherited("sys-default")).toEqual([
        "thresholds",
        "recovery",
        "locations",
        "environments",
        "notifications",
        "retention",
      ]);
    });

    it("explicit values stay overrides", async () => {
      expect(await inherited("sys-custom")).toEqual([]);
      expect(await inherited("sys-mixed")).toEqual(["thresholds", "recovery", "notifications", "retention"]);
      expect(await inherited("sys-nosat")).toEqual([
        "thresholds",
        "locations",
        "environments",
        "notifications",
        "retention",
      ]);
    });

    it("changes no effective value and leaves checks without defaults", async () => {
      const { rows } = await current.pool.query<Record<string, unknown>>(
        `SELECT * FROM system_health_checks ORDER BY system_id`,
      );
      for (const row of rows) {
        const { inherited_fields: _added, ...rest } = row;
        expect(rest).toEqual(storedAsV1(before.get(String(row.system_id)) ?? {}));
      }
      const config = await current.pool.query<{ assignment_defaults: unknown }>(
        `SELECT assignment_defaults FROM health_check_configurations WHERE id = $1`,
        [CONFIG_ID],
      );
      expect(config.rows[0]?.assignment_defaults).toBeNull();
    });
  });

  describe("service", () => {
    let testDb: TestDb<typeof schema>;
    let service: HealthCheckService;
    let configurationId: string;

    const strict = {
      mode: "consecutive" as const,
      degraded: { minFailureCount: 1 },
      unhealthy: { minFailureCount: 3 },
    };
    const lenient = {
      mode: "consecutive" as const,
      degraded: { minFailureCount: 4 },
      unhealthy: { minFailureCount: 8 },
    };
    const retention = { rawRetentionDays: 3, hourlyRetentionDays: 14, dailyRetentionDays: 90 };

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      service = newService(testDb.db);
      const created = await service.createConfiguration({
        name: "API",
        strategyId: "healthcheck-http.http",
        config: {},
        intervalSeconds: 60,
        assignmentDefaults: { stateThresholds: strict, recoverySeconds: 300 },
      });
      configurationId = created.id;
      expect(created.assignmentDefaults).toEqual({ stateThresholds: strict, recoverySeconds: 300 });
    });

    afterAll(async () => {
      await testDb?.dispose();
    });

    const rowOf = async (systemId: string) =>
      (await service.getConfigurationAssignments(configurationId)).find(
        (row) => row.systemId === systemId,
      );

    it("an assignment that names nothing inherits the defaults", async () => {
      await service.associateSystem({ systemId: "sys-inherit", configurationId });
      const row = await rowOf("sys-inherit");
      expect(row?.stateThresholds).toEqual(strict);
      expect(row?.recoverySeconds).toBe(300);
      expect(row?.inheritedFields).toEqual([
        "thresholds",
        "recovery",
        "locations",
        "environments",
        "notifications",
        "retention",
      ]);
      expect(row?.retentionConfig).toBeNull();
    });

    it("an explicit value is an override", async () => {
      await service.associateSystem({
        systemId: "sys-override",
        configurationId,
        stateThresholds: lenient,
      });
      const row = await rowOf("sys-override");
      expect(row?.stateThresholds).toEqual(lenient);
      expect(row?.recoverySeconds).toBe(300);
      expect(row?.inheritedFields).not.toContain("thresholds");
    });

    it("a defaults change rewrites only the inheriting rows and reports them", async () => {
      const result = await service.updateConfigurationDetailed(configurationId, {
        assignmentDefaults: { stateThresholds: lenient, recoverySeconds: 600 },
      });
      expect(result?.configuration.assignmentDefaults).toEqual({
        stateThresholds: lenient,
        recoverySeconds: 600,
      });
      expect(
        result?.propagation.rewrites.map((r) => [r.systemId, r.changedFields]).toSorted(),
      ).toEqual([
        ["sys-inherit", ["thresholds", "recovery"]],
        ["sys-override", ["recovery"]],
      ]);
      expect((await rowOf("sys-inherit"))?.stateThresholds).toEqual(lenient);
      expect((await rowOf("sys-inherit"))?.recoverySeconds).toBe(600);
      // The override keeps its own thresholds.
      expect((await rowOf("sys-override"))?.stateThresholds).toEqual(lenient);
    });

    it("an update without assignmentDefaults rewrites nothing", async () => {
      const result = await service.updateConfigurationDetailed(configurationId, { name: "API 2" });
      expect(result?.propagation.rewrites).toEqual([]);
      expect(result?.configuration.assignmentDefaults?.recoverySeconds).toBe(600);
    });

    it("a retention value overrides; null returns to the check's default", async () => {
      await service.updateRetentionConfig("sys-inherit", configurationId, retention);
      let row = await rowOf("sys-inherit");
      expect(row?.retentionConfig).toEqual(retention);
      expect(row?.inheritedFields).not.toContain("retention");

      await service.updateConfigurationDetailed(configurationId, {
        assignmentDefaults: {
          stateThresholds: lenient,
          recoverySeconds: 600,
          retentionConfig: { rawRetentionDays: 10, hourlyRetentionDays: 40, dailyRetentionDays: 400 },
        },
      });
      // Still the override.
      expect((await rowOf("sys-inherit"))?.retentionConfig).toEqual(retention);

      await service.updateRetentionConfig("sys-inherit", configurationId, null);
      row = await rowOf("sys-inherit");
      expect(row?.retentionConfig).toEqual({
        rawRetentionDays: 10,
        hourlyRetentionDays: 40,
        dailyRetentionDays: 400,
      });
      expect(row?.inheritedFields).toContain("retention");
    });

    it("clearing the defaults returns inheriting rows to the platform values", async () => {
      await service.updateConfigurationDetailed(configurationId, { assignmentDefaults: {} });
      const configuration = await service.getConfiguration(configurationId);
      expect(configuration?.assignmentDefaults).toBeUndefined();
      const row = await rowOf("sys-inherit");
      expect(row?.stateThresholds).toBeUndefined();
      expect(row?.recoverySeconds).toBeNull();
      expect(row?.retentionConfig).toBeNull();
      // The override is untouched.
      expect((await rowOf("sys-override"))?.stateThresholds).toEqual(lenient);
    });

    it("createAndAssign inherits the new check's defaults; inherit picks exactly", async () => {
      const created = await service.createAndAssign({
        configuration: {
          name: "DB",
          strategyId: "healthcheck-postgres.postgres",
          config: {},
          intervalSeconds: 60,
          assignmentDefaults: { recoverySeconds: 120, includeLocal: false, satelliteIds: ["sat-1"] },
        },
        systemId: "sys-new",
        recoverySeconds: 900,
        inherit: ["locations"],
      });
      const [row] = await service.getConfigurationAssignments(created.id);
      expect(row?.inheritedFields).toEqual(["locations"]);
      expect(row?.recoverySeconds).toBe(900);
      expect(row?.includeLocal).toBe(false);
      expect(row?.satelliteIds).toEqual(["sat-1"]);
    });
  });
});
