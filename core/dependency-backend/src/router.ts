import { ORPCError } from "@orpc/server";
import { dependencyContract } from "@checkstack/dependency-common";
import { implementContract, notFound } from "@checkstack/backend-api";
import type { DependencyService } from "./services/dependency-service";
import type { DependencyLifecycle } from "./services/dependency-lifecycle";
import { DependencyCycleError } from "./services/cycle-error";
import type { DependencyCycleErrorData } from "@checkstack/dependency-common";
import { buildSystemStatuses } from "./services/fetch-system-statuses";
import type {
  WarningEvaluationService,
  SystemStatus,
} from "./services/warning-evaluation-service";
import type { InferClient } from "@checkstack/common";
import { extractErrorMessage } from "@checkstack/common";
import { CatalogApi } from "@checkstack/catalog-common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import {
  authorizeTargetSystem,
  edgeBelongsToSystem,
  edgesVisibleToCaller,
  filterEdgesToReadable,
  readableEndpointIds,
} from "./edge-access";

/**
 * RPC router for dependencies. Every create / update / delete goes through the
 * shared {@link DependencyLifecycle} (also used by the GitOps
 * `System.dependencies` extension); the router keeps only the RPC caller's
 * authorization (target-system role, source pairing) and ORPC error mapping.
 */
