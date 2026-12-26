import { z } from "zod";
import { CHECKSTACK_API_VERSION, readLenient, readLenientArray } from "@checkstack/gitops-common";
import { type EntityKindExtensionDefinition, type GitOpsKindExtensionPoint, type ReconcileContext } from "@checkstack/gitops-backend-api";
import { ImpactTypeSchema} from "@checkstack/dependency-common";
import type { DependencyService } from "./services/dependency-service";
import type { DependencyLifecycle } from "./services/dependency-lifecycle";
import { systemDependenciesExtensionDocs } from "./dependency-gitops-docs";

interface DependencyGitOpsKindsDeps {
  /** Lazy accessor for READS — populated during init(). */
  getService: () => Pick<DependencyService, "getDependencies">;
  /**
   * Lazy accessor for WRITES: the SAME path the RPC router uses, so a GitOps
   * edge change fires the same triggers, signals, validation and grant
   * release as a UI one.
   */
  getLifecycle: () => Pick<
    DependencyLifecycle,
    "createDependency" | "updateDependency" | "deleteDependency"
  >;
}

// ─── System.dependencies extension ──────────────────────────────────────────
//
// Declares upstream dependencies for a System. GitOps is the source of truth:
// the reconciler diffs the YAML-declared edges against the persisted ones for
// this system and applies create/update/delete to converge.
//
// `targetRef` references another System by name; `kind` is constrained to the
// literal "System" so the relationship is self-documenting.

const systemRefSchema = z
  .object({
    kind: z.literal("System").describe("Always System."),
    name: z.string().min(1).describe("metadata.name of the upstream System."),
  })
  .describe("Reference to the upstream System this system depends on.");

const dependencyEntrySchema = z.object({
  targetRef: systemRefSchema,
  impactType: ImpactTypeSchema.optional()
    .default("degraded")
    .describe(
      "How much the dependency matters: informational, degraded (default) or critical.",
    ),
  transitive: z
    .boolean()
    .optional()
    .default(false)
    .describe("Also follow the dependency's own dependencies (default false)."),
  label: z
    .string()
    .optional()
    .describe("Short note on what the dependency is for, shown on the map."),
});

const systemDependenciesExtensionSchema = z
  .array(dependencyEntrySchema)
  .optional();

type SystemDependenciesExtension = z.infer<
  typeof systemDependenciesExtensionSchema
>;

const dependencyTargetNameSchema = z.object({
  targetRef: z.object({ name: z.string() }),
});

const edgeKey = (sourceId: string, targetId: string) =>
  `${sourceId}->${targetId}`;

export function buildSystemDependenciesExtension(
  deps: DependencyGitOpsKindsDeps,
): EntityKindExtensionDefinition<SystemDependenciesExtension> {
  return {
    apiVersion: CHECKSTACK_API_VERSION,
    kind: "System",
    namespace: "dependencies",
    specSchema: systemDependenciesExtensionSchema,
    docs: systemDependenciesExtensionDocs,

    // A system cannot depend on itself; catch it before the sync does.
    validate: ({ entity, extensionSpec }) =>
      // May run on a spec the schema rejected: read each entry leniently.
      readLenientArray(extensionSpec).flatMap((value, index) => {
        const targetName = readLenient({
          schema: dependencyTargetNameSchema,
          value,
        })?.targetRef.name;
        return targetName === entity.metadata.name
          ? [
              {
                path: `[${index}].targetRef.name`,
                message: `A system cannot depend on itself ("${targetName}").`,
                fix: "Point targetRef at the upstream system this one depends on.",
              },
            ]
          : [];
      }),

    reconcile: async ({
      extensionSpec,
      entityId,
      context,
    }: {
      extensionSpec: SystemDependenciesExtension;
      entityId: string;
      context: ReconcileContext;
    }) => {
      const service = deps.getService();
      const lifecycle = deps.getLifecycle();
      const sourceSystemId = entityId;
      const desired = extensionSpec ?? [];

      // Resolve all target refs up-front so a single bad ref aborts the diff
      // before we mutate anything.
      const resolved: Array<{
        targetSystemId: string;
        impactType: "informational" | "degraded" | "critical";
        transitive: boolean;
        label: string | null;
      }> = [];
      for (const entry of desired) {
        const targetSystemId = await context.resolveEntityRef({
          kind: entry.targetRef.kind,
          entityName: entry.targetRef.name,
        });
        if (!targetSystemId) {
          throw new Error(
            `Cannot resolve System ref "${entry.targetRef.name}" — ensure the upstream system exists`,
          );
        }
        if (targetSystemId === sourceSystemId) {
          throw new Error(
            `Dependency target "${entry.targetRef.name}" resolves to the same system as the source — a system cannot depend on itself`,
          );
        }
        resolved.push({
          targetSystemId,
          impactType: entry.impactType,
          transitive: entry.transitive,
          label: entry.label ?? null,
        });
      }

      // Existing edges where this system is the source (upstream deps).
      const existing = await service.getDependencies({
        systemId: sourceSystemId,
        direction: "upstream",
      });

      const existingByTarget = new Map(
        existing.map((dep) => [edgeKey(dep.sourceSystemId, dep.targetSystemId), dep]),
      );
      const desiredKeys = new Set(
        resolved.map((r) => edgeKey(sourceSystemId, r.targetSystemId)),
      );

      // Remove edges that are no longer declared.
      for (const [key, dep] of existingByTarget) {
        if (!desiredKeys.has(key)) {
          await lifecycle.deleteDependency({ id: dep.id, caller: "internal" });
          context.logger.info(
            `GitOps: removed dependency ${dep.sourceSystemId} → ${dep.targetSystemId}`,
          );
        }
      }

      // Add or update declared edges.
      for (const entry of resolved) {
        const key = edgeKey(sourceSystemId, entry.targetSystemId);
        const current = existingByTarget.get(key);
        if (!current) {
          await lifecycle.createDependency({
            input: {
              sourceSystemId,
              targetSystemId: entry.targetSystemId,
              impactType: entry.impactType,
              transitive: entry.transitive,
              label: entry.label ?? undefined,
              healthCheckRules: [],
            },
            caller: "internal",
          });
          context.logger.info(
            `GitOps: created dependency ${sourceSystemId} → ${entry.targetSystemId} (${entry.impactType})`,
          );
          continue;
        }

        const needsUpdate =
          current.impactType !== entry.impactType ||
          current.transitive !== entry.transitive ||
          (current.label ?? null) !== entry.label;
        if (needsUpdate) {
          await lifecycle.updateDependency({
            input: {
              id: current.id,
              systemId: sourceSystemId,
              impactType: entry.impactType,
              transitive: entry.transitive,
              label: entry.label,
            },
            caller: "internal",
          });
          context.logger.info(
            `GitOps: updated dependency ${sourceSystemId} → ${entry.targetSystemId}`,
          );
        }
      }
    },
  };
}

export function registerDependencyGitOpsKinds({
  kindRegistry,
  ...deps
}: DependencyGitOpsKindsDeps & {
  kindRegistry: GitOpsKindExtensionPoint;
}): void {
  kindRegistry.registerKindExtension(
    buildSystemDependenciesExtension(deps),
  );
}
