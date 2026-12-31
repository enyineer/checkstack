/**
 * Integration test (real Postgres) of what the satellite channel reads and
 * writes: which assignments a satellite gets, what is left of a deleted
 * satellite, and that a result is recorded once, at the time it was measured.
 *
 * Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { resolve } from "node:path";
import { eq } from "drizzle-orm";
import { createHealthCheckRegistries } from "@checkstack/healthcheck-execution";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { HealthCheckService } from "./service";
import { ingestSatelliteResult } from "./satellite-ingest";

const CONFIG_ID = "00000000-0000-4000-8000-0000000000f1";
const EU = "sat-eu";
const US = "sat-us";

describe.skipIf(!isIntegrationEnabled())("satellite assignments (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let service: HealthCheckService;

  beforeAll(async () => {
    testDb = await withTestDb({
      schema,
      migrationsFolder: resolve(import.meta.dir, "../drizzle"),
    });
    const registries = createHealthCheckRegistries();
    service = new HealthCheckService(
      testDb.db,
      registries.strategies,
      registries.collectors,
    );
  });
  afterAll(async () => {
    await testDb.dispose();
  });
  beforeEach(async () => {
    await testDb.db.delete(schema.healthCheckRuns);
    await testDb.db.delete(schema.systemHealthChecks);
    await testDb.db.delete(schema.healthCheckConfigurations);
    await testDb.db.insert(schema.healthCheckConfigurations).values({
      id: CONFIG_ID,
      name: "API",
      strategyId: "http",
      config: { url: "https://example.com" },
      intervalSeconds: 60,
    });
  });

  const assign = (values: Partial<typeof schema.systemHealthChecks.$inferInsert>) =>
    testDb.db
      .insert(schema.systemHealthChecks)
      .values({ systemId: "sys", configurationId: CONFIG_ID, ...values });
  const stored = async () => {
    const [row] = await testDb.db.select().from(schema.systemHealthChecks);
    return row;
  };

  it("a satellite gets the enabled checks that name it, and none while paused", async () => {
    await assign({ satelliteIds: [EU, US] });
    await assign({ systemId: "sys-2", satelliteIds: [US] });
    await assign({ systemId: "sys-3", satelliteIds: [EU], enabled: false });
    expect(
      (await service.getAssignmentsForSatellite(EU)).map((a) => a.systemId),
    ).toEqual(["sys"]);
    expect(
      await service.getAssignedCheck({ satelliteId: EU, configId: CONFIG_ID }),
    ).toMatchObject({ configId: CONFIG_ID, strategyId: "http" });
    expect(
      await service.getAssignedCheck({ satelliteId: "other", configId: CONFIG_ID }),
    ).toBeUndefined();

    await testDb.db
      .update(schema.healthCheckConfigurations)
      .set({ paused: true })
      .where(eq(schema.healthCheckConfigurations.id, CONFIG_ID));
    expect(await service.getAssignmentsForSatellite(EU)).toEqual([]);
    expect(
      await service.getAssignedCheck({ satelliteId: EU, configId: CONFIG_ID }),
    ).toBeUndefined();
  });

  it("nothing of a deleted satellite is left, even when it was the only one", async () => {
    await assign({
      satelliteIds: [EU],
      satelliteEnvironmentIds: { [EU]: ["prod"] },
      includeLocal: false,
    });
    const scrubbed = await service.scrubSatelliteFromAssociations(EU);
    expect(scrubbed.assignmentConfigurationIds).toEqual([CONFIG_ID]);
    expect(await stored()).toMatchObject({
      satelliteIds: null,
      satelliteEnvironmentIds: null,
    });
    expect(await service.getReferencedSatelliteIds()).toEqual([]);
  });

  it("the other satellites of the assignment keep their place and environments", async () => {
    await assign({
      satelliteIds: [EU, US],
      satelliteEnvironmentIds: { [EU]: ["prod"], [US]: null },
    });
    expect((await service.getReferencedSatelliteIds()).sort()).toEqual([EU, US]);
    await service.scrubSatelliteFromAssociations(EU);
    expect(await stored()).toMatchObject({
      satelliteIds: [US],
      satelliteEnvironmentIds: { [US]: null },
    });
  });

  it("an environment restriction that outlived its satellite goes too", async () => {
    await assign({ satelliteIds: [US], satelliteEnvironmentIds: { [EU]: ["prod"] } });
    await service.scrubSatelliteFromAssociations(EU);
    expect(await stored()).toMatchObject({
      satelliteIds: [US],
      satelliteEnvironmentIds: null,
    });
  });

  it("a result sent twice is recorded once, at the time it was measured", async () => {
    await assign({ satelliteIds: [EU] });
    const executedAt = new Date(Date.now() - 20 * 60_000);
    const send = () =>
      ingestSatelliteResult({
        input: {
          configId: CONFIG_ID,
          systemId: "sys",
          status: "unhealthy",
          executedAt,
          sourceId: EU,
          sourceLabel: "EU",
          idempotencyKey: "satellite:sat-eu:r1",
        },
        service,
        cache: { invalidateSystem: async () => {} } as never,
        catalogClient: {} as never,
        secretDeps: undefined,
      });
    await send();
    await send();
    const runs = await testDb.db.select().from(schema.healthCheckRuns);
    expect(runs.map((run) => run.timestamp.getTime())).toEqual([executedAt.getTime()]);
  });
});
