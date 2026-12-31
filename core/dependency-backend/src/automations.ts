/**
 * Dependency triggers + actions registered with the Automation Platform.
 *
 * Triggers expose the existing `dependencyHooks` as automation entry
 * points (`dependency.created`, `dependency.updated`, `dependency.deleted`).
 * Actions wrap `DependencyService.createDependency` / `deleteDependency`
 * so operators can build / remove edges from automation flows.
 *
 * The `dependency.impact_propagated` trigger (its trigger id stays persisted
 * as-is) is sourced from `dependencyHooks.impactPropagated` (hook id
 * `dependency.impact.propagated`), declared in `@checkstack/dependency-common`.
 *
 * Mutation actions emit their hook themselves (via the `emitHook`
 * factory dep) so downstream automations / caches react the same way
 * they do when the mutation comes in via RPC.
 */
import { defineArtifactType } from "@checkstack/automation-backend-api";
import { entityRef } from "@checkstack/automation-common";
import { z } from "zod";
import { type EmitHookFn } from "@checkstack/backend-api";
import {
  catalogAccess,
  catalogResourceTypes,
  CatalogApi,
} from "@checkstack/catalog-common";
import type { DefinedAction, DefinedTrigger, RunAsRequirement } from "@checkstack/automation-backend-api";
import { defineAction, defineTrigger, dryRunPlan, dryRunProblems, defineEntityTrigger, refusedBy, runAsProblems } from "@checkstack/automation-backend-api";
import {
  extractErrorMessage,
  configBoolean,
  configString,
  Versioned,
  withConfigMeta,
  APP_DOC_SLUGS,
  docsPath,
  noLongerExistsText,
  unknownName,
} from "@checkstack/common";
import {
  dependencyAccess,
  dependencyResourceTypes,
  DerivedStateSchema,
  IMPACT_TYPE_LABELS,
  ImpactTypeSchema,
  dependencyHooks,
} from "@checkstack/dependency-common";

import type { DependencyService } from "./services/dependency-service";
import type { DependencyLifecycle } from "./services/dependency-lifecycle";
import {
  dependencyChangeToPayload,
  dependencyEdgeEntity,
} from "./dependency-entity";

// ─── Payload schemas — match the hook payloads exactly ─────────────────

const dependencyCreatedPayloadSchema = z.object({
  dependencyId: z.string(),
  sourceSystemId: entityRef("catalog.system"),
  targetSystemId: entityRef("catalog.system"),
  impactType: ImpactTypeSchema,
});

const dependencyUpdatedPayloadSchema = z.object({
  dependencyId: z.string(),
  sourceSystemId: entityRef("catalog.system"),
  targetSystemId: entityRef("catalog.system"),
  impactType: ImpactTypeSchema,
});

const dependencyDeletedPayloadSchema = z.object({
  dependencyId: z.string(),
  sourceSystemId: entityRef("catalog.system"),
  targetSystemId: entityRef("catalog.system"),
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
  description: "Starts when somebody adds a dependency between two systems",
  category: "Dependencies",
  icon: "Network",
  payloadSchema: dependencyCreatedPayloadSchema,
  toPayload: dependencyChangeToPayload,
  contextKey: ({ payload: p }) => p.dependencyId,
  when: (changed) => changed.prev === null && changed.next !== null,
});

export const dependencyUpdatedTrigger = defineEntityTrigger({
  entity: dependencyEdgeEntity,
  id: "updated",
  label: "Dependency updated",
  description:
    "Starts when a dependency changes: how bad it is, which systems it connects, or whether it passes on. A new label alone does not start it.",
  category: "Dependencies",
  icon: "Network",
  payloadSchema: dependencyUpdatedPayloadSchema,
  toPayload: dependencyChangeToPayload,
  contextKey: ({ payload: p }) => p.dependencyId,
  when: (changed) => changed.prev !== null && changed.next !== null,
});

