/**
 * Real-Postgres guard for the life of an anomaly: when a value may open one
 * (again), and what ends it when no run can. Gated on CHECKSTACK_IT.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { eq } from "drizzle-orm";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import type { CollectorRegistry, RegisteredCollector } from "@checkstack/healthcheck-backend-api";
import { healthResultNumber, healthResultSchema } from "@checkstack/healthcheck-common";
import { createInMemoryProblems } from "@checkstack/problems-backend/testing";
import { metricAnomalyProblem, type AnomalySettings } from "@checkstack/anomaly-common";
import * as schema from "./schema";
import { createDirectAnomalyEntityWriter } from "./anomaly-entity";
import { processCheckCompleted } from "./detector";
import { evaluateDrift } from "./drift-evaluator";
import { createBaselineAnalyzerJob } from "./jobs/baseline-analyzer";
import {
  followAssignmentChange,
  removeCheckAnomalies,
  removeExpiredAnomalies,
  settleOpenAnomalies,
} from "./open-anomalies";
import { AnomalyService } from "./service";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");

const SYSTEM = "sys-1";
const CHECK = crypto.randomUUID();
const TYPE = "http.request";
const PATH = `collectors.${TYPE}.latencyMs`;
const DAY = 24 * 60 * 60 * 1000;

const registered = {
  qualifiedId: TYPE,
  collector: {
    result: {
      schema: healthResultSchema({
        latencyMs: healthResultNumber({
          "x-chart-type": "line",
          "x-anomaly-enabled": true,
          "x-anomaly-direction": "lower-is-better",
        }),
      }),
    },
  },
  ownerPlugin: { id: "http", name: "HTTP" },
} as unknown as RegisteredCollector;
const collectorRegistry = {
  getCollector: (id: string) => (id === TYPE ? registered : undefined),
  getCollectorsForPlugin: () => [registered],
  getCollectors: () => [registered],
} as unknown as CollectorRegistry;

const logger = { debug() {}, info() {}, warn() {}, error() {} };
const cache = { get: async () => undefined, set: async () => {} };
let catalogFails = false;
const catalogClient = {
  getSystem: async () => {
    if (catalogFails) throw new Error("catalog is down");
    return { name: "Checkout" };
  },
};

let testDb: TestDb<typeof schema>;
let broadcasts: { newState: string }[] = [];
let problems = createInMemoryProblems({ kind: metricAnomalyProblem, notify: async () => {} });

const lifecycle = () => ({
  db: testDb.db,
  entityWriter: createDirectAnomalyEntityWriter({ db: testDb.db }),
  signalService: {
    broadcast: async ({ payload }: { payload: unknown }) => {
      broadcasts.push(payload as { newState: string });
    },
  } as never,
  problems: problems.handle,
  catalogClient: catalogClient as never,
  logger: logger as never,
});

const rows = () => testDb.db.select().from(schema.anomalies);
const statesOf = async () => (await rows()).map(({ state }) => state).toSorted();

async function setBaseline({ mean, fieldPath = PATH, trendSlope = 0 }: { mean: number; fieldPath?: string; trendSlope?: number }) {
  await testDb.db.delete(schema.anomalyBaselines);
  await testDb.db.insert(schema.anomalyBaselines).values({
    systemId: SYSTEM,
    configurationId: CHECK,
    fieldPath,
    mean,
    stdDev: 5,
    trendSlope,
    sampleCount: 100,
    computedAt: new Date(),
  });
}

/** Complete `times` runs that report `latencyMs`. */
async function run({ latencyMs, times = 1 }: { latencyMs: number; times?: number }) {
  for (let i = 0; i < times; i++) {
    await processCheckCompleted({
      ...lifecycle(),
      systemId: SYSTEM,
      configurationId: CHECK,
      status: "healthy",
      timestamp: new Date().toISOString(),
      result: { item: { _collectorId: TYPE, latencyMs } },
      cache: cache as never,
      collectorRegistry,
    });
  }
}

const drift = ({ trendSlope }: { trendSlope: number }) =>
  evaluateDrift({
    ...lifecycle(),
    systemId: SYSTEM,
    configurationId: CHECK,
    environmentId: null,
    fieldPath: PATH,
    baseline: {
      mean: 1000,
      stdDev: 5,
      trendSlope,
      sampleCount: 100,
      computedAt: new Date().toISOString(),
    },
    schemaDirection: "lower-is-better",
    templateConfig: {
      enabled: true,
      notify: true,
      baselineWindow: "7d",
      fieldOverrides: { latencyMs: { driftEnabled: true } },
    },
  });

