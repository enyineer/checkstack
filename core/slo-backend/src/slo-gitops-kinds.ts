import type { z } from "zod";
import {
  CHECKSTACK_API_VERSION,
  toGitOpsSpec,
  type EntityKindDefinition,
  type EntityKindRegistry,
  type ReconcileContext,
} from "@checkstack/gitops-common";
import {
  BurnRateThresholdsSchema,
  sloObjectiveForm,
  sloObjectiveFormSchema,
  sloAccess,
} from "@checkstack/slo-common";
import type { SloService } from "./service";
import { sloKindDocs } from "./slo-gitops-docs";
import { assertHealthCheckOnSystem, type ListAssignedCheckIds } from "./check-assignment";

interface SloGitOpsKindsDeps {
  /** Lazy accessor — populated during init(), invoked at reconcile time. */
  getService: () => SloService;
  /** The checks assigned to a system, to reject an SLO on an unassigned check. */
  listAssignedCheckIds: ListAssignedCheckIds;
}

// ─── SLO Spec Schema ───────────────────────────────────────────────────────

/**
 * GitOps spec for `kind: SLO`, DERIVED from the editor form (`sloObjectiveForm`)
 * so the kind, the form and the AI propose tool share one definition. The
 * form's resource pickers become entity references:
 *
 * - `systemId` -> `systemRef` (required, fixed at create),
 * - `healthCheckConfigurationId` -> `healthcheckRef` (optional; omit it to
 *   cover the system's aggregate availability),
 * - `excludedDependencyIds` -> `excludedDependencyRefs`.
 *
 * Fields with a form default are optional in the spec: an omitted field keeps
 * its current value on update and takes the form default on create.
 */
export const sloSpec = toGitOpsSpec({
  form: sloObjectiveForm,
  refs: {
    systemId: {
      as: "systemRef",
      kind: "System",
      description:
        "The system the SLO is for: { kind: System, name: <metadata.name> }. Fixed when the SLO is created.",
    },
    healthCheckConfigurationId: {
      as: "healthcheckRef",
      kind: "Healthcheck",
      description:
        "Narrow the SLO to one health check on the system: { kind: Healthcheck, name }. Omit to cover the system's overall availability. Fixed when the SLO is created.",
    },
    excludedDependencyIds: {
      as: "excludedDependencyRefs",
      kind: "System",
      description:
        "Upstream systems whose downtime is never counted against this SLO: [{ kind: System, name }].",
    },
  },
  describe: {
    target: "Availability target in percent, for example 99.9.",
    windowDays: "Rolling window in days the target is measured over (1 to 3650).",
    dependencyExclusion:
      "strict (default) counts all downtime; self-only ignores downtime attributed to upstream dependencies.",
    excludeMaintenanceWindows:
      "Subtract downtime inside planned maintenance windows (default false).",
  },
});

/** The SLO spec as authored (defaults not yet applied). */
type SloSpecInput = z.input<typeof sloSpec.specSchema>;

// ─── Kind builder ───────────────────────────────────────────────────────────

/** Partial thresholds in a spec get the per-field defaults (as before). */
function burnRateThresholds(
  value: z.input<typeof BurnRateThresholdsSchema> | undefined,
): z.output<typeof BurnRateThresholdsSchema> | undefined {
  return value === undefined ? undefined : BurnRateThresholdsSchema.parse(value);
}

export function buildSloKind(
  deps: SloGitOpsKindsDeps,
): EntityKindDefinition<SloSpecInput> {
  return {
    apiVersion: CHECKSTACK_API_VERSION,
    kind: "SLO",
    specSchema: sloSpec.specSchema,
    readAccess: sloAccess.slo.read,
    docs: sloKindDocs,

    reconcile: async ({ entity, existingEntityId, context }) => {
      const service = deps.getService();
      // Refs resolve to ids; the result is the form's value as authored.
      const value = await sloSpec.toFormValue({
        spec: entity.spec,
        resolveRef: (ref) =>
          context.resolveEntityRef({ kind: ref.kind, entityName: ref.name }),
      });
      const excludedDependencyIds = value.excludedDependencyIds ?? [];

      if (existingEntityId && !existingEntityId.startsWith("pending-")) {
        await service.updateObjective({
          input: {
            id: existingEntityId,
            target: value.target,
            windowDays: value.windowDays,
            dependencyExclusion: value.dependencyExclusion,
            excludedDependencyIds,
            excludeMaintenanceWindows: value.excludeMaintenanceWindows,
            burnRateThresholds: burnRateThresholds(value.burnRateThresholds),
          },
        });
        context.logger.info(
          `GitOps: updated SLO "${entity.metadata.name}" (id: ${existingEntityId})`,
        );
        return { entityId: existingEntityId };
      }

      // Create applies the form defaults to whatever the spec left out.
      const input = sloObjectiveFormSchema.parse(value);
      await assertHealthCheckOnSystem({
        systemId: input.systemId,
        healthCheckConfigurationId: input.healthCheckConfigurationId,
        listAssignedCheckIds: deps.listAssignedCheckIds,
      });
      const created = await service.createObjective({ input });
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
  kindRegistry.register(buildSloKind(deps));
}
