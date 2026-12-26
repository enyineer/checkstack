import {
  dependencyContract,
  dependencyResourceTypes,
  DEPENDENCY_CHANGED,
  DEPENDENCY_WARNINGS_CHANGED,
  type Dependency,
} from "@checkstack/dependency-common";
import {
  emitResourceLifecycle,
  runDeclaredProcedureEffects,
  type AuthService,
  type EmitHookFn,
  type WriteCaller,
} from "@checkstack/backend-api";
import { type Logger } from "@checkstack/common";
import type { SignalService } from "@checkstack/signal-common";
import type { EntityHandle } from "@checkstack/automation-backend-api";
import {
  removeDependencyEdge,
  toDependencyEdgeState,
  writeDependencyEdge,
  type DependencyEdgeState,
} from "../dependency-entity";
import type { DependencyService } from "./dependency-service";

/** The service methods the lifecycle drives (a `Pick` so tests can fake it). */
export type DependencyLifecycleStore = Pick<
  DependencyService,
  | "createDependency"
  | "updateDependency"
  | "deleteDependency"
  | "getDependencyById"
  | "inTransaction"
>;

export interface DependencyLifecycleDeps {
  service: DependencyLifecycleStore;
  signalService: Pick<SignalService, "broadcast">;
  /** Releases a deleted edge's team grants (the contract's `deletes`). */
  auth: Pick<AuthService, "deleteObjectRelations"> | undefined;
  logger: Logger;
  /** Resolver for the reactive `dependency-edge` entity (§10.5). */
  getDependencyEntity: () => EntityHandle<DependencyEdgeState> | undefined;
  /**
   * The plugin's hook emitter (available from `afterPluginsReady`). A caller
   * with its own (an RPC context) passes it per call instead. Optional so
   * tests can omit it; without any emitter nothing is announced.
   */
  getEmitHook?: () => EmitHookFn | undefined;
}

export type CreateDependencyInput = Parameters<
  DependencyService["createDependency"]
>[0];
export type UpdateDependencyInput = Parameters<
  DependencyService["updateDependency"]
>[0];

/** The top-level fields of an update the caller actually set. */
const changedFieldsOf = (input: UpdateDependencyInput): string[] =>
  (["impactType", "transitive", "label", "healthCheckRules"] as const).filter(
    (field) => input[field] !== undefined,
  );

/** Thrown inside an entity `apply` to abort an update of a missing edge. */
class DependencyGoneError extends Error {}

/**
 * The ONE write path for dependency edges. The RPC router and the GitOps
 * `System.dependencies` extension both call it, so every side effect of a
 * create, update or delete (validation such as duplicate and cycle detection
 * inside the service, the reactive `dependency-edge` entity write that fires
 * the `dependency.*` triggers and records history, the `DEPENDENCY_CHANGED` /
 * `DEPENDENCY_WARNINGS_CHANGED` signals, grant release on delete) happens the
 * same way whoever writes. Authorization and ORPC error mapping stay in the
 * router.
 *
 * `caller` says whether the RPC framework already runs the procedure's
 * declared effects (`meta.emits`, `meta.deletes`); for an `"internal"` caller
 * the lifecycle runs the SAME declaration itself.
 */
