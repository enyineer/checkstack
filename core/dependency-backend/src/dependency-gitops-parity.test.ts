import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import { type ReconcileContext } from "@checkstack/gitops-backend-api";
import {
  DEPENDENCY_CHANGED,
  DEPENDENCY_WARNINGS_CHANGED,
  type Dependency,
} from "@checkstack/dependency-common";
import {
  createMockLogger,
  createMockRpcContext,
} from "@checkstack/test-utils-backend";
import type { EntityHandle } from "@checkstack/automation-backend-api";
import type { DependencyEdgeState } from "./dependency-entity";
import { createRouter } from "./router";
import { buildSystemDependenciesExtension } from "./dependency-gitops-kinds";
import {
  createDependencyLifecycle,
  type DependencyLifecycleStore,
} from "./services/dependency-lifecycle";
import type { DependencyService } from "./services/dependency-service";
import { withInTransactionFake } from "./services/in-transaction-fake";

/**
 * Parity: a `System.dependencies` GitOps reconcile and the RPC router MUST
 * change an edge with the same side effects (the reactive `dependency-edge`
 * entity write that fires the `dependency.*` triggers, the
 * `DEPENDENCY_CHANGED` / `DEPENDENCY_WARNINGS_CHANGED` signals, grant release
 * on delete) and the same validation (duplicate / cycle detection). Both paths
 * run against the same fakes; the recorded effects are compared with the
 * generated edge ids normalized.
 */

const SRC = "00000000-0000-4000-8000-0000000000a1";
const DST = "00000000-0000-4000-8000-0000000000b2";

type Effect =
  | { kind: "signal"; id: string; payload: unknown }
  | { kind: "entity.mutate"; id: string; next: unknown }
  | { kind: "entity.remove"; id: string }
  | { kind: "grants.release"; objectType: string; objectId: string };

function createFakeStore(): DependencyLifecycleStore &
  Pick<DependencyService, "getDependencies"> & { rows: Map<string, Dependency> } {
  const rows = new Map<string, Dependency>();
  const fake: Omit<DependencyLifecycleStore, "inTransaction"> &
    Pick<DependencyService, "getDependencies"> & { rows: Map<string, Dependency> } = {
    rows,
    createDependency: async (input, id = crypto.randomUUID()) => {
      for (const row of rows.values()) {
        if (
          row.sourceSystemId === input.sourceSystemId &&
          row.targetSystemId === input.targetSystemId
        ) {
          throw new Error(
            `Dependency already exists between ${input.sourceSystemId} and ${input.targetSystemId}`,
          );
        }
        if (
          row.sourceSystemId === input.targetSystemId &&
          row.targetSystemId === input.sourceSystemId
        ) {
          throw new Error(
            "Cannot create dependency: would form a circular chain: a → b → a",
          );
        }
      }
      const created: Dependency = {
        id,
        sourceSystemId: input.sourceSystemId,
        targetSystemId: input.targetSystemId,
        impactType: input.impactType,
        transitive: input.transitive ?? false,
        label: input.label ?? null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
      };
      rows.set(id, created);
      return created;
    },
    updateDependency: async (input) => {
      const row = rows.get(input.id);
      if (!row) return undefined;
      const updated: Dependency = {
        ...row,
        impactType: input.impactType ?? row.impactType,
        transitive: input.transitive ?? row.transitive,
        label: input.label === undefined ? row.label : input.label,
      };
      rows.set(row.id, updated);
      return updated;
    },
    deleteDependency: async (id) => rows.delete(id),
    getDependencyById: async (id) => rows.get(id),
    getDependencies: async ({ systemId }) =>
      [...rows.values()].filter((row) => row.sourceSystemId === systemId),
  };
  return withInTransactionFake(fake) as unknown as typeof fake &
    DependencyLifecycleStore;
}

function world() {
  const store = createFakeStore();
  const effects: Effect[] = [];
  const broadcast = async <T,>({
    signal,
    payload,
  }: {
    signal: { id: string };
    payload: T;
  }) => {
    effects.push({ kind: "signal", id: signal.id, payload });
  };
  const deleteObjectRelations = async ({
    objectType,
    objectId,
  }: {
    objectType: string;
    objectId: string;
  }) => {
    effects.push({ kind: "grants.release", objectType, objectId });
  };
  const handle = {
    mutate: async ({
      id,
      apply,
    }: {
      id: string;
      apply: () => Promise<DependencyEdgeState>;
    }) => {
      const next = await apply();
      effects.push({ kind: "entity.mutate", id, next });
      return next;
    },
    remove: async ({ id, apply }: { id: string; apply: () => Promise<void> }) => {
      await apply();
      effects.push({ kind: "entity.remove", id });
    },
  } as unknown as EntityHandle<DependencyEdgeState>;
  const lifecycle = createDependencyLifecycle({
    service: store,
    signalService: { broadcast },
    auth: { deleteObjectRelations },
    logger: createMockLogger(),
    getDependencyEntity: () => handle,
  });
  const router = createRouter({
    service: store as unknown as DependencyService,
    lifecycle,
    warningService: {} as never,
    catalogClient: {} as never,
    healthCheckClient: {} as never,
  });
  const extension = buildSystemDependenciesExtension({
    getService: () => store,
    getLifecycle: () => lifecycle,
  });
  const base = createMockRpcContext({
    pluginMetadata: testPluginMetadata({ pluginId: "dependency" }),
    broadcastSignal: broadcast,
  });
  const context = {
    ...base,
    auth: { ...base.auth, deleteObjectRelations },
  };
  const reconcileContext = {
    logger: createMockLogger(),
    resolveEntityRef: async ({ entityName }: { entityName: string }) =>
      ({ src: SRC, dst: DST })[entityName],
    resolveSecretsBySchema: async ({ value }: { value: unknown }) => ({
      resolved: value,
      warnings: [],
    }),
  } as unknown as ReconcileContext;
  const reconcile = (
    spec: Array<{
      targetRef: { apiVersion: string; kind: "System"; name: string };
      impactType: "informational" | "degraded" | "critical";
      transitive: boolean;
      label?: string;
    }>,
    sourceSystemId = SRC,
  ) =>
    extension.reconcile({
      entity: { metadata: { name: "src" } } as never,
      extensionSpec: spec,
      entityId: sourceSystemId,
      context: reconcileContext,
    });
  return { store, effects, router, context, reconcile };
}

