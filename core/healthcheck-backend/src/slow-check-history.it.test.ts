/**
 * Integration test (real Postgres): the history the slow-check classifier reads
 * carries the shortened timeout a failed probe had, and only runs of the core.
 *
 * Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { fetchRecentRunsForSlice } from "./queue-executor";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const CONFIG_ID = "00000000-0000-4000-8000-0000000000f2";

describe.skipIf(!isIntegrationEnabled())("slow-check history (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    await testDb.db.insert(schema.healthCheckConfigurations).values({
      id: CONFIG_ID,
      name: "API",
      strategyId: "http",
      config: {},
      intervalSeconds: 60,
    });
  });
  afterAll(() => testDb?.dispose());

  it("reads the shortened timeout of failed runs only", async () => {
    const run = { configurationId: CONFIG_ID, systemId: "S1", latencyMs: 1000 };
    await testDb.db.insert(schema.healthCheckRuns).values([
      { ...run, status: "unhealthy", timestamp: new Date(3000), result: { metadata: { shortenedTimeoutMs: 1000 } } },
      { ...run, status: "unhealthy", timestamp: new Date(2000), result: { metadata: {} } },
      { ...run, status: "healthy", timestamp: new Date(1000), result: { metadata: { shortenedTimeoutMs: 5 } } },
      { ...run, status: "unhealthy", timestamp: new Date(0), result: null },
    ]);
    const runs = await fetchRecentRunsForSlice({
      db: testDb.db,
      configId: CONFIG_ID,
      systemId: "S1",
      environmentId: null,
      limit: 20,
    });
    expect(runs.map((entry) => entry.shortenedTimeoutMs)).toEqual([1000, undefined, undefined, undefined]);
  });

  it("leaves out runs reported by satellites", async () => {
    const run = { configurationId: CONFIG_ID, systemId: "S2", status: "healthy" as const };
    await testDb.db.insert(schema.healthCheckRuns).values([
      { ...run, latencyMs: 1, timestamp: new Date(1000) },
      { ...run, latencyMs: 2, timestamp: new Date(2000), sourceId: "satellite-1" },
      { ...run, latencyMs: 3, timestamp: new Date(3000) },
      { ...run, latencyMs: 4, timestamp: new Date(4000), sourceId: "satellite-1" },
    ]);
    const runs = await fetchRecentRunsForSlice({
      db: testDb.db,
      configId: CONFIG_ID,
      systemId: "S2",
      environmentId: null,
      limit: 2,
    });
    expect(runs.map((entry) => entry.latencyMs)).toEqual([3, 1]);
  });
});
