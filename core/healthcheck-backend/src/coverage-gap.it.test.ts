/**
 * The "without checks" coverage gap against a REAL Postgres: a system counts
 * as covered by one ENABLED assignment, a disabled-only system does not, and
 * systems outside the asked set are never counted.
 *
 * Gated on CHECKSTACK_IT, like the other `*.it.test.ts` files.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { COVERAGE_QUERY_BATCH, createNoChecksCoverageGap, listSystemIdsWithoutChecks } from "./coverage-gap";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const CONFIG_ID = "00000000-0000-4000-8000-0000000000c1";
const OTHER_CONFIG_ID = "00000000-0000-4000-8000-0000000000c2";

describe.skipIf(!isIntegrationEnabled())("no-checks coverage gap (Postgres)", () => {
  let testDb: TestDb<typeof schema>;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    for (const [id, name] of [
      [CONFIG_ID, "HTTP"],
      [OTHER_CONFIG_ID, "TCP"],
    ] as const) {
      await testDb.pool.query(
        `INSERT INTO health_check_configurations (id, name, strategy_id, config, interval_seconds) VALUES ($1, $2, 'http', '{}'::jsonb, 60)`,
        [id, name],
      );
    }
    const assign = (systemId: string, configurationId: string, enabled: boolean) =>
      testDb.pool.query(
        `INSERT INTO system_health_checks (system_id, configuration_id, enabled) VALUES ($1, $2, $3)`,
        [systemId, configurationId, enabled],
      );
    await assign("covered", CONFIG_ID, true);
    await assign("covered-twice", CONFIG_ID, true);
    await assign("covered-twice", OTHER_CONFIG_ID, true);
    await assign("disabled-only", CONFIG_ID, false);
    await assign("mixed", CONFIG_ID, false);
    await assign("mixed", OTHER_CONFIG_ID, true);
    await assign("outside-scope", CONFIG_ID, true);
  });
  afterAll(async () => {
    await testDb?.dispose();
  });

  it("lists the systems without an enabled assignment, in input order", async () => {
    const missing = await listSystemIdsWithoutChecks({
      db: testDb.db,
      systemIds: ["bare", "covered", "disabled-only", "mixed", "covered-twice", "bare-2"],
    });
    expect(missing).toEqual(["bare", "disabled-only", "bare-2"]);
  });

  it("counts only the systems it was asked about", async () => {
    const gap = createNoChecksCoverageGap({ db: testDb.db });
    const result = await gap.describe({
      systemIds: ["bare", "covered"],
      principal: { type: "service", pluginId: "triage" },
    });
    expect(result).toEqual({ systemIds: ["bare"] });
    const none = await gap.describe({
      systemIds: ["covered", "outside-scope"],
      principal: { type: "service", pluginId: "triage" },
    });
    expect(none.systemIds).toEqual([]);
  });

  it("answers an empty scope with nothing and handles more systems than one batch", async () => {
    expect(await listSystemIdsWithoutChecks({ db: testDb.db, systemIds: [] })).toEqual([]);
    const many = Array.from({ length: COVERAGE_QUERY_BATCH + 10 }, (_, i) => `bulk-${i}`);
    const missing = await listSystemIdsWithoutChecks({ db: testDb.db, systemIds: [...many, "covered"] });
    expect(missing).toHaveLength(many.length);
  });
});
