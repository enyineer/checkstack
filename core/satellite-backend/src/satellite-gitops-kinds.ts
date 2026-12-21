import type { z } from "zod";
import {
  CreateSatelliteSchema,
  satelliteAccess,
  satelliteContract,
} from "@checkstack/satellite-common";
import {
  CHECKSTACK_API_VERSION,
  toGitOpsSpec,
} from "@checkstack/gitops-common";
import {
  type EntityKindDefinition,
  type GitOpsKindExtensionPoint,
  type ReconcileContext,
} from "@checkstack/gitops-backend-api";
import type { SatelliteLifecycle } from "./satellite-lifecycle";
import { satelliteKindDocs } from "./satellite-gitops-docs";

interface SatelliteGitOpsKindsDeps {
  /**
   * Lazy accessor — populated during init(), invoked at reconcile time. The
   * SAME write path the RPC router uses, so a GitOps create / update / delete
   * has every side effect of the UI's (problem cleanup, `satellite.removed`,
   * signals).
   */
  getLifecycle: () => Pick<
    SatelliteLifecycle,
    | "getSatellite"
    | "getSatelliteByName"
    | "createSatellite"
    | "updateSatellite"
    | "deleteSatellite"
  >;
}

// ─── Satellite Spec Schema ─────────────────────────────────────────────────
//
// GitOps owns metadata only — name, region, and the satellite's runtime
// tags (sourced from the envelope's `metadata.labels`, since the envelope
// already provides a `Record<string, string>` for that purpose). The bcrypt
// token is never committed to YAML; operators retrieve and reset tokens via
// the Satellites page in the UI.

/**
 * Derived from the create contract (`CreateSatelliteSchema`) so the kind and
 * the Satellites editor cannot drift. `name` and `tags` come from the
 * envelope; the offline tolerance is tuned in the UI.
 */
export const satelliteSpec = toGitOpsSpec({
  form: CreateSatelliteSchema,
  omit: ["name", "tags", "offlineThresholdMs"],
  describe: {
    region: "Region or location label of the satellite, for example eu-west-1.",
  },
});

const satelliteSpecSchema = satelliteSpec.specSchema;

type SatelliteSpec = z.infer<typeof satelliteSpecSchema>;

export function buildSatelliteKind(
  deps: SatelliteGitOpsKindsDeps,
): EntityKindDefinition<SatelliteSpec> {
  return {
    apiVersion: CHECKSTACK_API_VERSION,
    kind: "Satellite",
    label: "Satellite",
    specSchema: satelliteSpecSchema,
    readAccess: satelliteAccess.satellite.read,
    docs: satelliteKindDocs,

    reconcile: async ({
      entity,
      existingEntityId,
      context,
    }: {
      entity: {
        metadata: {
          name: string;
          title?: string;
          description?: string;
          labels?: Record<string, string>;
        };
        spec: SatelliteSpec;
      };
      existingEntityId?: string;
      context: ReconcileContext;
    }) => {
      const lifecycle = deps.getLifecycle();
      const { spec, metadata } = entity;
      const tags = metadata.labels ?? {};

      // Try the provenance hint first; fall back to a name lookup so we
      // adopt pre-existing satellites that match by name on first sync. The
      // adoption is a deliberate, documented feature of this kind (see
      // `satelliteKindDocs.onApply.create` and the GitOps kinds reference):
      // a satellite's agent holds a token that GitOps can never re-issue, so
      // re-creating a UI-made satellite instead would strand its agent.
      const existing =
        existingEntityId && !existingEntityId.startsWith("pending-")
          ? await lifecycle.getSatellite(existingEntityId)
          : await lifecycle.getSatelliteByName(metadata.name);

      if (existing) {
        const updated = await lifecycle.updateSatellite({
          input: {
            id: existing.id,
            name: metadata.name,
            region: spec.region,
            tags,
          },
          caller: "internal",
        });
        const finalId = updated?.id ?? existing.id;
        context.logger.info(
          `GitOps: updated Satellite "${metadata.name}" (id: ${finalId})`,
        );
        return { entityId: finalId };
      }

      // First-time create. The plaintext token is intentionally discarded —
      // an operator must use the UI's "Rotate token" affordance to retrieve a
      // working token. This keeps the secret out of YAML and out of logs.
      const created = await lifecycle.createSatellite({
        input: { name: metadata.name, region: spec.region, tags },
        caller: "internal",
      });
      context.logger.info(
        `GitOps: created Satellite "${metadata.name}" (id: ${created.satellite.id}). ` +
          `Rotate the token via the Satellites page to obtain a working credential.`,
      );
      return { entityId: created.satellite.id };
    },

    // The API delete (its declared effects run for the API path too).
    deleteProcedure: satelliteContract.deleteSatellite,
    delete: async ({
      entityId,
      context,
    }: {
      entityName: string;
      entityId?: string;
      context: ReconcileContext;
    }) => {
      if (!entityId) return;
      await deps
        .getLifecycle()
        .deleteSatellite({ id: entityId, caller: "internal" });
      context.logger.info(`GitOps: deleted Satellite (id: ${entityId})`);
    },
  };
}

export function registerSatelliteGitOpsKinds({
  kindRegistry,
  ...deps
}: SatelliteGitOpsKindsDeps & {
  kindRegistry: GitOpsKindExtensionPoint;
}): void {
  kindRegistry.register(buildSatelliteKind(deps));
}
