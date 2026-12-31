/**
 * `latestAnomalyIdForSystem` against a real Postgres: only a database proves
 * the order (an open anomaly first, then the newest). Gated behind
 * `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { AnomalyService } from "./service";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");

describe.skipIf(!isIntegrationEnabled())("latestAnomalyIdForSystem (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let service: AnomalyService;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    service = new AnomalyService(testDb.db);
  });
  afterAll(async () => {
    await testDb?.dispose();
  });

  const insert = async (row: Partial<typeof schema.anomalies.$inferInsert>): Promise<string> => {
    const [created] = await testDb.db
      .insert(schema.anomalies)
      .values({
        systemId: "sys-a",
        configurationId: "00000000-0000-4000-8000-000000000001",
        fieldPath: "latencyMs",
        state: "anomaly",
        direction: "above",
        observedValue: "1",
        deviation: 3,
        confirmationThreshold: 3,
        ...row,
      })
      .returning({ id: schema.anomalies.id });
    return created!.id;
  };

  it("takes an open anomaly first, then the one that started last", async () => {
    const latest = (environmentId?: string) =>
      service.latestAnomalyIdForSystem({ systemId: "sys-a", ...(environmentId ? { environmentId } : {}) });

    expect(await latest()).toBeUndefined();
    const older = await insert({ state: "recovered", startedAt: new Date("2026-01-01T00:00:00Z") });
    const newer = await insert({
      state: "recovered",
      environmentId: "prod",
      startedAt: new Date("2026-01-03T00:00:00Z"),
    });
    expect(await latest()).toBe(newer);
    const open = await insert({ startedAt: new Date("2026-01-02T00:00:00Z") });
    expect(await latest()).toBe(open);
    expect(await latest("prod")).toBe(newer);
    expect(older).not.toBe(newer);
  });
});
