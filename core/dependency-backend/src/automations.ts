/**
 * Dependency triggers + actions registered with the Automation Platform.
 *
 * Triggers expose the existing `dependencyHooks` as automation entry
 * points (`dependency.created`, `dependency.updated`, `dependency.deleted`).
 * Actions wrap `DependencyService.createDependency` / `deleteDependency`
 * so operators can build / remove edges from automation flows.
 *
 * The plan also mentions a `dependency.impact_propagated` trigger.
 * That event isn't emitted today — propagation runs synchronously
 * inside `evaluateAndNotifyDownstream`. Adding a hook there is a
 * separate change because it requires deciding what payload to pass
 * (which downstream systems were re-evaluated, what their new status
 * is, whether to deduplicate). Tracked as a follow-up in the plan;
 * not included in this chunk.
 *
 * Mutation actions emit their hook themselves (via the `emitHook`
 * factory dep) so downstream automations / caches react the same way
 * they do when the mutation comes in via RPC.
 */
import { z } from "zod";
import { configString, Versioned, type Hook } from "@checkstack/backend-api";
import {
  CATALOG_SYSTEM_OPTIONS_RESOLVER,
  CatalogApi,
} from "@checkstack/catalog-common";
import type {
  ActionDefinition,
  TriggerDefinition,
} from "@checkstack/automation-backend";
import {
  dryRunPlan,
  dryRunProblems,
  makeEntityDrivenTriggerSetup,
} from "@checkstack/automation-backend";
import { extractErrorMessage } from "@checkstack/common";
import {
  DEPENDENCY_OPTIONS_RESOLVER,
  DerivedStateSchema,
  ImpactTypeSchema,
} from "@checkstack/dependency-common";

import type { EntityHandle } from "@checkstack/automation-backend";
import { dependencyHooks } from "./hooks";
import type { DependencyService } from "./services/dependency-service";
import {
  removeDependencyEdge,
  toDependencyEdgeState,
  writeDependencyEdge,
  type DependencyEdgeState,
} from "./dependency-entity";

// ─── Payload schemas — match the hook payloads exactly ─────────────────

const dependencyCreatedPayloadSchema = z.object({
  dependencyId: z.string(),
  sourceSystemId: z.string(),
  targetSystemId: z.string(),
  impactType: ImpactTypeSchema,
});

const dependencyUpdatedPayloadSchema = z.object({
  dependencyId: z.string(),
  sourceSystemId: z.string(),
  targetSystemId: z.string(),
  impactType: ImpactTypeSchema,
});

const dependencyDeletedPayloadSchema = z.object({
  dependencyId: z.string(),
  sourceSystemId: z.string(),
  targetSystemId: z.string(),
});

const dependencyImpactPropagatedPayloadSchema = z.object({
  sourceSystemId: z.string(),
  affectedSystems: z.array(
    z.object({
      systemId: z.string(),
      previousState: DerivedStateSchema.nullable(),
      newState: DerivedStateSchema.nullable(),
    }),
  ),
  timestamp: z.string(),
});

// ─── Triggers ──────────────────────────────────────────────────────────

// These three triggers are ENTITY-DRIVEN (§10.5): the `dependency-edge`
// entity's change deriver fires `dependency.created/.updated/.deleted` via
// Stage-1 routing, so they no longer subscribe to a hook. A no-op `setup`
// keeps them in the editor's trigger catalog without re-introducing a hook.
export const dependencyCreatedTrigger: TriggerDefinition<
  z.infer<typeof dependencyCreatedPayloadSchema>
> = {
  id: "created",
  label: "Dependency created",
  description: "Fires when a new dependency edge is added between two systems",
  category: "Dependencies",
  icon: "Network",
  payloadSchema: dependencyCreatedPayloadSchema,
  setup: makeEntityDrivenTriggerSetup<
    z.infer<typeof dependencyCreatedPayloadSchema>
  >(),
  contextKey: (p) => p.dependencyId,
};

export const dependencyUpdatedTrigger: TriggerDefinition<
  z.infer<typeof dependencyUpdatedPayloadSchema>
> = {
  id: "updated",
  label: "Dependency updated",
  description:
    "Fires when an existing dependency's reactive state changes (impact type, source, target, or transitivity). A label-only edit does not fire this trigger.",
  category: "Dependencies",
  icon: "Network",
  payloadSchema: dependencyUpdatedPayloadSchema,
  setup: makeEntityDrivenTriggerSetup<
    z.infer<typeof dependencyUpdatedPayloadSchema>
  >(),
  contextKey: (p) => p.dependencyId,
};

export const dependencyDeletedTrigger: TriggerDefinition<
  z.infer<typeof dependencyDeletedPayloadSchema>
> = {
  id: "deleted",
  label: "Dependency deleted",
  description: "Fires when a dependency edge is removed",
  category: "Dependencies",
  icon: "Network",
  payloadSchema: dependencyDeletedPayloadSchema,
  setup: makeEntityDrivenTriggerSetup<
    z.infer<typeof dependencyDeletedPayloadSchema>
  >(),
  contextKey: (p) => p.dependencyId,
};