export function createDependencyLifecycle(deps: DependencyLifecycleDeps) {
  const { service, signalService, auth, logger, getDependencyEntity } = deps;

  const emitter = (emitHook: EmitHookFn | undefined) =>
    emitHook ?? deps.getEmitHook?.();

  const runDeclared = async ({
    caller,
    procedure,
    input,
    output,
  }: {
    caller: WriteCaller;
    procedure: Parameters<typeof runDeclaredProcedureEffects>[0]["procedure"];
    input: unknown;
    output: unknown;
  }): Promise<void> => {
    if (caller === "rpc") return;
    await runDeclaredProcedureEffects({
      procedure,
      input,
      output,
      broadcast: ({ signal, payload }) =>
        signalService.broadcast({ signal, payload }),
      auth,
      logger,
    });
  };

  return {
    /**
     * Create an edge. Throws when it already exists or would close a cycle
     * (the service's validation).
     */
    async createDependency({
      input,
      caller,
      emitHook,
    }: {
      input: CreateDependencyInput;
      caller: WriteCaller;
      emitHook?: EmitHookFn;
    }): Promise<Dependency> {
      // Drive the create through the reactive `dependency-edge` entity
      // (§10.5): `apply` performs the REAL `dependencies` write (including
      // the cycle/duplicate validation that may throw) and returns the new
      // reactive state; the deriver fires `dependency.created`. The id is
      // generated up front so the handle is keyed on it and the create's
      // `prev` snapshot reads the not-yet-existing row as absent. A throwing
      // `apply` appends no transition and emits nothing.
      const dependencyId = crypto.randomUUID();
      let result!: Dependency;
      await writeDependencyEdge({
        handle: getDependencyEntity(),
        dependencyId,
        // The insert and the outbox event share ONE transaction.
        apply: () =>
          service.inTransaction({
            run: async ({ tx, store }) => {
              result = await store.createDependency(input, dependencyId);
              const emit = emitter(emitHook);
              if (emit) {
                await emitResourceLifecycle({
                  emitHook: emit,
                  tx,
                  event: "created",
                  resourceType: dependencyResourceTypes.dependency,
                  ids: [result.id],
                });
              }
              return toDependencyEdgeState(result);
            },
          }),
      });
      await runDeclared({
        caller,
        procedure: dependencyContract.createDependency,
        input,
        output: result,
      });
      return result;
    },

    /** Update an edge. Returns `undefined` when it does not exist. */
    async updateDependency({
      input,
      caller,
      emitHook,
    }: {
      input: UpdateDependencyInput;
      caller: WriteCaller;
      emitHook?: EmitHookFn;
    }): Promise<Dependency | undefined> {
      // The REAL update runs INSIDE `apply`, so `prev` is snapshotted before
      // the write and the deriver fires `dependency.updated`.
      let result: Dependency | undefined;
      try {
        await writeDependencyEdge({
          handle: getDependencyEntity(),
          dependencyId: input.id,
          apply: () =>
            service.inTransaction({
              run: async ({ tx, store }) => {
                const updated = await store.updateDependency(input);
                if (!updated) throw new DependencyGoneError(input.id);
                result = updated;
                const emit = emitter(emitHook);
                const changedFields = changedFieldsOf(input);
                if (emit && changedFields.length > 0) {
                  await emitResourceLifecycle({
                    emitHook: emit,
                    tx,
                    event: "updated",
                    resourceType: dependencyResourceTypes.dependency,
                    ids: [updated.id],
                    changedFields,
                  });
                }
                return toDependencyEdgeState(updated);
              },
            }),
        });
      } catch (error) {
        if (error instanceof DependencyGoneError) return undefined;
        throw error;
      }
      await runDeclared({
        caller,
        procedure: dependencyContract.updateDependency,
        input,
        output: result,
      });
      return result;
    },

    /** Delete an edge. `success` is false when it did not exist. */
    async deleteDependency({
      id,
      caller,
      emitHook,
    }: {
      id: string;
      caller: WriteCaller;
      emitHook?: EmitHookFn;
    }): Promise<{ success: boolean }> {
      const existing = await service.getDependencyById(id);

      // Drive the delete through the reactive `dependency-edge` entity
      // tombstone (§10.5). The REAL delete runs INSIDE `apply`, so `prev` is
      // snapshotted before it and the deriver fires `dependency.deleted`.
      let success = false;
      await removeDependencyEdge({
        handle: getDependencyEntity(),
        dependencyId: id,
        apply: () =>
          service.inTransaction({
            run: async ({ tx, store }) => {
              success = await store.deleteDependency(id);
              const emit = emitter(emitHook);
              if (emit && success) {
                await emitResourceLifecycle({
                  emitHook: emit,
                  tx,
                  event: "deleted",
                  resourceType: dependencyResourceTypes.dependency,
                  ids: [id],
                });
              }
            },
          }),
      });

      if (success && existing) {
        await signalService.broadcast({
          signal: DEPENDENCY_CHANGED,
          payload: {
            dependencyId: id,
            sourceSystemId: existing.sourceSystemId,
            targetSystemId: existing.targetSystemId,
            action: "deleted",
          },
        });
        await signalService.broadcast({
          signal: DEPENDENCY_WARNINGS_CHANGED,
          payload: {
            affectedSystemIds: [existing.sourceSystemId],
          },
        });
      }

      const output = { success };
      await runDeclared({
        caller,
        procedure: dependencyContract.deleteDependency,
        input: { id, systemId: existing?.sourceSystemId },
        output,
      });
      return output;
    },
  };
}

/**
 * The cascade of a deleted catalog system: drop every edge touching it and
 * announce the removed edge ids as `core.resource.deleted` (a delete path of
 * its own, outside the RPC / GitOps lifecycle above).
 */
export async function removeSystemEdges({
  service,
  emitHook,
  systemId,
}: {
  service: Pick<DependencyService, "removeSystemDependencies" | "inTransaction">;
  emitHook: EmitHookFn;
  systemId: string;
}): Promise<void> {
  // The cascade and its outbox event share ONE transaction.
  await service.inTransaction({
    run: async ({ tx, store }) => {
      const removedIds = await store.removeSystemDependencies(systemId);
      await emitResourceLifecycle({
        emitHook,
        tx,
        event: "deleted",
        resourceType: dependencyResourceTypes.dependency,
        ids: removedIds,
      });
    },
  });
}

export type DependencyLifecycle = ReturnType<typeof createDependencyLifecycle>;
