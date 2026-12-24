import { z } from "zod";
import { ResourceIdSchema } from "@checkstack/common";

const LabelSchema = z.string().max(500);

// =============================================================================
// ENUMS
// =============================================================================

/**
 * Impact type determines how an upstream system's status affects the downstream.
 * - informational: Show a link/badge, no status impact
 * - degraded: Downstream shows as degraded when upstream is affected
 * - critical: Downstream shows as degraded when upstream is degraded, down when upstream is down
 */
export const ImpactTypeSchema = z.enum([
  "informational",
  "degraded",
  "critical",
]);
export type ImpactType = z.infer<typeof ImpactTypeSchema>;

/**
 * Human labels of every impact type, for every picker and badge (the editor,
 * the map's edge panel, scope rows). Typed from the enum, so a new impact type
 * does not compile until it has a label.
 */
export const IMPACT_TYPE_LABELS: Record<
  ImpactType,
  { label: string; description: string }
> = {
  informational: {
    label: "Only for information",
    description:
      "Shows the link. Problems of the other system never change this system's status.",
  },
  degraded: {
    label: "It works worse",
    description:
      "This system shows as degraded while the other system has a problem.",
  },
  critical: {
    label: "It stops working",
    description:
      "This system shows as down while the other system is down, and as degraded while it is degraded.",
  },
};

/**
 * Derived warning state computed from dependency evaluation.
 */
export const DerivedStateSchema = z.enum(["info", "degraded", "down"]);
export type DerivedState = z.infer<typeof DerivedStateSchema>;

// =============================================================================
// HEALTH CHECK RULE
// =============================================================================

/**
 * A dependency scope cell: which slice of the upstream (target) system this
 * edge watches, and at what severity. Each cell is a `(healthCheckId?,
 * environmentId?, severity)` tuple - the "matrix" that lets an edge depend on
 * only a specific check and/or a specific environment of the target.
 *
 * - `healthCheckId` = a target configuration id, or `null` for "any check".
 * - `environmentId` = a target environment id, or `null` for "any environment"
 *   (the target's cross-environment rollup).
 * - `overrideImpactType` = the severity applied when this slice is affected.
 *
 * When a dependency has ANY cells, ONLY those slices are watched (they replace
 * the whole-system watch). With NO cells, the edge watches the target's overall
 * rollup at the edge's own `impactType` - the default "depend on any check in
 * any environment" behavior.
 *
 * NOTE: named `HealthCheckRule` / `healthCheckRules` on the wire and in GitOps
 * manifests; conceptually it is a scope cell.
 */
export const HealthCheckRuleSchema = z.object({
  id: z.string(),
  dependencyId: z.string(),
  /** Target configuration id, or `null` for "any check". */
  healthCheckId: z.string().nullable(),
  /** Target environment id, or `null` for "any environment" (rollup). */
  environmentId: z.string().nullable(),
  overrideImpactType: ImpactTypeSchema,
});
export type HealthCheckRule = z.infer<typeof HealthCheckRuleSchema>;

// =============================================================================
// DEPENDENCY ENTITY
// =============================================================================

/**
 * Core dependency entity representing a directional edge between two systems.
 * sourceSystemId (downstream) depends on targetSystemId (upstream).
 */
export const DependencySchema = z.object({
  id: z.string(),
  sourceSystemId: z.string(),
  targetSystemId: z.string(),
  impactType: ImpactTypeSchema,
  transitive: z.boolean(),
  label: z.string().nullable(),
  healthCheckRules: z.array(HealthCheckRuleSchema).optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
});
export type Dependency = z.infer<typeof DependencySchema>;

// =============================================================================
// DEPENDENCY WARNING (Computed, not persisted)
// =============================================================================

/**
 * Information about a single affected upstream system contributing to a warning.
 */
export const AffectedUpstreamSchema = z.object({
  systemId: z.string(),
  systemName: z.string(),
  ownStatus: z.string(),
  impactType: ImpactTypeSchema,
  dependencyLabel: z.string().nullable(),
});

/**
 * Computed dependency warning for a system.
 * Represents the worst derived state across all upstream dependencies.
 */
export const DependencyWarningSchema = z.object({
  systemId: z.string(),
  derivedState: DerivedStateSchema,
  affectedUpstreams: z.array(AffectedUpstreamSchema),
});
export type DependencyWarning = z.infer<typeof DependencyWarningSchema>;