export const dependencyImpactPropagatedTrigger: TriggerDefinition<
  z.infer<typeof dependencyImpactPropagatedPayloadSchema>
> = {
  id: "impact_propagated",
  label: "Dependency impact propagated",
  description:
    "Fires once per upstream health change with the list of downstream systems whose derived state actually moved",
  category: "Dependencies",
  icon: "Network",
  payloadSchema: dependencyImpactPropagatedPayloadSchema,
  hook: dependencyHooks.impactPropagated,
  contextKey: (p) => p.sourceSystemId,
};

export const dependencyTriggers: TriggerDefinition<unknown>[] = [
  dependencyCreatedTrigger as TriggerDefinition<unknown>,
  dependencyUpdatedTrigger as TriggerDefinition<unknown>,
  dependencyDeletedTrigger as TriggerDefinition<unknown>,
  dependencyImpactPropagatedTrigger as TriggerDefinition<unknown>,
];

// ─── Action configs ────────────────────────────────────────────────────

const impactTypeSchema = ImpactTypeSchema.describe(
  "How the target is affected when the source is affected — `critical` propagates the upstream's status (degraded → degraded, down → down), `degraded` always pulls the downstream to degraded, `informational` warns only.",
);

const dependencyCreateConfigSchema = z.object({
  sourceSystemId: configString({
    "x-options-resolver": CATALOG_SYSTEM_OPTIONS_RESOLVER,
    "x-searchable": true,
  })
    .min(1)
    .max(200)
    .describe("The upstream system the target depends on")
    .meta({ title: "Source system" }),
  targetSystemId: configString({
    "x-options-resolver": CATALOG_SYSTEM_OPTIONS_RESOLVER,
    "x-searchable": true,
  })
    .min(1)
    .max(200)
    .describe("The downstream system that depends on the source")
    .meta({ title: "Target system" }),
  impactType: impactTypeSchema,
  transitive: z
    .boolean()
    .optional()
    .default(false)
    .describe("Also propagate impact through the source's own dependencies"),
  label: z
    .string()
    .max(200)
    .optional()
    .describe("Optional label shown on the dependency map"),
});

export type DependencyCreateConfig = z.infer<
  typeof dependencyCreateConfigSchema
>;

const dependencyRemoveConfigSchema = z.object({
  dependencyId: configString({
    "x-options-resolver": DEPENDENCY_OPTIONS_RESOLVER,
    "x-searchable": true,
  })
    .min(1)
    .max(200)
    .describe("The dependency to remove")
    .meta({ title: "Dependency" }),
});

export type DependencyRemoveConfig = z.infer<
  typeof dependencyRemoveConfigSchema
>;

// ─── Artifact type ─────────────────────────────────────────────────────

const dependencyArtifactSchema = z.object({
  dependencyId: z.string(),
  sourceSystemId: z.string(),
  targetSystemId: z.string(),
  impactType: ImpactTypeSchema,
});

export type DependencyArtifact = z.infer<typeof dependencyArtifactSchema>;

export const dependencyArtifactType = {
  id: "edge",
  label: "Dependency edge",
  description: "Source → target edge produced or removed by an automation",
  schema: dependencyArtifactSchema,
} as const;

// ─── Actions ───────────────────────────────────────────────────────────

export interface DependencyActionDeps {
  service: DependencyService;
  emitHook: <T>(hook: Hook<T>, payload: T) => Promise<void>;
  /** Resolver for the reactive `dependency-edge` entity (§10.5). */
  getDependencyEntity?: () => EntityHandle<DependencyEdgeState> | undefined;
}

/**
 * The exact input handed to `service.createDependency`. Shared by `execute`
 * and `dryRun` so the dry-run payload cannot drift from the real write.
 */
export function planDependencyCreate({
  config,
}: {
  config: DependencyCreateConfig;
}) {
  return {
    sourceSystemId: config.sourceSystemId,
    targetSystemId: config.targetSystemId,
    impactType: config.impactType,
    transitive: config.transitive,
    label: config.label,
    healthCheckRules: [],
  };
}

