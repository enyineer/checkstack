import { z } from "zod";
import {
  CHECKSTACK_API_VERSION,
  entityRefSchema,
  type EntityKindDefinition,
  type EntityKindRegistry,
  type ReconcileContext,
} from "@checkstack/gitops-common";
import {
  DependencyExclusionModeSchema,
  BurnRateThresholdsSchema,
  SloWindowDaysSchema,
  pluginMetadata,
} from "@checkstack/slo-common";
import type { SloService } from "./service";
import { sloKindDocs } from "./slo-gitops-docs";

interface SloGitOpsKindsDeps {
  /** Lazy accessor — populated during init(), invoked at reconcile time. */
  getService: () => SloService;
}

// ─── SLO Spec Schema ───────────────────────────────────────────────────────

/**
 * GitOps spec for `kind: SLO`.
 *
 * An SLO targets a specific system (required) and may optionally narrow to a
 * single healthcheck on that system. When `healthcheckRef` is omitted the SLO
 * covers the system's aggregate availability across all of its healthchecks.
 */
const sloSpecSchema = z.object({
  systemRef: entityRefSchema.describe(
    "The system the SLO is for: { kind: System, name: <metadata.name> }. Fixed when the SLO is created.",
  ),
  healthcheckRef: entityRefSchema
    .optional()
    .describe(
      "Narrow the SLO to one health check on the system: { kind: Healthcheck, name }. Omit to cover the system's overall availability. Fixed when the SLO is created.",
    ),
  target: z
    .number()
    .min(0)
    .max(100)
    .describe("Availability target in percent, for example 99.9."),
  windowDays: SloWindowDaysSchema.describe(
    "Rolling window in days the target is measured over (1 to 3650).",
  ),
  dependencyExclusion: DependencyExclusionModeSchema.optional().describe(
    "strict (default) counts all downtime; self-only ignores downtime attributed to upstream dependencies.",
  ),
  excludedDependencyRefs: z
    .array(entityRefSchema)
    .optional()
    .describe(
      "Upstream systems whose downtime is never counted against this SLO: [{ kind: System, name }].",
    ),
  excludeMaintenanceWindows: z
    .boolean()
    .optional()
    .describe("Subtract downtime inside planned maintenance windows (default false)."),
  burnRateThresholds: BurnRateThresholdsSchema.extend({
    warningPercent: BurnRateThresholdsSchema.shape.warningPercent.describe(
      "Percent of the error budget spent at which the SLO warns (default 50).",
    ),
    criticalPercent: BurnRateThresholdsSchema.shape.criticalPercent.describe(
      "Percent of the error budget spent at which the SLO is critical (default 80).",
    ),
    fastBurnMultiplier: BurnRateThresholdsSchema.shape.fastBurnMultiplier.describe(
      "A burn rate this many times faster than sustainable counts as a fast burn (default 5).",
    ),
  })
    .optional()
    .describe("When the SLO warns about spending its error budget."),
});

type SloSpec = z.infer<typeof sloSpecSchema>;

// ─── Kind builder ───────────────────────────────────────────────────────────

const resolveRequiredRef = async ({
  context,
  ref,
  refKindLabel,
}: {
  context: ReconcileContext;
  ref: { kind: string; name: string };
  refKindLabel: string;
}): Promise<string> => {
  const id = await context.resolveEntityRef({
    kind: ref.kind,
    entityName: ref.name,
  });
  if (!id) {
    throw new Error(
      `Cannot resolve ${refKindLabel} ref "${ref.name}" (kind: ${ref.kind}) — ensure the entity exists`,
    );
  }
  return id;
};

export function buildSloKind(
  deps: SloGitOpsKindsDeps,
): EntityKindDefinition<SloSpec> {
  return {
    apiVersion: CHECKSTACK_API_VERSION,
    kind: "SLO",
    specSchema: sloSpecSchema,
    docs: sloKindDocs,

    reconcile: async ({
      entity,
      existingEntityId,
      context,
    }: {
      entity: {
        metadata: { name: string; title?: string; description?: string };
        spec: SloSpec;
      };
      existingEntityId?: string;
      context: ReconcileContext;
    }) => {
      const { spec } = entity;
      const service = deps.getService();

      const systemId = await resolveRequiredRef({
        context,
        ref: spec.systemRef,
        refKindLabel: "system",
      });

      let healthCheckConfigurationId: string | undefined;
      if (spec.healthcheckRef) {
        healthCheckConfigurationId = await resolveRequiredRef({
          context,
          ref: spec.healthcheckRef,
          refKindLabel: "healthcheck",
        });
      }

      const excludedDependencyIds = spec.excludedDependencyRefs
        ? await Promise.all(
            spec.excludedDependencyRefs.map((ref) =>
              resolveRequiredRef({
                context,
                ref,
                refKindLabel: "excluded dependency",
              }),
            ),
          )
        : [];

      if (existingEntityId && !existingEntityId.startsWith("pending-")) {
        await service.updateObjective({
          input: {
            id: existingEntityId,
            target: spec.target,
            windowDays: spec.windowDays,
            dependencyExclusion: spec.dependencyExclusion,
            excludedDependencyIds,
            excludeMaintenanceWindows: spec.excludeMaintenanceWindows,
            burnRateThresholds: spec.burnRateThresholds,
          },
        });
        context.logger.info(
          `GitOps: updated SLO "${entity.metadata.name}" (id: ${existingEntityId})`,
        );
        return { entityId: existingEntityId };
      }

      const created = await service.createObjective({
        input: {
          systemId,
          healthCheckConfigurationId,
          target: spec.target,
          windowDays: spec.windowDays,
          dependencyExclusion: spec.dependencyExclusion ?? "strict",
          excludedDependencyIds,
          excludeMaintenanceWindows: spec.excludeMaintenanceWindows ?? false,
          burnRateThresholds: spec.burnRateThresholds ?? {
            warningPercent: 50,
            criticalPercent: 80,
            fastBurnMultiplier: 5,
          },
        },
      });
      context.logger.info(
        `GitOps: created SLO "${entity.metadata.name}" (id: ${created.id})`,
      );
      return { entityId: created.id };
    },

    delete: async ({
      entityId,
      context,
    }: {
      entityName: string;
      entityId?: string;
      context: ReconcileContext;
    }) => {
      if (!entityId) return;
      await deps.getService().deleteObjective({ id: entityId });
      context.logger.info(`GitOps: deleted SLO (id: ${entityId})`);
    },
  };
}

export function registerSloGitOpsKinds({
  kindRegistry,
  ...deps
}: SloGitOpsKindsDeps & {
  kindRegistry: EntityKindRegistry;
}): void {
  kindRegistry.registerKind(buildSloKind(deps), pluginMetadata);
}
