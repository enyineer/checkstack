import type { z } from "zod";
import { CHECKSTACK_API_VERSION, toGitOpsSpec } from "@checkstack/gitops-common";
import { type EntityKindDefinition, type GitOpsKindExtensionPoint, type ReconcileContext } from "@checkstack/gitops-backend-api";
import {
  BurnRateThresholdsSchema,
  sloObjectiveForm,
  sloObjectiveFormSchema,
  sloAccess,
  sloContract,
} from "@checkstack/slo-common";
import type { SloObjectiveWrites } from "./objective-writes";
import type { HealthCheckExists } from "./check-assignment";
import { sloKindDocs } from "./slo-gitops-docs";

interface SloGitOpsKindsDeps {
  /**
   * Lazy accessor for the SAME write path the RPC router uses (validation,
   * reconcile, cache invalidation, broadcast). Invoked at reconcile time.
   */
  getWrites: () => SloObjectiveWrites;
  /** Tells a health check that was created again from a changed reference. */
  healthCheckExists: HealthCheckExists;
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

/**
 * PURE: the fields an update cannot change, like the API (whose update input
 * has neither): the system and the health check an SLO measures are fixed
 * when it is created. (A check that was deleted and created again is still the
 * same one; the caller replaces its id first.) Returns one message per changed field, empty when the
 * manifest still names the same ones. Pinned by `slo-gitops-kinds.test.ts`.
 */
export function fixedSloRefChanges({
  name,
  current,
  desired,
}: {
  name: string;
  current: { systemId: string; healthCheckConfigurationId: string | null };
  desired: { systemId: string; healthCheckConfigurationId?: string | null };
}): string[] {
  const fix =
    "Create a new SLO for it instead (give the manifest a new metadata.name and remove the old one).";
  const changes: string[] = [];
  if (current.systemId !== desired.systemId) {
    changes.push(
      `SLO "${name}": systemRef cannot change after the SLO is created (the API cannot move an SLO either). ${fix}`,
    );
  }
  if (
    (current.healthCheckConfigurationId ?? null) !==
    (desired.healthCheckConfigurationId ?? null)
  ) {
    changes.push(
      `SLO "${name}": healthcheckRef cannot change after the SLO is created (the API cannot change it either). ${fix}`,
    );
  }
  return changes;
}

export function buildSloKind(
  deps: SloGitOpsKindsDeps,
): EntityKindDefinition<SloSpecInput> {
  return {
    apiVersion: CHECKSTACK_API_VERSION,
    kind: "SLO",
    label: "Service level objective",
    specSchema: sloSpec.specSchema,
    readAccess: sloAccess.slo.read,
    docs: sloKindDocs,

    reconcile: async ({ entity, existingEntityId, context }) => {
      const writes = deps.getWrites();
      // Refs resolve to ids; the result is the form's value as authored.
      const value = await sloSpec.toFormValue({
        spec: entity.spec,
        resolveRef: (ref) =>
          context.resolveEntityRef({
            apiVersion: ref.apiVersion,
            kind: ref.kind,
            entityName: ref.name,
          }),
      });
      const excludedDependencyIds = value.excludedDependencyIds ?? [];

      const current =
        existingEntityId === undefined || existingEntityId.startsWith("pending-")
          ? undefined
          : await writes.get({ id: existingEntityId });
      if (existingEntityId && current) {
        // The reference still names a check, but the one the SLO measured was
        // deleted (and usually created again under a new id): follow it. The
        // SLO keeps its history, and it measures nothing otherwise.
        const measured = current.healthCheckConfigurationId;
        const wanted = value.healthCheckConfigurationId;
        const replacement =
          measured &&
          wanted &&
          measured !== wanted &&
          !(await deps.healthCheckExists({ id: measured }))
            ? wanted
            : undefined;
        // Reject a moved systemRef / healthcheckRef clearly instead of
        // silently keeping the old target (the update cannot change them).
        const changes = fixedSloRefChanges({
          name: entity.metadata.name,
          current: {
            systemId: current.systemId,
            healthCheckConfigurationId: replacement ?? measured,
          },
          desired: value,
        });
        if (changes.length > 0) throw new Error(changes.join(" "));
        const updated = await writes.update({
          healthCheckConfigurationId: replacement,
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
        if (updated) {
          context.logger.info(
            `GitOps: updated SLO "${entity.metadata.name}" (id: ${existingEntityId})`,
          );
          return { entityId: existingEntityId };
        }
        // The tracked objective is gone (deleted outside GitOps): the manifest
        // is the desired state, so create it again below.
        context.logger.warn(
          `GitOps: SLO "${entity.metadata.name}" (id: ${existingEntityId}) no longer exists; creating it again`,
        );
      }

      // Create applies the form defaults to whatever the spec left out.
      const input = sloObjectiveFormSchema.parse(value);
      const created = await writes.create({ input, logger: context.logger });
      context.logger.info(
        `GitOps: created SLO "${entity.metadata.name}" (id: ${created.id})`,
      );
      return { entityId: created.id };
    },

    // The API delete: its declared `deletes` releases the SLO's team grants.
    deleteProcedure: sloContract.deleteObjective,
    delete: async ({
      entityId,
      context,
    }: {
      entityName: string;
      entityId?: string;
      context: ReconcileContext;
    }) => {
      if (!entityId) return;
      await deps.getWrites().delete({ id: entityId });
      context.logger.info(`GitOps: deleted SLO (id: ${entityId})`);
    },
  };
}

export function registerSloGitOpsKinds({
  kindRegistry,
  ...deps
}: SloGitOpsKindsDeps & {
  kindRegistry: GitOpsKindExtensionPoint;
}): void {
  kindRegistry.register(buildSloKind(deps));
}
