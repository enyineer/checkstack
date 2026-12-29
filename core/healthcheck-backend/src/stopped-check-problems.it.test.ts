/**
 * Integration test (real Postgres): a check that stops running ends its open
 * problems, because no later run can. Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { setHealthProblemHandle, type HealthProblemHandle } from "./problem-reporter";
import * as schema from "./schema";
import { HealthCheckService } from "./service";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const CONFIG_ID = "00000000-0000-4000-8000-0000000000e2";
const key = { systemId: "sys-1", configurationId: CONFIG_ID };

describe.skipIf(!isIntegrationEnabled())("a check that stops running (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let service: HealthCheckService;
  const closed: Array<Parameters<HealthProblemHandle["closeForSubject"]>[0]> = [];

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    await testDb.pool.query(
      `INSERT INTO health_check_configurations (id, name, strategy_id, config, interval_seconds)
       VALUES ($1, 'API', 'healthcheck-http.http', '{}'::jsonb, 60)`,
      [CONFIG_ID],
    );
    service = new HealthCheckService(
      testDb.db,
      { getStrategy: () => undefined } as never,
      { getCollector: () => undefined } as never,
    );
    setHealthProblemHandle({
      report: async () => ({ problemId: null, href: null, state: null }),
      deleteForSubject: async () => 0,
      closeForSubject: async (args) => {
        closed.push(args);
        return 1;
      },
      findActive: async () => null,
      findActiveMany: async () => new Map(),
      dedupeKeyOf: () => "k",
    });
  });
  beforeEach(async () => {
    await service.associateSystem({ ...key, enabled: true });
    closed.length = 0;
  });
  afterAll(async () => {
    setHealthProblemHandle(undefined);
    await testDb.dispose();
  });

  it("closes the problems of a paused check on every system", async () => {
    await service.pauseConfiguration(CONFIG_ID);
    expect(closed).toEqual([
      { match: { configurationId: CONFIG_ID }, note: "The check was paused" },
    ]);
    closed.length = 0;
    await service.resumeConfiguration(CONFIG_ID);
    expect(closed).toEqual([]);
  });

  it("closes the problems of a disabled assignment, however it was disabled", async () => {
    const expected = [{ match: key, note: "The check was switched off for this system" }];
    await service.setAssignmentEnabled(key.systemId, key.configurationId, false);
    expect(closed).toEqual(expected);
    closed.length = 0;
    await service.setAssignmentEnabled(key.systemId, key.configurationId, true);
    expect(closed).toEqual([]);
    await service.associateSystem({ ...key, enabled: false });
    expect(closed).toEqual(expected);
  });
});