export const dependencyDeletedTrigger = defineEntityTrigger({
  entity: dependencyEdgeEntity,
  id: "deleted",
  label: "Dependency deleted",
  description: "Starts when somebody deletes a dependency",
  category: "Dependencies",
  icon: "Network",
  payloadSchema: dependencyDeletedPayloadSchema,
  toPayload: dependencyChangeToPayload,
  contextKey: ({ payload: p }) => p.dependencyId,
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
  // The list names every system the change reached, not only the source.
  reads: ({ payload: p }) => [
    {
      rule: catalogAccess.system.read,
      ids: [p.sourceSystemId, ...p.affectedSystems.map((s) => s.systemId)],
    },
  ],
  contextKey: ({ payload: p }) => p.sourceSystemId,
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
  {
    schema: ImpactTypeSchema.describe(
    "How the source is affected when the target has a problem: `critical` passes the target's status on (degraded → degraded, down → down), `degraded` always pulls the source to degraded, `informational` warns only.",
  ),
    meta: {
      "x-enum-labels": IMPACT_TYPE_LABELS,
      "x-help": {
        summary: "How much a problem of the target changes the source's shown status.",
        details:
          "Pick critical only for a hard dependency the source cannot work without. informational is a safe start: it adds a warning without changing any status.",
        example: "degraded",
      },
    },
  },
);

const dependencyCreateConfigSchema = z.object({
  sourceSystemId: configString({
    "x-resource": { type: catalogResourceTypes.system, action: "read" },
    "x-help": {
      summary: "The system that relies on the target (downstream), for example the app using a database.",
      details:
        "Pick a system or use a template such as {{ trigger.payload.systemId }}. Swapping source and target reverses which way problems spread.",
    },
  })
    .min(1)
    .max(200)
    .describe("The downstream system that depends on the target")
    .meta({ title: "Source system" }),
  targetSystemId: configString({
    "x-resource": { type: catalogResourceTypes.system, action: "read" },
    "x-help": {
      summary: "The system that is depended on (upstream), for example that database.",
      details:
        "A pair that already has a dependency, or one that would form a loop, is rejected. Turn on continue on error if the automation can run twice for the same pair.",
    },
  })
    .min(1)
    .max(200)
    .describe("The upstream system the source depends on")
    .meta({ title: "Target system" }),
  impactType: impactTypeSchema,
  transitive: configBoolean({
    "x-help": {
      summary: "Also pass on problems from systems further up the chain.",
      details:
        "With it on, a failure of something the target itself depends on affects the source too. Leave it off when only a direct outage matters.",
      docsPath: docsPath({ slug: APP_DOC_SLUGS.systemsAndGroups }),
    },
  })
    .optional()
    .default(false)
    .describe("Also propagate impact through the target's own dependencies"),
  label: z
    .string()
    .max(200)
    .optional()
    .describe("Label shown on the dependency map"),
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

// ─── Artifact type ─────────────────────────────────────────────────────

const dependencyArtifactSchema = z.object({
  dependencyId: z.string(),
  sourceSystemId: entityRef("catalog.system"),
  targetSystemId: entityRef("catalog.system"),
  impactType: ImpactTypeSchema,
});

export const dependencyArtifactType = defineArtifactType({
  id: "edge",
  label: "Dependency edge",
  description: "A dependency that a step added or deleted",
  schema: dependencyArtifactSchema,
});

// ─── Actions ───────────────────────────────────────────────────────────

export interface DependencyActionDeps {
  /** Reads for the dry runs (existence, duplicate and cycle checks). */
  service: Pick<
    DependencyService,
    "getDependencies" | "detectCycle" | "getDependencyById"
  >;
  emitHook: EmitHookFn;
  /**
   * The SAME write path the RPC router and GitOps use, so an automation's
   * edge change fires the same triggers, signals and grant release.
   */
  lifecycle: Pick<DependencyLifecycle, "createDependency" | "deleteDependency">;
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

/**
 * What the service account needs to connect two systems: the gate of the RPC
 * `createDependency`. An edge is changed with a role on both of its systems.
 */
const createRequires = ({
  config,
}: {
  config: DependencyCreateConfig;
}): RunAsRequirement[] => [
  {
    rule: dependencyAccess.dependency.manage,
    parentType: catalogResourceTypes.system,
    ids: [config.sourceSystemId],
    creates: true,
  },
  {
    rule: catalogAccess.system.manage,
    ids: [config.sourceSystemId, config.targetSystemId],
  },
];

const removeRequires = (dependencyId: string): RunAsRequirement[] => [
  { rule: dependencyAccess.dependency.manage, ids: [dependencyId] },
];

export function createDependencyActions(
  deps: DependencyActionDeps,
): DefinedAction[] {
  const createAction = defineAction({
    id: "create",
    label: "Create dependency",
    description: "Adds a dependency between two systems",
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
    dryRun: async ({ config, rpcClient, runAsAccess }) => {
      const denied = await runAsProblems({
        runAsAccess,
        requires: createRequires({ config }),
      });
      if (denied.length > 0) return dryRunProblems({ problems: denied });
      const request = planDependencyCreate({ config });
      const problems: string[] = [];
      const catalog = rpcClient.forPlugin(CatalogApi);
      const names = {
        Source: unknownName({ thing: "system" }),
        Target: unknownName({ thing: "system" }),
      };
      for (const [role, systemId] of [
        ["Source", config.sourceSystemId],
        ["Target", config.targetSystemId],
      ] as const) {
        const system = await catalog
          .getSystem({ systemId })
          .catch(() => null);
        if (system) names[role] = system.name;
        if (!system) {
          problems.push(
            `The ${role.toLowerCase()} system was not found or the service account may not read it.`,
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
            "A dependency between these two systems already exists.",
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
        summary: `Would add a ${config.impactType} dependency: ${names.Source} depends on ${names.Target}.`,
        payload: request,
      });
    },
    execute: async ({ config, logger, runAsAccess }) => {
      const refused = refusedBy({
        problems: await runAsProblems({
          runAsAccess,
          requires: createRequires({ config }),
        }),
      });
      if (refused) return refused;
      try {
        // The shared write path: the reactive `dependency-edge` entity write
        // (fires `dependency.created`), the duplicate / cycle validation that
        // may throw, and the same signals as the RPC create.
        const created = await deps.lifecycle.createDependency({
          input: planDependencyCreate({ config }),
          caller: "internal",
        });
        logger.info(`Automation created dependency ${created.id}`);
        return {
          ok: true,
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
        return { ok: false, error: extractErrorMessage(error) };
      }
    },
  });

  const removeAction = defineAction({
    id: "remove",
    label: "Remove dependency",
    description: "Deletes a dependency between two systems",
    category: "Dependencies",
    icon: "Network",
    config: new Versioned({
      version: 1,
      schema: dependencyRemoveConfigSchema,
    }),
    produces: dependencyArtifactType,
    // Looks the edge up and reports what would be deleted. Deletes nothing.
    dryRun: async ({ config, runAsAccess }) => {
      const denied = await runAsProblems({
        runAsAccess,
        requires: removeRequires(config.dependencyId),
      });
      if (denied.length > 0) return dryRunProblems({ problems: denied });
      const existing = await deps.service.getDependencyById(
        config.dependencyId,
      );
      if (!existing) {
        return dryRunProblems({
          problems: [noLongerExistsText({ thing: "dependency" })],
        });
      }
      return dryRunPlan({
        summary: `Would delete a ${existing.impactType} dependency between two systems.`,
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
    execute: async ({ config, logger, runAsAccess }) => {
      const refused = refusedBy({
        problems: await runAsProblems({
          runAsAccess,
          requires: removeRequires(config.dependencyId),
        }),
      });
      if (refused) return refused;
      const existing = await deps.service.getDependencyById(config.dependencyId);
      if (!existing) {
        return {
          ok: false,
          error: noLongerExistsText({ thing: "dependency" }),
        };
      }
      // The shared write path: the entity tombstone (fires
      // `dependency.deleted`), the signals and the grant release.
      const { success: removed } = await deps.lifecycle.deleteDependency({
        id: existing.id,
        caller: "internal",
      });
      if (!removed) {
        return {
          ok: false,
          error: noLongerExistsText({ thing: "dependency" }),
        };
      }
      logger.info(`Automation removed dependency ${existing.id}`);
      return {
        ok: true,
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