async function openAnomaly(row: Partial<typeof schema.anomalies.$inferInsert> = {}) {
  await testDb.db.insert(schema.anomalies).values({
    systemId: SYSTEM,
    configurationId: CHECK,
    fieldPath: PATH,
    kind: "spike",
    state: "anomaly",
    direction: "above",
    baselineValue: 100,
    observedValue: "900",
    deviation: 10,
    suspiciousRunCount: 3,
    confirmationThreshold: 3,
    startedAt: new Date(),
    ...row,
  });
}

const settle = () =>
  settleOpenAnomalies({
    ...lifecycle(),
    collectorRegistry,
    loadSettings: () => new AnomalyService(testDb.db).loadAnomalySettings(),
  });

const settings: AnomalySettings = { enabled: true, notify: true, baselineWindow: "7d" };

describe.skipIf(!isIntegrationEnabled())("the life of an anomaly (shared Postgres)", () => {
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    await testDb?.dispose();
  });
  beforeEach(async () => {
    for (const table of [
      schema.anomalies,
      schema.anomalyBaselines,
      schema.anomalyConfigurations,
      schema.anomalyAssignments,
      schema.anomalyNotificationMutes,
    ]) {
      await testDb.db.delete(table);
    }
    broadcasts = [];
    catalogFails = false;
    problems = createInMemoryProblems({ kind: metricAnomalyProblem, notify: async () => {} });
  });

  describe("coming back", () => {
    it("opens a new anomaly for a metric that recovered before", async () => {
      await setBaseline({ mean: 100 });
      await openAnomaly({ state: "recovered", recoveredAt: new Date() });
      await run({ latencyMs: 900 });
      expect(await statesOf()).toEqual(["recovered", "suspicious"]);
      await run({ latencyMs: 900, times: 4 });
      expect(await statesOf()).toEqual(["anomaly", "recovered"]);
    });

    it("stays quiet at the level a metric settled at, and only there", async () => {
      await setBaseline({ mean: 100 });
      await run({ latencyMs: 900, times: 60 });
      expect(await statesOf()).toEqual(["recovered"]);

      await run({ latencyMs: 920, times: 5 });
      expect(await statesOf()).toEqual(["recovered"]);

      await run({ latencyMs: 3000 });
      expect(await statesOf()).toEqual(["recovered", "suspicious"]);
    });

    it("forgets the settled level once the value is normal for the baseline", async () => {
      await setBaseline({ mean: 100 });
      await run({ latencyMs: 900, times: 60 });
      await run({ latencyMs: 100 });
      expect((await rows())[0]?.metadata).not.toHaveProperty("settledLevel");
      await run({ latencyMs: 900 });
      expect(await statesOf()).toEqual(["recovered", "suspicious"]);
    });

    it("reports a new trend after one that recovered, but not the tail of a settled one", async () => {
      await openAnomaly({ kind: "drift", state: "recovered", recoveredAt: new Date() });
      await drift({ trendSlope: 10 });
      expect(await statesOf()).toEqual(["recovered", "suspicious"]);

      await testDb.db.delete(schema.anomalies);
      await openAnomaly({
        kind: "drift",
        state: "recovered",
        recoveredAt: new Date(),
        metadata: { settledDrift: true },
      });
      // Still a drift for the learned period, but flat next to the new mean.
      await drift({ trendSlope: 0.4 });
      expect(await statesOf()).toEqual(["recovered"]);
      await drift({ trendSlope: 10 });
      expect(await statesOf()).toEqual(["recovered", "suspicious"]);

      await testDb.db.delete(schema.anomalies).where(eq(schema.anomalies.state, "suspicious"));
      await drift({ trendSlope: 0 });
      expect((await rows())[0]?.metadata).not.toHaveProperty("settledDrift");
    });
  });

  describe("turning detection off", () => {
    it("closes the open anomalies of a field nobody watches, without calling them normal", async () => {
      await setBaseline({ mean: 100 });
      await run({ latencyMs: 900, times: 5 });
      await openAnomaly({ state: "suspicious", kind: "drift" });
      await openAnomaly({ fieldPath: "collectors.unknown.type.value" });
      const service = new AnomalyService(testDb.db);
      expect(await settle()).toEqual({ closed: 0 });

      await service.updateAnomalyConfig(CHECK, {
        ...settings,
        fieldOverrides: { latencyMs: { enabled: false } },
      });
      expect(await settle()).toEqual({ closed: 2 });
      const left = await rows();
      expect(left.map(({ fieldPath, state }) => [fieldPath, state]).toSorted()).toEqual([
        [PATH, "recovered"],
        // Its plugin is not installed: nothing is known about the field.
        ["collectors.unknown.type.value", "anomaly"],
      ]);
      expect(broadcasts.slice(-2).map(({ newState }) => newState).toSorted()).toEqual([
        "cleared",
        "recovered",
      ]);
    });

    it("closes the anomaly on the next run too", async () => {
      await openAnomaly();
      await new AnomalyService(testDb.db).updateAnomalyAssignmentConfig(SYSTEM, CHECK, {
        enabled: false,
      });
      await run({ latencyMs: 900 });
      expect(await statesOf()).toEqual(["recovered"]);
    });

    it("keeps the anomaly open until its problem could be closed", async () => {
      await setBaseline({ mean: 100 });
      await run({ latencyMs: 900, times: 5 });
      const problemStates = () => problems.problems().map(({ state }) => state);
      expect(problemStates()).toEqual(["open"]);
      await new AnomalyService(testDb.db).updateAnomalyConfig(CHECK, {
        ...settings,
        enabled: false,
      });

      catalogFails = true;
      expect(await settle()).toEqual({ closed: 0 });
      await run({ latencyMs: 900 });
      expect(await statesOf()).toEqual(["anomaly"]);

      catalogFails = false;
      expect(await settle()).toEqual({ closed: 1 });
      expect(await statesOf()).toEqual(["recovered"]);
      expect(problemStates()).not.toContain("open");
    });

    it("leaves anomalies alone while their settings cannot be read", async () => {
      await openAnomaly();
      await testDb.db.insert(schema.anomalyConfigurations).values({
        configurationId: CHECK,
        config: { version: 1, data: { enabled: "maybe" } } as never,
      });
      expect(await settle()).toEqual({ closed: 0 });
      await run({ latencyMs: 100 });
      expect(await statesOf()).toEqual(["anomaly"]);
    });

    it("decides at sending time whether a message goes out", async () => {
      const service = new AnomalyService(testDb.db);
      const problem = {
        systemId: SYSTEM,
        configurationId: CHECK,
        fieldPath: PATH,
        anomalyKind: "spike" as const,
      };
      const delivery = () => service.resolveDelivery({ problem, collectorRegistry });
      expect(await delivery()).toEqual({ notify: true, watched: true });
      await service.updateAnomalyConfig(CHECK, { ...settings, notify: false });
      expect(await delivery()).toEqual({ notify: false, watched: true });
      await service.updateAnomalyAssignmentConfig(SYSTEM, CHECK, { notify: true, enabled: false });
      expect(await delivery()).toEqual({ notify: true, watched: false });
    });
  });

  describe("a check that stops running", () => {
    const follow = (assignments: Parameters<typeof followAssignmentChange>[0]["loadAssignments"]) =>
      followAssignmentChange({
        ...lifecycle(),
        systemId: SYSTEM,
        configurationId: CHECK,
        loadAssignments: assignments,
      });

    it("removes everything when the check is not assigned anymore", async () => {
      await openAnomaly();
      await openAnomaly({ state: "recovered", recoveredAt: new Date() });
      await openAnomaly({ systemId: "sys-2" });
      await follow(async () => [{ configurationId: "another", enabled: true }]);
      expect((await rows()).map(({ systemId }) => systemId)).toEqual(["sys-2"]);
    });

    it("keeps the history of an assignment that is switched off", async () => {
      await openAnomaly();
      await openAnomaly({ state: "recovered", recoveredAt: new Date() });
      await follow(async () => [{ configurationId: CHECK, enabled: false }]);
      expect(await statesOf()).toEqual(["recovered"]);
    });

    it("removes the anomalies of an environment the check left", async () => {
      await openAnomaly({ environmentId: "prod" });
      await openAnomaly({ environmentId: "staging" });
      await follow(async () => [{ configurationId: CHECK, enabled: true, environmentIds: null }]);
      expect(await rows()).toHaveLength(2);
      await follow(async () => [
        { configurationId: CHECK, enabled: true, environmentIds: ["prod"] },
      ]);
      expect((await rows()).map(({ environmentId }) => environmentId)).toEqual(["prod"]);
    });

    it("changes nothing when the assignments cannot be read", async () => {
      await openAnomaly();
      await expect(
        follow(async () => {
          throw new Error("unreachable");
        }),
      ).rejects.toThrow("unreachable");
      expect(await rows()).toHaveLength(1);
    });

    it("removes the data of a deleted check, and only that", async () => {
      const other = crypto.randomUUID();
      const service = new AnomalyService(testDb.db);
      for (const configurationId of [CHECK, other]) {
        await openAnomaly({ configurationId });
        await service.updateAnomalyConfig(configurationId, settings);
        await service.updateAnomalyAssignmentConfig(SYSTEM, configurationId, { notify: false });
      }
      await setBaseline({ mean: 100 });
      await removeCheckAnomalies({ ...lifecycle(), configurationId: CHECK });
      await service.removeCheckData({ configurationId: CHECK });
      expect((await rows()).map(({ configurationId }) => configurationId)).toEqual([other]);
      const stored = await service.loadAnomalySettings();
      expect([...stored.templates.keys()]).toEqual([other]);
      expect(stored.assignments.size).toBe(1);
      expect(await testDb.db.select().from(schema.anomalyBaselines)).toEqual([]);
    });
  });

  it("removes recovered anomalies after 30 days, unless they hold a settled level", async () => {
    const recoveredAt = new Date(Date.now() - 31 * DAY);
    await openAnomaly({ state: "recovered", recoveredAt });
    await openAnomaly({ state: "recovered", recoveredAt, metadata: { settledLevel: 900 } });
    await openAnomaly({ state: "recovered", recoveredAt: new Date() });
    await openAnomaly({ startedAt: recoveredAt });
    expect(await removeExpiredAnomalies({ db: testDb.db })).toEqual({ removed: 1 });
    expect(await statesOf()).toEqual(["anomaly", "recovered", "recovered"]);
  });

  describe("the hourly analyzer", () => {
    const analyze = async ({
      runs,
    }: {
      runs: { environmentId: string | null; items: Record<string, number> }[];
    }) => {
      const requests: unknown[] = [];
      const job = createBaselineAnalyzerJob({
        ...lifecycle(),
        cache: cache as never,
        collectorRegistry,
        healthCheckClient: {
          getRunsForAnalysis: async (input: unknown) => {
            requests.push(input);
            return [
              {
                systemId: SYSTEM,
                configurationId: CHECK,
                runs: runs.map(({ environmentId, items }) => ({
                  environmentId,
                  result: {
                    metadata: {
                      collectors: Object.fromEntries(
                        Object.entries(items).map(([id, latencyMs]) => [
                          id,
                          { _collectorId: TYPE, latencyMs },
                        ]),
                      ),
                    },
                  },
                })),
              },
            ];
          },
        } as never,
      });
      await job.run({ logger: logger as never });
      return requests;
    };
    const baselines = async () =>
      Object.fromEntries(
        (await testDb.db.select().from(schema.anomalyBaselines)).map((b) => [b.fieldPath, b.mean]),
      );
    const repeat = (items: Record<string, number>, times: number, environmentId: string | null = null) =>
      Array.from({ length: times }, () => ({ environmentId, items }));

    it("learns each of several items of one type on its own", async () => {
      await setBaseline({ mean: 1 });
      await analyze({ runs: repeat({ fast: 10, slow: 1000 }, 30) });
      expect(await baselines()).toEqual({
        [`collectors.${TYPE}#fast.latencyMs`]: 10,
        [`collectors.${TYPE}#slow.latencyMs`]: 1000,
      });
    });

    it("goes back to the shared path when one item is left, without the removed one's values", async () => {
      await analyze({ runs: [...repeat({ slow: 1000 }, 30), ...repeat({ fast: 10, slow: 1000 }, 30)] });
      expect(await baselines()).toEqual({ [PATH]: 1000 });
    });

    it("asks for runs spread over the period the settings name", async () => {
      await new AnomalyService(testDb.db).updateAnomalyConfig(CHECK, {
        ...settings,
        baselineWindow: "30d",
      });
      const [request] = await analyze({ runs: [] });
      expect(request).toMatchObject({
        sample: "even",
        periods: [{ configurationId: CHECK, startDate: expect.any(Date) }],
      });
    });

    it("removes open anomalies nothing measures anymore", async () => {
      const startedAt = new Date(Date.now() - DAY);
      await openAnomaly({ startedAt });
      await openAnomaly({ startedAt, environmentId: "left" });
      await openAnomaly({ startedAt, systemId: "unassigned" });
      await openAnomaly({ startedAt, fieldPath: `collectors.${TYPE}#gone.latencyMs` });
      await openAnomaly({ startedAt, fieldPath: "collectors.http.removed.value" });
      await analyze({ runs: repeat({ item: 100 }, 30) });
      expect(
        (await rows()).map(({ systemId, environmentId, fieldPath }) => [
          systemId,
          environmentId,
          fieldPath,
        ]),
      ).toEqual([[SYSTEM, null, PATH]]);
    });

    it("keeps anomalies of a check that did not run for a while", async () => {
      await openAnomaly({ startedAt: new Date(Date.now() - DAY) });
      await analyze({ runs: [] });
      expect(await statesOf()).toEqual(["anomaly"]);
    });
  });

  it("a mute of the shared field covers every item of its type", async () => {
    await testDb.db
      .insert(schema.anomalyNotificationMutes)
      .values({ userId: "u1", systemId: SYSTEM, fieldPath: PATH });
    const muted = await new AnomalyService(testDb.db).getMutedUserIds({
      systemId: SYSTEM,
      fieldPath: `collectors.${TYPE}#item.latencyMs`,
    });
    expect([...muted]).toEqual(["u1"]);
  });
});