/** Replace generated edge ids with a stable placeholder so runs compare. */
function normalize({ effects, ids }: { effects: Effect[]; ids: string[] }) {
  const text = JSON.stringify(effects);
  return JSON.parse(
    ids.reduce((acc, id, index) => acc.split(id).join(`<edge-${index}>`), text),
  ) as unknown;
}

describe("Dependency: GitOps and RPC writes have the same side effects", () => {
  it("create", async () => {
    const rpc = world();
    const created = await call(
      rpc.router.createDependency,
      {
        sourceSystemId: SRC,
        targetSystemId: DST,
        impactType: "critical",
        transitive: false,
        healthCheckRules: [],
      },
      { context: rpc.context },
    );

    const gitops = world();
    await gitops.reconcile([
      { targetRef: { apiVersion: "checkstack.dev/v1", kind: "System", name: "dst" }, impactType: "critical", transitive: false },
    ]);
    const [gitopsEdge] = [...gitops.store.rows.keys()];

    expect(normalize({ effects: gitops.effects, ids: [gitopsEdge!] })).toEqual(
      normalize({ effects: rpc.effects, ids: [created.id] }),
    );
    // The GitOps create used to skip the entity write (no `dependency.created`
    // trigger, no history) and every signal.
    expect(gitops.effects.map((effect) => effect.kind)).toEqual([
      "entity.mutate",
      "signal",
      "signal",
    ]);
    expect(
      gitops.effects.flatMap((effect) => (effect.kind === "signal" ? [effect.id] : [])),
    ).toEqual([DEPENDENCY_CHANGED.id, DEPENDENCY_WARNINGS_CHANGED.id]);
  });

  it("update", async () => {
    const seed = async (w: ReturnType<typeof world>) =>
      w.store.createDependency({
        sourceSystemId: SRC,
        targetSystemId: DST,
        impactType: "degraded",
        transitive: false,
        healthCheckRules: [],
      });

    const rpc = world();
    const rpcEdge = await seed(rpc);
    await call(
      rpc.router.updateDependency,
      { id: rpcEdge.id, systemId: SRC, impactType: "critical", transitive: true, label: "db" },
      { context: rpc.context },
    );

    const gitops = world();
    const gitopsEdge = await seed(gitops);
    await gitops.reconcile([
      {
        targetRef: { apiVersion: "checkstack.dev/v1", kind: "System", name: "dst" },
        impactType: "critical",
        transitive: true,
        label: "db",
      },
    ]);

    expect(normalize({ effects: gitops.effects, ids: [gitopsEdge.id] })).toEqual(
      normalize({ effects: rpc.effects, ids: [rpcEdge.id] }),
    );
    expect(gitops.effects.map((effect) => effect.kind)).toEqual([
      "entity.mutate",
      "signal",
      "signal",
    ]);
  });

  it("delete", async () => {
    const seed = async (w: ReturnType<typeof world>) =>
      w.store.createDependency({
        sourceSystemId: SRC,
        targetSystemId: DST,
        impactType: "degraded",
        transitive: false,
        healthCheckRules: [],
      });

    const rpc = world();
    const rpcEdge = await seed(rpc);
    await call(
      rpc.router.deleteDependency,
      { id: rpcEdge.id, systemId: SRC },
      { context: rpc.context },
    );

    const gitops = world();
    const gitopsEdge = await seed(gitops);
    await gitops.reconcile([]);

    expect(normalize({ effects: gitops.effects, ids: [gitopsEdge.id] })).toEqual(
      normalize({ effects: rpc.effects, ids: [rpcEdge.id] }),
    );
    // Regression: the GitOps delete used to skip the tombstone, the signals
    // and the grant release.
    expect(gitops.effects.map((effect) => effect.kind)).toEqual([
      "entity.remove",
      "signal",
      "signal",
      "grants.release",
    ]);
    expect(gitops.store.rows.size).toBe(0);
  });

  it("a create that would close a cycle is rejected on both paths with no side effects", async () => {
    const seedReverse = async (w: ReturnType<typeof world>) =>
      w.store.createDependency({
        sourceSystemId: DST,
        targetSystemId: SRC,
        impactType: "degraded",
        transitive: false,
        healthCheckRules: [],
      });

    const rpc = world();
    await seedReverse(rpc);
    await expect(
      call(
        rpc.router.createDependency,
        {
          sourceSystemId: SRC,
          targetSystemId: DST,
          impactType: "critical",
          transitive: false,
          healthCheckRules: [],
        },
        { context: rpc.context },
      ),
    ).rejects.toThrow(/circular chain/);

    const gitops = world();
    await seedReverse(gitops);
    await expect(
      gitops.reconcile([
        { targetRef: { apiVersion: "checkstack.dev/v1", kind: "System", name: "dst" }, impactType: "critical", transitive: false },
      ]),
    ).rejects.toThrow(/circular chain/);

    expect(rpc.effects).toEqual([]);
    expect(gitops.effects).toEqual([]);
    expect(gitops.store.rows.size).toBe(1);
  });
});