export function createRouter({
  service,
  lifecycle,
  warningService,
  catalogClient,
  healthCheckClient,
}: {
  service: DependencyService;
  lifecycle: DependencyLifecycle;
  warningService: WarningEvaluationService;
  catalogClient: InferClient<typeof CatalogApi>;
  healthCheckClient: InferClient<typeof HealthCheckApi>;
}) {
  /**
   * Fetch system statuses (incl. per-environment slices) for warning
   * evaluation. Delegates to the shared builder so the router and the
   * notification sidecar produce identical data.
   */
  async function fetchSystemStatuses(
    systemIds: string[],
  ): Promise<Map<string, SystemStatus>> {
    return buildSystemStatuses({
      systemIds,
      catalogClient,
      healthCheckClient,
    });
  }

  const os = implementContract(dependencyContract);

  return os.router({
    listSystemDependencies: os.listSystemDependencies.handler(async ({ input, context }) => {
      const deps = await service.getDependencies({
        systemId: input.systemId,
        direction: input.direction,
      });
      // The anchor system is authorized by the contract (idParam); hide edges
      // whose OTHER endpoint the caller cannot read.
      const readable = await readableEndpointIds({
        user: context.user,
        auth: context.auth,
        edges: deps,
      });
      return {
        dependencies: filterEdgesToReadable({
          edges: deps,
          readable,
          anchorSystemId: input.systemId,
        }),
      };
    }),

    listDependencies: os.listDependencies.handler(async ({ context }) => {
      const deps = await service.getAllDependencies();
      // The map rule grants the topology view, not every system: only edges
      // whose BOTH endpoints the caller can read are returned.
      const readable = await readableEndpointIds({
        user: context.user,
        auth: context.auth,
        edges: deps,
      });
      return { dependencies: filterEdgesToReadable({ edges: deps, readable }) };
    }),

    getBulkWarnings: os.getBulkWarnings.handler(async ({ input, context }) => {
      // Only edges whose systems the caller can read (see `accessNote`): an
      // unreadable upstream must not leak its name or its health.
      const allDeps = await edgesVisibleToCaller({
        user: context.user,
        auth: context.auth,
        edges: await service.getAllDependencies(),
      });

      // Collect all system IDs that need status evaluation
      const allSystemIds = new Set<string>(input.systemIds);
      for (const dep of allDeps) {
        allSystemIds.add(dep.sourceSystemId);
        allSystemIds.add(dep.targetSystemId);
      }

      const statuses = await fetchSystemStatuses([...allSystemIds]);
      const warningMap = warningService.evaluateWarnings({
        systemIds: input.systemIds,
        allDependencies: allDeps,
        systemStatuses: statuses,
      });

      // Convert map to record for API output
      const warnings: Record<string, NonNullable<ReturnType<typeof warningMap.get>>> = {};
      for (const systemId of input.systemIds) {
        const warning = warningMap.get(systemId);
        if (warning) {
          warnings[systemId] = warning;
        }
      }

      return { warnings };
    }),

    getWarningsForSystem: os.getWarningsForSystem.handler(
      async ({ input, context }) => {
        // Same caller-visible edge subset as getBulkWarnings.
        const allDeps = await edgesVisibleToCaller({
          user: context.user,
          auth: context.auth,
          edges: await service.getAllDependencies(),
        });

        const allSystemIds = new Set<string>([input.systemId]);
        for (const dep of allDeps) {
          allSystemIds.add(dep.sourceSystemId);
          allSystemIds.add(dep.targetSystemId);
        }

        const statuses = await fetchSystemStatuses([...allSystemIds]);
        const warningMap = warningService.evaluateWarnings({
          systemIds: [input.systemId],
          allDependencies: allDeps,
          systemStatuses: statuses,
        });

         
        return warningMap.get(input.systemId) ?? null;
      },
    ),

    createDependency: os.createDependency.handler(
      async ({ input, context }) => {
        // The source is authorized by the contract (parent manage). The
        // edge inherits access through BOTH systems, so the target must be
        // manageable too, or the creator could not edit the edge afterwards.
        const targetVerdict = await authorizeTargetSystem({
          user: context.user,
          auth: context.auth,
          targetSystemId: input.targetSystemId,
        });
        if (targetVerdict === "not-found") {
          throw notFound({ what: "Target system" });
        }
        if (targetVerdict === "forbidden") {
          throw new ORPCError("FORBIDDEN", {
            message:
              "You need the Editor role on the target system too: a dependency is changed with a role on both systems it connects.",
          });
        }
        try {
          // The shared write path (also used by GitOps): entity write,
          // validation, declared effects.
          return await lifecycle.createDependency({
            input,
            caller: "rpc",
            emitHook: context.emitHook,
          });
        } catch (error) {
          const message = extractErrorMessage(error);
          if (error instanceof DependencyCycleError) {
            const data: DependencyCycleErrorData = {
              code: "DEPENDENCY_CYCLE",
              systemIds: error.systemIds,
            };
            throw new ORPCError("BAD_REQUEST", { message, data });
          }
          if (
            message.includes("circular chain") ||
            message.includes("already exists")
          ) {
            throw new ORPCError("BAD_REQUEST", { message });
          }
          throw error;
        }
      },
    ),

    updateDependency: os.updateDependency.handler(
      async ({ input, context }) => {
        // Probe existence first so a missing dependency still surfaces as
        // NOT_FOUND without driving an entity write.
        const exists = await service.getDependencyById(input.id);
        // The contract authorized the edge by its id (a role on BOTH systems).
        // `systemId` must still name the edge's source, so a stale or forged
        // pairing is rejected as not found.
        if (!exists || !edgeBelongsToSystem({ edge: exists, systemId: input.systemId })) {
          throw notFound({ what: "Dependency" });
        }

        const result = await lifecycle.updateDependency({
          input,
          caller: "rpc",
          emitHook: context.emitHook,
        });
        if (!result) {
          throw notFound({ what: "Dependency" });
        }
        return result;
      },
    ),

    deleteDependency: os.deleteDependency.handler(
      async ({ input, context }) => {
        const existing = await service.getDependencyById(input.id);
        // The contract authorized the edge by its id; `systemId` must still
        // name its source system (integrity check on the pairing).
        if (
          existing &&
          !edgeBelongsToSystem({ edge: existing, systemId: input.systemId })
        ) {
          throw notFound({ what: "Dependency" });
        }

        return lifecycle.deleteDependency({
          id: input.id,
          caller: "rpc",
          emitHook: context.emitHook,
        });
      },
    ),

    getNodePositions: os.getNodePositions.handler(async ({ context }) => {
      const userId =
        context.user && "id" in context.user ? context.user.id : undefined;
      if (!userId) {
        return { positions: [] };
      }
      return { positions: await service.getNodePositions(userId) };
    }),

    saveNodePositions: os.saveNodePositions.handler(
      async ({ input, context }) => {
        const userId =
          context.user && "id" in context.user ? context.user.id : undefined;
        if (!userId) {
          throw new ORPCError("UNAUTHORIZED", {
            message: "User ID required to save positions",
          });
        }
        await service.saveNodePositions({
          userId,
          positions: input.positions,
        });
        return { success: true };
      },
    ),
  });
}