// =============================================================================
// INPUT SCHEMAS
// =============================================================================

/**
 * Input for creating a dependency scope cell. Both scoping axes are optional
 * and default to `null` ("any"), so an env-only cell omits `healthCheckId`, a
 * check-only cell omits `environmentId`, and a cell can pin both.
 */
export const CreateHealthCheckRuleInputSchema = z.object({
  healthCheckId: ResourceIdSchema.nullable()
    .optional()
    .default(null)
    .describe(
      "Health check (configuration) id of the target to watch, or null for any check.",
    ),
  environmentId: ResourceIdSchema.nullable()
    .optional()
    .default(null)
    .describe(
      "Environment id of the target to watch, or null for any environment.",
    ),
  overrideImpactType: ImpactTypeSchema.describe(
    "Severity applied to the source when this slice of the target is affected.",
  ),
});

/**
 * Indexes of scope cells that repeat an earlier cell's (check, environment)
 * slice. Two cells on one slice contradict each other (which severity wins?),
 * so the contract rejects them and the editor flags the later row. ONE rule for
 * the UI, the AI dry run and the API.
 */
export function duplicateScopeCellIndexes(
  cells: ReadonlyArray<{ healthCheckId?: string | null; environmentId?: string | null }>,
): number[] {
  const seen = new Set<string>();
  const duplicates: number[] = [];
  for (const [index, cell] of cells.entries()) {
    const key = `${cell.healthCheckId ?? "*"}|${cell.environmentId ?? "*"}`;
    if (seen.has(key)) duplicates.push(index);
    seen.add(key);
  }
  return duplicates;
}

/** A list of scope cells, at most one per (check, environment) slice. */
const ScopeCellsInputSchema = z
  .array(CreateHealthCheckRuleInputSchema)
  .max(100)
  .superRefine((cells, ctx) => {
    for (const index of duplicateScopeCellIndexes(cells)) {
      ctx.addIssue({
        code: "custom",
        path: [index],
        message:
          "Another scope cell already watches this check and environment. Remove one or change it.",
      });
    }
  });

/**
 * Input for creating a new dependency.
 */
export const CreateDependencyInputSchema = z
  .object({
    sourceSystemId: ResourceIdSchema.describe(
      "Id of the system that depends on the target (the downstream system).",
    ),
    targetSystemId: ResourceIdSchema.describe(
      "Id of the system that is depended on (the upstream system).",
    ),
    impactType: ImpactTypeSchema.describe(
      "How the target's status affects the source: informational, degraded or critical.",
    ),
    transitive: z
      .boolean()
      .optional()
      .default(false)
      .describe("Also propagate the target's own upstream problems."),
    label: LabelSchema.optional().describe(
      "Short note on why the dependency exists.",
    ),
    healthCheckRules: ScopeCellsInputSchema
      .optional()
      .default([])
      .describe(
        "Scope cells that restrict which health checks and environments of the target are watched. Empty watches the target's overall status.",
      ),
  })
  .refine(
    ({ sourceSystemId, targetSystemId }) => sourceSystemId !== targetSystemId,
    { message: "A system cannot depend on itself" },
  );
export type CreateDependencyInput = z.infer<typeof CreateDependencyInputSchema>;

/**
 * Input for updating an existing dependency.
 */
export const UpdateDependencyInputSchema = z.object({
  id: ResourceIdSchema.describe("Id of the dependency to change."),
  systemId: ResourceIdSchema.describe(
    "Id of the dependency's source system (the one that depends on the target).",
  ),
  impactType: ImpactTypeSchema.optional().describe("New impact type."),
  transitive: z.boolean().optional().describe("New transitive setting."),
  label: LabelSchema.nullable()
    .optional()
    .describe("New label, or null to clear it."),
  healthCheckRules: ScopeCellsInputSchema
    .optional()
    .describe("New scope cells (replace the old ones)."),
});
export type UpdateDependencyInput = z.infer<typeof UpdateDependencyInputSchema>;

// =============================================================================
// NODE POSITION (persisted server-side for the dependency map canvas)
// =============================================================================

/**
 * Persisted node position for the dependency map canvas.
 */
export const NodePositionSchema = z.object({
  systemId: ResourceIdSchema,
  x: z.number().finite(),
  y: z.number().finite(),
});
export type NodePosition = z.infer<typeof NodePositionSchema>;
