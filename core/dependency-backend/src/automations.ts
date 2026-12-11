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
import { defineArtifactType, entityRef } from "@checkstack/automation-backend";
import { z } from "zod";
import {
  configBoolean,
  configString,
  Versioned,
  withConfigMeta,
  type Hook,
} from "@checkstack/backend-api";
import {
  catalogResourceTypes,
  CatalogApi,
} from "@checkstack/catalog-common";
import type {
  DefinedAction,
  DefinedTrigger,
} from "@checkstack/automation-backend";
import {
  defineAction,
  defineTrigger,
  dryRunPlan,
  dryRunProblems,
  defineEntityTrigger,
} from "@checkstack/automation-backend";
import { extractErrorMessage } from "@checkstack/common";
import {
  dependencyResourceTypes,
  DerivedStateSchema,
  IMPACT_TYPE_LABELS,
  ImpactTypeSchema,
} from "@checkstack/dependency-common";

import type { EntityHandle } from "@checkstack/automation-backend";
import { dependencyHooks } from "./hooks";
import type { DependencyService } from "./services/dependency-service";
import {
  dependencyChangeToPayload,
  dependencyEdgeEntity,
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
  sourceSystemId: entityRef("catalog.system").describe(
    "The upstream system whose health change propagated. The run is about this system.",
  ),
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

// These three triggers are ENTITY-DRIVEN: declared on the `dependency-edge`
// entity (see `dependency-entity.ts`) and fired by its changes
// (`dependency.created/.updated/.deleted`).
export const dependencyCreatedTrigger = defineEntityTrigger({
  entity: dependencyEdgeEntity,
  id: "created",
  label: "Dependency created",
  description: "Fires when a new dependency edge is added between two systems",
  category: "Dependencies",
  icon: "Network",
  payloadSchema: dependencyCreatedPayloadSchema,
  toPayload: dependencyChangeToPayload,
  contextKey: (p) => p.dependencyId,
  when: (changed) => changed.prev === null && changed.next !== null,
});

export const dependencyUpdatedTrigger = defineEntityTrigger({
  entity: dependencyEdgeEntity,
  id: "updated",
  label: "Dependency updated",
  description:
    "Fires when an existing dependency's reactive state changes (impact type, source, target, or transitivity). A label-only edit does not fire this trigger.",
  category: "Dependencies",
  icon: "Network",
  payloadSchema: dependencyUpdatedPayloadSchema,
  toPayload: dependencyChangeToPayload,
  contextKey: (p) => p.dependencyId,
  when: (changed) => changed.prev !== null && changed.next !== null,
});

export const dependencyDeletedTrigger = defineEntityTrigger({
  entity: dependencyEdgeEntity,
  id: "deleted",
  label: "Dependency deleted",
  description: "Fires when a dependency edge is removed",
  category: "Dependencies",
  icon: "Network",
  payloadSchema: dependencyDeletedPayloadSchema,
  toPayload: dependencyChangeToPayload,
  contextKey: (p) => p.dependencyId,
  when: (changed) => changed.next === null,
});

export const dependencyImpactPropagatedTrigger = defineTrigger({
  id: "impact_propagated",
  label: "Dependency impact propagated",
  description:
    "Fires once per upstream health change with the list of downstream systems whose derived state actually moved",
  category: "Dependencies",
  icon: "Network",
  payloadSchema: dependencyImpactPropagatedPayloadSchema,
  hook: dependencyHooks.impactPropagated,
  contextKey: (p) => p.sourceSystemId,
});

/** The triggers the `dependency-edge` entity fires, in declaration order. */
export const dependencyEntityTriggers = [
  dependencyCreatedTrigger,
  dependencyUpdatedTrigger,
  dependencyDeletedTrigger,
];

/** The hook-backed dependency triggers (registered directly, not entity-driven). */
export const dependencyTriggers: DefinedTrigger[] = [
  dependencyImpactPropagatedTrigger,
];

// ─── Action configs ────────────────────────────────────────────────────

const impactTypeSchema = withConfigMeta(
  ImpactTypeSchema.describe(
    "How the target is affected when the source is affected — `critical` propagates the upstream's status (degraded → degraded, down → down), `degraded` always pulls the downstream to degraded, `informational` warns only.",
  ),
  {
    "x-enum-labels": IMPACT_TYPE_LABELS,
    "x-help": {
      summary: "How much a problem upstream changes the target's shown status.",
      details:
        "Pick critical only for a hard dependency the target cannot work without. informational is a safe start: it adds a warning without changing any status.",
      example: "degraded",
    },
  },
);

const dependencyCreateConfigSchema = z.object({
  sourceSystemId: configString({
    "x-resource": { type: catalogResourceTypes.system, action: "read" },
    "x-help": {
      summary: "The system that is depended on (upstream), for example a database.",
      details:
        "Pick a system or use a template such as {{ trigger.payload.systemId }}. Swapping source and target reverses which way problems spread.",
    },
  })
    .min(1)
    .max(200)
    .describe("The upstream system the target depends on")
    .meta({ title: "Source system" }),
  targetSystemId: configString({
    "x-resource": { type: catalogResourceTypes.system, action: "read" },
    "x-help": {
      summary: "The system that relies on the source (downstream), for example the app using that database.",
      details:
        "A pair that already has a dependency, or one that would form a loop, is rejected. Turn on continue on error if the automation can run twice for the same pair.",
    },
  })
    .min(1)
    .max(200)
    .describe("The downstream system that depends on the source")
    .meta({ title: "Target system" }),
  impactType: impactTypeSchema,
  transitive: configBoolean({
    "x-help": {
      summary: "Also pass on problems from systems further up the chain.",
      details:
        "With it on, if the source's own upstream fails, the target is affected too. Leave it off when only a direct outage matters.",
      docsPath: "/user-guide/concepts/systems-and-groups/",
    },
  })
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
    "x-resource": { type: dependencyResourceTypes.dependency, action: "read" },
    "x-help": {
      summary: "The dependency to delete.",
      details:
        "Pick one, or use a template to remove the dependency an earlier step created or the event is about.",
      example: "{{ artifacts.link.edge.dependencyId }}",
    },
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
  sourceSystemId: entityRef("catalog.system"),
  targetSystemId: entityRef("catalog.system"),
  impactType: ImpactTypeSchema,
});

export type DependencyArtifact = z.infer<typeof dependencyArtifactSchema>;

export const dependencyArtifactType = defineArtifactType({
  id: "edge",
  label: "Dependency edge",
  description: "Source → target edge produced or removed by an automation",
  schema: dependencyArtifactSchema,
});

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
): DefinedAction[] {
  const createAction = defineAction({
    id: "create",
    label: "Create dependency",
    description: "Add a dependency edge between two systems",
    category: "Dependencies",
    icon: "Network",
    config: new Versioned({
      version: 1,
      schema: dependencyCreateConfigSchema,
    }),
    produces: dependencyArtifactType,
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
  });

  const removeAction = defineAction({
    id: "remove",
    label: "Remove dependency",
    description: "Delete a dependency edge by id",
    category: "Dependencies",
    icon: "Network",
    config: new Versioned({
      version: 1,
      schema: dependencyRemoveConfigSchema,
    }),
    produces: dependencyArtifactType,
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
  });

  return [createAction, removeAction];
}
