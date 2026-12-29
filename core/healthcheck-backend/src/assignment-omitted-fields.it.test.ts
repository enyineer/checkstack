/**
 * Integration test (real Postgres): changing one setting of an assignment
 * leaves every setting the caller did not send as it was stored.
 *
 * Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { HealthCheckService } from "./service";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const CONFIG_ID = "00000000-0000-4000-8000-0000000000e1";

describe.skipIf(!isIntegrationEnabled())("associateSystem keeps omitted fields (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    await testDb.pool.query(
      `INSERT INTO health_check_configurations (id, name, strategy_id, config, interval_seconds)
       VALUES ($1, 'API', 'healthcheck-http.http', '{}'::jsonb, 60)`,
      [CONFIG_ID],
    );
  });
  afterAll(async () => {
    await testDb.dispose();
  });

  it("a paused, satellite-only assignment stays so when only its recovery time changes", async () => {
    const service = new HealthCheckService(
      testDb.db,
      { getStrategy: () => undefined } as never,
      { getCollector: () => undefined } as never,
    );
    const key = { systemId: "sys-1", configurationId: CONFIG_ID };
    await service.associateSystem({
      ...key,
      enabled: false,
      includeLocal: false,
      satelliteIds: ["sat-1"],
      satelliteEnvironmentIds: { "sat-1": ["env-1"] },
      environmentIds: ["env-1"],
    });
    expect(await service.associateSystem({ ...key, recoverySeconds: 120 })).toEqual({ enabled: false });

    const [bySystem] = await service.getSystemAssociations("sys-1");
    const [byCheck] = await service.getConfigurationAssignments(CONFIG_ID);
    const stored = {
      enabled: false,
      includeLocal: false,
      satelliteIds: ["sat-1"],
      satelliteEnvironmentIds: { "sat-1": ["env-1"] },
      environmentIds: ["env-1"],
      recoverySeconds: 120,
    };
    expect(bySystem).toMatchObject(stored);
    expect(byCheck).toMatchObject(stored);
  });
});
