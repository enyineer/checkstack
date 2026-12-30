/**
 * Integration test (real Postgres) of the stored impact and its announcements:
 * they commit or roll back together, whatever fails.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { EmitHookFn } from "@checkstack/backend-api";
import type { Dependency } from "@checkstack/dependency-common";
import {
  createMockLogger,
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { impactNotificationHook } from "./impact-notification-hook";
import {
  createImpactEvaluationLock,
  evaluateAndNotifyDownstream,
  reconcileDerivedStates,
} from "./notifications";
import * as schema from "./schema";
import {
  WarningEvaluationService,
  type SystemStatus,
} from "./services/warning-evaluation-service";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

const edge = (
  sourceSystemId: string,
  targetSystemId: string,
  transitive = false,
): Dependency => ({
  id: `${sourceSystemId}-${targetSystemId}`,
  sourceSystemId,
  targetSystemId,
  impactType: "critical",
  transitive,
  label: null,
  createdAt: new Date(),
  updatedAt: new Date(),
});

describe.skipIf(!isIntegrationEnabled())(
  "evaluateAndNotifyDownstream (real Postgres)",
  () => {
    let testDb: TestDb<typeof schema>;
    let health: Record<string, SystemStatus["status"]>;
    let readFails: boolean;
    let emitFails: boolean;
    let emitted: Array<{ hook: string; payload: unknown }>;
    let edges: Dependency[];
    let readIds: string[][];
    let advisoryLock: ReturnType<typeof createImpactEvaluationLock>;

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
    });
    afterAll(async () => {
      await testDb.dispose();
    });
    beforeEach(async () => {
      await testDb.db.delete(schema.dependencyDerivedStates);
      health = { b: "operational" };
      readFails = false;
      emitFails = false;
      emitted = [];
      edges = [edge("b", "a"), edge("b", "c")];
      readIds = [];
      advisoryLock = createImpactEvaluationLock({
        advisoryLock: { withXactLock: ({ fn }) => fn() },
      });
    });

    const emitHook: EmitHookFn = async ({ hook, payload }) => {
      if (emitFails) throw new Error("outbox down");
      emitted.push({ hook: hook.id, payload });
    };

    const evaluate = ({
      changed,
      suppressed = false,
      occurredAt = new Date(),
    }: {
      changed: string;
      suppressed?: boolean;
      occurredAt?: Date;
    }) =>
      evaluateAndNotifyDownstream({
        changedSystemId: changed,
        db: testDb.db,
        advisoryLock,
        dependencyService: { getAllDependencies: async () => edges },
        warningService: new WarningEvaluationService(),
        fetchSystemStatuses: async (ids) => {
          readIds.push(ids.toSorted());
          if (readFails) throw new Error("health read timed out");
          return new Map(
            ids.map((id) => [
              id,
              {
                systemId: id,
                systemName: `name-${id}`,
                status: health[id] ?? "operational",
              },
            ]),
          );
        },
        maintenanceClient: {
          hasActiveMaintenanceWithSuppression: async () => ({ suppressed }),
        },
        incidentClient: {
          hasActiveIncidentWithSuppression: async () => ({ suppressed: false }),
        },
        signalService: { broadcast: async () => {} },
        logger: createMockLogger(),
        emitHook,
        occurredAt,
      });

    const stored = async () =>
      Object.fromEntries(
        (await testDb.db.select().from(schema.dependencyDerivedStates)).map(
          (row) => [row.systemId, row.derivedState],
        ),
      );
    const announced = () =>
      emitted
        .filter((e) => e.hook === impactNotificationHook.id)
        .map((e) => impactNotificationHook.payload.parse(e.payload).derivedState);

    it("announces an impact that gets worse, and the recovery", async () => {
      health.a = "degraded";
      await evaluate({ changed: "a" });
      health.a = "down";
      await evaluate({ changed: "a" });
      await evaluate({ changed: "a" });
      health.a = "operational";
      await evaluate({ changed: "a" });
      expect(announced()).toEqual(["degraded", "down", null]);
      expect(await stored()).toEqual({});
    });

    it("a failed announcement leaves the state untouched, so a retry announces it", async () => {
      health.a = "down";
      emitFails = true;
      await expect(evaluate({ changed: "a" })).rejects.toThrow("outbox down");
      expect(await stored()).toEqual({});
      emitFails = false;
      await evaluate({ changed: "a" });
      expect(announced()).toEqual(["down"]);
      expect(await stored()).toEqual({ b: "down" });
    });

    it("a failed health read is thrown and never reads as recovered", async () => {
      health.a = "down";
      await evaluate({ changed: "a" });
      readFails = true;
      await expect(evaluate({ changed: "c" })).rejects.toThrow("timed out");
      expect(announced()).toEqual(["down"]);
      expect(await stored()).toEqual({ b: "down" });
    });

    it("two upstreams failing together announce one change", async () => {
      health.a = "down";
      health.c = "down";
      await Promise.all([evaluate({ changed: "a" }), evaluate({ changed: "c" })]);
      expect(announced()).toEqual(["down"]);
    });

    it("reads the health of the systems that decide the impact, and no others", async () => {
      edges = [
        edge("b", "a"),
        edge("b", "c", true),
        edge("c", "d"),
        edge("a", "not-transitive"),
        edge("x", "y"),
      ];
      health.d = "down";
      await evaluate({ changed: "a" });
      expect(readIds).toEqual([["a", "b", "c", "d"]]);
      expect(await stored()).toEqual({ b: "down" });
    });

    it("uses the dependencies of the moment it runs, not of the moment it began to wait", async () => {
      health.a = "down";
      let release = () => {};
      const busy = advisoryLock.withXactLock({
        key: "other",
        fn: () => new Promise<void>((done) => (release = done)),
      });
      const waiting = evaluate({ changed: "a" });
      await new Promise((done) => setTimeout(done, 20));
      edges = [edge("b", "c")];
      release();
      await Promise.all([busy, waiting]);
      expect(await stored()).toEqual({});
    });

    it("a suppressed or late change moves the state and tells no person", async () => {
      health.a = "down";
      await evaluate({ changed: "a", suppressed: true });
      health.a = "degraded";
      await evaluate({
        changed: "a",
        occurredAt: new Date(Date.now() - 6 * 3_600_000),
      });
      expect(announced()).toEqual([]);
      expect(await stored()).toEqual({ b: "degraded" });
      expect(emitted).toHaveLength(2);
    });

    it("announces an outage again after its edge was deleted and added back", async () => {
      edges = [edge("b", "a")];
      health.a = "down";
      await evaluate({ changed: "a" });
      expect(await stored()).toEqual({ b: "down" });

      const reconcile = () =>
        reconcileDerivedStates({
          db: testDb.db,
          advisoryLock,
          dependencyService: { getAllDependencies: async () => edges },
          warningService: new WarningEvaluationService(),
          fetchSystemStatuses: async (ids) =>
            new Map(
              ids.map((id) => [
                id,
                { systemId: id, systemName: id, status: health[id] ?? "operational" },
              ]),
            ),
          signalService: { broadcast: async () => {} },
        });
      // Still carried by the edge: kept.
      await reconcile();
      expect(await stored()).toEqual({ b: "down" });

      edges = [];
      await reconcile();
      expect(await stored()).toEqual({});

      health.a = "operational";
      edges = [edge("b", "a")];
      await reconcile();
      health.a = "down";
      await evaluate({ changed: "a" });
      expect(announced()).toEqual(["down", "down"]);
    });
  },
);
