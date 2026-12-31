/**
 * Integration test (real Postgres): what a 0.149.0 pod of a rolling update
 * reads of the stored anomaly settings. A record it cannot read made it detect
 * with the defaults, so a check switched off alerted anyway.
 *
 * Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { AnomalyService } from "./service";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");

/** The stored record as 0.149.0 declares it: version 1, numeric sensitivity. */
const recordOf0149 = z.object({
  version: z.literal(1),
  data: z.looseObject({
    enabled: z.boolean().optional(),
    notify: z.boolean().optional(),
    sensitivity: z.number().optional(),
    fieldOverrides: z
      .record(z.string(), z.looseObject({ sensitivity: z.number().optional() }))
      .optional(),
  }),
});

const SAVED = "00000000-0000-4000-8000-0000000000a1";
const MIGRATED = "00000000-0000-4000-8000-0000000000a2";

const settings = {
  enabled: false,
  baselineWindow: "7d",
  notify: false,
  fieldOverrides: { latencyMs: { sensitivity: "very-low" as const, confirmationWindow: 4 }, up: { enabled: false } },
};
const oldForm = { latencyMs: { sensitivity: 2.5, confirmationWindow: 4 }, up: { enabled: false } };

describe.skipIf(!isIntegrationEnabled())("stored anomaly settings during a rolling update (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let service: AnomalyService;
  const stored = async (table: string, configurationId: string) => {
    const result = await testDb.pool.query(`SELECT config FROM ${table} WHERE configuration_id = $1`, [
      configurationId,
    ]);
    return recordOf0149.parse(result.rows[0]?.config).data;
  };

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    service = new AnomalyService(testDb.db);
  });
  afterAll(async () => {
    await testDb.dispose();
  });

  it("saves both kinds of settings in the form the old release reads", async () => {
    await service.updateAnomalyConfig(SAVED, settings);
    await service.updateAnomalyAssignmentConfig("sys", SAVED, { ...settings, sensitivity: "high" });

    expect(await stored("anomaly_configurations", SAVED)).toMatchObject({ notify: false, fieldOverrides: oldForm });
    expect(await stored("anomaly_assignments", SAVED)).toMatchObject({ sensitivity: 0.7, fieldOverrides: oldForm });
    expect((await service.getAnomalyConfig(SAVED)).data).toEqual(settings);
    expect((await service.getAnomalyAssignmentConfig("sys", SAVED))?.data.sensitivity).toBe("high");
  });

  it("migration 0011 takes version 2 rows back", async () => {
    const template = JSON.stringify({ version: 2, data: settings });
    const assignment = JSON.stringify({ version: 2, data: { ...settings, sensitivity: "minimal" } });
    await testDb.pool.query(
      `INSERT INTO anomaly_configurations (configuration_id, config) VALUES ($1, $2)`,
      [MIGRATED, template],
    );
    await testDb.pool.query(
      `INSERT INTO anomaly_assignments (system_id, configuration_id, config) VALUES ('sys', $1, $2)`,
      [MIGRATED, assignment],
    );
    const file = readFileSync(resolve(migrationsFolder, "0011_stored_settings_v1.sql"), "utf8");
    for (const statement of file.split("--> statement-breakpoint")) await testDb.pool.query(statement);

    expect(await stored("anomaly_configurations", MIGRATED)).toMatchObject({ enabled: false, fieldOverrides: oldForm });
    expect(await stored("anomaly_assignments", MIGRATED)).toMatchObject({ sensitivity: 3, fieldOverrides: oldForm });
  });
});
