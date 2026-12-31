/**
 * Integration test (real Postgres): what a 0.149.0 pod of a rolling update
 * reads in `system_health_checks.state_thresholds`. A record it cannot read
 * made it skip the check.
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
import { HealthCheckService } from "./service";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const CONFIG_ID = "00000000-0000-4000-8000-0000000000f1";

/** The stored record as 0.149.0 declares it: version 1 only, `healthy` required. */
const count = z.object({ minFailureCount: z.number().int().min(1) });
const recordOf0149 = z.object({
  version: z.literal(1),
  data: z.discriminatedUnion("mode", [
    z.object({
      mode: z.literal("consecutive"),
      healthy: z.object({ minSuccessCount: z.number().int().min(1) }),
      degraded: count,
      unhealthy: count,
    }),
    z.object({ mode: z.literal("window"), windowSize: z.number(), degraded: count, unhealthy: count }),
  ]),
});

describe.skipIf(!isIntegrationEnabled())("stored thresholds during a rolling update (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let service: HealthCheckService;
  const stored = async (systemId: string): Promise<unknown> => {
    const result = await testDb.pool.query(
      `SELECT state_thresholds FROM system_health_checks WHERE system_id = $1`,
      [systemId],
    );
    return result.rows[0]?.state_thresholds;
  };

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    service = new HealthCheckService(
      testDb.db,
      { getStrategy: () => undefined } as never,
      { getCollector: () => undefined } as never,
    );
    await testDb.pool.query(
      `INSERT INTO health_check_configurations (id, name, strategy_id, config, interval_seconds)
       VALUES ($1, 'API', 'healthcheck-http.http', '{}'::jsonb, 60)`,
      [CONFIG_ID],
    );
  });
  afterAll(async () => {
    await testDb.dispose();
  });

  it("saves thresholds in the form the old release reads", async () => {
    await service.associateSystem({
      systemId: "saved",
      configurationId: CONFIG_ID,
      stateThresholds: { mode: "consecutive", degraded: { minFailureCount: 2 }, unhealthy: { minFailureCount: 4 } },
    });
    expect(recordOf0149.safeParse(await stored("saved")).success).toBe(true);
    const [association] = await service.getSystemAssociations("saved");
    expect(association?.stateThresholds).toEqual({
      mode: "consecutive",
      degraded: { minFailureCount: 2 },
      unhealthy: { minFailureCount: 4 },
    });
  });

  it("migration 0032 takes version 2 rows back", async () => {
    const rows = {
      consecutive: { mode: "consecutive", degraded: { minFailureCount: 2 }, unhealthy: { minFailureCount: 5 } },
      window: { mode: "window", windowSize: 10, degraded: { minFailureCount: 3 }, unhealthy: { minFailureCount: 7 } },
    };
    for (const [systemId, data] of Object.entries(rows)) {
      await testDb.pool.query(
        `INSERT INTO system_health_checks (system_id, configuration_id, state_thresholds) VALUES ($1, $2, $3)`,
        [systemId, CONFIG_ID, JSON.stringify({ version: 2, data })],
      );
    }
    await testDb.pool.query(readFileSync(resolve(migrationsFolder, "0032_stored_thresholds_v1.sql"), "utf8"));

    expect(recordOf0149.parse(await stored("window")).data).toEqual({ ...rows.window, mode: "window" });
    expect(recordOf0149.parse(await stored("consecutive")).data).toMatchObject({
      ...rows.consecutive,
      healthy: { minSuccessCount: 1 },
    });
  });
});
