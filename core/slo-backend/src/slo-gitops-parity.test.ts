import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { CHECKSTACK_API_VERSION } from "@checkstack/gitops-common";
import { type ReconcileContext } from "@checkstack/gitops-backend-api";
import {
  SLO_STATUS_CHANGED,
  sloAccess,
  type CreateSloObjectiveInput,
  type SloObjective,
  type UpdateSloObjectiveInput,
} from "@checkstack/slo-common";
import { createRouter } from "./router";
import { buildSloKind } from "./slo-gitops-kinds";
import { createSloObjectiveWrites, type SloWriteService } from "./objective-writes";
import { createWriteSideEffectFakes } from "./objective-writes.test-fakes";

/**
 * Parity: the RPC router and the GitOps `SLO` kind write objectives through
 * the SAME path, so every side effect (initial downtime reconcile, cache
 * invalidation, `SLO_STATUS_CHANGED` broadcast) and every validation (the
 * check-on-system assertion) is identical. Each scenario runs once through the
 * router and once through the kind against identical fakes, and the recorded
 * side effects must match.
 */

const SYSTEM_ID = "sys-1";
const ASSIGNED_CHECK = "hc-1";

function inMemoryService() {
  const rows = new Map<string, SloObjective>();
  let next = 0;
  const service: SloWriteService = {
    getObjective: async ({ id }) => rows.get(id),
    createObjective: async ({ input }: { input: CreateSloObjectiveInput }) => {
      next += 1;
      const now = new Date();
      const row: SloObjective = {
        id: `slo-${next}`,
        systemId: input.systemId,
        healthCheckConfigurationId: input.healthCheckConfigurationId ?? null,
        target: input.target,
        windowDays: input.windowDays,
        dependencyExclusion: input.dependencyExclusion ?? "strict",
        excludedDependencyIds: input.excludedDependencyIds ?? [],
        excludeMaintenanceWindows: input.excludeMaintenanceWindows ?? false,
        burnRateThresholds: {
          warningPercent: 50,
          criticalPercent: 80,
          fastBurnMultiplier: 5,
        },
        createdAt: now,
        updatedAt: now,
      };
      rows.set(row.id, row);
      return row;
    },
    updateObjective: async ({ input }: { input: UpdateSloObjectiveInput }) => {
      const existing = rows.get(input.id);
      if (!existing) return undefined;
      const updated: SloObjective = {
        ...existing,
        target: input.target ?? existing.target,
        windowDays: input.windowDays ?? existing.windowDays,
        updatedAt: new Date(),
      };
      rows.set(updated.id, updated);
      return updated;
    },
    deleteObjective: async ({ id }) => rows.delete(id),
  };
  return { service, rows };
}

function harness() {
  const { service, rows } = inMemoryService();
  const fakes = createWriteSideEffectFakes();
  const listAssignedCheckIds = mock(async ({ systemId }: { systemId: string }) =>
    systemId === SYSTEM_ID ? [ASSIGNED_CHECK] : [],
  );
  const writes = createSloObjectiveWrites({
    emitHook: async () => {},
    logger: { warn: () => {} },
    service,
    engine: fakes.engine,
    cache: fakes.cache,
    signalService: fakes.signalService,
    listAssignedCheckIds,
  });
  const router = createRouter({
    service: service as never,
    engine: fakes.engine as never,
    rpcClient: {} as never,
    cache: fakes.cache as never,
    writes,
  });
  const kind = buildSloKind({
    getWrites: () => writes,
    healthCheckExists: async () => true,
  });
  return { rows, fakes, router, kind, listAssignedCheckIds };
}

const rpcContext = () =>
  createMockRpcContext({
    pluginMetadata: testPluginMetadata({ pluginId: "slo" }),
    user: {
      type: "user",
      id: "admin",
      accessRules: [sloAccess.slo.read.qualifiedId, sloAccess.slo.manage.qualifiedId],
    },
  });

const gitopsContext = (): ReconcileContext =>
  ({
    logger: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
    resolveEntityRef: async ({ entityName }: { entityName: string }) =>
      ({ "payments-api": SYSTEM_ID, "payments-http": ASSIGNED_CHECK, "other-http": "hc-2" })[
        entityName
      ],
    resolveSecretsBySchema: async ({ value }: { value: unknown }) => ({
      resolved: value,
      warnings: [],
    }),
  }) as unknown as ReconcileContext;

const sloEntity = <TSpec,>(spec: TSpec) => ({
  apiVersion: CHECKSTACK_API_VERSION,
  kind: "SLO",
  metadata: { name: "payments-availability" },
  spec,
});

/** The ordered side effects one write produced, ids normalized. */
function recordedEffects(fakes: ReturnType<typeof createWriteSideEffectFakes>) {
  return {
    reconciled: fakes.reconcileObjective.mock.calls.map(([a]) => a.objective.systemId),
    invalidated: fakes.invalidateForMutation.mock.calls.map(([a]) => a.systemId),
    broadcasts: fakes.broadcast.mock.calls.map(([{ signal, payload }]) => ({
      signal,
      payload,
    })),
  };
}