export function createDependencyActions(
  deps: DependencyActionDeps,
): ActionDefinition<unknown, unknown>[] {
  const createAction: ActionDefinition<
    DependencyCreateConfig,
    DependencyArtifact
  > = {
    id: "create",
    label: "Create dependency",
    description: "Add a dependency edge between two systems",
    category: "Dependencies",
    icon: "Network",
    config: new Versioned({
      version: 1,
      schema: dependencyCreateConfigSchema,
    }),
    produces: "edge",
    // Validates both systems (read through the run's service account), the
    // duplicate edge and the cycle check, then reports the edge it would add.
    // Writes nothing.
    dryRun: async ({ config, rpcClient }) => {
      const request = planDependencyCreate({ config });
      const problems: string[] = [];
      const catalog = rpcClient.forPlugin(CatalogApi);
      for (const [role, systemId] of [
        ["Source", config.sourceSystemId],
        ["Target", config.targetSystemId],
      ] as const) {
        const system = await catalog
          .getSystem({ systemId })
          .catch(() => null);
        if (!system) {
          problems.push(
            `${role} system ${systemId} was not found or the service account may not read it.`,
          );
        }
      }
      if (problems.length === 0) {
        const upstream = await deps.service.getDependencies({
          systemId: config.sourceSystemId,
          direction: "upstream",
        });
        if (upstream.some((d) => d.targetSystemId === config.targetSystemId)) {
          problems.push(
            `Dependency already exists between ${config.sourceSystemId} and ${config.targetSystemId}.`,
          );
        } else {
          const cycle = await deps.service.detectCycle({
            sourceSystemId: config.sourceSystemId,
            targetSystemId: config.targetSystemId,
          });
          if (cycle) {
            problems.push(
              `Cannot create dependency: would form a circular chain: ${cycle.join(" → ")}.`,
            );
          }
        }
      }
      if (problems.length > 0) return dryRunProblems({ problems });
      return dryRunPlan({
        summary: `Would add a ${config.impactType} dependency: ${config.targetSystemId} depends on ${config.sourceSystemId}.`,
        payload: request,
      });
    },
    execute: async ({ config, logger }) => {
      try {
        // Drive the create through the reactive `dependency-edge` entity
        // (§10.5): the REAL create (with cycle/duplicate validation that may
        // throw) runs INSIDE `apply`, so `prev` is snapshotted (absent →
        // null) BEFORE the insert and the deriver fires `dependency.created`.
        // The id is generated up front so the create's `prev` snapshot reads
        // the not-yet-existing row as absent.
        const dependencyId = crypto.randomUUID();
        let created!: Awaited<
          ReturnType<typeof deps.service.createDependency>
        >;
        await writeDependencyEdge({
          handle: deps.getDependencyEntity?.(),
          dependencyId,
          apply: async () => {
            created = await deps.service.createDependency(
              planDependencyCreate({ config }),
              dependencyId,
            );
            return toDependencyEdgeState(created);
          },
        });
        logger.info(`Automation created dependency ${created.id}`);
        return {
          success: true,
          externalId: created.id,
          artifact: {
            dependencyId: created.id,
            sourceSystemId: created.sourceSystemId,
            targetSystemId: created.targetSystemId,
            impactType: created.impactType,
          },
        };
      } catch (error) {
        // Both duplicate-edge and cycle detection throw — surface the
        // user-facing message so the run-detail UI shows the reason.
        return { success: false, error: extractErrorMessage(error) };
      }
    },
  };

  const removeAction: ActionDefinition<
    DependencyRemoveConfig,
    DependencyArtifact
  > = {
    id: "remove",
    label: "Remove dependency",
    description: "Delete a dependency edge by id",
    category: "Dependencies",
    icon: "Network",
    config: new Versioned({
      version: 1,
      schema: dependencyRemoveConfigSchema,
    }),
    produces: "edge",
    // Looks the edge up and reports what would be deleted. Deletes nothing.
    dryRun: async ({ config }) => {
      const existing = await deps.service.getDependencyById(
        config.dependencyId,
      );
      if (!existing) {
        return dryRunProblems({
          problems: [`Dependency not found: ${config.dependencyId}`],
        });
      }
      return dryRunPlan({
        summary: `Would delete the ${existing.impactType} dependency ${existing.id} (${existing.targetSystemId} depends on ${existing.sourceSystemId}).`,
        payload: {
          before: {
            dependencyId: existing.id,
            sourceSystemId: existing.sourceSystemId,
            targetSystemId: existing.targetSystemId,
            impactType: existing.impactType,
          },
          after: null,
        },
      });
    },
    execute: async ({ config, logger }) => {
      const existing = await deps.service.getDependencyById(config.dependencyId);
      if (!existing) {
        return {
          success: false,
          error: `Dependency not found: ${config.dependencyId}`,
        };
      }
      // Drive the delete through the reactive `dependency-edge` entity
      // tombstone (§10.5); the REAL delete runs INSIDE `apply`, so `prev` is
      // snapshotted before it and the deriver fires `dependency.deleted`.
      let removed = false;
      await removeDependencyEdge({
        handle: deps.getDependencyEntity?.(),
        dependencyId: existing.id,
        apply: async () => {
          removed = await deps.service.deleteDependency(config.dependencyId);
        },
      });
      if (!removed) {
        return {
          success: false,
          error: `Dependency ${config.dependencyId} disappeared mid-delete`,
        };
      }
      logger.info(`Automation removed dependency ${existing.id}`);
      return {
        success: true,
        externalId: existing.id,
        artifact: {
          dependencyId: existing.id,
          sourceSystemId: existing.sourceSystemId,
          targetSystemId: existing.targetSystemId,
          impactType: existing.impactType,
        },
      };
    },
  };

  return [
    createAction as ActionDefinition<unknown, unknown>,
    removeAction as ActionDefinition<unknown, unknown>,
  ];
}