describe("SLO writes: router and GitOps share one path", () => {
  it("create: reconciles, invalidates and broadcasts identically", async () => {
    const viaRouter = harness();
    const created = await call(
      viaRouter.router.createObjective,
      { systemId: SYSTEM_ID, target: 99.9, windowDays: 30 },
      { context: rpcContext() },
    );

    const viaGitOps = harness();
    const result = await viaGitOps.kind.reconcile({
      entity: sloEntity({
        systemRef: { apiVersion: "checkstack.dev/v1", kind: "System", name: "payments-api" },
        target: 99.9,
        windowDays: 30,
      }),
      context: gitopsContext(),
    });

    expect(result.entityId).toBe(created.id);
    const routerEffects = recordedEffects(viaRouter.fakes);
    expect(routerEffects.reconciled).toEqual([SYSTEM_ID]);
    expect(routerEffects.invalidated).toEqual([SYSTEM_ID]);
    expect(routerEffects.broadcasts).toEqual([
      {
        signal: SLO_STATUS_CHANGED,
        payload: {
          systemId: SYSTEM_ID,
          objectiveId: created.id,
        },
      },
    ]);
    expect(recordedEffects(viaGitOps.fakes)).toEqual(routerEffects);
  });

  it("update: reconciles, invalidates and broadcasts identically", async () => {
    const run = async (via: "router" | "gitops") => {
      const h = harness();
      const seeded = await call(
        h.router.createObjective,
        { systemId: SYSTEM_ID, target: 99.9, windowDays: 30 },
        { context: rpcContext() },
      );
      h.fakes.reconcileObjective.mockClear();
      h.fakes.invalidateForMutation.mockClear();
      h.fakes.broadcast.mockClear();
      if (via === "router") {
        await call(
          h.router.updateObjective,
          { id: seeded.id, target: 99.5 },
          { context: rpcContext() },
        );
      } else {
        await h.kind.reconcile({
          entity: sloEntity({
            systemRef: { apiVersion: "checkstack.dev/v1", kind: "System", name: "payments-api" },
            target: 99.5,
            windowDays: 30,
          }),
          existingEntityId: seeded.id,
          context: gitopsContext(),
        });
      }
      expect(h.rows.get(seeded.id)?.target).toBe(99.5);
      return recordedEffects(h.fakes);
    };

    const routerEffects = await run("router");
    expect(routerEffects.reconciled).toEqual([SYSTEM_ID]);
    expect(routerEffects.invalidated).toEqual([SYSTEM_ID]);
    expect(routerEffects.broadcasts).toHaveLength(1);
    expect(await run("gitops")).toEqual(routerEffects);
  });

  it("delete: invalidates and broadcasts identically", async () => {
    const run = async (via: "router" | "gitops") => {
      const h = harness();
      const seeded = await call(
        h.router.createObjective,
        { systemId: SYSTEM_ID, target: 99.9, windowDays: 30 },
        { context: rpcContext() },
      );
      h.fakes.reconcileObjective.mockClear();
      h.fakes.invalidateForMutation.mockClear();
      h.fakes.broadcast.mockClear();
      if (via === "router") {
        await call(h.router.deleteObjective, { id: seeded.id }, { context: rpcContext() });
      } else {
        await h.kind.delete!({
          entityName: "payments-availability",
          entityId: seeded.id,
          context: gitopsContext(),
        });
      }
      expect(h.rows.has(seeded.id)).toBe(false);
      return recordedEffects(h.fakes);
    };

    const routerEffects = await run("router");
    expect(routerEffects.invalidated).toEqual([SYSTEM_ID]);
    expect(routerEffects.broadcasts).toEqual([
      {
        signal: SLO_STATUS_CHANGED,
        payload: {
          systemId: SYSTEM_ID,
          objectiveId: "slo-1",
        },
      },
    ]);
    expect(await run("gitops")).toEqual(routerEffects);
  });

  it("both reject a health check that is not assigned to the system", async () => {
    const viaRouter = harness();
    await expect(
      call(
        viaRouter.router.createObjective,
        {
          systemId: SYSTEM_ID,
          healthCheckConfigurationId: "hc-2",
          target: 99.9,
          windowDays: 30,
        },
        { context: rpcContext() },
      ),
    ).rejects.toThrow(/not assigned to this system/);

    const viaGitOps = harness();
    await expect(
      viaGitOps.kind.reconcile({
        entity: sloEntity({
          systemRef: { apiVersion: "checkstack.dev/v1", kind: "System", name: "payments-api" },
          healthcheckRef: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "other-http" },
          target: 99.9,
          windowDays: 30,
        }),
        context: gitopsContext(),
      }),
    ).rejects.toThrow(/not assigned to this system/);

    for (const h of [viaRouter, viaGitOps]) {
      expect(h.rows.size).toBe(0);
      expect(h.fakes.broadcast).not.toHaveBeenCalled();
      expect(h.listAssignedCheckIds).toHaveBeenCalledWith({ systemId: SYSTEM_ID });
    }
  });
});
